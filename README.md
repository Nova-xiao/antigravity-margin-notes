# Antigravity Margin Notes

A Chrome / Edge (Manifest V3) extension that adds Word-style **anchored margin notes** to Google Antigravity Web (`antigravity.google`), powered by Antigravity's native **Side Question (`/btw`)**.

## Features

- **Highlight & Anchor (`Ask about it`)**: Select any passage in a long Antigravity response to highlight it inline (`<mark>`) and open an anchored margin-note thread in a collapsible right-side drawer.
- **Native Side Question Bridge**: Reuses your existing Antigravity subscription quota and full main-conversation context via the page's native Side Question panel, with a built-in 2-step visual **Element Calibrator** in case the host DOM changes.
- **Smart Auto-Collapse Drawer**: Shadow-DOM isolated UI that automatically adapts to Antigravity's light/dark theme; clicking once on the main Antigravity page outside the drawer smoothly collapses it (while ignoring text drag-selection and highlight clicks).
- **Bidirectional Navigation**: Click any inline highlight or any margin-note quote to jump and pulse-locate the corresponding anchor.
- **Flexible Persistence**: Defaults to `chrome.storage.local` per conversation, with optional **Local Project Folder Sync** via the File System Access API (auto-saving `.margin-notes.json` and readable `.margin-notes.md`).

## Installation (Developer Mode)

1. Open `chrome://extensions/` (or `edge://extensions/`).
2. Enable **Developer mode**.
3. Click **Load unpacked** and select this repository folder.
4. Open `https://antigravity.google` (or click the extension icon to inject on demand).
5. *(Recommended on first use)* Open the Side Question panel in Antigravity, open the Margin Notes drawer, click **校准 (Calibrate)**, and click the Side Question input box and response area once to lock in selectors.

## Project Structure

- `manifest.json` — Manifest V3 configuration
- `src/anchor.js` — TextQuoteSelector highlighting & SPA re-anchoring engine
- `src/side-question-bridge.js` — Native Side Question DOM bridge & 2-step calibrator
- `src/drawer-ui.js` & `src/content.css` — Shadow DOM collapsible drawer & highlight styles
- `src/storage.js` — `chrome.storage.local` + File System Access API folder sync
- `src/content.js` — Main content-script orchestrator
- `src/popup.html` & `src/popup.js` — Toolbar popup with on-demand injection
- `icons/` — Extension icons
