// A browser restart: session state is gone, restored tabs report themselves as
// just accessed, and only what Tab Bin kept in local storage remembers how long
// they had really been idle.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memArea } from './helpers.js';
import { hash, listEntries, markSeen } from '../src/store.js';

const DAY = 86_400_000;
const event = () => ({
  addListener(fn) {
    this.fire = fn;
  },
});

const now = Date.now();
const local = memArea();
const session = memArea();

// Saved before the restart.
await markSeen(local, ['https://stale.test/', 'https://later.test/', 'https://shut.test/'], now - 9 * DAY);
await markSeen(local, ['https://fresh.test/'], now - 3_600_000);

const openTabs = [
  { id: 1, windowId: 1, active: true, url: 'https://home.test/', title: 'Home', lastAccessed: now },
  { id: 2, windowId: 1, active: false, url: 'https://stale.test/', title: 'Stale', lastAccessed: now },
  { id: 3, windowId: 1, active: false, url: 'https://fresh.test/', title: 'Fresh', lastAccessed: now },
  { id: 4, windowId: 1, active: false, url: 'https://unknown.test/', title: 'Unknown', lastAccessed: now },
];

globalThis.chrome = {
  storage: { local, session },
  tabs: {
    onCreated: event(),
    onUpdated: event(),
    onActivated: event(),
    onReplaced: event(),
    onRemoved: event(),
    query: async () => openTabs,
  },
  windows: { getLastFocused: async () => ({ id: 1 }) },
  runtime: { onStartup: event(), onInstalled: event() },
};

await import('../src/background.js');
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const close = (id, windowId = 1, isWindowClosing = false) => chrome.tabs.onRemoved.fire(id, { windowId, isWindowClosing });
const byUrl = async () => Object.fromEntries((await listEntries(local)).map((e) => [e.u, e]));
const seenKey = (url) => `s:${hash(url)}`;

test('startup saves a time for open tabs that had none', async () => {
  chrome.runtime.onStartup.fire();
  await settle();
  assert.equal(local.data[seenKey('https://home.test/')], now);
  assert.equal(local.data[seenKey('https://stale.test/')], now - 9 * DAY, 'an existing saved time is kept');
});

test('a tab idle since before the restart is filed as auto-closed', async () => {
  close(2);
  await settle();
  assert.equal((await byUrl())['https://stale.test/'].r, 'a');
});

test('a tab viewed shortly before the restart is filed as closed by you', async () => {
  close(3);
  await settle();
  assert.equal((await byUrl())['https://fresh.test/'].r, 'm');
});

test('a tab with no saved time falls back to what the browser reports', async () => {
  close(4);
  await settle();
  assert.equal((await byUrl())['https://unknown.test/'].r, 'm');
});

test('a tab restored after startup also uses the saved time', async () => {
  chrome.tabs.onCreated.fire({ id: 5, windowId: 1, url: 'https://later.test/', title: 'Later', lastAccessed: now });
  close(5);
  await settle();
  assert.equal((await byUrl())['https://later.test/'].r, 'a');
});

test('switching tabs saves when each was last viewed', async () => {
  chrome.tabs.onCreated.fire({ id: 6, windowId: 1, url: 'https://next.test/', title: 'Next' });
  chrome.tabs.onActivated.fire({ tabId: 6, windowId: 1 });
  await settle();
  assert.ok(local.data[seenKey('https://next.test/')] >= now, 'tab switched to');
  assert.ok(local.data[seenKey('https://home.test/')] >= now, 'tab switched away from');
});

test('closing a tab forgets its saved time, unless its window closed', async () => {
  for (const url of ['https://stale.test/', 'https://fresh.test/', 'https://later.test/']) {
    assert.ok(!(seenKey(url) in local.data), `${url} still has a saved time`);
  }
  chrome.tabs.onCreated.fire({ id: 7, windowId: 2, url: 'https://shut.test/', title: 'Shut' });
  close(7, 2, true);
  await settle();
  assert.ok(seenKey('https://shut.test/') in local.data);
});
