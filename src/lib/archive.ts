// Shared data helpers for the archive page and the popup.
import { useEffect, useState } from 'react';
import { listEntries } from '@/store.js';

export type Entry = { k: string; u: string; t: string; c: number; r: 'a' | 'm'; w?: number };
export type Settings = { days: number; max: number; staleDays: number; windowClose: boolean; diag: boolean };
export type DiagEvent = { c: number; age: number; act: boolean; win: boolean; r: 'a' | 'm' | '-' | '?' };

export const local = chrome.storage.local;

export function host(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || url;
  } catch {
    return url;
  }
}

// Served from the browser's own local icon cache (the "favicon" permission).
export const faviconUrl = (url: string) =>
  `${chrome.runtime.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(url)}&size=32`;

// Reopen entries as tabs and take them out of the archive. Each tab goes back
// to the window it was closed from if that window is still open; otherwise it
// opens in the current window.
export async function restore(entries: Entry[], active: boolean) {
  const open = new Set((await chrome.windows.getAll()).map((w) => w.id));
  for (const e of entries) {
    const windowId = e.w != null && open.has(e.w) ? e.w : undefined;
    await chrome.tabs.create({ url: e.u, active, windowId });
    if (active && windowId != null) await chrome.windows.update(windowId, { focused: true });
  }
  await local.remove(entries.map((e) => e.k));
}

const TAB_KEYS = new Set(
  'active audible autoDiscardable discarded favIconUrl frozen groupId height highlighted id incognito index lastAccessed mutedInfo openerTabId pendingUrl pinned selected sessionId splitViewId status title url width windowId'.split(' '),
);
const WINDOW_KEYS = new Set('alwaysOnTop focused height id incognito left sessionId state tabs top type width'.split(' '));

const extras = (obj: object, known: Set<string>) => {
  const rest = Object.fromEntries(Object.entries(obj).filter(([key]) => !known.has(key)));
  return Object.keys(rest).length ? `  extra ${JSON.stringify(rest)}` : '';
};

// What the browser tells extensions about each open window and tab. Used to
// find out whether anything identifies a profile or space.
export async function openTabsReport() {
  const lines: string[] = [];
  for (const win of await chrome.windows.getAll({ populate: true })) {
    lines.push(`window ${win.id}  ${win.type}${win.focused ? '  focused' : ''}${extras(win, WINDOW_KEYS)}`);
    for (const tab of win.tabs ?? []) {
      lines.push(
        `  tab ${tab.id}  index ${tab.index}  group ${tab.groupId}${tab.pinned ? '  pinned' : ''}${tab.active ? '  active' : ''}  ${host(tab.url ?? '')}${extras(tab, TAB_KEYS)}`,
      );
    }
  }
  return lines.join('\n');
}

export const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

// Live view of the archive: reloads whenever local storage changes.
// `version` bumps on every change so dependants (usage, settings) can refresh.
export function useArchive() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      setEntries((await listEntries(local)) as Entry[]);
      setVersion((v) => v + 1);
    };
    const onChanged = (changes: Record<string, unknown>, area: string) => {
      // Last-viewed times (s:) change on every tab switch and aren't shown here.
      if (area !== 'local' || Object.keys(changes).every((k) => k.startsWith('s:'))) return;
      clearTimeout(timer);
      timer = setTimeout(load, 50);
    };
    load();
    chrome.storage.onChanged.addListener(onChanged);
    return () => {
      clearTimeout(timer);
      chrome.storage.onChanged.removeListener(onChanged);
    };
  }, []);

  return { entries, version };
}

// shadcn themes switch on a `dark` class; follow the system setting.
export function followSystemTheme() {
  const query = matchMedia('(prefers-color-scheme: dark)');
  const apply = () => document.documentElement.classList.toggle('dark', query.matches);
  apply();
  query.addEventListener('change', apply);
}
