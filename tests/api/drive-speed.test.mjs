// A visit opens its store once (store.mjs #cache), actions wait their turn instead of failing 'busy' (drive-store.mjs
// queue), and every request to Google has a time limit (requestTimeoutMs). Fictional data only; no network.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { questions, fakeGoogle, installDeviceStorage } from './helpers.mjs';
import { createDriveStore, TIMEOUT } from '../../site/api/v0/v0.10/drive-store.mjs';
import { memoryDeviceStore } from '../../site/api/v0/v0.10/device-key.mjs';
import { syntheticUsers } from '../../site/api/v0/v0.10/synthetic.mjs';
import { config } from '../../site/api/v0/v0.10/config.js';

let realFetch;
beforeEach(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
afterEach(() => { globalThis.fetch = realFetch; });

const sheetQs = [{ id: 'note', type: 'text', label: 'A note', confidential: true }];
const PAPER_FILE = 'health-check.sheet.paper.json';
const busy = e => e.code === 'busy';
const row = (n) => ({ id: `paper-${n}`, savedAt: `2026-12-14T10:0${n}:00.000Z`, label: 'Test Person 01 (synthetic)', answers: { note: `Synthetic note ${n}` } });

// A request as count-calls.mjs names it: method, host, path (long ids as <id>), the app data name looked up, alt=media.
const kind = (f) => {
  const u = new URL(f.url); const p = decodeURIComponent(u.pathname);
  const q = u.searchParams.get('q'); const name = q ? /name = '([^']+)'/.exec(q)?.[1] : '';
  return `${f.method} ${u.hostname.split('.')[0]} ${p.replace(/[A-Za-z0-9_-]{12,}/g, '<id>')}${name ? ' name=' + name : ''}${u.searchParams.get('alt') ? ' alt=media' : ''}`;
};
const tally = (fetches) => {
  const out = {};
  for (const c of fetches.map(kind)) out[c] = (out[c] || 0) + 1;
  return out;
};

// One account with three checks saved (as count-calls.mjs sets it up), and a maker of new pages over the same Google.
async function account(t) {
  installDeviceStorage(t);
  const fake = fakeGoogle();
  const make = (more = {}) => createDriveStore({ clientId: config.clientId, questions, env: fake.env, deviceKeys: memoryDeviceStore(), deviceName: 'Test device', ...more });
  const first = make();
  await first.signIn(); await first.grantDrive();
  const resp = syntheticUsers(questions)[0].response;
  for (let i = 0; i < 3; i++) await first.save({ ...resp, id: `synthetic-${i}`, label: `Synthetic check ${i}` });
  return { fake, make, resp };
}
// Holds every request while on, until release(): an action can be kept running.
function gate(fake) {
  const real = fake.env.fetch, held = [];
  const g = { on: false, release() { g.on = false; held.splice(0).forEach(go => go()); } };
  fake.env.fetch = async (url, init) => {
    if (g.on) await new Promise(go => held.push(go));
    return real(url, init);
  };
  return g;
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('one visit opens the store once: 10 requests where there were 33', async (t) => {
  const { fake, make } = await account(t);
  const page = make();
  const at = fake.log.fetches.length;
  await page.signIn(); await page.grantDrive();
  const signedIn = fake.log.fetches.length;
  await page.history();
  const read = fake.log.fetches.length;
  for (const name of ['paper', 'about']) assert.deepEqual([...await page.sheet(name, sheetQs).list()], []);
  const calls = fake.log.fetches.slice(at);
  assert.deepEqual({ signIn: signedIn - at, history: read - signedIn, furtherSheets: calls.length - (read - at), total: calls.length },
    { signIn: 5, history: 3, furtherSheets: 2, total: 10 });
  const counts = tally(calls);
  assert.deepEqual(counts, {
    'GET www /oauth2/v3/userinfo': 1,
    'GET www /drive/v3/files name=health-check-config.json': 1, // the config pointer: looked up once
    'GET www /drive/v3/files/file-2 alt=media': 1, //              and read once
    'GET www /drive/v3/files name=health-check-key.json': 1, //    the older key file: looked up once
    'GET www /drive/v3/files name=health-check-data-key.json': 1, // the data key: looked up once
    'GET www /drive/v3/files/file-3 alt=media': 1, //              and read once
    'GET sheets /v4/<id>/<id>/values/data': 2, //                  the answers, at grantDrive and at history
    'GET www /drive/v3/files name=health-check.sheet.paper.json': 1,
    'GET www /drive/v3/files name=health-check.sheet.about.json': 1,
  });
  // Read again: the answers' rows are read again, and the paper sheet's pointer is looked up again because there was
  // none ("no file yet" is not kept, so another tab's new sheet is seen); every other pointer and key comes from this
  // session's cache.
  const again = fake.log.fetches.length;
  await page.history();
  await page.sheet('paper', sheetQs).list();
  assert.deepEqual(tally(fake.log.fetches.slice(again)), { 'GET sheets /v4/<id>/<id>/values/data': 1, 'GET www /drive/v3/files name=health-check.sheet.paper.json': 1 });
  // A new sign-in starts with nothing cached.
  const fresh = fake.log.fetches.length;
  await page.signIn(); await page.grantDrive(); await page.history();
  assert.equal(fake.log.fetches.length - fresh, 8);
});

test('two reads at once make one request for each pointer and key', async (t) => {
  const { fake, make } = await account(t);
  const page = make();
  await page.signIn(); await page.grantDrive();
  const at = fake.log.fetches.length;
  const [a, b] = await Promise.all([page.history(), page.history()]);
  assert.equal(a.length, 3);
  assert.deepEqual(a, b);
  const counts = tally(fake.log.fetches.slice(at));
  assert.equal(counts['GET www /drive/v3/files name=health-check-data-key.json'], 1);
  assert.equal(counts['GET www /drive/v3/files/file-3 alt=media'], 1);
  assert.equal(counts['GET sheets /v4/<id>/<id>/values/data'], 2);
});

test('a write still reads the pointer again: another tab\'s change is sheet_changed, and the cache is dropped', async (t) => {
  const { fake, make } = await account(t);
  const page = make();
  await page.signIn(); await page.grantDrive();
  const paper = page.sheet('paper', sheetQs);
  await paper.append([row(1)]);
  assert.equal((await paper.list()).length, 1);
  // Another tab sets the sheet up again: the pointer now names another spreadsheet, with the same title and header.
  const [, pointer] = [...fake.files].find(([, f]) => f.name === PAPER_FILE);
  const id = JSON.parse(pointer.content).spreadsheetId;
  fake.sheets.set('synthetic-sheet-other', [fake.sheets.get(id)[0]]);
  fake.titles.set('synthetic-sheet-other', fake.titles.get(id));
  pointer.content = JSON.stringify({ ...JSON.parse(pointer.content), spreadsheetId: 'synthetic-sheet-other' });
  // A read may still use the pointer this session cached (by design); every write reads it again (reviews HC53-1, HC56-2).
  assert.equal((await paper.list()).length, 1);
  const changed = e => e.code === 'sheet_changed' && /reload the page/i.test(e.message);
  for (const attempt of [() => paper.append([row(2)]), () => paper.save(row(2)), () => paper.remove(['paper-1'])]) {
    await assert.rejects(attempt(), changed);
    // The cache was dropped: the next read asks Drive for the config pointer again.
    const at = fake.log.fetches.length;
    await page.history();
    assert.equal(tally(fake.log.fetches.slice(at))['GET www /drive/v3/files name=health-check-config.json'], 1);
  }
  assert.equal(fake.sheets.get(id).length, 2, 'nothing written to or deleted from the old spreadsheet');
  assert.equal(fake.sheets.get('synthetic-sheet-other').length, 1, 'nothing written to the new one either');
  // A handle opened now follows the pointer as Drive has it.
  assert.equal((await page.sheet('paper', sheetQs).list()).length, 0);
  assert.deepEqual(await paper.reopen(), { changed: true });
  assert.deepEqual(await paper.append([row(2)]), { created: 1 });
  assert.equal(fake.sheets.get('synthetic-sheet-other').length, 2);
});

test('reads run together; a write waits for them; a read asked for after the write waits for it', async (t) => {
  const { fake, make, resp } = await account(t);
  const page = make();
  await page.signIn(); await page.grantDrive();
  const g = gate(fake);
  g.on = true;
  const order = [];
  const track = (name, p) => p.then(v => { order.push(name); return v; });
  const first = track('history', page.history());
  const second = track('sheet.list', page.sheet('paper', sheetQs).list());
  const save = track('save', page.save({ ...resp, id: 'synthetic-9', label: 'Synthetic check 9' }));
  const after = track('history again', page.history());
  const pending = page.pending();
  assert.deepEqual(pending.running.map(r => r.action), ['history', 'sheet.list']);
  assert.equal(pending.waiting, 2);
  assert.ok(pending.running.every(r => Number.isFinite(r.since)));
  assert.deepEqual(Object.keys(pending).sort(), ['running', 'waiting']);
  g.release();
  const [h1, , saved, h2] = await Promise.all([first, second, save, after]);
  assert.equal(h1.length, 3);
  assert.deepEqual(saved, { created: true });
  assert.equal(h2.length, 4, 'the later read saw the write');
  assert.deepEqual(order.slice(2), ['save', 'history again']);
  assert.deepEqual(order.slice(0, 2).sort(), ['history', 'sheet.list']);
  assert.deepEqual(page.pending(), { running: [], waiting: 0 });
});

test('parallelReads caps the reads at once', async (t) => {
  const { fake, make } = await account(t);
  const page = make({ parallelReads: 1 });
  await page.signIn(); await page.grantDrive();
  const g = gate(fake);
  g.on = true;
  const both = Promise.all([page.history(), page.history()]);
  assert.deepEqual([page.pending().running.length, page.pending().waiting], [1, 1]);
  g.release();
  const [a, b] = await both;
  assert.deepEqual(a, b);
});

test('a window action fails busy at once while anything runs, and starts in the tap when idle', async (t) => {
  const { fake, make } = await account(t);
  const page = make();
  const asked = fake.log.tokenRequests.length;
  // Idle: the token request is made before signIn() returns, with no await before it (Safari's rule).
  const signing = page.signIn();
  assert.equal(fake.log.tokenRequests.length, asked + 1);
  await signing;
  const g = gate(fake);
  g.on = true;
  const running = page.history();
  await tick();
  let done = false;
  running.then(() => { done = true; });
  for (const action of [() => page.signIn(), () => page.grantDrive(), () => page.autoSignIn(), () => page.resume()]) {
    await assert.rejects(action(), busy);
  }
  assert.equal(done, false, 'refused while the read was still running');
  assert.equal(fake.log.tokenRequests.length, asked + 1, 'no token asked for');
  assert.deepEqual(page.pending().running.map(r => r.action), ['history']);
  g.release();
  await running;
  // Idle again: grantDrive starts at once too.
  assert.deepEqual(await page.grantDrive(), { exists: true, legacy: false });
});

test('a request that never answers fails with timeout after requestTimeoutMs, and the next action runs', async (t) => {
  const { fake, make } = await account(t);
  const page = make({ requestTimeoutMs: 50 });
  await page.signIn(); await page.grantDrive();
  const real = fake.env.fetch;
  let signal = null;
  // Never answers; honours the abort.
  fake.env.fetch = (url, init) => new Promise((_, reject) => {
    signal = init.signal;
    init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
  });
  const started = Date.now();
  const queued = page.sheet('paper', sheetQs).list();
  await assert.rejects(page.history(), e => e.code === 'timeout' && e.message === TIMEOUT);
  assert.ok(Date.now() - started >= 45);
  assert.equal(signal.aborted, true);
  await assert.rejects(queued, e => e.code === 'timeout');
  fake.env.fetch = real;
  assert.equal((await page.history()).length, 3);
  // One that ignores the signal is let go of all the same.
  fake.env.fetch = () => new Promise(() => {});
  await assert.rejects(page.history(), e => e.code === 'timeout');
  fake.env.fetch = real;
  assert.deepEqual(page.pending(), { running: [], waiting: 0 });
  assert.equal((await page.history()).length, 3);
});

test('an append that timed out may have reached Google: the next append reads first and adds no second copy', async (t) => {
  const { fake, make } = await account(t);
  const page = make({ requestTimeoutMs: 50 });
  await page.signIn(); await page.grantDrive();
  const paper = page.sheet('paper', sheetQs);
  await paper.append([row(1)]);
  const real = fake.env.fetch;
  // The append reaches Google, but its answer never comes back.
  fake.env.fetch = async (url, init) => {
    const res = await real(url, init);
    if (String(url).includes(':append')) return new Promise(() => {});
    return res;
  };
  await assert.rejects(paper.append([row(2)]), e => e.code === 'timeout');
  fake.env.fetch = real;
  const id = JSON.parse([...fake.files.values()].find(f => f.name === PAPER_FILE).content).spreadsheetId;
  assert.equal(fake.sheets.get(id).length, 3, 'the row reached Google');
  assert.deepEqual(await paper.append([row(2), row(3)]), { created: 1 });
  assert.deepEqual((await paper.list()).map(r => r.id), ['paper-1', 'paper-2', 'paper-3']);
});

test('requestTimeoutMs and parallelReads are checked', async (t) => {
  installDeviceStorage(t);
  const fake = fakeGoogle();
  const make = (more) => createDriveStore({ clientId: config.clientId, questions, env: fake.env, deviceKeys: memoryDeviceStore(), ...more });
  const refused = e => e.code === 'configuration';
  for (const requestTimeoutMs of [0, -1, 1.5, 120001, '20000', NaN, null, Infinity]) {
    assert.throws(() => make({ requestTimeoutMs }), refused, String(requestTimeoutMs));
  }
  for (const parallelReads of [0, 9, 2.5, '3', null, -1]) {
    assert.throws(() => make({ parallelReads }), refused, String(parallelReads));
  }
  for (const ok of [{}, { requestTimeoutMs: 1 }, { requestTimeoutMs: 120000 }, { parallelReads: 1 }, { parallelReads: 8 }]) {
    assert.equal(typeof make(ok).pending, 'function');
  }
});

test('a sheet another tab makes is seen on the next read: "no file yet" is not kept', async (t) => {
  const { make } = await account(t);
  const a = make(), b = make();
  await a.signIn(); await a.grantDrive();
  await b.signIn(); await b.grantDrive();
  assert.deepEqual(await a.sheet('paper', sheetQs).list(), [], 'nothing yet');
  await b.sheet('paper', sheetQs).save(row(1));
  const seen = await a.sheet('paper', sheetQs).list();
  assert.deepEqual(seen.map(r => r.id), ['paper-1'], 'the other tab\'s sheet and row, without a write or reload here');
});
