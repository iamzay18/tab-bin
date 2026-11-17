import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addEntry,
  archivable,
  classify,
  exportData,
  forgetSeen,
  getSettings,
  importEntries,
  lastSeen,
  listEntries,
  markSeen,
  prunable,
  prune,
  pruneSeen,
} from '../src/store.js';
import { memArea } from './helpers.js';

const DAY = 86_400_000;

test('archivable accepts web and file pages only', () => {
  assert.ok(archivable('https://example.com/a'));
  assert.ok(archivable('file:///tmp/a.html'));
  assert.ok(!archivable('chrome://newtab/'));
  assert.ok(!archivable('chrome-extension://abc/page.html'));
  assert.ok(!archivable('about:blank'));
  assert.ok(!archivable(undefined));
});

test('classify: only idle background tabs count as auto-closed', () => {
  const staleMs = 7 * DAY;
  assert.equal(classify({ ageMs: 8 * DAY, focusedActive: false, staleMs }), 'a');
  assert.equal(classify({ ageMs: 6 * DAY, focusedActive: false, staleMs }), 'm');
  assert.equal(classify({ ageMs: 8 * DAY, focusedActive: true, staleMs }), 'm');
  assert.equal(classify({ ageMs: 8 * DAY, focusedActive: false, staleMs: 0 }), 'm');
});

test('closing the same URL twice keeps one entry with the latest details', async () => {
  const area = memArea();
  await addEntry(area, { u: 'https://a.test/', t: 'Old', c: 1, r: 'm' });
  await addEntry(area, { u: 'https://a.test/', t: 'New', c: 2, r: 'a' });
  const entries = await listEntries(area);
  assert.equal(entries.length, 1);
  assert.deepEqual({ ...entries[0], k: undefined }, { k: undefined, u: 'https://a.test/', t: 'New', c: 2, r: 'a' });
});

test('listEntries returns newest first and ignores other keys', async () => {
  const area = memArea();
  await area.set({ settings: { days: 1 }, diag: [] });
  await addEntry(area, { u: 'https://a.test/', t: 'A', c: 10, r: 'm' });
  await addEntry(area, { u: 'https://b.test/', t: 'B', c: 30, r: 'm' });
  await addEntry(area, { u: 'https://c.test/', t: 'C', c: 20, r: 'm' });
  assert.deepEqual((await listEntries(area)).map((e) => e.t), ['B', 'C', 'A']);
});

test('titles are capped at 200 characters', async () => {
  const area = memArea();
  await addEntry(area, { u: 'https://a.test/', t: 'x'.repeat(500), c: 1, r: 'm' });
  assert.equal((await listEntries(area))[0].t.length, 200);
});

test('prunable drops entries past the age and count limits', () => {
  const now = 100 * DAY;
  const entries = [
    { k: 'new', c: now - DAY },
    { k: 'mid', c: now - 10 * DAY },
    { k: 'old', c: now - 40 * DAY },
  ];
  assert.deepEqual(prunable(entries, { days: 30, max: 5000 }, now), ['old']);
  assert.deepEqual(prunable(entries, { days: 0, max: 1 }, now), ['mid', 'old']);
  assert.deepEqual(prunable(entries, { days: 0, max: 0 }, now), []);
});

test('prune removes expired entries from storage', async () => {
  const area = memArea();
  const now = 100 * DAY;
  await addEntry(area, { u: 'https://keep.test/', t: '', c: now - DAY, r: 'm' });
  await addEntry(area, { u: 'https://drop.test/', t: '', c: now - 31 * DAY, r: 'm' });
  assert.equal(await prune(area, await getSettings(area), now), 1);
  assert.deepEqual((await listEntries(area)).map((e) => e.u), ['https://keep.test/']);
});

test('export then import round-trips, skipping bad rows and older duplicates', async () => {
  const source = memArea();
  await addEntry(source, { u: 'https://a.test/', t: 'A', c: 5, r: 'a' });
  await addEntry(source, { u: 'https://b.test/', t: 'B', c: 6, r: 'm' });
  const file = await exportData(source);
  file.entries.push({ u: 'javascript:alert(1)', t: 'bad', c: 7, r: 'm' }, { u: 'https://c.test/' }, null);

  const target = memArea();
  await addEntry(target, { u: 'https://a.test/', t: 'Newer A', c: 9, r: 'm' });
  assert.equal(await importEntries(target, file), 1);
  assert.deepEqual(
    (await listEntries(target)).map((e) => [e.t, e.r]),
    [['Newer A', 'm'], ['B', 'm']],
  );
  assert.equal(await importEntries(target, { nope: true }), 0);
});

test('last-viewed times are saved by URL hash and pruned to open tabs', async () => {
  const area = memArea();
  await markSeen(area, ['https://a.test/', 'https://b.test/', 'chrome://newtab/'], 1000);
  assert.deepEqual(await lastSeen(area, ['https://a.test/', 'https://c.test/']), { 'https://a.test/': 1000 });
  assert.ok(!JSON.stringify(area.data).includes('a.test'), 'URLs are not stored in plain text');
  assert.equal(Object.keys(area.data).length, 2, 'browser pages are not tracked');

  await forgetSeen(area, 'https://a.test/');
  assert.deepEqual(await lastSeen(area, ['https://a.test/']), {});

  await markSeen(area, ['https://a.test/'], 2000);
  await addEntry(area, { u: 'https://b.test/', t: 'B', c: 1, r: 'm' });
  assert.equal(await pruneSeen(area, ['https://a.test/']), 1);
  assert.deepEqual(await lastSeen(area, ['https://a.test/', 'https://b.test/']), { 'https://a.test/': 2000 });
  assert.equal((await listEntries(area)).length, 1, 'archive entries are untouched');
});
