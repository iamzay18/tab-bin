// Archive storage. Every function takes a storage area (chrome.storage.local in
// the extension, an in-memory fake in tests). Nothing here touches the network.
//
// Layout in storage.local:
//   e:<hash of url> -> { u: url, t: title, c: closedAt ms, r: 'a' | 'm', w?: window id }
//   settings        -> partial overrides of DEFAULTS
//   diag            -> last few close events, only while diagnostics is on
//
// One key per entry keeps each close to a single small write, and keying by URL
// hash means closing the same page twice updates the entry instead of adding one.

const PREFIX = 'e:';
const DAY = 86_400_000;
const DIAG_MAX = 50;

export const DEFAULTS = {
  days: 30, // delete entries older than this; 0 = keep forever
  max: 5000, // keep at most this many entries; 0 = no limit
  staleDays: 7, // idle time after which a background tab's close counts as auto
  windowClose: false, // also archive tabs closed because their window closed
  diag: false, // record close-event signals for tuning the auto/manual split
};

// cyrb53: 53-bit string hash, so collisions are negligible at archive sizes.
export function hash(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

export const archivable = (url) => /^(https?|file):/.test(url || '');

// 'a' (auto-closed) when a tab that was not being looked at had been idle for
// at least the stale threshold; otherwise 'm' (closed by the user).
export function classify({ ageMs, focusedActive, staleMs }) {
  return !focusedActive && staleMs > 0 && ageMs >= staleMs ? 'a' : 'm';
}

export async function getSettings(area) {
  const { settings } = await area.get('settings');
  return { ...DEFAULTS, ...settings };
}

export async function saveSettings(area, patch) {
  const settings = { ...(await getSettings(area)), ...patch };
  await area.set({ settings });
  return settings;
}

export async function addEntry(area, { u, t, c, r, w }) {
  const key = PREFIX + hash(u);
  const entry = { u, t: (t || '').slice(0, 200), c, r };
  // Window the tab was closed from, so restore can put it back there.
  // Window ids only last until the browser quits.
  if (w != null) entry.w = w;
  await area.set({ [key]: entry });
  return key;
}

// All entries, newest first, each with its storage key as `k`.
export async function listEntries(area) {
  const all = await area.get(null);
  const out = [];
  for (const k in all) if (k.startsWith(PREFIX)) out.push({ k, ...all[k] });
  return out.sort((a, b) => b.c - a.c);
}

// Keys to drop from a newest-first list, given the retention settings.
export function prunable(entries, { days, max }, now) {
  const cutoff = days > 0 ? now - days * DAY : -Infinity;
  return entries.filter((e, i) => (max > 0 && i >= max) || e.c < cutoff).map((e) => e.k);
}

export async function prune(area, settings, now = Date.now()) {
  const keys = prunable(await listEntries(area), settings, now);
  if (keys.length) await area.remove(keys);
  return keys.length;
}

export async function clearEntries(area) {
  const keys = (await listEntries(area)).map((e) => e.k);
  if (keys.length) await area.remove(keys);
  return keys.length;
}

export async function exportData(area) {
  const entries = (await listEntries(area)).map(({ u, t, c, r }) => ({ u, t, c, r }));
  return { app: 'tab-bin', v: 1, entries };
}

// Merge entries from an export file. Invalid rows are skipped; an existing
// entry for the same URL is kept if it is newer.
export async function importEntries(area, data) {
  const rows = Array.isArray(data?.entries) ? data.entries : [];
  const current = await area.get(null);
  const batch = {};
  for (const e of rows) {
    if (!e || typeof e.u !== 'string' || !archivable(e.u) || !Number.isFinite(e.c)) continue;
    const key = PREFIX + hash(e.u);
    const newest = batch[key] ?? current[key];
    if (newest && newest.c >= e.c) continue;
    batch[key] = { u: e.u, t: String(e.t ?? '').slice(0, 200), c: e.c, r: e.r === 'a' ? 'a' : 'm' };
  }
  const count = Object.keys(batch).length;
  if (count) await area.set(batch);
  return count;
}

export async function addDiag(area, event) {
  const { diag = [] } = await area.get('diag');
  diag.unshift(event);
  await area.set({ diag: diag.slice(0, DIAG_MAX) });
}
