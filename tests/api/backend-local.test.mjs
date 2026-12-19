// The local backend (API v0.10, site/api/v0/v0.10/backend-local.mjs): device storage (IndexedDB) and tab storage
// (session storage), encrypted at rest with a key pair made in the browser. Run over stand-ins for IndexedDB, session
// storage and navigator.storage written here. Fictional data only. No network: fetch throws for every test in this file.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { questions } from './helpers.mjs';
import { backendContract } from './backend-contract.mjs';
import { fakeIdb, fakeSession, fakeStorage } from './local-stand-ins.mjs';
import { localBackend, localDataDatabase, localTabKeysDatabase, SWEEP_AFTER_MS, LOCAL_STORAGE_CONTEXT } from '../../site/api/v0/v0.10/backend-local.mjs';
import { BackendError, BACKEND_CODES } from '../../site/api/v0/v0.10/backend.mjs';
import { createHealthStore } from '../../site/api/v0/v0.10/drive-store.mjs';
import { memoryDeviceStore } from '../../site/api/v0/v0.10/device-key.mjs';
import { syntheticUsers } from '../../site/api/v0/v0.10/synthetic.mjs';

const COLS = ['response_id', 'saved_at', 'label', 'q1'];
const code = (c) => (err) => err instanceof BackendError && err.code === c;
const DAY = 24 * 60 * 60 * 1000;

const world = () => ({ ...fakeIdb(), session: fakeSession(), storage: fakeStorage(true) });
const make = (w, more = {}) => localBackend({ idb: w.idb, session: w.session, storage: w.storage, prefix: 'fictional-site', ...more });
const opened = async (w, more) => { const b = make(w, more); await b.connect({ interactive: false }); return b; };

// Everything the stand-ins hold, as text, and every value kept, for the at-rest checks.
function heldValues(w) {
  const values = [];
  for (const [db, stores] of w.dbs) for (const [s, entries] of stores) for (const [k, v] of entries) values.push({ where: `${db}/${s}/${k}`, key: k, value: v });
  for (const [k, v] of w.session.items) values.push({ where: `session/${k}`, key: k, value: v });
  return values;
}
const heldText = (w) => heldValues(w).map(({ key, value }) => `${key}\n${typeof value === 'string' ? value : JSON.stringify(value)}`).join('\n');
// Every object reachable from what is kept (CryptoKey objects included).
function walk(v, seen = new Set(), out = []) {
  if (v && typeof v === 'object' && !seen.has(v)) {
    seen.add(v); out.push(v);
    for (const x of Object.values(v)) walk(x, seen, out);
  }
  return out;
}
const leftFor = (w, prefix) => [
  ...[...w.dbs.keys()].filter((n) => n.startsWith(`${prefix}-`)),
  ...[...w.session.items.keys()].filter((k) => k.startsWith(`${prefix}.`)),
];

const users = syntheticUsers(questions, 3, 2026).map((u) => u.response);
const MARKS = ['Fictional-Marker-Alpha-7731', 'Fictional-Marker-Bravo-2208', 'Fictional-Marker-Charlie-5140', 'Fictional-Marker-Delta-9902'];

describe('local backend: device and tab storage, encrypted at rest', () => {
  const tried = [];
  let realFetch;
  before(() => { realFetch = globalThis.fetch; globalThis.fetch = (...a) => { tried.push(a); throw new Error('no network in tests'); }; });
  after(() => { globalThis.fetch = realFetch; assert.equal(tried.length, 0, 'nothing tried the network'); });

  backendContract('local device (stand-ins)', () => make(world(), { kind: 'device' }));
  backendContract('local tab (stand-ins)', () => make(world(), { kind: 'tab' }));

  test('ids, labels and the "where" words for people', async () => {
    const d = make(world()), t = make(world(), { kind: 'tab' });
    assert.equal(d.id, 'local-device');
    assert.equal(d.label, 'On this device, in this browser');
    assert.equal(d.needsSignIn, false);
    assert.equal(t.id, 'local-tab');
    // Review EM-R1: said as it is. Closing the tab normally removes it; a reopened tab may bring it back for up to 7 days
    // (its session storage comes back, and its key pair stays until swept: SWEEP_AFTER_MS).
    assert.equal(t.label, 'For this tab: closing the tab normally removes it');
    assert.doesNotMatch(t.label, /gone when/);
    assert.match(d.where().detail, /this browser on this device/);
    assert.match(d.where().detail, /Clearing this browser's site data, or losing the device, removes it/);
    assert.match(d.where().detail, /not backed up unless you export it or move it/);
    assert.match(t.where().detail, /Closing the tab normally removes it/);
    assert.match(t.where().detail, /reopens a closed tab .* may bring it back for up to 7 days/);
    assert.doesNotMatch(t.where().detail, /gone when you close/);
    assert.equal(SWEEP_AFTER_MS, 7 * 24 * 60 * 60 * 1000, 'the 7 days said are the sweep\'s');
    // What holds, and no claim that a backup or a copy cannot be read (review LB-R1).
    for (const b of [d, t]) {
      const words = b.where().detail;
      assert.match(words, /no script can export/);
      assert.match(words, /anyone using this browser profile, or any script running on this page, can open it/i);
      assert.doesNotMatch(words, /never leaves/i);
      assert.doesNotMatch(words, /(backup|copy)[^.]*(cannot|can't|can not) be (read|opened)/i);
    }
    assert.match(d.where().detail, /a copy of the profile or a disk backup carries both/);
    assert.match(d.label, /this device/);
    assert.equal(d.where().place, 'device');
    assert.equal(t.where().place, 'tab');
    assert.throws(() => localBackend({ kind: 'memory' }), TypeError);
    for (const prefix of ['', 'a.b', 'a b', '-x', 3]) assert.throws(() => localBackend({ prefix }), TypeError, String(prefix));
  });

  for (const kind of ['device', 'tab']) {
    test(`${kind}: nothing readable at rest, and the private key cannot be exported`, async () => {
      const w = world();
      const b = await opened(w, { kind });
      await b.writeDoc('data-key', { raw: MARKS[0], nested: [MARKS[1]] });
      await b.table('checks', COLS).append([{ response_id: 'r1', saved_at: MARKS[2], label: MARKS[3], q1: 'enc3:x' }]);
      await b.table('checks', COLS).append([{ response_id: 'r2', saved_at: '2026-12-19T10:00:00.000Z', label: 'Test Person 01 (synthetic)', q1: '' }]);
      const text = heldText(w);
      for (const m of MARKS) assert.ok(!text.includes(m), `${m} is not kept in clear`);
      assert.ok(!text.includes('Test Person 01'));
      assert.ok(!text.includes('2026-12-19T10:00:00'));
      assert.ok(!/"d"\s*:/.test(text), 'no JWK private half');
      // Row ids stay clear beside the sealed rows (remove and the duplicate check need them); versions too.
      assert.ok(text.includes('"r1"'));
      const objects = heldValues(w).flatMap(({ value }) => walk(value));
      assert.ok(!objects.some((o) => Object.hasOwn(o, 'd')), 'no "d" field anywhere');
      const privates = objects.filter((o) => o instanceof CryptoKey && o.type === 'private');
      assert.equal(privates.length, 1, 'one private key kept');
      assert.equal(privates[0].extractable, false);
      assert.equal(privates[0].algorithm.name, 'ECDH');
      for (const format of ['jwk', 'pkcs8']) await assert.rejects(crypto.subtle.exportKey(format, privates[0]));
      // The storage key is kept only wrapped to the public key, for this use.
      const wrapped = heldValues(w).map(({ value }) => (typeof value === 'string' && value.startsWith('{') ? JSON.parse(value) : value))
        .flatMap((v) => walk(v)).filter((o) => o.kind === 'health-check-wrapped');
      assert.equal(wrapped.length, 1);
      assert.equal(wrapped[0].context, LOCAL_STORAGE_CONTEXT);
      // Read back through the backend, all as written.
      assert.deepEqual((await b.readDoc('data-key')).value, { raw: MARKS[0], nested: [MARKS[1]] });
      assert.deepEqual((await b.table('checks', COLS).list())[0].label, MARKS[3]);
    });
  }

  test('device: a sealed value moved to another place does not open; it is that one value (bad_value, bad_row), never refused', async () => {
    const w = world();
    const b = await opened(w);
    await b.writeDoc('one', { a: MARKS[0] });
    await b.writeDoc('two', { b: 1 });
    const docs = w.dbs.get(localDataDatabase('fictional-site')).get('docs');
    docs.set('two', structuredClone(docs.get('one')));
    await assert.rejects(b.readDoc('two'), code('bad_value'));
    assert.deepEqual((await b.readDoc('one')).value, { a: MARKS[0] });
    const t = b.table('checks', COLS);
    await t.append([{ response_id: 'r1', saved_at: 'x', label: 'y', q1: 'z' }, { response_id: 'r2', saved_at: 'x', label: 'y', q1: 'z' }]);
    const tables = w.dbs.get(localDataDatabase('fictional-site')).get('tables');
    const rec = tables.get('checks');
    rec.rows[1][1] = rec.rows[0][1]; // r1's sealed row under r2's id
    await assert.rejects(t.list(), code('bad_row'));
  });

  test('device: a read after another tab erased and set up again opens the new data (review LB-R2)', async () => {
    const w = world();
    const a = await opened(w);
    await a.writeDoc('config', { a: 1 });
    await a.table('checks', COLS).append([{ response_id: 'r1', saved_at: 'x', label: 'y', q1: 'old' }]);
    // Another tab, over the same browser storage: erases, sets up again with a new key, writes.
    const b = await opened(w);
    await b.erase();
    await b.connect({ interactive: false });
    await b.writeDoc('config', { a: 2 });
    await b.table('checks', COLS).append([{ response_id: 'r2', saved_at: 'x', label: 'y', q1: 'new' }]);
    // The first, still holding the old key: its reads follow the new key once, and succeed.
    assert.deepEqual((await a.readDoc('config')).value, { a: 2 });
    assert.deepEqual((await a.table('checks', COLS).list()).map((r) => r.q1), ['new']);
    // And it now writes with the new key, which the other tab can open.
    await a.writeDoc('config', { a: 3 });
    assert.deepEqual((await b.readDoc('config')).value, { a: 3 });
  });

  test('device: a read whose key pair is truly gone is refused; one damaged value under the key in use is not', async () => {
    const w = world();
    const a = await opened(w);
    await a.writeDoc('config', { a: 1 });
    // Another tab erased and set up again, then the new key pair went too: data under a key nobody has.
    const b = await opened(w);
    await b.erase();
    await b.connect({ interactive: false });
    await b.writeDoc('config', { a: 2 });
    w.dbs.get(localDataDatabase('fictional-site')).get('keys').clear();
    await assert.rejects(a.readDoc('config'), (err) => code('refused')(err) && /can no longer be opened/.test(err.message));
    // A fresh store: one value swapped for another's is that value only, and the rest reads.
    const w2 = world();
    const c = await opened(w2);
    await c.writeDoc('one', { a: 1 });
    await c.writeDoc('two', { b: 2 });
    const docs = w2.dbs.get(localDataDatabase('fictional-site')).get('docs');
    docs.set('two', { ...docs.get('two'), sealed: docs.get('one').sealed });
    await assert.rejects(c.readDoc('two'), code('bad_value'));
    assert.deepEqual((await c.readDoc('one')).value, { a: 1 });
  });

  test('device: survives a browser restart (a new backend over the same database, a new session)', async () => {
    const w = world();
    const b = await opened(w);
    await b.writeDoc('config', { table: 'answers' });
    await b.table('checks', COLS).append([{ response_id: 'r1', saved_at: 'x', label: MARKS[0], q1: 'z' }]);
    await b.disconnect();
    const restarted = { ...w, session: fakeSession(), storage: fakeStorage(true) };
    const again = await opened(restarted);
    assert.deepEqual((await again.readDoc('config')).value, { table: 'answers' });
    assert.equal((await again.table('checks', COLS).list())[0].label, MARKS[0]);
    // A second backend open at the same time (another tab) sees the same data with the same key.
    const other = await opened({ ...w, session: fakeSession() });
    assert.deepEqual((await other.readDoc('config')).value, { table: 'answers' });
  });

  test('tab: survives a reload of the tab; gone with a closed tab (a new session)', async () => {
    const w = world();
    const b = await opened(w, { kind: 'tab' });
    await b.writeDoc('config', { table: 'answers' });
    await b.table('checks', COLS).append([{ response_id: 'r1', saved_at: 'x', label: MARKS[0], q1: 'z' }]);
    const reloaded = await opened(w, { kind: 'tab' });
    assert.deepEqual((await reloaded.readDoc('config')).value, { table: 'answers' });
    assert.equal((await reloaded.table('checks', COLS).list()).length, 1);
    const closed = await opened({ ...w, session: fakeSession() }, { kind: 'tab' });
    assert.equal(await closed.readDoc('config'), null);
    assert.deepEqual(await closed.table('checks', COLS).list(), []);
    // Each tab has its own key pair, under its own tab id.
    assert.equal(w.dbs.get(localTabKeysDatabase('fictional-site')).get('keys').size, 2);
    // Tab storage uses no device database.
    assert.equal(w.dbs.has(localDataDatabase('fictional-site')), false);
  });

  test('tab: a key pair not seen for 7 days is swept by another tab; that tab\'s data is then refused, and can be erased', async () => {
    let t = Date.UTC(2026, 11, 19, 10);
    const now = () => t;
    const w = world();
    const keys = () => w.dbs.get(localTabKeysDatabase('fictional-site')).get('keys');
    const sessA = w.session;
    const a = await opened(w, { kind: 'tab', now });
    await a.writeDoc('config', { a: MARKS[0] });
    // Six days on: another tab connects; A's key pair is kept.
    t += 6 * DAY;
    const sessB = fakeSession();
    await opened({ ...w, session: sessB }, { kind: 'tab', now });
    assert.equal(keys().size, 2);
    // Eight days after A was last seen: swept.
    t += 2 * DAY + 1;
    const sessC = fakeSession();
    await opened({ ...w, session: sessC }, { kind: 'tab', now });
    assert.equal(keys().size, 2, 'A swept; B (seen 2 days ago) and C kept');
    assert.ok(t - SWEEP_AFTER_MS > Date.UTC(2026, 11, 19, 10));
    // A's tab reloaded (its session storage is still there): its storage key no longer unwraps.
    const reloaded = make({ ...w, session: sessA }, { kind: 'tab', now });
    await assert.rejects(reloaded.connect({ interactive: false }), (err) => code('refused')(err) && /can no longer be opened/.test(err.message));
    assert.equal(reloaded.connected, false);
    await assert.rejects(reloaded.readDoc('config'), code('not_connected'));
    await reloaded.erase();
    assert.deepEqual([...sessA.items.keys()].filter((k) => k.startsWith('fictional-site.')), []);
    await reloaded.connect({ interactive: false });
    assert.equal(await reloaded.readDoc('config'), null);
  });

  test('tab: a live tab whose key pair was swept puts it back on its next use', async () => {
    let t = Date.UTC(2026, 11, 19, 10);
    const now = () => t;
    const w = world();
    const a = await opened(w, { kind: 'tab', now });
    await a.writeDoc('config', { a: 1 });
    t += 8 * DAY;
    await opened({ ...w, session: fakeSession() }, { kind: 'tab', now });
    assert.equal(w.dbs.get(localTabKeysDatabase('fictional-site')).get('keys').size, 1, 'A swept');
    assert.deepEqual((await a.readDoc('config')).value, { a: 1 }); // the key is still in A's memory; its use notes A seen
    assert.equal(w.dbs.get(localTabKeysDatabase('fictional-site')).get('keys').size, 2, 'A put back');
    const reloaded = await opened(w, { kind: 'tab', now });
    assert.deepEqual((await reloaded.readDoc('config')).value, { a: 1 });
  });

  test('device: a key pair gone from the database leaves the data refused; erase() then clears it for a fresh start', async () => {
    const w = world();
    const b = await opened(w);
    await b.writeDoc('config', { a: MARKS[0] });
    w.dbs.get(localDataDatabase('fictional-site')).get('keys').clear();
    const again = make(w);
    await assert.rejects(again.connect({ interactive: false }), (err) => code('refused')(err) && /can no longer be opened/.test(err.message));
    await again.erase();
    assert.deepEqual(leftFor(w, 'fictional-site'), []);
    await again.connect({ interactive: false });
    assert.equal(await again.readDoc('config'), null);
    // The first backend, still open with the old key, is told the storage was set up again rather than writing data
    // nobody could open; its next call opens the new key.
    await assert.rejects(b.writeDoc('config', { a: 2 }), code('changed'));
    await b.writeDoc('config', { a: 3 });
    assert.deepEqual((await again.readDoc('config')).value, { a: 3 });
  });

  test('device asks the browser once to keep the data, only inside a tap, and says its answer; tab never asks', async () => {
    const w = world();
    const b = make(w);
    assert.equal(b.where().persisted, null);
    // At page load (resume, autoSignIn: interactive false) it never asks (review LB-R3).
    await b.connect({ interactive: false });
    await b.disconnect();
    await b.connect();
    assert.equal(w.storage.calls, 0);
    assert.equal(b.where().persisted, null);
    await b.connect({ interactive: true });
    await b.disconnect();
    await b.connect({ interactive: true });
    assert.equal(w.storage.calls, 1);
    assert.equal(b.where().persisted, true);
    const tapped = async (wo, more) => { const x = make(wo, more); await x.connect({ interactive: true }); return x; };
    const no = { ...world(), storage: fakeStorage(false) };
    const refusedB = await tapped(no);
    assert.equal(refusedB.where().persisted, false);
    const failing = { ...world(), storage: fakeStorage(new Error('fictional failure')) };
    assert.equal((await tapped(failing)).where().persisted, null);
    assert.equal((await tapped({ ...world(), storage: undefined })).where().persisted, null);
    const tw = world();
    const tab = await tapped(tw, { kind: 'tab' });
    assert.equal(tw.storage.calls, 0);
    assert.equal(tab.where().persisted, null);
  });

  for (const kind of ['device', 'tab']) {
    test(`${kind}: the health store over the local backend: sign in, save, history, and nothing clear at rest`, async () => {
      const w = world();
      const backend = make(w, { kind });
      const hs = createHealthStore({ backend, questions, deviceKeys: memoryDeviceStore(), deviceName: 'Test device' });
      assert.deepEqual(await hs.signIn(), { local: true, sub: 'local' });
      await hs.grantDrive();
      for (const r of users) assert.deepEqual(await hs.save(r), { created: true });
      assert.deepEqual(await hs.history(), users);
      const raw = (await backend.readDoc('health-check-data-key')).value.raw;
      assert.equal(typeof raw, 'string');
      const text = heldText(w);
      assert.ok(!text.includes(raw), 'the data key record is sealed');
      assert.ok(!text.includes(users[0].savedAt), 'saved_at is sealed');
      await hs.signOut();
      assert.equal(backend.connected, false);
      // A new visit: device after a restart, tab after a reload.
      const next = kind === 'device' ? { ...w, session: fakeSession() } : w;
      const hs2 = createHealthStore({ backend: make(next, { kind }), questions, deviceKeys: memoryDeviceStore(), deviceName: 'Test device' });
      await hs2.signIn();
      await hs2.grantDrive();
      assert.deepEqual(await hs2.history(), users);
    });
  }

  test('erase() leaves nothing for its prefix; two prefixes do not see each other', async () => {
    const w = world();
    const alphaD = await opened(w, { prefix: 'alpha' });
    const alphaT = await opened(w, { prefix: 'alpha', kind: 'tab' });
    const betaD = await opened(w, { prefix: 'beta' });
    const betaT = await opened(w, { prefix: 'beta', kind: 'tab' });
    for (const b of [alphaD, alphaT]) { await b.writeDoc('config', { site: 'alpha' }); await b.table('checks', COLS).append([{ response_id: 'r1', saved_at: 'x', label: 'y', q1: 'z' }]); }
    assert.equal(await betaD.readDoc('config'), null);
    assert.equal(await betaT.readDoc('config'), null);
    assert.deepEqual(await betaD.inspect(), { backend: 'local-device', documents: [], tables: [] });
    assert.deepEqual(await betaT.inspect(), { backend: 'local-tab', documents: [], tables: [] });
    for (const b of [betaD, betaT]) await b.writeDoc('config', { site: 'beta' });
    assert.deepEqual((await alphaD.readDoc('config')).value, { site: 'alpha' });
    await alphaD.erase();
    assert.deepEqual(leftFor(w, 'alpha').filter((n) => n.startsWith('alpha-local-data')), []);
    assert.deepEqual((await alphaT.readDoc('config')).value, { site: 'alpha' }, 'erasing device storage leaves tab storage');
    await alphaT.erase();
    assert.deepEqual(leftFor(w, 'alpha'), []);
    assert.deepEqual((await betaD.readDoc('config')).value, { site: 'beta' });
    assert.deepEqual((await betaT.readDoc('config')).value, { site: 'beta' });
    // Still open after erase: a new write starts again with a new key.
    await alphaD.writeDoc('config', { site: 'alpha again' });
    const reopened = await opened({ ...w, session: fakeSession() }, { prefix: 'alpha' });
    assert.deepEqual((await reopened.readDoc('config')).value, { site: 'alpha again' });
  });

  test('failures are contract codes: no database, a blocked database, a full store, no session storage', async () => {
    const none = { ...world() };
    await assert.rejects(make({ ...none, idb: undefined }).connect(), code('unavailable'));
    await assert.rejects(make({ ...none, idb: undefined }, { kind: 'tab' }).connect(), code('unavailable'));
    await assert.rejects(make({ ...none, session: undefined }, { kind: 'tab' }).connect(), code('unavailable'));
    const throwing = { getItem() { throw new DOMException('Denied', 'SecurityError'); } };
    await assert.rejects(make({ ...none, session: throwing }, { kind: 'tab' }).connect(), code('unavailable'));
    const blocked = world();
    blocked.state.failOpen = true;
    await assert.rejects(make(blocked).connect(), code('unavailable'));

    const full = world();
    const d = await opened(full);
    await d.writeDoc('config', { a: 1 });
    full.state.quotaFull = true;
    await assert.rejects(d.writeDoc('config', { a: 2 }), code('quota'));
    await assert.rejects(d.table('checks', COLS).append([{ response_id: 'r1', saved_at: 'x', label: 'y', q1: 'z' }]), code('quota'));
    full.state.quotaFull = false;
    assert.deepEqual((await d.readDoc('config')).value, { a: 1 }, 'nothing changed');
    assert.equal(await d.table('checks', COLS).find(), null);

    const tw = { ...world(), session: fakeSession({ limit: 4000 }) };
    const t = await opened(tw, { kind: 'tab' });
    await t.writeDoc('config', { a: 1 });
    await assert.rejects(t.writeDoc('big', { s: 'x'.repeat(5000) }), code('quota'));
    assert.equal(await t.readDoc('big'), null);
    assert.deepEqual((await t.readDoc('config')).value, { a: 1 });
    for (const c of ['unavailable', 'quota', 'refused']) assert.ok(BACKEND_CODES.includes(c));
  });
});
