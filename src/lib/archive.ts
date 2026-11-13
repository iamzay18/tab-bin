// Shared data helpers for the archive page and the popup.
import { useEffect, useState } from 'react';
import { listEntries } from '@/store.js';

export type Entry = { k: string; u: string; t: string; c: number; r: 'a' | 'm' };
export type Settings = { days: number; max: number; staleDays: number; windowClose: boolean; diag: boolean };
export type DiagEvent = { c: number; age: number; act: boolean; win: boolean; r: 'a' | 'm' | '-' };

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

// Reopen entries as tabs and take them out of the archive.
export async function restore(entries: Entry[], active: boolean) {
  for (const e of entries) await chrome.tabs.create({ url: e.u, active });
  await local.remove(entries.map((e) => e.k));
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
    const onChanged = (_changes: unknown, area: string) => {
      if (area !== 'local') return;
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
