// Drives the service worker with a fake `chrome` to check the capture flow end to end.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memArea } from './helpers.js';

const DAY = 86_400_000;
const event = () => ({
  addListener(fn) {
    this.fire = fn;
  },
});

const now = Date.now();
const openTabs = [
  { id: 1, windowId: 1, active: true, url: 'https://active.test/', title: 'Active', lastAccessed: now },
  { id: 2, windowId: 1, active: false, url: 'https://stale.test/', title: 'Stale', lastAccessed: now - 8 * DAY },
  { id: 3, windowId: 1, active: false, url: 'https://recent.test/', title: 'Recent', lastAccessed: now - 3_600_000 },
  { id: 4, windowId: 1, active: false, url: 'chrome://settings/', title: 'Settings', lastAccessed: now },
  { id: 5, windowId: 2, active: true, url: 'https://other-window.test/', title: 'Other', lastAccessed: now },
  { id: 6, windowId: 1, active: false, url: 'https://private.test/', title: 'Private', lastAccessed: now, incognito: true },
];

const local = memArea();
const session = memArea();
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
const { listEntries } = await import('../src/store.js');
const close = (id, windowId = 1, isWindowClosing = false) => chrome.tabs.onRemoved.fire(id, { windowId, isWindowClosing });
const byUrl = async () => Object.fromEntries((await listEntries(local)).map((e) => [e.u, e]));

test('a long-idle background tab is archived as auto-closed', async () => {
  close(2);
  await settle();
  const entry = (await byUrl())['https://stale.test/'];
  assert.equal(entry.r, 'a');
  assert.equal(entry.t, 'Stale');
  assert.equal(entry.w, 1, 'remembers the window it was closed from');
});

test('a recently used background tab is archived as closed by the user', async () => {
  close(3);
  await settle();
  assert.equal((await byUrl())['https://recent.test/'].r, 'm');
});

test('browser pages and private tabs are never archived', async () => {
  close(4);
  close(6);
  await settle();
  const urls = Object.keys(await byUrl());
  assert.ok(!urls.some((u) => u.startsWith('chrome://')));
  assert.ok(!urls.includes('https://private.test/'));
});

test('tabs closed with their window are skipped unless the setting is on', async () => {
  close(5, 2, true);
  await settle();
  assert.equal((await byUrl())['https://other-window.test/'], undefined);

  await local.set({ settings: { windowClose: true } });
  chrome.tabs.onCreated.fire({ id: 7, windowId: 3 });
  chrome.tabs.onUpdated.fire(7, { url: 'https://win.test/' }, { id: 7, url: 'https://win.test/', title: 'Win' });
  close(7, 3, true);
  await settle();
  const closedWithWindow = (await byUrl())['https://win.test/'];
  assert.equal(closedWithWindow.r, 'm');
  assert.ok(!('w' in closedWithWindow), 'a closed window is not a restore target');
});

test('navigation updates what gets archived, and switching away keeps a tab fresh', async () => {
  chrome.tabs.onUpdated.fire(1, { url: 'https://moved.test/' }, { id: 1, url: 'https://moved.test/', title: 'Moved' });
  chrome.tabs.onCreated.fire({ id: 8, windowId: 1 });
  chrome.tabs.onActivated.fire({ tabId: 8, windowId: 1 });
  close(1);
  await settle();
  const entries = await byUrl();
  assert.equal(entries['https://moved.test/'].r, 'm');
  assert.equal(entries['https://active.test/'], undefined);
});

test('session state for closed tabs is cleaned up', () => {
  for (const id of [1, 2, 3, 4, 5, 7]) {
    assert.ok(!(`t:${id}` in session.data), `t:${id} left behind`);
    assert.ok(!(`a:${id}` in session.data), `a:${id} left behind`);
  }
});

test('diagnostics records signals without URLs when enabled', async () => {
  await local.set({ settings: { diag: true } });
  chrome.tabs.onUpdated.fire(8, { url: 'https://diag.test/' }, { id: 8, url: 'https://diag.test/', title: 'Diag' });
  close(8);
  await settle();
  const [last] = local.data.diag;
  assert.deepEqual(Object.keys(last).sort(), ['act', 'age', 'c', 'r', 'win']);
  assert.equal(last.r, 'm');
});

test('a tab that arrives with its URL and never loads is still archived', async () => {
  // Session restore (and some browsers' unloaded tabs) create the tab with its
  // URL and title already set, and no onUpdated follows until it is viewed.
  chrome.tabs.onCreated.fire({
    id: 9,
    windowId: 1,
    url: 'https://restored.test/',
    title: 'Restored',
    lastAccessed: now - 9 * DAY,
  });
  close(9);
  await settle();
  const entry = (await byUrl())['https://restored.test/'];
  assert.ok(entry, 'restored tab was not archived');
  assert.equal(entry.r, 'a');
  assert.equal(entry.t, 'Restored');
});

test('a tab created with only a pending URL is archived', async () => {
  chrome.tabs.onCreated.fire({ id: 10, windowId: 1, url: '', pendingUrl: 'https://pending.test/', title: '' });
  close(10);
  await settle();
  assert.ok((await byUrl())['https://pending.test/'], 'pending-URL tab was not archived');
});
