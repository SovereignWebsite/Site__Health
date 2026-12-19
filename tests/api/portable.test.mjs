// Export, import and move (API v0.10, site/api/v0/v0.10/portable.mjs): a person's checks, ratings of where it hurts, a
// further sheet and their own questions, carried between memory, device storage, tab storage and Google Drive (the
// fake Google of helpers.mjs). Fictional data only. No network: fetch throws for every test in this file.
import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { questions, readJSON, fakeGoogle, installDeviceStorage } from './helpers.mjs';
import { fakeIdb, fakeSession, fakeStorage } from './local-stand-ins.mjs';
import { createHealthStore } from '../../site/api/v0/v0.10/drive-store.mjs';
import { memoryBackend, BackendError } from '../../site/api/v0/v0.10/backend.mjs';
import { localBackend } from '../../site/api/v0/v0.10/backend-local.mjs';
import { memoryDeviceStore } from '../../site/api/v0/v0.10/device-key.mjs';
import { syntheticUsers } from '../../site/api/v0/v0.10/synthetic.mjs';
import { localToday } from '../../site/api/v0/v0.10/typed-score.mjs';
import { bandFor } from '../../site/api/v0/v0.10/body-score.mjs';
import { config } from '../../site/api/v0/v0.10/config.js';
import { exportData, exportFile, checkImport, planImport, importData, moveData, eraseSource, keyMaterial,
  EXPORT_FORMAT, EXPORT_WARNING, MAX_IMPORT_BYTES } from '../../site/api/v0/v0.10/portable.mjs';

const areaIds = readJSON('site/api/v0/v0.10/data/body-map.json').areas.map(a => a.id);
const users = syntheticUsers(questions, 3, 2026).map(u => u.response);
const LABEL = 'Test Person 01 (synthetic)';
const paperQs = [{ id: 'walk_score', type: 'number', min: 0, max: 100, step: 1 }, { id: 'note', type: 'text', label: 'A note', confidential: true }];
const typedScore = { label: 'Walk score', min: 0, max: 100, step: 1, earliest: '2020-01-01' };
const sheets = [{ name: 'paper', questions: paperQs, typedScore }];
const paper = (n, note = `Fictional note ${n}: walked to the synthetic park`) => ({ id: `paper-${n}`, savedAt: `2026-12-14T10:0${n}:00.000Z`, label: LABEL, answers: { walk_score: 40 + n, note } });
const TYPED = { id: 'paper-typed-1', label: LABEL, date: '2025-03-02', score: 42, note: 'Fictional paper test' };
const PAINS = { [users[0].id]: [{ area: 'left_knee', level: 6 }, { area: 'neck', level: 3 }], [users[1].id]: [{ area: 'right_shoulder', level: 2 }] };
const OVERRIDES = { version: 1, hidden: ['mood'], changed: {}, added: [] };
const NOW = new Date('2026-12-19T15:30:00.000Z');
const opts = { sheets, site: 'fictional-site', apiVersion: 'v0.10', now: NOW };
const checkOpts = { questions, sheets, areaIds };
const code = c => e => e.code === c;

// The four places, each made fresh and opened. drive needs the test's t (the browser storage device.mjs uses).
const kinds = ['memory', 'local-device', 'local-tab', 'gdrive'];
const withStore = (backend) => createHealthStore({ backend, questions, deviceKeys: memoryDeviceStore(), deviceName: 'Test device' });
// prefix: the local backend's storage prefix; two device stores of one prefix are one place (review EG-R2).
async function place(kind, t, prefix = 'fictional-site') {
  let hs, backend = null, fake = null;
  if (kind === 'gdrive') {
    installDeviceStorage(t);
    fake = fakeGoogle();
    hs = createHealthStore({ clientId: config.clientId, questions, env: fake.env, deviceKeys: memoryDeviceStore(), deviceName: 'Test device' });
  } else {
    backend = kind === 'memory' ? memoryBackend()
      : localBackend({ kind: kind === 'local-device' ? 'device' : 'tab', prefix, ...fakeIdb(), session: fakeSession(), storage: fakeStorage(true) });
    hs = withStore(backend);
  }
  await hs.signIn();
  await hs.grantDrive();
  return { hs, backend, fake };
}
// Everything the person keeps, written through the store's own actions.
async function fill(hs, { checks = users, pains = PAINS, rows = [paper(1), paper(2)], typed = true, overrides = OVERRIDES } = {}) {
  for (const r of checks) await hs.save(r);
  for (const [checkId, list] of Object.entries(pains)) {
    const c = users.find(u => u.id === checkId);
    await hs.savePains({ checkId, savedAt: c.savedAt, pains: list, areaIds });
  }
  const s = hs.sheet('paper', paperQs, { typedScore });
  if (rows.length) await s.append(rows);
  if (typed) await s.saveTyped(TYPED);
  if (overrides) await hs.saveQuestionOverrides(overrides, { expect: null });
}
// What a place keeps, as it is stored (to show a move never changed the source): a backend through its contract
// (sealed values as kept), Google's files and sheets as the fake holds them.
async function raw({ backend, fake }) {
  if (fake) return JSON.stringify({ files: [...fake.files], sheets: [...fake.sheets] });
  const seen = await backend.inspect();
  const out = { seen, docs: {}, tables: {} };
  for (const { name } of seen.documents) out.docs[name] = await backend.readDoc(name);
  for (const { name, columns } of seen.tables) out.tables[name] = await backend.table(name, columns).list();
  return JSON.stringify(out);
}
const body = (d) => { const { exportedAt, source, ...rest } = d; return rest; };
const expectedPains = (list) => list.map(({ area, level }) => ({ area, level, kind: bandFor(level) }));

describe('export, import and move (portable.mjs)', () => {
  const tried = [];
  let realFetch;
  before(() => { realFetch = globalThis.fetch; globalThis.fetch = (...a) => { tried.push(a); throw new Error('no network in tests'); }; });
  after(() => { globalThis.fetch = realFetch; assert.equal(tried.length, 0, 'nothing tried the network'); });

  for (const kind of ['memory', 'local-device', 'gdrive']) {
    test(`export from ${kind}: counts right, answers clear, no key material`, async (t) => {
      const p = await place(kind, t);
      assert.equal(p.hs.kind, kind);
      await fill(p.hs);
      await p.hs.keys(); // person keys and the device list exist too: they must not be exported
      const data = await exportData(p.hs, opts);
      assert.equal(data.format, EXPORT_FORMAT);
      assert.equal(data.site, 'fictional-site');
      assert.equal(data.api, 'v0.10');
      assert.equal(data.exportedAt, NOW.toISOString());
      assert.equal(data.source, kind);
      assert.deepEqual(data.counts, { checks: 3, pains: 2, sheets: { paper: 3 } });
      assert.deepEqual(data.checks, users);
      assert.deepEqual(data.pains.map(p => p.checkId).sort(), Object.keys(PAINS).sort());
      for (const p of data.pains) assert.deepEqual(p.entries, expectedPains(PAINS[p.checkId]));
      assert.deepEqual(data.sheets.paper.filter(r => !r.typed), [paper(1), paper(2)]);
      const typed = data.sheets.paper.find(r => r.typed);
      assert.deepEqual({ id: typed.id, label: typed.label, date: typed.date, score: typed.score, note: typed.note }, TYPED);
      assert.equal(typed.source, 'typed from paper');
      assert.deepEqual(data.questions, OVERRIDES);
      assert.deepEqual(data.leftOut, { checks: 0, pains: 0, sheets: {} });

      const file = exportFile(data);
      assert.equal(file.filename, `health-data-fictional-site-${localToday(NOW)}.json`);
      assert.equal(file.type, 'application/json');
      assert.deepEqual(JSON.parse(file.text), data);
      assert.match(EXPORT_WARNING, /not encrypted/);
      assert.match(EXPORT_WARNING, /health data/);
      // Answers in clear: the fictional notes are there as typed.
      assert.ok(file.text.includes('Fictional note 1: walked to the synthetic park'));
      // No key material: no key-like field names, no encrypted value, no account id, token, file or table id.
      assert.doesNotMatch(file.text, /"(raw|key|keys|dataKey|wrapped|wrappedKey|privateKey|publicJwk|kty|d|token|access_token|sub|email|fileId|sheetId|spreadsheetId|devices|grants|personKeys|fingerprint)"\s*:/i);
      assert.doesNotMatch(file.text, /enc[23]:|lk1:/);
      assert.doesNotMatch(file.text, /synthetic-sub|token-\d|synthetic-sheet-|"file-\d|answers-[0-9a-f]{24}|pains-[0-9a-f]{24}|sheet-paper-[0-9a-f]{24}/);
      assert.deepEqual(keyMaterial(data), []);
    });
  }

  test('import: a round trip gives the same data; a second import skips every row', async (t) => {
    const a = await place('memory', t), b = await place('local-tab', t);
    await fill(a.hs);
    const file = exportFile(await exportData(a.hs, opts));
    const checked = checkImport(file.text, checkOpts);
    assert.deepEqual(checked.errors, []);
    assert.equal(checked.ok, true);
    // The plan against an empty store adds everything.
    const plan = planImport(checked.data, { checks: [], pains: [], sheets: {}, questions: null });
    assert.deepEqual([plan.add.checks.length, plan.add.pains.length, plan.add.sheets.paper.length, Boolean(plan.add.questions)], [3, 2, 3, true]);
    const first = await importData(b.hs, checked.data, checkOpts);
    assert.deepEqual(first.added, { checks: 3, pains: 2, sheets: { paper: 3 }, questions: 1 });
    assert.deepEqual(first.skipped, { checks: 0, pains: 0, sheets: { paper: 0 }, questions: 0 });
    assert.deepEqual(body(await exportData(b.hs, opts)), body(await exportData(a.hs, opts)));
    // Again: every row is already there, nothing is written and nothing changes.
    const before = await raw(b);
    const second = await importData(b.hs, checked.data, checkOpts);
    assert.deepEqual(second.added, { checks: 0, pains: 0, sheets: { paper: 0 }, questions: 0 });
    assert.deepEqual(second.skipped, { checks: 3, pains: 2, sheets: { paper: 3 }, questions: 1 });
    assert.deepEqual(second.differ, { checks: [], pains: [], sheets: { paper: [] }, questions: false });
    assert.equal(await raw(b), before);
    // A row whose id is there with other content is skipped, never overwritten, and named in differ.
    const changed = structuredClone(checked.data);
    changed.checks[0].label = 'Test Person 02 (synthetic)';
    const plan2 = planImport(changed, await exportData(b.hs, opts));
    assert.deepEqual(plan2.add.checks, []);
    assert.deepEqual(plan2.differ.checks, [users[0].id]);
    const third = await importData(b.hs, changed, checkOpts);
    assert.equal(third.added.checks, 0);
    assert.equal(await raw(b), before);
  });

  test('import: invalid answers, unknown format, oversize and key-like fields are refused, and nothing is written', async (t) => {
    const a = await place('memory', t);
    await fill(a.hs);
    const good = await exportData(a.hs, opts);
    const variant = (fn) => { const d = structuredClone(good); fn(d); return d; };
    const cases = {
      invalid_answers: variant(d => { d.checks[0].answers.sleep_hours = 99; }),
      unknown_question: variant(d => { d.checks[0].answers.made_up = 1; }),
      invalid_row: variant(d => { d.sheets.paper[0].answers.walk_score = 101; }),
      invalid_pains: variant(d => { d.pains[0].entries[0].level = 11; }),
      unknown_format: variant(d => { d.format = 'health-export/2'; }),
      unknown_sheet: variant(d => { d.sheets.diary = []; d.counts.sheets.diary = 0; }),
      counts_differ: variant(d => { d.checks.pop(); }),
      data_key: variant(d => { d.dataKey = { raw: 'fictional' }; }),
      wrapped: variant(d => { d.checks[0].wrapped = 'fictional'; }),
      jwk: variant(d => { d.questions.d = 'fictional'; }),
      token: variant(d => { d.sheets.paper[0].token = 'fictional'; }),
      sub: variant(d => { d.sub = 'synthetic-sub-0001'; }),
      file_id: variant(d => { d.pains[0].fileId = 'file-1'; }),
      encrypted: variant(d => { d.checks[0].label = 'enc2:AAAA'; }),
      encrypted_typed_score: variant(d => { d.sheets.paper.find(r => r.typed).score = 'lk1:AAAA:BBBB'; }),
      // An answer is the person's own words (review EM-N1): one shaped like a sealed value is not key material, but it
      // must still be a valid answer, and a number question's is not.
      encrypted_answer: variant(d => { d.checks[0].answers.sleep_hours = 'enc2:AAAA'; }),
      // A kind that is not the band of the level would be changed silently by the store: refused (review EM-N2).
      pains_kind: variant(d => { const e = d.pains[0].entries[0]; e.kind = e.kind === 'pain' ? 'weak' : 'pain'; }),
    };
    const expected = { encrypted_answer: 'invalid_answers', pains_kind: 'invalid_pains', invalid_answers: 'invalid_answers', unknown_question: 'invalid_answers', invalid_row: 'invalid_row', invalid_pains: 'invalid_pains',
      unknown_format: 'unknown_format', unknown_sheet: 'unknown_sheet', counts_differ: 'counts_differ' };
    const b = await place('memory', t);
    for (const [name, data] of Object.entries(cases)) {
      const r = checkImport(JSON.stringify(data), checkOpts);
      assert.equal(r.ok, false, name);
      assert.equal(r.data, null, name);
      assert.equal(r.errors[0].code, expected[name] ?? 'key_material', `${name}: ${JSON.stringify(r.errors[0])}`);
      assert.ok(r.errors[0].message.length > 10, name);
      await assert.rejects(importData(b.hs, data, checkOpts), code('invalid_import'), name);
    }
    assert.match(checkImport(JSON.stringify(cases.unknown_format), checkOpts).errors[0].message, /health-export\/1/);
    assert.match(checkImport(JSON.stringify(cases.wrapped), checkOpts).errors[0].message, /key-like field \(checks\[0\]\.wrapped\)/);
    const big = checkImport('x'.repeat(MAX_IMPORT_BYTES + 1), checkOpts);
    assert.deepEqual(big.errors.map(e => e.code), ['too_large']);
    assert.match(big.errors[0].message, /5 MB/);
    // Multi-byte text over the limit in UTF-8 bytes, though not in characters.
    assert.equal(checkImport(JSON.stringify({ format: EXPORT_FORMAT, pad: 'é'.repeat(MAX_IMPORT_BYTES / 2 + 10) }), checkOpts).errors[0].code, 'too_large');
    assert.equal(checkImport('{not json', checkOpts).errors[0].code, 'not_json');
    assert.equal(checkImport(42, checkOpts).errors[0].code, 'not_export');
    // Nothing was written to the store every refused import was tried on.
    assert.deepEqual(await b.backend.inspect(), { backend: 'memory', documents: [], tables: [] });
    assert.deepEqual(body(await exportData(b.hs, opts)).counts, { checks: 0, pains: 0, sheets: { paper: 0 } });
  });

  for (const from of kinds) {
    for (const to of kinds) {
      if (from === to) continue;
      test(`move ${from} -> ${to}: everything arrives, counts and ids match, the source is unchanged`, async (t) => {
        const src = await place(from, t), dst = await place(to, t);
        await fill(src.hs);
        const before = await raw(src);
        const exported = await exportData(src.hs, opts);
        const r = await moveData(src.hs, dst.hs, { ...opts, questions, areaIds });
        assert.deepEqual(r.mismatches, []);
        assert.equal(r.error, null);
        assert.equal(r.ok, true);
        assert.deepEqual(r.moved, { checks: 3, pains: 2, sheets: { paper: 3 }, questions: 1 });
        assert.deepEqual(r.skipped, { checks: 0, pains: 0, sheets: { paper: 0 }, questions: 0 });
        assert.deepEqual(r.source, { checks: 3, pains: 2, sheets: { paper: 3 } });
        const arrived = await exportData(dst.hs, opts);
        assert.equal(arrived.source, to);
        assert.deepEqual(body(arrived), body(exported));
        // The source: not a byte changed, and it reads as before.
        assert.equal(await raw(src), before);
        assert.deepEqual(body(await exportData(src.hs, opts)), body(exported));
      });
    }
  }

  test('move into a store that already holds some of the rows skips them', async (t) => {
    const src = await place('local-device', t), dst = await place('memory', t);
    await fill(src.hs);
    await fill(dst.hs, { checks: [users[0]], pains: { [users[0].id]: PAINS[users[0].id] }, rows: [paper(1)], typed: false, overrides: OVERRIDES });
    const r = await moveData(src.hs, dst.hs, { ...opts, questions, areaIds });
    assert.deepEqual(r.mismatches, []);
    assert.equal(r.ok, true);
    assert.deepEqual(r.moved, { checks: 2, pains: 1, sheets: { paper: 2 }, questions: 0 });
    assert.deepEqual(r.skipped, { checks: 1, pains: 1, sheets: { paper: 1 }, questions: 1 });
    assert.deepEqual(body(await exportData(dst.hs, opts)), body(await exportData(src.hs, opts)));
  });

  test('move: a target row with the same id and other content is kept and reported', async (t) => {
    const src = await place('memory', t), dst = await place('local-tab', t);
    await fill(src.hs);
    await fill(dst.hs, { checks: [], pains: {}, rows: [paper(1, 'Fictional note kept in the target')], typed: false, overrides: null });
    const r = await moveData(src.hs, dst.hs, { ...opts, questions, areaIds });
    assert.equal(r.ok, false);
    assert.deepEqual(r.mismatches, [{ kind: 'sheets', sheet: 'paper', id: 'paper-1', reason: 'kept_different' }]);
    const rows = (await exportData(dst.hs, opts)).sheets.paper;
    assert.equal(rows.find(x => x.id === 'paper-1').answers.note, 'Fictional note kept in the target');
  });

  test('move: a failure part way reports mismatches and leaves the source untouched', async (t) => {
    const src = await place('gdrive', t);
    await fill(src.hs);
    const before = await raw(src);
    // A target whose further sheet cannot be written: the checks and pains go in, the sheet's rows do not.
    const backend = memoryBackend();
    const table = backend.table;
    backend.table = (name, columns) => {
      const h = table(name, columns);
      return name.startsWith('sheet-') ? Object.freeze({ ...h, append: async () => { throw new BackendError('unavailable', 'Fictional outage'); } }) : h;
    };
    const dst = withStore(backend);
    await dst.signIn(); await dst.grantDrive();
    const r = await moveData(src.hs, dst, { ...opts, questions, areaIds });
    assert.equal(r.ok, false);
    assert.equal(r.error.code, 'unavailable');
    assert.deepEqual(r.moved, { checks: 3, pains: 2, sheets: { paper: 0 }, questions: 0 });
    // The sheet's rows are missing, and the questions, which come after them, were never written.
    assert.deepEqual(r.mismatches.filter(m => m.reason === 'missing').map(m => [m.kind, m.sheet, m.id].filter(Boolean).join('/')).sort(),
      ['questions', 'sheets/paper/paper-1', 'sheets/paper/paper-2', 'sheets/paper/paper-typed-1']);
    assert.equal(await raw(src), before);
    assert.equal((await exportData(src.hs, opts)).counts.sheets.paper, 3);
    // importData says the same, with what was added before it stopped.
    const again = withStore(backend);
    await again.signIn(); await again.grantDrive();
    await assert.rejects(importData(again, await exportData(src.hs, opts), checkOpts), (e) => e.code === 'import_stopped' && e.partial.checks === 0 && /again/.test(e.message));
  });

  test('eraseSource: a backend store\'s data is gone after a complete move; Google Drive is refused', async (t) => {
    for (const kind of ['memory', 'local-device']) {
      const p = await place(kind, t);
      await fill(p.hs);
      // Erase follows only a move into a lasting place (review EG-R1): this device, under another prefix.
      const dst = await place('local-device', t, 'fictional-target');
      await assert.rejects(eraseSource(p.hs), code('erase_refused'), 'no move, no erase');
      const r = await moveData(p.hs, dst.hs, { ...opts, questions, areaIds });
      assert.equal(r.ok, true);
      assert.equal(r.complete, true);
      assert.deepEqual([r.notMoved, r.leftOut], [[], { checks: 0, pains: 0, sheets: {} }]);
      // A result made by hand, or another store's, allows nothing.
      await assert.rejects(eraseSource(p.hs, { ...r }), code('erase_refused'));
      await assert.rejects(eraseSource(dst.hs, r), code('erase_refused'));
      assert.deepEqual(await eraseSource(p.hs, r), { erased: true });
      await assert.rejects(p.hs.history(), code('sign_in'));
      await p.hs.signIn(); await p.hs.grantDrive();
      const seen = await p.backend.inspect();
      assert.deepEqual([seen.documents, seen.tables], [[], []], kind);
      assert.deepEqual((await exportData(p.hs, opts)).counts, { checks: 0, pains: 0, sheets: { paper: 0 } });
    }
    const g = await place('gdrive', t);
    await fill(g.hs);
    const before = await raw(g);
    const gr = await moveData(g.hs, (await place('memory', t)).hs, { ...opts, questions, areaIds });
    assert.equal(gr.ok, true);
    await assert.rejects(eraseSource(g.hs, gr), code('erase_refused'));
    await assert.rejects(g.hs.eraseStorage(), code('erase_refused'));
    assert.equal(await raw(g), before);
  });

  // Review EM-R2: a move accounts for everything the source keeps, not only what the caller names.
  test('move: a further sheet the caller does not name is left behind: the move is not ok, names it, and erase is refused', async (t) => {
    for (const from of ['memory', 'local-device', 'gdrive']) {
      const src = await place(from, t), dst = await place('local-tab', t);
      await fill(src.hs);
      await src.hs.sheet('diary', [{ id: 'entry', type: 'text', label: 'An entry', confidential: true }])
        .append([{ id: 'diary-1', savedAt: '2026-12-15T09:00:00.000Z', label: LABEL, answers: { entry: 'Fictional diary entry' } }]);
      const r = await moveData(src.hs, dst.hs, { ...opts, questions, areaIds });
      assert.deepEqual(r.mismatches, [], from);
      assert.equal(r.error, null);
      assert.equal(r.complete, false);
      assert.equal(r.ok, false, `${from}: not ok while the diary sheet is left behind`);
      assert.deepEqual(r.notMoved, [{ kind: 'sheet', name: 'diary', reason: 'no_questions' }], from);
      if (from !== 'gdrive') await assert.rejects(eraseSource(src.hs, r), code('erase_refused'));
      assert.equal((await src.hs.sheet('diary', [{ id: 'entry', type: 'text', label: 'An entry', confidential: true }]).list()).length, 1, 'the diary is still there');
    }
  });

  test('move: what the source could not read, and a table no pointer names, make the move not ok', async (t) => {
    const backend = memoryBackend();
    const src = withStore(backend);
    await src.signIn(); await src.grantDrive();
    await fill(src);
    // A table this store does not know, holding a row (as a sheet's former table after a reopen would).
    await backend.table('sheet-paper-0123456789abcdef01234567', ['response_id', 'x']).append([{ response_id: 'old-1', x: 'sealed elsewhere' }]);
    await backend.writeDoc('health-check.notes', { version: 1 });
    const dst = await place('memory', t);
    const r = await moveData(src, dst.hs, { ...opts, questions, areaIds });
    assert.equal(r.ok, false);
    assert.deepEqual(r.notMoved, [
      { kind: 'document', name: 'health-check.notes', reason: 'unknown' },
      { kind: 'table', name: 'sheet-paper-0123456789abcdef01234567', rows: 1, reason: 'unknown' },
    ]);
    await assert.rejects(eraseSource(src, r), code('erase_refused'));
  });

  test('move: a source changed after a complete move is not erased', async (t) => {
    const src = await place('local-device', t), dst = await place('local-device', t, 'fictional-target');
    await fill(src.hs);
    const r = await moveData(src.hs, dst.hs, { ...opts, questions, areaIds });
    assert.equal(r.ok, true);
    // A check saved after the move (another tab, say): it was never moved, so the source is not erased.
    await src.hs.save({ ...users[0], id: 'fictional-after-move', label: 'Fictional check (synthetic)' });
    await assert.rejects(eraseSource(src.hs, r), code('source_changed'));
    assert.equal((await src.hs.history()).length, 4, 'nothing was erased');
    // Moving again takes it, and then the erase is allowed.
    const again = await moveData(src.hs, dst.hs, { ...opts, questions, areaIds });
    assert.equal(again.ok, true);
    assert.deepEqual(again.moved.checks, 1);
    assert.deepEqual(await eraseSource(src.hs, again), { erased: true });
  });

  // Review TC-R1: the target is read again at erase time, inside the source's erase action (TC-N3).
  // The target is device storage under another prefix by default: erase follows only a move into a lasting place
  // (review EG-R1), and two device stores of one prefix are one place (EG-R2).
  const moveForErase = async (t, from = 'local-device', to = 'local-device') => {
    const src = await place(from, t), dst = await place(to, t, 'fictional-target');
    await fill(src.hs);
    const r = await moveData(src.hs, dst.hs, { ...opts, questions, areaIds });
    assert.equal(r.ok, true);
    return { src, dst, r, before: await raw(src) };
  };
  const intact = async (src, before) => {
    assert.equal(await raw(src), before, 'the source is unchanged');
    assert.equal((await src.hs.history()).length, 3, 'nothing was erased');
  };

  test('erase: a target erased after the move refuses target_changed, and the source is intact', async (t) => {
    // Erased and closed: it cannot be read.
    const a = await moveForErase(t);
    await a.dst.hs.eraseStorage();
    await assert.rejects(eraseSource(a.src.hs, a.r), (e) => e.code === 'target_changed' && /cannot be read/.test(e.message));
    await intact(a.src, a.before);
    // Erased, then opened again empty: it reads, but holds none of what was moved.
    await a.dst.hs.signIn(); await a.dst.hs.grantDrive();
    await assert.rejects(eraseSource(a.src.hs, a.r), (e) => e.code === 'target_changed' && /every check/.test(e.message));
    await intact(a.src, a.before);
  });

  test('erase: a row removed from the target after the move refuses target_changed', async (t) => {
    const a = await moveForErase(t);
    await a.dst.hs.history();
    await a.dst.hs.removeChecks([users[1].id]);
    await assert.rejects(eraseSource(a.src.hs, a.r), (e) => e.code === 'target_changed' && /every check/.test(e.message));
    await intact(a.src, a.before);
    // A further sheet's row removed is refused the same way.
    const b = await moveForErase(t, 'memory', 'local-device');
    await b.dst.hs.sheet('paper', paperQs, { typedScore }).remove(['paper-2']);
    await assert.rejects(eraseSource(b.src.hs, b.r), (e) => e.code === 'target_changed' && /paper sheet/.test(e.message));
    await intact(b.src, b.before);
  });

  test('erase: a target signed out or closed refuses target_changed', async (t) => {
    const a = await moveForErase(t);
    await a.dst.hs.signOut();
    await assert.rejects(eraseSource(a.src.hs, a.r), (e) => e.code === 'target_changed' && /cannot be read/.test(e.message) && e.cause?.code === 'sign_in');
    await intact(a.src, a.before);
    // The target's backend closed under it (its tab gone, say).
    const b = await moveForErase(t, 'memory', 'local-device');
    await b.dst.backend.disconnect();
    await assert.rejects(eraseSource(b.src.hs, b.r), code('target_changed'));
    await intact(b.src, b.before);
    // Open again and still holding everything: the erase is allowed.
    await b.dst.hs.signIn(); await b.dst.hs.grantDrive();
    assert.deepEqual(await eraseSource(b.src.hs, b.r), { erased: true });
  });

  test('erase: a move into a tab is never erased from (tab_only_copy), and the source is intact', async (t) => {
    for (const from of ['memory', 'local-device']) {
      const a = await moveForErase(t, from, 'local-tab');
      assert.equal(a.r.complete, true);
      await assert.rejects(eraseSource(a.src.hs, a.r), (e) => e.code === 'tab_only_copy' && /never a safe only copy/.test(e.message));
      await intact(a.src, a.before);
    }
  });

  test('erase: a complete move into device storage is erased from, with both reads inside the erase action', async (t) => {
    for (const [from, to] of [['local-device', 'local-device'], ['memory', 'local-device'], ['local-tab', 'local-device']]) {
      const a = await moveForErase(t, from, to);
      const arrived = body(await exportData(a.dst.hs, opts));
      // The source's queue while the erase runs: a save from this page waits until the erase is done (TC-N3).
      const erasing = eraseSource(a.src.hs, a.r);
      const late = a.src.hs.save({ ...users[0], id: 'fictional-late-save', label: 'Fictional check (synthetic)' });
      assert.deepEqual(await erasing, { erased: true }, `${from} -> ${to}`);
      await assert.rejects(late, code('sign_in'), 'the save waited, and found the store closed');
      const seen = await a.src.backend.inspect().catch(async () => { await a.src.hs.signIn(); await a.src.hs.grantDrive(); return a.src.backend.inspect(); });
      assert.deepEqual([seen.documents, seen.tables], [[], []]);
      assert.deepEqual(body(await exportData(a.dst.hs, opts)), arrived, 'the target is untouched');
      // The same result allows nothing a second time.
      await a.src.hs.signIn(); await a.src.hs.grantDrive();
      await assert.rejects(eraseSource(a.src.hs, a.r), code('erase_refused'));
    }
  });

  // Review EG-R1: memory is not a lasting place, so a move into it never allows an erase.
  test('erase: a move into memory is never erased from (target_not_lasting), and the source is intact', async (t) => {
    for (const from of ['local-device', 'local-tab']) {
      const a = await moveForErase(t, from, 'memory');
      assert.equal(a.r.ok, true);
      await assert.rejects(eraseSource(a.src.hs, a.r), (e) => e.code === 'target_not_lasting' && /memory/.test(e.message) && /closed or reloaded/.test(e.message));
      await intact(a.src, a.before);
    }
  });

  // Review EG-R2: a move between two stores that keep their data in one place is refused before anything is read or
  // written, so no move result exists and no erase can follow.
  test('move: one place as both source and target is refused (same_place), and nothing is written', async (t) => {
    const src = await place('local-device', t);
    await fill(src.hs);
    const before = await raw(src);
    // The same store object as both.
    await assert.rejects(moveData(src.hs, src.hs, { ...opts, questions, areaIds }), (e) => e.code === 'same_place' && /already kept/.test(e.message));
    // Another device store of the same prefix: in one browser, the same storage. Tracked so nothing reaches it.
    const other = await place('local-device', t);
    const touched = [];
    for (const m of ['readDoc', 'writeDoc', 'removeDoc', 'table', 'inspect', 'erase']) {
      const f = other.backend[m];
      other.backend[m] = (...a) => { touched.push(m); return f.apply(other.backend, a); };
    }
    const reads = [];
    for (const m of ['contents', 'history']) {
      const f = src.hs[m];
      src.hs[m] = (...a) => { reads.push(m); return f.apply(src.hs, a); };
    }
    assert.equal(other.hs.place(), 'local-device:fictional-site');
    assert.equal(src.hs.place(), other.hs.place());
    await assert.rejects(moveData(src.hs, other.hs, { ...opts, questions, areaIds }), code('same_place'));
    await assert.rejects(moveData(other.hs, src.hs, { ...opts, questions, areaIds }), code('same_place'));
    assert.deepEqual(touched, [], 'nothing was read from or written to the target');
    assert.deepEqual(reads, [], 'nothing was read from the source');
    assert.equal(await raw(src), before);
    // A memory store's place is its own backend object: two memory stores are two places.
    const m1 = await place('memory', t), m2 = await place('memory', t);
    assert.notEqual(m1.hs.place(), m2.hs.place());
    assert.equal(m1.hs.place(), m1.backend);
    assert.equal((await place('gdrive', t)).hs.place(), null);
  });

  test('erase: a move between two stores later found to be one place is refused (same_place)', async (t) => {
    const a = await moveForErase(t);
    // The target is changed to report the source's place (as two stores that turn out to share one storage).
    a.dst.hs.place = () => a.src.hs.place();
    await assert.rejects(eraseSource(a.src.hs, a.r), code('same_place'));
    await intact(a.src, a.before);
  });

  test('move device (prefix A) -> device (prefix B) is allowed, and so is the erase after it', async (t) => {
    const src = await place('local-device', t, 'fictional-a'), dst = await place('local-device', t, 'fictional-b');
    await fill(src.hs);
    assert.deepEqual([src.hs.place(), dst.hs.place()], ['local-device:fictional-a', 'local-device:fictional-b']);
    const exported = await exportData(src.hs, opts);
    const r = await moveData(src.hs, dst.hs, { ...opts, questions, areaIds });
    assert.equal(r.ok, true);
    assert.deepEqual(await eraseSource(src.hs, r), { erased: true });
    assert.deepEqual(body(await exportData(dst.hs, opts)), body(exported));
    await src.hs.signIn(); await src.hs.grantDrive();
    const seen = await src.backend.inspect();
    assert.deepEqual([seen.documents, seen.tables], [[], []]);
  });

  test('erase: the store refuses a check that is not a function, and a check that throws erases nothing', async (t) => {
    const p = await place('memory', t);
    await fill(p.hs);
    await assert.rejects(p.hs.eraseStorage({ check: 'yes' }), code('configuration'));
    const mine = new Error('fictional refusal');
    await assert.rejects(p.hs.eraseStorage({ check: async () => { await p.hs.history(); throw mine; } }), (e) => e === mine);
    assert.equal((await p.hs.history()).length, 3);
  });

  test('move: Google Drive lists every file of this site in app data, page by page, and leaves other sites\' files alone', async (t) => {
    const src = await place('gdrive', t);
    await fill(src.hs);
    src.fake.log.pageSize = 2;
    // Another site of the same sign-in keeps its own files in the same folder: not this site's to move.
    src.fake.files.set('file-other-1', { name: 'other-site.sheet.diary.json', content: '{}' });
    src.fake.files.set('file-other-2', { name: 'health-check-two-config.json', content: '{}' });
    assert.deepEqual(await src.hs.contents(), { sheets: ['paper'], unknown: [] });
    src.fake.files.set('file-mine-1', { name: 'health-check.notes.json', content: '{}' });
    assert.deepEqual(await src.hs.contents(), { sheets: ['paper'], unknown: [{ kind: 'document', name: 'health-check.notes.json' }] });
  });

  test('export: a note the person typed that starts like a sealed value is their words, not key material (EM-N1)', async (t) => {
    const a = await place('memory', t), b = await place('local-device', t);
    await fill(a.hs, { rows: [paper(1, 'enc3: a fictional note that starts oddly'), paper(2, 'lk1: another fictional one')] });
    const data = await exportData(a.hs, opts);
    assert.equal(data.sheets.paper[0].answers.note, 'enc3: a fictional note that starts oddly');
    assert.deepEqual(keyMaterial(data), []);
    const r = await moveData(a.hs, b.hs, { ...opts, questions, areaIds });
    assert.equal(r.ok, true);
    assert.deepEqual(body(await exportData(b.hs, opts)), body(data));
  });

  test('a move needs two different stores, and an export needs a store that says where it keeps data', async (t) => {
    const p = await place('memory', t);
    await assert.rejects(moveData(p.hs, p.hs, opts), code('same_place'));
    await assert.rejects(moveData(p.hs, null, opts), code('configuration'));
    await assert.rejects(exportData({ ...p.hs, kind: undefined }, opts), code('configuration'));
    await assert.rejects(exportData(p.hs, { ...opts, site: 'Not a slug' }), code('configuration'));
    await assert.rejects(exportData(p.hs, { ...opts, sheets: [{ name: 'pains', questions: paperQs }] }), code('configuration'));
  });
});
