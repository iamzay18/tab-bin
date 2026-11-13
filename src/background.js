// Service worker. Wakes for tab events, writes a few bytes, and goes back to
// sleep. tabs.onRemoved only reports a tab id, so the URL/title and last-active
// time of each open tab are tracked in storage.session (in memory, wiped when
// the browser quits):
//   t:<tabId>    -> { u: url, t: title }
//   a:<tabId>    -> last time the tab was looked at (ms)
//   w:<windowId> -> id of that window's active tab
//   n            -> archive writes since the last prune

import { addDiag, addEntry, archivable, classify, getSettings, prune } from './store.js';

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

// Record already-open tabs once per browser session (install, update, startup).
let seeding;
function seed() {
  seeding ??= (async () => {
    if ((await session.get('seeded')).seeded) return;
    const now = Date.now();
    const data = { seeded: true };
    for (const tab of await chrome.tabs.query({})) {
      if (tab.incognito) continue;
      data[`a:${tab.id}`] = tab.lastAccessed ?? now;
      if (tab.active) data[`w:${tab.windowId}`] = tab.id;
      if (tab.url) data[`t:${tab.id}`] = { u: tab.url, t: tab.title || '' };
    }
    await session.set(data);
  })();
  return seeding;
}

async function isFocusedWindow(windowId) {
  try {
    return (await chrome.windows.getLastFocused()).id === windowId;
  } catch {
    return false;
  }
}

chrome.tabs.onCreated.addListener((tab) => {
  if (tab.incognito) return;
  run(() => session.set({ [`a:${tab.id}`]: tab.lastAccessed ?? Date.now() }));
});

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (tab.incognito || !(info.url || info.title) || !tab.url) return;
  run(() => session.set({ [`t:${tabId}`]: { u: tab.url, t: tab.title || '' } }));
});

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  run(async () => {
    const now = Date.now();
    const wKey = `w:${windowId}`;
    const prev = (await session.get(wKey))[wKey];
    const data = { [wKey]: tabId, [`a:${tabId}`]: now };
    // The tab being left was in view until this moment.
    if (prev != null && prev !== tabId) data[`a:${prev}`] = now;
    await session.set(data);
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
        r: keep ? reason : '-',
      });
    }
    if (!keep) return;

    await addEntry(local, { u: tab.u, t: tab.t, c: now, r: reason, w: isWindowClosing ? undefined : windowId });
    const n = (state.n ?? 0) + 1;
    await session.set({ n });
    if (n % PRUNE_EVERY === 0) await prune(local, settings, now);
  });
});

const tidy = () => run(async () => prune(local, await getSettings(local)));
chrome.runtime.onStartup.addListener(tidy);
chrome.runtime.onInstalled.addListener(tidy);
