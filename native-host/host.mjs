#!/usr/bin/env node
/**
 * Antigravity Margin Notes - Native Messaging Host (v2.0.0)
 *
 * Automatically spawned on demand by Edge / Chrome via Native Messaging.
 * Provides:
 *  - `ping`: checks agy CLI availability
 *  - `ask`: reads local Antigravity conversation transcript (if present) + page context,
 *           invokes `agy -p` in headless mode, and streams stdout chunks back to the extension
 *  - `pick_folder`: opens native macOS folder picker (bypasses cross-origin iframe restriction)
 *  - `sync_notes`: writes `<convId>.margin-notes.json` and `.margin-notes.md` to the bound folder
 *  - `load_notes_from_folder`: reads `<convId>.margin-notes.json` from the bound folder
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';

const HOME = os.homedir();
const BRAIN_DIR = path.join(HOME, '.gemini', 'antigravity', 'brain');

// ---- Native Messaging Framing (4-byte LE length + UTF-8 JSON) ----

function sendMessage(obj) {
  const json = Buffer.from(JSON.stringify(obj), 'utf8');
  const header = Buffer.alloc(4);
  header.writeUInt32LE(json.length, 0);
  process.stdout.write(Buffer.concat([header, json]));
}

let inputBuffer = Buffer.alloc(0);

process.stdin.on('data', (chunk) => {
  inputBuffer = Buffer.concat([inputBuffer, chunk]);
  while (inputBuffer.length >= 4) {
    const msgLen = inputBuffer.readUInt32LE(0);
    if (inputBuffer.length < 4 + msgLen) break;
    const msgBytes = inputBuffer.subarray(4, 4 + msgLen);
    inputBuffer = inputBuffer.subarray(4 + msgLen);
    try {
      const msg = JSON.parse(msgBytes.toString('utf8'));
      handleMessage(msg).catch((err) => {
        sendMessage({
          type: 'error',
          requestId: msg?.requestId || null,
          error: err?.message || String(err),
        });
      });
    } catch (err) {
      sendMessage({ type: 'error', requestId: null, error: `Invalid JSON: ${err.message}` });
    }
  }
});

// ---- Helpers ----

function findAgyBinary() {
  const candidates = [
    path.join(HOME, '.local', 'bin', 'agy'),
    '/opt/homebrew/bin/agy',
    '/usr/local/bin/agy',
    '/usr/bin/agy',
  ];
  for (const p of candidates) {
    try {
      fs.accessSync(p, fs.constants.X_OK);
      return p;
    } catch {
      // continue
    }
  }
  return null;
}

function sanitizeFileName(convId) {
  return String(convId || 'default')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 80);
}

/**
 * Reads the local Antigravity conversation transcript (if available on this machine)
 * and extracts a clean, bounded User/Assistant dialogue history.
 */
function readLocalTranscriptContext(convId, maxChars = 24000) {
  if (!convId || !/^[a-f0-9-]{8,}$/i.test(convId)) return '';
  const transcriptPath = path.join(BRAIN_DIR, convId, '.system_generated', 'logs', 'transcript.jsonl');
  if (!fs.existsSync(transcriptPath)) return '';

  try {
    const lines = fs.readFileSync(transcriptPath, 'utf8').split('\n').filter(Boolean);
    const turns = [];

    for (const line of lines) {
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }

      if (entry.type === 'USER_INPUT' && typeof entry.content === 'string') {
        const match = entry.content.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
        const text = (match ? match[1] : entry.content).trim();
        if (text) turns.push(`用户：${text}`);
      } else if (entry.type === 'PLANNER_RESPONSE' && typeof entry.content === 'string') {
        const text = entry.content.trim();
        if (text) turns.push(`助手：${text}`);
      }
    }

    if (turns.length === 0) return '';

    // Keep the most recent turns within maxChars
    let acc = '';
    for (let i = turns.length - 1; i >= 0; i--) {
      const piece = turns[i] + '\n\n';
      if (acc.length + piece.length > maxChars && acc.length > 0) break;
      acc = piece + acc;
    }
    return acc.trim();
  } catch {
    return '';
  }
}

function formatNotesAsMarkdown(convId, url, notes) {
  const lines = [
    '# Antigravity Margin Notes',
    '',
    `- **Conversation**: \`${convId}\``,
    `- **URL**: ${url || ''}`,
    `- **Updated**: ${new Date().toISOString()}`,
    `- **Notes Count**: ${notes.length}`,
    '',
    '---',
    '',
  ];

  notes.forEach((note, idx) => {
    lines.push(`## ${idx + 1}. 批注 (${new Date(note.createdAt || Date.now()).toLocaleString()})`);
    lines.push('');
    lines.push(`> ${(note.quote?.exact || '').replace(/\n/g, '\n> ')}`);
    lines.push('');
    (note.messages || []).forEach((msg) => {
      if (msg.role === 'error') return;
      const roleLabel = msg.role === 'user' ? '**问**' : '**答**';
      lines.push(`${roleLabel}: ${msg.text}`);
      lines.push('');
    });
    lines.push('---');
    lines.push('');
  });

  return lines.join('\n');
}

function composeMarginPrompt({ convId, pageContext, quoteText, history, question }) {
  const localTranscript = readLocalTranscriptContext(convId);
  const mainContext = localTranscript || (pageContext || '').slice(-18000);

  const parts = [
    '你正在作为用户的“侧栏批注助手”回答针对主对话中某一段高亮内容的追问。',
    '要求：直接、清晰、简洁地回答用户的问题；不要修改本地文件，也不要执行多余的外部工具操作，除非问题明确要求。',
    '',
  ];

  if (mainContext) {
    parts.push('=== 主对话上下文 ===');
    parts.push(mainContext);
    parts.push('=== 主对话上下文结束 ===');
    parts.push('');
  }

  const clippedQuote = quoteText.length > 1000 ? `${quoteText.slice(0, 1000)}...` : quoteText;
  parts.push('=== 用户划选高亮的原文片段 ===');
  parts.push(clippedQuote);
  parts.push('');

  if (Array.isArray(history) && history.length > 0) {
    parts.push('=== 该批注此前的追问记录 ===');
    for (const m of history.slice(-6)) {
      if (m.role === 'error') continue;
      parts.push(`${m.role === 'user' ? '用户' : '助手'}：${m.text}`);
    }
    parts.push('');
  }

  parts.push('=== 当前追问 ===');
  parts.push(question);

  return parts.join('\n');
}

// ---- Action Handlers ----

async function handleAsk(msg) {
  const { requestId, convId, pageContext, quoteText, history, question } = msg;
  const agyBin = findAgyBinary();

  if (!agyBin) {
    sendMessage({
      type: 'error',
      requestId,
      error:
        '本机尚未安装 Antigravity CLI (agy)。请在终端运行：curl -fsSL https://antigravity.google/cli/install.sh | bash 并运行一次 agy 完成登录。',
    });
    return;
  }

  const prompt = composeMarginPrompt({ convId, pageContext, quoteText, history, question });

  const env = {
    ...process.env,
    PATH: `${path.join(HOME, '.local', 'bin')}:/opt/homebrew/bin:/usr/local/bin:${process.env.PATH || ''}`,
  };

  const child = spawn(agyBin, ['-p', prompt, '--output-format', 'text'], {
    cwd: HOME,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdoutAcc = '';
  let stderrAcc = '';

  child.stdout.on('data', (chunk) => {
    const str = chunk.toString('utf8');
    stdoutAcc += str;
    sendMessage({
      type: 'chunk',
      requestId,
      text: stdoutAcc,
    });
  });

  child.stderr.on('data', (chunk) => {
    stderrAcc += chunk.toString('utf8');
  });

  child.on('error', (err) => {
    sendMessage({
      type: 'error',
      requestId,
      error: `启动 agy 失败：${err.message}`,
    });
  });

  child.on('close', (code) => {
    const finalText = stdoutAcc.trim();
    if (code === 0 && finalText) {
      sendMessage({
        type: 'done',
        requestId,
        text: finalText,
      });
    } else if (finalText) {
      sendMessage({
        type: 'done',
        requestId,
        text: finalText,
      });
    } else {
      const errDetail = stderrAcc.trim().slice(0, 400);
      sendMessage({
        type: 'error',
        requestId,
        error: errDetail
          ? `agy 执行失败 (exit ${code})：${errDetail}`
          : `agy 未返回回答 (exit ${code})，请确认已在终端运行过 agy 完成登录。`,
      });
    }
  });
}

function handlePickFolder(msg) {
  return new Promise((resolve) => {
    const script = 'POSIX path of (choose folder with prompt "选择 Antigravity Margin Notes 批注同步目录")';
    execFile('/usr/bin/osascript', ['-e', script], (err, stdout) => {
      if (err) {
        sendMessage({
          type: 'pick_folder_result',
          requestId: msg.requestId,
          cancelled: true,
        });
        resolve();
        return;
      }
      const folderPath = stdout.trim().replace(/\/+$/, '');
      sendMessage({
        type: 'pick_folder_result',
        requestId: msg.requestId,
        cancelled: false,
        folderPath,
        folderName: path.basename(folderPath) || folderPath,
      });
      resolve();
    });
  });
}

function handleSyncNotes(msg) {
  const { requestId, folderPath, convId, url, notes } = msg;
  if (!folderPath || !fs.existsSync(folderPath)) {
    sendMessage({
      type: 'sync_notes_result',
      requestId,
      ok: false,
      error: '绑定的本地目录不存在',
    });
    return;
  }

  const baseName = sanitizeFileName(convId);
  const payload = {
    version: 2,
    conversationId: convId,
    url: url || '',
    updatedAt: Date.now(),
    notes: Array.isArray(notes) ? notes : [],
  };

  fs.writeFileSync(
    path.join(folderPath, `${baseName}.margin-notes.json`),
    JSON.stringify(payload, null, 2),
    'utf8'
  );
  fs.writeFileSync(
    path.join(folderPath, `${baseName}.margin-notes.md`),
    formatNotesAsMarkdown(convId, url, payload.notes),
    'utf8'
  );

  sendMessage({
    type: 'sync_notes_result',
    requestId,
    ok: true,
  });
}

function handleLoadNotesFromFolder(msg) {
  const { requestId, folderPath, convId } = msg;
  if (!folderPath || !fs.existsSync(folderPath)) {
    sendMessage({ type: 'load_notes_result', requestId, notes: null });
    return;
  }
  const jsonPath = path.join(folderPath, `${sanitizeFileName(convId)}.margin-notes.json`);
  try {
    const raw = fs.readFileSync(jsonPath, 'utf8');
    const parsed = JSON.parse(raw);
    sendMessage({
      type: 'load_notes_result',
      requestId,
      notes: Array.isArray(parsed.notes) ? parsed.notes : null,
    });
  } catch {
    sendMessage({ type: 'load_notes_result', requestId, notes: null });
  }
}

function handleReadFile(msg) {
  const { requestId, filePath } = msg;
  if (!filePath || typeof filePath !== 'string') {
    sendMessage({ type: 'read_file_result', requestId, ok: false, error: '无效文件路径' });
    return;
  }
  try {
    const resolved = path.resolve(filePath);
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) {
      sendMessage({ type: 'read_file_result', requestId, ok: false, error: '目标不是普通文件' });
      return;
    }
    const MAX_BYTES = 200 * 1024;
    const fd = fs.openSync(resolved, 'r');
    const buf = Buffer.alloc(Math.min(stat.size, MAX_BYTES));
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    fs.closeSync(fd);
    sendMessage({
      type: 'read_file_result',
      requestId,
      ok: true,
      filePath: resolved,
      fileName: path.basename(resolved),
      content: buf.subarray(0, bytesRead).toString('utf8'),
      truncated: stat.size > MAX_BYTES,
    });
  } catch (err) {
    sendMessage({
      type: 'read_file_result',
      requestId,
      ok: false,
      error: err?.message || '读取文件失败',
    });
  }
}

async function handleMessage(msg) {
  if (!msg || !msg.action) return;

  if (msg.action === 'ping') {
    const agyPath = findAgyBinary();
    sendMessage({
      type: 'pong',
      requestId: msg.requestId,
      ok: true,
      hasAgy: Boolean(agyPath),
      agyPath: agyPath || '',
    });
    return;
  }

  if (msg.action === 'ask') {
    await handleAsk(msg);
    return;
  }

  if (msg.action === 'pick_folder') {
    await handlePickFolder(msg);
    return;
  }

  if (msg.action === 'sync_notes') {
    handleSyncNotes(msg);
    return;
  }

  if (msg.action === 'load_notes_from_folder') {
    handleLoadNotesFromFolder(msg);
    return;
  }

  if (msg.action === 'read_file') {
    handleReadFile(msg);
  }
}
