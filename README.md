<p align="center">
  <img src="assets/icon.svg" width="96" height="96" alt="Tab Bin logo" />
</p>

<h1 align="center">Tab Bin</h1>

<p align="center">
  A private, local-only archive of the tabs you close, and the ones your browser closes for you.
</p>

![The Tab Bin archive page, showing closed tabs grouped by day](docs/archive.png)

Browsers like Dia tidy up tabs you haven't touched in a while. Tab Bin keeps a
record of every closed tab so you can find it again, restore it, or delete it
for good. It is built for [Dia](https://www.diabrowser.com) and works in any
Chromium browser that supports Manifest V3 extensions.

## Features

- **Two lists:** closed tabs are filed as **Auto-closed** (cleaned up by the browser) or **Closed by you**.
- **Search** by title or URL (`⌘K` or `/`).
- **Restore** a tab with one click. It reopens in the window it was closed from when that window is still open.
- **Delete** a single tab, a whole day, or a selection, with Undo.
- **Bulk actions:** select several tabs to restore or delete together.
- **Toolbar popup** with your eight most recently closed tabs.
- **Retention limits** so the archive stays small: 30 days or 5,000 tabs by default.
- **Export and import** the archive as a JSON file.
- **Light and dark** themes that follow your system setting.

## Privacy

Tab Bin is designed so your browsing data never leaves your device.

- **No network requests.** The extension's content security policy sets `connect-src 'none'`, so the browser itself blocks any connection.
- **Local storage only.** Data is kept in `chrome.storage.local` and is never synced.
- **Minimal data.** Per closed tab it stores the URL, title, time closed, the auto/manual flag and the ID of the window it was in. For tabs that are still open it stores only a hash of the URL and when you last looked at it, and deletes that when the tab closes. No page content, cookies or history.
- **Private windows are never recorded.**
- **Three permissions:** `tabs` (read the URL and title of open tabs), `storage`, and `favicon` (show site icons from the browser's own local cache).
- **No analytics, accounts or remote code.**

## Install

Tab Bin is not on the Chrome Web Store. To load it yourself:

1. Clone this repository.
2. Run `npm install`, then `npm run build`. The extension is written to `dist/`.
3. Open your browser's extensions page (`dia://extensions` or `chrome://extensions`).
4. Turn on **Developer mode**.
5. Choose **Load unpacked** and select the `dist` folder.

Click the Tab Bin icon in the toolbar to see recent closes, or choose
**Open archive** for the full list.

## How it works

A small service worker wakes when a tab opens, navigates, is switched to, or
closes. Because the browser only reports a tab's ID when it closes, the worker
keeps the URL, title and last-viewed time of each open tab in session memory
and writes one small record to local storage on close. It sleeps the rest of
the time.

The browser reports restored tabs as just viewed after a restart, so the
last-viewed time of each open tab is also saved to local storage, keyed by a
hash of its URL. That way a tab you haven't looked at in a week still counts as
idle for a week after you restart the browser.

### Auto-closed or closed by you

Browsers don't tell extensions why a tab closed, so Tab Bin infers it. A close
is filed as **Auto-closed** when the tab was in the background and had not been
looked at for at least the threshold in Settings (7 days by default). Everything
else is filed as **Closed by you**. If a tab lands in the wrong list, move it
with the row action.

Set the threshold to match your browser's tab cleanup setting. To tune it, turn
on **Settings > Diagnostics**, which logs how long each closed tab had been idle
(no URLs).

### Storage

Each entry is about 250 bytes, so 5,000 tabs take roughly 1.3 MB. Closing the
same page twice updates its entry instead of adding another. Old entries are
removed automatically according to the retention settings.

## Limitations

- **Restoring a tab reopens its URL.** Back/forward history, scroll position and form contents are not kept.
- **Profiles are not supported.** Dia does not tell extensions which profile a tab belongs to, so Tab Bin keeps one archive for all profiles and cannot restore a tab into a specific profile. It restores to the original window when that window is still open, and to the current window otherwise.
- **Tabs closed with their window are skipped by default,** because the browser can reopen a closed window itself. This can be changed in Settings.
- **The auto/manual split is a best guess,** as described above.

## Development

```sh
npm install
npm run build   # type-check and build to dist/
npm run dev     # rebuild on change (reload the extension to pick it up)
npm test        # unit tests for capture and storage
```

| Path | What it is |
| --- | --- |
| `src/background.js` | Service worker: tracks open tabs and archives them on close |
| `src/store.js` | Storage layer: entries, retention, import/export, classification |
| `src/archive/` | Archive and settings page (React) |
| `src/popup/` | Toolbar popup (React) |
| `src/components/ui/` | [shadcn/ui](https://ui.shadcn.com) components |
| `public/` | Manifest and icons, copied to `dist/` as-is |
| `test/` | Node test runner tests, using a fake `chrome` API |

The service worker and storage layer are plain JavaScript with no dependencies,
so the part that is always loaded stays at a few kilobytes. The pages use React,
Tailwind and shadcn/ui (Base UI), with the Geist font bundled locally.

To add a shadcn component, run `npx shadcn@latest add <name>`. `.mcp.json`
registers the shadcn MCP server for AI coding tools.
