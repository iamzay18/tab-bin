# Tab Bin

A browser extension that keeps a local archive of closed tabs, sorted into
**Auto-closed** (cleaned up by the browser) and **Closed by you**. View, search,
restore or permanently delete them. Built for Dia; works in any Chromium browser.

## Install (unpacked)

1. Run `npm install`, then `npm run build`. This writes the extension to `dist/`.
2. Open the browser's extensions page (`dia://extensions` or `chrome://extensions`).
3. Turn on **Developer mode**.
4. Choose **Load unpacked** and select the `dist` folder.

Click the toolbar icon for recent closes, or **Open archive** for the full list.

## Privacy

- No network requests. The extension's content security policy sets `connect-src 'none'`.
- Data lives in `chrome.storage.local` on this device and is never synced.
- Stored per closed tab: URL, title, time closed, auto/manual flag. Nothing else.
- Private windows are never recorded.
- Permissions: `tabs`, `storage`, `favicon` (reads the browser's local icon cache).

## How auto-closed is decided

The browser does not tell extensions why a tab closed. A close is filed as
auto-closed when the tab was in the background and had not been looked at for
at least the threshold in Settings (7 days by default). Everything else is
filed as closed by you. Any entry can be moved to the other list.

To tune this, turn on **Settings > Diagnostics**, let the browser's tab cleanup
run, and read the log of idle times.

## Development

- `npm run build` type-checks and builds into `dist/`; `npm run dev` rebuilds on change (reload the extension to pick it up).
- `npm test` runs the unit tests for capture and storage.
- The UI is React with shadcn/ui components (Base UI, Tailwind, Geist font bundled locally). Add components with `npx shadcn@latest add <name>`. `.mcp.json` registers the shadcn MCP server.
- The service worker (`src/background.js`, `src/store.js`) is plain JavaScript with no dependencies, so the always-on part stays a few kilobytes.
