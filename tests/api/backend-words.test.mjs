// The health store over a backend speaks of the storage in use, not of Google (review BS-R1, cl-8.programme.dev gen 4),
// opens the backend interactively only inside a tap (BS-R2), and takes a pointer's kind literally (cl-8.security's note
// on 2c). Over memoryBackend() and localBackend() (device and tab, over the stand-ins). Fictional data only. No network:
// fetch throws for every test in this file.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { questions } from './helpers.mjs';
import { fakeIdb, fakeSession, fakeStorage } from './local-stand-ins.mjs';
import { createHealthStore, createDriveStore, LOCAL_MESSAGES, TIMEOUT } from '../../site/api/v0/v0.10/drive-store.mjs';
import { memoryBackend, BackendError } from '../../site/api/v0/v0.10/backend.mjs';
import { localBackend, localDataDatabase } from '../../site/api/v0/v0.10/backend-local.mjs';
import { pointerPattern } from '../../site/api/v0/v0.10/backend-store.mjs';
import { memoryDeviceStore } from '../../site/api/v0/v0.10/device-key.mjs';
import { syntheticUsers } from '../../site/api/v0/v0.10/synthetic.mjs';

const users = syntheticUsers(questions, 2, 2026).map((u) => u.response);
const GOOGLE = /Google|Drive/;
const BACKEND_CODES_KEPT = ['quota', 'unavailable', 'refused', 'aborted', 'changed'];

const kinds = {
  memory: () => ({ backend: memoryBackend() }),
  'local device': () => {
    const w = { ...fakeIdb(), session: fakeSession(), storage: fakeStorage(true) };
    return { w, backend: localBackend({ kind: 'device', prefix: 'fictional-words', idb: w.idb, session: w.session, storage: w.storage }) };
  },
  'local tab': () => {
    const w = { ...fakeIdb(), session: fakeSession(), storage: fakeStorage(true) };
    return { w, backend: localBackend({ kind: 'tab', prefix: 'fictional-words', idb: w.idb, session: w.session, storage: w.storage }) };
  },
};

// A contract backend over another, recording connect()'s options; while state.fail is set, the calls named in state.on
// throw it (a code: a BackendError with that code; else the value itself).
function recording(inner) {
  const log = [];
  const state = { fail: null, on: new Set(['append']) };
  const maybe = (op) => {
    if (state.fail === null || !state.on.has(op)) return;
    throw typeof state.fail === 'string' ? new BackendError(state.fail, `fictional ${state.fail}`) : state.fail;
  };
  const backend = {
    id: inner.id, label: inner.label, needsSignIn: inner.needsSignIn,
    get connected() { return inner.connected; },
    connect: (options) => { log.push(options); return inner.connect(options); },
    disconnect: () => inner.disconnect(),
    where: () => inner.where(),
    readDoc: async (...a) => { maybe('readDoc'); return inner.readDoc(...a); },
    writeDoc: async (...a) => { maybe('writeDoc'); return inner.writeDoc(...a); },
    removeDoc: (...a) => inner.removeDoc(...a),
    table(name, columns) {
      const t = inner.table(name, columns);
      return Object.freeze({ ...t, append: async (...a) => { maybe('append'); return t.append(...a); } });
    },
    inspect: (...a) => inner.inspect(...a),
    erase: (...a) => inner.erase(...a),
  };
  return { backend, log, state };
}
const store = (backend) => createHealthStore({ backend, questions, deviceKeys: memoryDeviceStore(), deviceName: 'Test device' });
async function opened(backend) {
  const hs = store(backend);
  await hs.signIn();
  await hs.grantDrive();
  return hs;
}
const failsWith = (code, message) => (err) => {
  assert.equal(err.name, 'DriveStoreError');
  assert.equal(err.code, code);
  if (message instanceof RegExp) assert.match(err.message, message); else assert.equal(err.message, message);
  assert.doesNotMatch(err.message, GOOGLE);
  return true;
};

describe('health store over a backend: local words, interactive only in a tap, literal pointer kinds', () => {
  const tried = [];
  let realFetch;
  before(() => { realFetch = globalThis.fetch; globalThis.fetch = (...a) => { tried.push(a); throw new Error('no network in tests'); }; });
  after(() => { globalThis.fetch = realFetch; assert.equal(tried.length, 0, 'nothing tried the network'); });

  for (const [kind, make] of Object.entries(kinds)) {
    test(`${kind}: a backend's own refusals keep their codes, in local words`, async () => {
      const { backend, state } = recording(make().backend);
      const hs = await opened(backend);
      await hs.save(users[0]);
      for (const c of BACKEND_CODES_KEPT) {
        state.fail = c;
        await assert.rejects(hs.save(users[1]), failsWith(c, LOCAL_MESSAGES[c]), c);
      }
      state.fail = 'timeout';
      await assert.rejects(hs.save(users[1]), failsWith('timeout', 'This storage did not answer in time. Try again.'));
      state.fail = new Error('fictional failure inside the backend');
      await assert.rejects(hs.save(users[1]), failsWith('request', /^This storage could not confirm this operation/));
      state.fail = null;
      assert.deepEqual(await hs.history(), [users[0]]);
      assert.deepEqual(await hs.save(users[1]), { created: true });
    });

    test(`${kind}: closed storage, a changed record, busy and not yet open are said without Google or Drive`, async () => {
      const { backend } = make();
      const fresh = store(backend);
      await assert.rejects(fresh.history(), failsWith('sign_in', 'Open your data first.'));
      const hs = await opened(backend);
      await hs.save(users[0]);
      // Two actions that may open a window at once: the second waits for nothing and says so.
      const first = hs.signIn();
      await assert.rejects(hs.signIn(), failsWith('busy', 'Wait for the current operation to finish.'));
      await first;
      await hs.grantDrive();
      // The storage closed under the store: 'expired', in local words.
      await backend.disconnect();
      await assert.rejects(hs.history(), failsWith('expired', 'This storage was closed. Open it again.'));
      await backend.connect({ interactive: false });
      // A pointer document that names no table this store made: 'invalid_record', with no "Inspect Drive".
      await backend.writeDoc('health-check-config', { version: 1, table: 'not-a-table' });
      const again = await opened(backend).catch((err) => err);
      const err = again instanceof Error ? again : await again.history().catch((e) => e);
      assert.ok(failsWith('invalid_record', /^The saved Health Check data is incomplete or has changed\. Inspect what this storage keeps/)(err));
    });

    test(`${kind}: autoSignIn() and resume() open the backend with interactive false; signIn() with true`, async () => {
      const { backend, log } = recording(make().backend);
      const hs = store(backend);
      await hs.signIn();
      await hs.autoSignIn();
      const controller = new AbortController();
      assert.equal((await hs.resume({ signal: controller.signal }))?.local, true);
      await hs.resume();
      assert.equal(log.length, 4);
      assert.deepEqual(log.map((o) => o.interactive), [true, false, false, false]);
      assert.equal(log[2].signal, controller.signal, 'resume passes its signal on');
      assert.equal(log[0].signal, undefined);
      // An aborted resume opens nothing and signs nobody in.
      assert.equal(await hs.resume({ signal: AbortSignal.abort() }), null);
      assert.equal(log.length, 4);
      await assert.rejects(hs.history(), failsWith('sign_in', 'Open your data first.'));
    });
  }

  test('local device: signIn() over data that can no longer be opened says so, with code refused', async () => {
    const { w, backend } = kinds['local device']();
    const hs = await opened(backend);
    await hs.save(users[0]);
    await hs.signOut();
    w.dbs.get(localDataDatabase('fictional-words')).get('keys').clear();
    await assert.rejects(store(backend).signIn(), failsWith('refused', LOCAL_MESSAGES.refused));
    assert.match(LOCAL_MESSAGES.refused, /can no longer be opened/);
    assert.match(LOCAL_MESSAGES.quota, /no room left in this browser/);
    assert.match(LOCAL_MESSAGES.unavailable, /private window/);
    // autoSignIn and resume keep their own outcomes.
    await assert.rejects(store(backend).autoSignIn(), (err) => err.code === 'auto_sign_in');
    assert.equal(await store(backend).resume(), null);
  });

  test('the Google Drive store keeps its own words', async () => {
    const google = createDriveStore({ clientId: '374618197906-test.apps.googleusercontent.com', questions, env: {}, deviceKeys: memoryDeviceStore() });
    await assert.rejects(google.history(), (err) => err.code === 'sign_in' && err.message === 'Sign in to Google first.');
    assert.equal(TIMEOUT, 'Google did not answer in time. Check the connection, then try again.');
  });

  test('a pointer\'s kind is taken literally: a dot in it matches only a dot', () => {
    const hex = '0123456789abcdef01234567';
    const p = pointerPattern('sheet-a.b');
    assert.ok(p.test(`sheet-a.b-${hex}`));
    assert.ok(!p.test(`sheet-aXb-${hex}`));
    assert.ok(!p.test(`sheet-a.b-${hex}0`));
    for (const kind of ['answers', 'pains', 'sheet-paper', 'x+y', 'a(b)', 'a[b]', 'a$b', 'a|b', 'a\\b', 'a^b', 'a*b', 'a?b', 'a{2}']) {
      assert.ok(pointerPattern(kind).test(`${kind}-${hex}`), kind);
    }
    assert.ok(!pointerPattern('a+b').test(`aab-${hex}`));
    assert.ok(!pointerPattern('a|b').test(`b-${hex}`));
  });
});
