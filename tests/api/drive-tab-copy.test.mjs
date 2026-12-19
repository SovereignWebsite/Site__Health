// The Google Drive store's tab copy (createHealthStore({ tabCopy }), tab-copy.mjs; design addendum A5): what Drive
// gave is kept sealed in this tab's storage, given at once by a cached read with no Google request, refreshed by the
// normal read, and erased at sign-out, an account change and a changed record. Fictional data only; no network.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { questions, fakeGoogle, installDeviceStorage } from './helpers.mjs';
import { fakeIdb, fakeSession } from './local-stand-ins.mjs';
import { createHealthStore } from '../../site/api/v0/v0.10/drive-store.mjs';
import { memoryBackend } from '../../site/api/v0/v0.10/backend.mjs';
import { memoryDeviceStore } from '../../site/api/v0/v0.10/device-key.mjs';
import { syntheticUsers } from '../../site/api/v0/v0.10/synthetic.mjs';
import { config } from '../../site/api/v0/v0.10/config.js';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

const SUB_A = 'synthetic-sub-0001', SUB_B = 'synthetic-sub-0002';
const sheetQs = [{ id: 'note', type: 'text', label: 'A note', confidential: true }];
const resp = syntheticUsers(questions)[0].response;
const check = (n) => ({ ...resp, id: `fictional-${n}`, label: `Fictional check kestrel ${n}` });
const note = (n) => ({ id: `paper-${n}`, savedAt: `2026-12-14T10:0${n}:00.000Z`, label: 'Fictional row (synthetic)', answers: { note: `Fictional note heron ${n}` } });
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

// One tab (its session storage and IndexedDB stand-ins) over one fake Google. make(): a new page in that tab.
// whoNext: which account answers the next token request.
function tabOver(t, { tabCopy = true } = {}) {
  installDeviceStorage(t);
  const tab = { idb: fakeIdb(), session: fakeSession() };
  const who = { next: SUB_A };
  const fake = fakeGoogle({ account: () => who.next });
  const make = (more = {}) => createHealthStore({ clientId: config.clientId, questions, env: fake.env, deviceKeys: memoryDeviceStore(),
    deviceName: 'Test device', ...(tabCopy ? { tabCopy: { idb: tab.idb.idb, session: tab.session } } : {}), ...more });
  // Everything this tab keeps at rest, as text: session storage items (names and values) and every IndexedDB entry.
  const atRest = () => JSON.stringify([[...tab.session.items], [...tab.idb.dbs].map(([n, stores]) => [n, [...stores].map(([s, m]) => [s, [...m]])])]);
  const copyItems = () => [...tab.session.items.keys()].filter(k => k.startsWith('health-check-copy.local.doc.'));
  return { fake, make, who, tab, atRest, copyItems };
}
async function signedIn(page) { await page.signIn(); await page.grantDrive(); return page; }

test('tab copy: the first page fills it; the next page in the tab draws from it with no Google request, then refreshes', async (t) => {
  const { fake, make, copyItems } = tabOver(t);
  const first = await signedIn(make());
  for (const n of [0, 1]) await first.save(check(n));
  const paper = first.sheet('paper', sheetQs);
  await paper.append([note(1), note(2)]);
  const rowsA = await first.history();
  const painsA = await first.pains();
  const paperA = await paper.list();
  assert.deepEqual(copyItems().sort(), ['history', 'owner', 'pains', 'sheet.paper'].map(n => `health-check-copy.local.doc.${n}`));

  // The next page in the same tab.
  const page = await signedIn(make());
  const at = fake.log.fetches.length;
  const cached = await page.history({ cached: true });
  const cachedPains = await page.pains({ cached: true });
  const cachedPaper = await page.sheet('paper', sheetQs).list({ cached: true });
  assert.equal(fake.log.fetches.length, at, 'no Google request for the cached reads');
  assert.equal(fake.log.tokenRequests.length, 2, 'and no token asked for');
  assert.deepEqual(cached, rowsA);
  assert.equal(cached.fromCopy, true);
  assert.ok(Number.isFinite(Date.parse(cached.copiedAt)));
  assert.ok(!Object.keys(cached).includes('fromCopy'), 'the mark is not enumerable');
  assert.deepEqual(cachedPains, painsA);
  assert.equal(cachedPains.fromCopy, true);
  assert.deepEqual(cachedPaper, paperA);
  assert.deepEqual([cachedPaper.fromCopy, cachedPaper.skipped, cachedPaper.unreadable], [true, [], []]);
  assert.deepEqual(cachedPaper.map(r => r.answers.note), ['Fictional note heron 1', 'Fictional note heron 2']);

  // Another device writes; the copy still shows what Drive gave before, until the normal read refreshes it.
  const other = await signedIn(createHealthStore({ clientId: config.clientId, questions, env: fake.env, deviceKeys: memoryDeviceStore(), deviceName: 'Other device' }));
  await other.save(check(2));
  await other.sheet('paper', sheetQs).append([note(3)]);
  assert.equal((await page.history({ cached: true })).length, 2);
  const fresh = await page.history();
  assert.equal(fresh.fromCopy, undefined);
  assert.deepEqual(fresh.map(r => r.id), ['fictional-0', 'fictional-1', 'fictional-2']);
  const again = await page.history({ cached: true });
  assert.deepEqual(again, fresh);
  assert.ok(Date.parse(again.copiedAt) >= Date.parse(cached.copiedAt));
  const paperNow = page.sheet('paper', sheetQs);
  assert.equal((await paperNow.list()).length, 3);
  assert.equal((await paperNow.list({ cached: true })).length, 3);
});

test('tab copy: a write goes to Drive first; what it changes is removed from the copy, and the next read fills it', async (t) => {
  const { make } = tabOver(t);
  const page = await signedIn(make());
  await page.save(check(0));
  await page.history();
  assert.equal((await page.history({ cached: true })).length, 1);
  await page.save(check(1));
  assert.equal(await page.history({ cached: true }), null, 'removed before the save was sent');
  assert.equal((await page.history()).length, 2);
  assert.equal((await page.history({ cached: true })).length, 2);
  const paper = page.sheet('paper', sheetQs);
  await paper.append([note(1)]);
  await paper.list();
  await paper.append([note(2)]);
  assert.equal(await paper.list({ cached: true }), null);
  assert.equal((await paper.list()).length, 2);
  assert.equal((await paper.list({ cached: true })).length, 2);
  // A refused write (a conflict) sends nothing and leaves the copy as it was.
  await page.history();
  await assert.rejects(page.save({ ...check(0), label: 'Fictional check other' }), { code: 'conflict' });
  assert.equal((await page.history({ cached: true })).length, 2);
});

test('tab copy: erased at sign-out (End session); a new sign-in finds nothing', async (t) => {
  const { make, copyItems, tab } = tabOver(t);
  const page = await signedIn(make());
  await page.save(check(0));
  await page.history();
  assert.ok(copyItems().length > 0);
  await page.signOut();
  assert.deepEqual([...tab.session.items.keys()].filter(k => k.startsWith('health-check-copy.')), [], 'no item of the copy is left');
  assert.equal(tab.idb.dbs.has('health-check-copy-local-tabs'), false, 'nor its key pair');
  const next = await signedIn(make());
  assert.equal(await next.history({ cached: true }), null);
});

test('tab copy: another account in the same tab sees nothing of the first', async (t) => {
  const { make, who, atRest, copyItems } = tabOver(t);
  const a = await signedIn(make());
  await a.save(check(0));
  await a.history();
  await a.sheet('paper', sheetQs).append([note(1)]);
  await a.sheet('paper', sheetQs).list();
  assert.ok(copyItems().length > 0);
  // No sign-out: the next page in the tab is signed in by another account.
  who.next = SUB_B;
  const b = await signedIn(make());
  assert.deepEqual(copyItems(), [], 'the first account\'s copy is erased at the sign-in');
  assert.equal(await b.history({ cached: true }), null);
  assert.equal(await b.pains({ cached: true }), null);
  assert.equal(await b.sheet('paper', sheetQs).list({ cached: true }), null);
  assert.ok(!atRest().includes('kestrel') && !atRest().includes('heron'));
  // The second account's own copy (the stand-in Drive is one for both accounts), and then the first again: neither
  // sees the other's copy.
  await b.history();
  assert.ok(await b.history({ cached: true }));
  who.next = SUB_A;
  const a2 = await signedIn(make());
  assert.equal(await a2.history({ cached: true }), null);
  // A handle opened by one account gives no copy once another signs in on the same page.
  await a2.history();
  const handle = a2.sheet('paper', sheetQs);
  await handle.list();
  assert.ok(await handle.list({ cached: true }));
  who.next = SUB_B;
  await a2.signIn();
  assert.equal(await handle.list({ cached: true }), null);
});

test('tab copy: erased when a read fails with invalid_record', async (t) => {
  const { fake, make, copyItems } = tabOver(t);
  const page = await signedIn(make());
  await page.save(check(0));
  await page.history();
  await page.sheet('paper', sheetQs).append([note(1)]);
  await page.sheet('paper', sheetQs).list();
  assert.ok(copyItems().length >= 3);
  // A sealed answer put in clear in the answers sheet.
  const [id] = [...fake.sheets].find(([, rows]) => rows.length > 1 && rows[0].includes('mood'));
  const rows = fake.sheets.get(id);
  const mood = rows[0].indexOf('mood');
  rows[1][mood] = String(resp.answers.mood);
  await assert.rejects(page.history(), { code: 'invalid_record' });
  assert.deepEqual(copyItems(), []);
  assert.equal(await page.history({ cached: true }), null);
  assert.equal(await page.sheet('paper', sheetQs).list({ cached: true }), null);
});

test('tab copy: erased when Drive answers sheet_changed', async (t) => {
  const { fake, make, copyItems } = tabOver(t);
  const page = await signedIn(make());
  await page.save(check(0));
  await page.history();
  const paper = page.sheet('paper', sheetQs);
  await paper.save(note(1));
  await paper.list();
  assert.ok(copyItems().length >= 3);
  // Another tab sets the paper sheet up again: its pointer names another spreadsheet.
  const [, pointer] = [...fake.files].find(([, f]) => f.name === 'health-check.sheet.paper.json');
  const sid = JSON.parse(pointer.content).spreadsheetId;
  fake.sheets.set('synthetic-sheet-other', [fake.sheets.get(sid)[0]]);
  fake.titles.set('synthetic-sheet-other', fake.titles.get(sid));
  pointer.content = JSON.stringify({ ...JSON.parse(pointer.content), spreadsheetId: 'synthetic-sheet-other' });
  await assert.rejects(paper.append([note(2)]), { code: 'sheet_changed' });
  assert.deepEqual(copyItems(), []);
  assert.equal(await page.history({ cached: true }), null);
});

test('tab copy: at rest the tab holds no answer, label, note or account sub in clear', async (t) => {
  const { make, atRest, copyItems } = tabOver(t);
  const page = await signedIn(make());
  for (const n of [0, 1]) await page.save(check(n));
  await page.history();
  await page.pains();
  const paper = page.sheet('paper', sheetQs);
  await paper.append([note(1), note(2)]);
  await paper.list();
  assert.equal(copyItems().length, 4);
  await tick();
  const text = atRest();
  for (const clear of ['kestrel', 'heron', 'Fictional', SUB_A, 'synthetic-sub', '"meal_pattern"', 'sleep_hours', 'fictional-0', 'paper-1']) {
    assert.ok(!text.includes(clear), `"${clear}" is not kept in clear`);
  }
  assert.ok(text.includes('lk1:'), 'the values are sealed');
});

// The count-calls visit (tests/api/count-calls.mjs; drive-speed.test.mjs: 10 requests).
const kind = (f) => {
  const u = new URL(f.url); const p = decodeURIComponent(u.pathname);
  const q = u.searchParams.get('q'); const name = q ? /name = '([^']+)'/.exec(q)?.[1] : '';
  return `${f.method} ${u.hostname.split('.')[0]} ${p.replace(/[A-Za-z0-9_-]{12,}/g, '<id>')}${name ? ' name=' + name : ''}${u.searchParams.get('alt') ? ' alt=media' : ''}`;
};
async function countedVisit(t, options) {
  const { fake, make } = tabOver(t, options);
  const first = await signedIn(make());
  for (let i = 0; i < 3; i++) await first.save({ ...resp, id: `synthetic-${i}`, label: `Synthetic check ${i}` });
  const page = make();
  const at = fake.log.fetches.length;
  await page.signIn(); await page.grantDrive();
  await page.history();
  for (const name of ['paper', 'about']) await page.sheet(name, sheetQs).list();
  const calls = fake.log.fetches.slice(at);
  return { kinds: calls.map(kind), requests: calls.map(f => [f.method, f.url, f.body ?? null]) };
}

test('tab copy off (the default): the count-calls visit makes the same 10 requests, and with it on, no more', async (t) => {
  // Each visit in its own subtest, so each has its own browser storage stand-ins.
  const visit = async (name, options) => { let out; await t.test(name, async (st) => { out = await countedVisit(st, options); }); return out; };
  const off = await visit('default', {});
  assert.equal(off.kinds.length, 10);
  assert.deepEqual(off.kinds, [
    'GET www /oauth2/v3/userinfo',
    'GET www /drive/v3/files name=health-check-config.json',
    'GET www /drive/v3/files/file-2 alt=media',
    'GET www /drive/v3/files name=health-check-key.json',
    'GET sheets /v4/<id>/<id>/values/data',
    'GET www /drive/v3/files name=health-check-data-key.json',
    'GET www /drive/v3/files/file-3 alt=media',
    'GET sheets /v4/<id>/<id>/values/data',
    'GET www /drive/v3/files name=health-check.sheet.paper.json',
    'GET www /drive/v3/files name=health-check.sheet.about.json',
  ]);
  const explicitOff = await visit('off', { tabCopy: false });
  assert.deepEqual(explicitOff.requests, off.requests, 'byte for byte the same requests');
  const on = await visit('on', { tabCopy: true });
  assert.deepEqual(on.requests, off.requests, 'the copy adds no Google request');
});

test('tab copy: refused over a backend, and anything but true, false or stand-ins', async () => {
  const make = (more) => createHealthStore({ questions, backend: memoryBackend(), ...more });
  assert.throws(() => make({ tabCopy: true }), { code: 'configuration' });
  assert.throws(() => make({ tabCopy: { session: fakeSession() } }), { code: 'configuration' });
  assert.doesNotThrow(() => make({ tabCopy: false }));
  for (const bad of ['yes', 1, []]) {
    assert.throws(() => createHealthStore({ clientId: config.clientId, questions, env: fakeGoogle().env, tabCopy: bad }), { code: 'configuration' });
  }
});

test('tab copy off: the cached reads give null and keep nothing', async (t) => {
  const { make, tab } = tabOver(t, { tabCopy: false });
  const page = await signedIn(make());
  await page.save(check(0));
  await page.history();
  assert.equal(await page.history({ cached: true }), null);
  assert.equal(await page.pains({ cached: true }), null);
  assert.equal(await page.sheet('paper', sheetQs).list({ cached: true }), null);
  assert.equal(tab.session.items.size, 0);
  assert.equal(tab.idb.dbs.size, 0);
});
