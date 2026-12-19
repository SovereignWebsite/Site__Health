// The health store over a storage backend (API v0.10, backend-store.mjs): createHealthStore({ backend }) runs the
// visit's actions over memoryBackend() with the same queue, checks and encryption as over Google Drive. Fictional data
// only. No network: fetch throws for every test in this file, and no env.fetch is given.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { questions, readJSON } from './helpers.mjs';
import { createHealthStore, createDriveStore } from '../../site/api/v0/v0.10/drive-store.mjs';
import { memoryBackend, BackendError } from '../../site/api/v0/v0.10/backend.mjs';
import { BackendStore, backendDocs, LOCAL_OWNER, PAIN_TABLE_COLUMNS } from '../../site/api/v0/v0.10/backend-store.mjs';
import { memoryDeviceStore } from '../../site/api/v0/v0.10/device-key.mjs';
import { syntheticUsers } from '../../site/api/v0/v0.10/synthetic.mjs';
import { isEncrypted, importDataKey, DATA_KEY_KIND } from '../../site/api/v0/v0.10/crypto.mjs';

const areaIds = readJSON('site/api/v0/v0.10/data/body-map.json').areas.map(a => a.id);
const users = syntheticUsers(questions, 3, 2026).map(u => u.response);
const code = c => e => e.code === c;
const sheetQs = [{ id: 'note', type: 'text', label: 'A note', confidential: true }];
const NOTE = 'Fictional note: walked to the synthetic park';
const row = (n, note = `${NOTE} ${n}`) => ({ id: `paper-${n}`, savedAt: `2026-12-14T10:0${n}:00.000Z`, label: 'Test Person 01 (synthetic)', answers: { note } });
const overrides = (hidden) => ({ version: 1, hidden, changed: {}, added: [] });
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

const make = (backend, more = {}) => createHealthStore({ backend, questions, deviceKeys: memoryDeviceStore(), deviceName: 'Test device', ...more });
async function opened(backend, more) {
  const hs = make(backend, more);
  await hs.signIn();
  await hs.grantDrive();
  return hs;
}
// Everything the backend keeps: { docs: { name: value }, tables: { name: rows } }, read through the contract.
async function contents(backend) {
  const seen = await backend.inspect();
  const docs = {}, tables = {};
  for (const { name } of seen.documents) docs[name] = (await backend.readDoc(name)).value;
  for (const { name, columns } of seen.tables) tables[name] = await backend.table(name, columns).list();
  return { docs, tables, seen };
}

describe('health store over a backend', () => {
  let realFetch;
  before(() => { realFetch = globalThis.fetch; globalThis.fetch = () => { throw new Error('no network in tests'); }; });
  after(() => { globalThis.fetch = realFetch; });

  test('the whole visit over memoryBackend(): sign in, save, history, delete, pains, a further sheet, questions, keys, sign out', async () => {
    const backend = memoryBackend();
    const hs = make(backend);
    assert.deepEqual(await hs.signIn(), { local: true, sub: LOCAL_OWNER });
    assert.equal(backend.connected, true);
    assert.equal(hs.driveGranted, true);
    assert.deepEqual(await hs.grantDrive(), { exists: false, legacy: false });
    assert.deepEqual(await hs.history(), []);
    assert.deepEqual(await hs.pains(), {});
    // Nothing is written before the first save.
    assert.deepEqual((await backend.inspect()).documents, []);

    for (const r of users) assert.deepEqual(await hs.save(r), { created: true });
    assert.deepEqual(await hs.save(users[0]), { created: false });
    await assert.rejects(hs.save({ ...users[1], id: users[0].id }), code('conflict'));
    assert.deepEqual(await hs.history(), users);

    const pains = [{ area: 'left_knee', level: 6 }, { area: 'right_knee', level: 3 }];
    const saved = await hs.savePains({ checkId: users[0].id, savedAt: users[0].savedAt, pains, areaIds });
    assert.equal(saved.created, 2);
    await hs.savePains({ checkId: users[1].id, savedAt: users[1].savedAt, pains: [{ area: 'neck', level: 2 }], areaIds });
    const listed = await hs.pains();
    assert.deepEqual(Object.keys(listed).sort(), [users[0].id, users[1].id].sort());
    assert.deepEqual(listed[users[0].id].map(p => [p.area, p.level]), [['left_knee', 6], ['right_knee', 3]]);

    // A check deleted goes with its pains; the others read back as before.
    const removed = await hs.removeChecks([users[0].id]);
    assert.equal(removed.removed, 1);
    assert.deepEqual(removed.rows, users.slice(1));
    assert.deepEqual(Object.keys(await hs.pains()), [users[1].id]);
    await assert.rejects(hs.removeChecks([users[0].id]), code('unknown_check'));

    const paper = hs.sheet('paper', sheetQs);
    assert.deepEqual(await paper.list(), []);
    assert.deepEqual(await paper.save(row(1)), { created: true });
    assert.deepEqual(await paper.save(row(1)), { created: false });
    await assert.rejects(paper.save(row(1, 'Another fictional note')), code('conflict'));
    assert.deepEqual(await paper.append([row(2), row(3)]), { created: 2 });
    assert.deepEqual((await paper.list()).map(r => r.id), ['paper-1', 'paper-2', 'paper-3']);
    assert.deepEqual((await paper.list())[0], row(1));
    const gone = await paper.remove(['paper-2']);
    assert.equal(gone.removed, 1);
    assert.deepEqual(gone.rows.map(r => r.id), ['paper-1', 'paper-3']);
    await assert.rejects(paper.remove(['paper-2']), code('unknown_row'));
    assert.deepEqual(await paper.reopen(), { changed: false });
    assert.deepEqual(await paper.former(), { items: [], unreadable: 0 });
    assert.deepEqual((await paper.list()).map(r => r.id), ['paper-1', 'paper-3']);

    assert.deepEqual(await hs.questionOverrides({ withVersion: true }), { doc: null, version: null });
    await hs.saveQuestionOverrides(overrides(['mood']), { expect: null });
    const { doc, version } = await hs.questionOverrides({ withVersion: true });
    assert.deepEqual(doc, overrides(['mood']));
    await hs.saveQuestionOverrides(overrides(['mood', 'energy']), { expect: version });
    await assert.rejects(hs.saveQuestionOverrides(overrides([]), { expect: version }), code('changed'));
    assert.deepEqual((await hs.questionOverrides()).hidden, ['mood', 'energy']);

    const keys = await hs.keys();
    assert.equal(keys.waiting, false);
    assert.equal(keys.person.made, true);
    assert.equal(keys.devicesTrusted, true);
    assert.deepEqual(keys.devices.map(d => [d.label, d.current]), [['Test device', true]]);
    assert.equal((await hs.keys({ create: false })).person.made, false);
    const renamed = await hs.renameThisDevice('Fictional tablet');
    assert.deepEqual(renamed.devices.map(d => d.label), ['Fictional tablet']);

    const inspected = await hs.inspectStorage();
    assert.equal(inspected.rows.length, 2);
    assert.equal(inspected.hasKey, true);
    assert.equal(inspected.keyFile, 'health-check-data-key');
    assert.equal(inspected.configFile, 'health-check-config');
    await hs.formatSheet();

    await hs.signOut();
    assert.equal(backend.connected, false);
    await assert.rejects(hs.history(), code('sign_in'));
    // What the backend keeps stays kept: a new visit opens it again.
    const again = await opened(backend);
    assert.deepEqual(await again.history(), users.slice(1));
    assert.deepEqual((await again.sheet('paper', sheetQs).list()).map(r => r.id), ['paper-1', 'paper-3']);
  });

  test('document names: storeFiles without .json; tables named at set-up; the data key record as Drive keeps it', async () => {
    assert.deepEqual(backendDocs(), {
      key: 'health-check-key', dataKey: 'health-check-data-key', config: 'health-check-config', painConfig: 'health-check-pains-config',
      questions: 'health-check.questions', personKeys: 'health-check.person-keys', devices: 'health-check.devices', grants: 'health-check.grants',
    });
    assert.equal(backendDocs('my-knee').questions, 'my-knee.questions');
    assert.throws(() => backendDocs('9lives'), code('configuration'));
    const backend = memoryBackend();
    const hs = await opened(backend);
    await hs.save(users[0]);
    await hs.savePains({ checkId: users[0].id, savedAt: users[0].savedAt, pains: [{ area: 'neck', level: 4 }], areaIds });
    await hs.sheet('paper', sheetQs).save(row(1));
    await hs.keys();
    const { docs, seen } = await contents(backend);
    assert.deepEqual(Object.keys(docs).sort(), ['health-check-config', 'health-check-data-key', 'health-check-pains-config',
      'health-check.devices', 'health-check.person-keys', 'health-check.sheet.paper']);
    assert.match(docs['health-check-config'].table, /^answers-[0-9a-f]{24}$/);
    assert.match(docs['health-check-pains-config'].table, /^pains-[0-9a-f]{24}$/);
    assert.deepEqual(docs['health-check.sheet.paper'], { version: 1, table: docs['health-check.sheet.paper'].table, sheet: 'paper' });
    assert.match(docs['health-check.sheet.paper'].table, /^sheet-paper-[0-9a-f]{24}$/);
    assert.deepEqual(seen.tables.map(t => t.name).sort(), [docs['health-check-config'].table, docs['health-check-pains-config'].table, docs['health-check.sheet.paper'].table].sort());
    assert.deepEqual(seen.tables.find(t => t.name.startsWith('pains-')).columns, [...PAIN_TABLE_COLUMNS]);
    // The data key document holds exactly the record GoogleStore writes to app data (crypto.mjs createDataKey).
    const record = docs['health-check-data-key'];
    assert.deepEqual(Object.keys(record).sort(), ['created', 'key', 'kind', 'raw', 'version']);
    assert.equal(record.kind, DATA_KEY_KIND);
    assert.deepEqual(record.key, { name: 'AES-GCM', length: 256 });
    await importDataKey(record);
  });

  test('what the backend holds is never clear: answers, pains, further sheet cells and private keys are ciphertext', async () => {
    const backend = memoryBackend();
    const hs = await opened(backend);
    for (const r of users) await hs.save(r);
    await hs.savePains({ checkId: users[0].id, savedAt: users[0].savedAt, pains: [{ area: 'left_knee', level: 7 }], areaIds });
    await hs.sheet('paper', sheetQs).save(row(1));
    await hs.keys();
    const { docs, tables } = await contents(backend);
    const answers = tables[docs['health-check-config'].table];
    assert.equal(answers.length, users.length);
    for (const [i, r] of answers.entries()) {
      assert.equal(r.response_id, users[i].id);
      for (const q of questions) {
        if (users[i].answers[q.id] === null || users[i].answers[q.id] === undefined) continue;
        assert.ok(isEncrypted(r[q.id]), `${q.id} is encrypted`);
      }
    }
    const pains = tables[docs['health-check-pains-config'].table];
    assert.equal(pains.length, 1);
    for (const f of ['area', 'level', 'kind']) assert.ok(isEncrypted(pains[0][f]), f);
    assert.equal(pains[0].row_id, `${users[0].id}_0`);
    const paper = tables[docs['health-check.sheet.paper'].table];
    assert.ok(paper[0].note.startsWith('enc3:'));
    // No clear answer anywhere: neither the note, nor an area, nor a private key half (a JWK's "d").
    const all = JSON.stringify({ docs, tables });
    assert.ok(!all.includes(NOTE));
    assert.ok(!all.includes('left_knee'));
    assert.ok(!/"d"\s*:/.test(all));
    assert.ok(docs['health-check.person-keys'].sealed.startsWith('enc3:'));
    // The data key's bytes are in its own document only (as in Drive app data), nowhere else.
    const raw = docs['health-check-data-key'].raw;
    const { 'health-check-data-key': _key, ...others } = docs;
    assert.ok(!JSON.stringify({ others, tables }).includes(raw));
  });

  test('cells are bound to their table: a row copied into another table does not open', async () => {
    const backend = memoryBackend();
    const hs = await opened(backend);
    const alpha = hs.sheet('alpha', sheetQs), beta = hs.sheet('beta', sheetQs);
    await alpha.save(row(1));
    await beta.save(row(2));
    const { docs, tables } = await contents(backend);
    const alphaTable = docs['health-check.sheet.alpha'].table, betaTable = docs['health-check.sheet.beta'].table;
    const header = ['response_id', 'saved_at', 'label', 'note'];
    await backend.table(betaTable, header).append([{ ...tables[alphaTable][0], response_id: 'paper-1' }]);
    await assert.rejects(beta.list(), code('invalid_record'));
    // The answers: a row moved into a second site's answers table (another prefix, same backend) does not open either.
    await hs.save(users[0]);
    const other = await opened(backend, { config: { storePrefix: 'other-site' } });
    await other.save(users[1]);
    const after = await contents(backend);
    const mine = after.tables[after.docs['health-check-config'].table][0];
    const theirs = after.docs['other-site-config'].table;
    await backend.table(theirs, Object.keys(mine)).append([{ ...mine }]);
    await assert.rejects(other.history(), code('invalid_record'));
    assert.deepEqual(await hs.history(), [users[0]]);
  });

  test('two health stores over one backend (two tabs): a write by one is read by the other; a stale expect is changed', async () => {
    const backend = memoryBackend();
    const one = await opened(backend), two = await opened(backend);
    await one.save(users[0]);
    assert.deepEqual(await two.history(), [users[0]]);
    await two.save(users[1]);
    assert.deepEqual(await one.history(), [users[0], users[1]]);
    const paperOne = one.sheet('paper', sheetQs), paperTwo = two.sheet('paper', sheetQs);
    await paperOne.save(row(1));
    await paperTwo.append([row(2)]);
    assert.deepEqual((await paperOne.list()).map(r => r.id), ['paper-1', 'paper-2']);

    const a = await one.questionOverrides({ withVersion: true });
    const b = await two.questionOverrides({ withVersion: true });
    await one.saveQuestionOverrides(overrides(['mood']), { expect: a.version });
    await assert.rejects(two.saveQuestionOverrides(overrides(['energy']), { expect: b.version }), code('changed'));
    assert.deepEqual((await two.questionOverrides()).hidden, ['mood']);

    // Each tab with its own device key: both end up in the one signed device list.
    await one.keys();
    const k2 = await two.keys();
    assert.equal(k2.devices.length, 2);
    assert.equal(k2.devicesTrusted, true);
    assert.equal(k2.person.made, false);
    assert.equal((await one.keys()).devices.length, 2);
  });

  test('two tabs setting up at once use one answers table and one data key', async () => {
    const backend = memoryBackend();
    const one = await opened(backend), two = await opened(backend);
    const [a, b] = await Promise.allSettled([one.save(users[0]), two.save(users[1])]);
    // The memory backend answers at once, so the two set-ups run one after the other: both succeed or one is refused,
    // and never two answers tables or two data keys.
    const { docs, seen } = await contents(backend);
    assert.equal(seen.tables.length, 1);
    assert.ok(docs['health-check-data-key']);
    const ok = [a, b].filter(x => x.status === 'fulfilled').length;
    assert.ok(ok >= 1);
    assert.equal((await one.history()).length, ok);
  });

  test('agent grants and report sharing over a backend are refused as when they are off', async () => {
    const backend = memoryBackend();
    const hs = await opened(backend, { config: { agentAccess: true, sharing: true } });
    await hs.save(users[0]);
    assert.deepEqual(await hs.history(), [users[0]]);
    await assert.rejects(hs.grantAgent('{"anything":"fictional"}'), code('agent_access_off'));
    await assert.rejects(hs.revokeGrant('a'.repeat(64)), code('agent_access_off'));
    assert.deepEqual(await hs.grants(), { off: true, waiting: false, person: null, grants: [], trusted: false, stale: false, unknown: false });
    await assert.rejects(hs.shareSnapshot({ recipient: 'reader@example.test', text: 'Fictional preview only' }), code('disabled'));
    await assert.rejects(hs.revokeShare({ fileId: 'x', permissionId: 'y' }), code('disabled'));
    assert.equal(await backend.readDoc('health-check.grants'), null);
    // The store below refuses too, whatever drive-store.mjs asks.
    const store = new BackendStore({ agentAccess: true }, { questions, backend });
    await store.signIn();
    await assert.rejects(store.loadDataKeyBytes(), code('agent_access_off'));
    await assert.rejects(store.writeGrants({ version: 1, grants: [] }), code('agent_access_off'));
    await assert.rejects(store.shareSnapshot({}), code('disabled'));
  });

  test('options: backend must pass checkBackend; without it the Drive store is made as before', async () => {
    const base = { questions, deviceKeys: memoryDeviceStore() };
    for (const backend of [null, {}, 'memory', { ...memoryBackend(), readDoc: undefined }, { ...memoryBackend(), needsSignIn: 'no' }]) {
      assert.throws(() => createHealthStore({ ...base, backend }), code('configuration'));
    }
    assert.throws(() => createHealthStore({ ...base, backend: memoryBackend(), config: { storePrefix: '9lives' } }), code('configuration'));
    assert.throws(() => createHealthStore({ ...base, backend: memoryBackend(), requestTimeoutMs: 0 }), code('configuration'));
    assert.equal(createHealthStore, createDriveStore);
    // Without a backend, sign-in still needs the site's Google client, as before.
    await assert.rejects(createHealthStore(base).signIn(), code('configuration'));
  });

  test('a further sheet whose question ids a backend cannot name is refused when opened', async () => {
    const hs = await opened(memoryBackend());
    assert.throws(() => hs.sheet('profile', [{ id: 'Knee-Side', type: 'choice', options: ['left', 'right'] }]), code('configuration'));
  });

  test('window actions go through the queue: busy while another action runs; resume and autoSignIn open the backend', async () => {
    const backend = memoryBackend();
    const hs = await opened(backend);
    const running = hs.history();
    await assert.rejects(hs.signIn(), code('busy'));
    await running;
    assert.deepEqual(await hs.autoSignIn(), { local: true, sub: LOCAL_OWNER });
    const stop = new AbortController();
    stop.abort();
    assert.equal(await hs.resume({ signal: stop.signal }), null);
    assert.deepEqual(await hs.resume(), { local: true, sub: LOCAL_OWNER });
    assert.deepEqual(await hs.history(), []);
  });

  test('DB-R2: an unlock that fails while another read is opening rows leaves that read its key', async () => {
    const base = memoryBackend();
    const gate = { holdAnswers: false, failDocs: false, held: [] };
    // The memory backend, with the answers table's list() held while holdAnswers, and readDoc failing while failDocs.
    const backend = { ...base,
      get connected() { return base.connected; },
      async readDoc(name, opts) {
        if (gate.failDocs) throw new BackendError('unavailable', 'fictional outage');
        return base.readDoc(name, opts);
      },
      table(name, columns) {
        const t = base.table(name, columns);
        return Object.freeze({ ...t, async list(opts) {
          if (gate.holdAnswers && name.startsWith('answers-')) await new Promise(go => gate.held.push(go));
          return t.list(opts);
        } });
      },
    };
    const hs = await opened(backend);
    await hs.save(users[0]);
    gate.holdAnswers = true;
    const first = hs.history();
    while (!gate.held.length) await tick();
    // history() has unlocked and is reading its rows; a second read now fails to unlock.
    gate.failDocs = true;
    await assert.rejects(hs.sheet('paper', sheetQs).list());
    gate.failDocs = false;
    gate.holdAnswers = false;
    gate.held.splice(0).forEach(go => go());
    assert.deepEqual(await first, [users[0]]);
    gate.failDocs = true;
    // A backend's 'unavailable' keeps its code over a backend (review BS-R1); it was 'request' before.
    await assert.rejects(hs.history(), code('unavailable'));
    gate.failDocs = false;
    assert.deepEqual(await hs.history(), [users[0]]);
  });
});
