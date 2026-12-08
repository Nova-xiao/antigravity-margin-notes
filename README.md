# Antigravity Margin Notes

A Chrome / Edge (Manifest V3) extension that adds Word-style **anchored margin notes** to Google Antigravity Web (`antigravity.google`), powered by **Native Messaging + Antigravity CLI (`agy`)** with zero interference to the host UI.

## Features

- **Zero Host UI Interference**: Never opens, flickers, or resizes Antigravity's native Side Question panel.
- **Auto-Managed Local Bridge (Native Messaging)**: Edge / Chrome automatically launches the local Native Messaging host on demand and shuts it down when idle — no manual daemon management.
- **Full Main Conversation Context**: Automatically reads the local Antigravity conversation transcript (falling back to extracted visible page context) and passes it alongside your highlighted quote to `agy -p`, reusing your existing Antigravity subscription quota.
- **Conversation-Switch Safe**: In-flight Q&A runs in the Background Service Worker and persists per `conversationId` in `chrome.storage.local`, so switching conversations mid-response never loses answers.
- **Native Local Project Folder Sync**: Uses the Native Messaging host to open the OS folder picker and sync `.margin-notes.json` + `.margin-notes.md` directly to any local project directory (bypassing cross-origin iframe `showDirectoryPicker` limits).
- **Highlight & Bidirectional Navigation**: Select any passage → click **Ask about it** → inline `<mark>` highlight + docked right-side drawer with smart single-click outside auto-collapse.

## Installation (macOS)

1. **Install & sign in to Antigravity CLI (`agy`)** (if not already installed):
   ```bash
   curl -fsSL https://antigravity.google/cli/install.sh | bash
   agy   # sign in once, then exit
   ```
2. **Load the extension**:
   - Open `edge://extensions/` (or `chrome://extensions/`).
   - Enable **Developer mode** → **Load unpacked** → select this repository folder.
   - Note the Extension ID (or click the toolbar icon to copy the register command).
3. **Register the Native Messaging host (one-time)**:
   ```bash
   bash native-host/install.sh <YOUR_EXTENSION_ID>
   ```
4. Refresh `https://antigravity.google.com` and select any text in a response to start annotating.

## Project Structure

- `manifest.json` — Manifest V3 configuration (`nativeMessaging`, `all_frames: true`)
- `src/background.js` — Service Worker managing Native Messaging & persistent async Q&A
- `src/anchor.js` — TextQuoteSelector highlighting & SPA re-anchoring engine
- `src/drawer-ui.js` & `src/content.css` — Shadow DOM docked drawer & highlight styles
- `src/storage.js` — `chrome.storage.local` + Native Host folder sync
- `src/content.js` — Main content-script orchestrator
- `src/popup.html` & `src/popup.js` — Toolbar popup with host status & on-demand injection
- `native-host/host.mjs` — Node.js Native Messaging host (`agy -p`, transcript reader, folder sync)
- `native-host/run-host.sh` & `native-host/install.sh` — Wrapper and one-time macOS registrar
