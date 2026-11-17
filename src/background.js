// Service worker. Wakes for tab events, writes a few bytes, and goes back to
// sleep. tabs.onRemoved only reports a tab id, so the URL/title and last-active
// time of each open tab are tracked in storage.session (in memory, wiped when
// the browser quits):
//   t:<tabId>    -> { u: url, t: title }
//   a:<tabId>    -> last time the tab was looked at (ms)
//   w:<windowId> -> id of that window's active tab
//   n            -> archive writes since the last prune
// Last-viewed times are also kept in storage.local by URL (see markSeen in
// store.js), so a tab's idle time is still known after the browser restarts.

import {
  addDiag,
  addEntry,
  archivable,
  classify,
  forgetSeen,
  getSettings,
  lastSeen,
  markSeen,
  prune,
  pruneSeen,
  saveSeen,
} from './store.js';

const local = chrome.storage.local;
const session = chrome.storage.session;
const DAY = 86_400_000;
const PRUNE_EVERY = 50;

// Events are handled one at a time so read-then-write sequences cannot interleave.
let chain = Promise.resolve();
function run(fn) {
  chain = chain
    .then(seed)
    .then(fn)
    .catch((err) => console.error('[tab-bin]', err));
}

// URL and title as the tab knows them. A tab that has not committed a
// navigation yet (just opened, or restored but not loaded) only has pendingUrl.
function info(tab) {
  const u = tab.url || tab.pendingUrl;
  return u ? { u, t: tab.title || '' } : undefined;
}

// When a tab was last looked at. After a restart the browser reports restored
// tabs as just accessed, so the time saved before the restart wins if older.
function lastViewed(tab, t, seen, now) {
  return Math.min(tab.lastAccessed ?? now, (t && seen[t.u]) ?? Infinity);
}

// Record already-open tabs once per browser session (install, update, startup).
let seeding;
function seed() {
  seeding ??= (async () => {
    if ((await session.get('seeded')).seeded) return;
    const now = Date.now();
    const data = { seeded: true };
    const tabs = (await chrome.tabs.query({})).filter((tab) => !tab.incognito);
    const seen = await lastSeen(local, tabs.map((tab) => info(tab)?.u).filter(Boolean));
    const unsaved = {};
    for (const tab of tabs) {
      const t = info(tab);
      const at = lastViewed(tab, t, seen, now);
      data[`a:${tab.id}`] = at;
      if (tab.active) data[`w:${tab.windowId}`] = tab.id;
      if (t) data[`t:${tab.id}`] = t;
      if (t && seen[t.u] == null) unsaved[t.u] = Math.min(at, unsaved[t.u] ?? Infinity);
    }
    await session.set(data);
    // Right after install or update nothing is saved yet; start from the
    // browser's figure so the next restart doesn't lose it.
    await saveSeen(local, unsaved);
  })().catch((err) => {
    seeding = undefined; // try again on the next event instead of failing every one
    throw err;
  });
  return seeding;
}

async function isFocusedWindow(windowId) {
  try {
    return (await chrome.windows.getLastFocused()).id === windowId;
  } catch {
    return false;
  }
}

// Restored and unloaded tabs arrive with their URL already set and may never
// send an onUpdated before they are closed, so record the URL here too.
chrome.tabs.onCreated.addListener((tab) => {
  if (tab.incognito) return;
  run(async () => {
    const t = info(tab);
    const seen = t ? await lastSeen(local, [t.u]) : {};
    const data = { [`a:${tab.id}`]: lastViewed(tab, t, seen, Date.now()) };
    if (t) data[`t:${tab.id}`] = t;
    await session.set(data);
  });
});

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (tab.incognito || !(change.url || change.title)) return;
  const t = info(tab);
  if (!t) return;
  run(async () => {
    await session.set({ [`t:${tabId}`]: t });
    // Navigating in the tab you are looking at counts as looking at the new page.
    if (change.url && tab.active) await markSeen(local, [t.u], Date.now());
  });
});

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  run(async () => {
    const now = Date.now();
    const wKey = `w:${windowId}`;
    const prev = (await session.get(wKey))[wKey];
    const data = { [wKey]: tabId, [`a:${tabId}`]: now };
    const viewed = [tabId];
    // The tab being left was in view until this moment.
    if (prev != null && prev !== tabId) {
      data[`a:${prev}`] = now;
      viewed.push(prev);
    }
    await session.set(data);
    const tabs = await session.get(viewed.map((id) => `t:${id}`));
    await markSeen(local, Object.values(tabs).map((t) => t.u), now);
  });
});

chrome.tabs.onReplaced.addListener((addedId, removedId) => {
  run(async () => {
    const keys = [`t:${removedId}`, `a:${removedId}`];
    const old = await session.get(keys);
    await session.remove(keys);
    const data = {};
    if (old[keys[0]]) data[`t:${addedId}`] = old[keys[0]];
    if (old[keys[1]]) data[`a:${addedId}`] = old[keys[1]];
    if (Object.keys(data).length) await session.set(data);
  });
});

chrome.tabs.onRemoved.addListener((tabId, { windowId, isWindowClosing }) => {
  run(async () => {
    const now = Date.now();
    const tKey = `t:${tabId}`;
    const aKey = `a:${tabId}`;
    const wKey = `w:${windowId}`;
    const state = await session.get([tKey, aKey, wKey, 'n']);
    const wasActive = state[wKey] === tabId;
    await session.remove(wasActive || isWindowClosing ? [tKey, aKey, wKey] : [tKey, aKey]);

    const tab = state[tKey];
    const settings = await getSettings(local);
    const ageMs = Math.max(0, now - (state[aKey] ?? now));
    const staleMs = settings.staleDays * DAY;
    const focusedActive = wasActive && ageMs >= staleMs && (await isFocusedWindow(windowId));
    const reason = classify({ ageMs, focusedActive, staleMs });
    const keep = !!tab && archivable(tab.u) && (!isWindowClosing || settings.windowClose);

    if (settings.diag) {
      await addDiag(local, {
        c: now,
        age: Math.round(ageMs / 60_000), // minutes idle
        act: wasActive,
        win: isWindowClosing,
        r: keep ? reason : tab ? '-' : '?', // '?': URL was never seen
      });
    }
    // Keep the time for tabs closed with their window, which may be reopened.
    if (tab && !isWindowClosing) await forgetSeen(local, tab.u);
    if (!keep) return;

    await addEntry(local, { u: tab.u, t: tab.t, c: now, r: reason, w: isWindowClosing ? undefined : windowId });
    const n = (state.n ?? 0) + 1;
    await session.set({ n });
    if (n % PRUNE_EVERY === 0) {
      await prune(local, settings, now);
      // Not done at startup, when restored tabs may not have been reopened yet.
      await pruneSeen(local, (await chrome.tabs.query({})).map((t) => info(t)?.u).filter(Boolean));
    }
  });
});

const tidy = () => run(async () => prune(local, await getSettings(local)));
chrome.runtime.onStartup.addListener(tidy);
chrome.runtime.onInstalled.addListener(tidy);
