# Privacy Policy — Margin Notes for Antigravity

**Last Updated:** December 9, 2026

**Margin Notes for Antigravity** is a local-first browser extension designed to add anchored margin-note annotations to Google Antigravity Web (`antigravity.google` / `antigravity.google.com`).

## 1. Data We Collect

**We do not collect, transmit, sell, or share any personal data, browsing history, analytics, or telemetry with the developer or any third-party servers.**

All extension data stays strictly on your own device.

## 2. How Data Is Processed Locally

- **Margin Notes & Settings (`storage` permission):** Your highlighted quotes, margin-note Q&A threads, and sidebar layout preferences (such as split-pane width ratio and bound folder path) are stored locally in your browser via `chrome.storage.local`.
- **Native Messaging Bridge (`nativeMessaging` permission):** When you submit a margin-note question or bind a local project folder, the extension communicates solely over local stdio with the open-source Native Messaging companion script (`native-host/host.mjs`) that you explicitly install on your own machine. That local script:
  - Reads visible page context (or your local Antigravity conversation transcript on your own machine) and passes your question to your locally installed Antigravity CLI (`agy`).
  - Reads/writes `.margin-notes.json` and `.margin-notes.md` files only inside the local folder you explicitly choose.
  - Reads local `file://` files only when you explicitly click a file link inside a margin-note answer to preview it.
- **On-Demand Injection (`activeTab` & `scripting` permissions):** Used only when you click the toolbar icon to toggle or inject the sidebar UI on an already-open Antigravity tab.

## 3. Third-Party Services

The extension itself makes **zero** external network requests. Any AI model requests are executed by your own locally installed and authenticated Antigravity CLI (`agy`) under your existing Google Antigravity account and Google's applicable terms and privacy policy.

## 4. Data Retention & Deletion

- You can delete any individual margin note directly inside the sidebar (with two-step confirmation).
- Uninstalling the extension removes all data stored in `chrome.storage.local`.
- Any `.margin-notes.json` / `.margin-notes.md` files synced to a local project folder remain under your full local control and can be deleted at any time.

## 5. Contact

If you have any questions about this privacy policy, please open an issue on the open-source repository:
https://github.com/Nova-xiao/antigravity-margin-notes/issues
