// The health store's place over a storage backend (backend.mjs), API v0.10: the same interface drive-store.mjs uses on
// GoogleStore, so the visit's actions (createHealthStore({ backend })) run unchanged over any contract backend. Design:
// Site__Agent__Health site/factory/dinis-cruz/cl-8/health.template/designs/2026-12-19-storage-two-backends.md, section 2
// and the addendum (device and tab storage plug in here next). GoogleStore and the Google Drive path are not changed.
//
// What maps to what:
//   app data files   documents, named as storeFiles(prefix) names them without ".json" (backendDocs below):
//                    health-check-config.json -> health-check-config, health-check.questions.json ->
//                    health-check.questions, a further sheet's pointer health-check.sheet.<name>.json ->
//                    health-check.sheet.<name>
//   spreadsheets     tables: the answers, the pains, each further sheet. A pointer document names each one's table
//                    ({ version: 1, table }), made on the first write with writeDoc's expect null, so two tabs that set
//                    up at once both use the one written first. The table's name ("answers-", "pains-" or
//                    "sheet-<name>-", then 24 random hex digits) is what every cell is bound to, in the place of the
//                    spreadsheet id: the contract gives a table its own id only at its first append, after the first
//                    row must already be encrypted, so the name chosen at set-up plays that part. A row copied into
//                    another table does not open.
//   the pains table  a backend table's first column is a unique row id, and a check has one pains row per entry, so
//                    the pains table has one more column before PAIN_COLUMNS: row_id, "<check_id>_<entry>". It is
//                    checked on every read and taken off before the rows go back to pain-store.mjs.
//   modifiedTime     the document's version: readQuestionOverrides, readDevices and readGrants give it, and a write
//                    with { expect } is refused with code 'changed' when another tab or device wrote since.
//
// Sign-in: there is no account. signIn(), autoSignIn() and resume() open the backend (connect) and record a local
// user, { local: true }; keyOwner is LOCAL_OWNER, never a Google sub; Drive access is held from the sign-in on, so
// grantDrive() asks nothing. Agent grants and report sharing are refused as when they are off on a site: grants are
// never written (writeGrants and loadDataKeyBytes: code 'agent_access_off'), sharing is code 'disabled'.
// The data key is kept as Drive keeps it in app data today: the record crypto.mjs createDataKey makes, in a document.
// Wrapping it for local storage at rest is the local backend's step (design addendum A4).
//
// No network, no fetch and no browser storage here: everything goes through the backend. This module reads nothing
// on its own: a backend kept on a device keeps what it keeps; a cache would only hide another tab's write.
import { toRow, fromRow, headerRow, storeFiles, sheetFile, sheetQuestions, sheetTitle, checkSheetRow, checkSheetRows,
  sheetTypedScore, sealedRow, readSealed, questionsText, keysRecord, devicesText, grantsText, inspection, storeContents, StoreError,
  STORE_PREFIX, PAIN_COLUMNS, RESPONSE_LABEL } from './store.mjs';
import { isEncrypted, importDataKey } from './crypto.mjs';
import { BackendError, checkBackend, checkName, checkColumns } from './backend.mjs';

// Whose data this is over a backend: one person, on this device or in this tab. Never a Google account's sub.
export const LOCAL_OWNER = 'local';
// The pains table's columns over a backend (see the top of this file).
export const PAIN_TABLE_COLUMNS = Object.freeze(['row_id', ...PAIN_COLUMNS]);

const invalidRecord = () => {
  throw new StoreError('The saved Health Check data is incomplete or has changed. Check it before trying again.', { code: 'invalid_record' });
};
const sheetChanged = () => {
  throw new StoreError('This sheet was set up again from another tab or device since this page opened it. Reload the page, then try again.', { code: 'sheet_changed' });
};
const refused = (code, message) => { throw new StoreError(message, { code }); };
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(id);
// A table name a pointer may name: the kind (a backend or sheet name, taken literally: a dot in it matches only a dot,
// cl-8.security's note on 2c), a hyphen, then 24 hex digits.
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const pointerPattern = (kind) => new RegExp(`^${escapeRegExp(kind)}-[0-9a-f]{24}$`);
const randomHex = (bytes) => [...globalThis.crypto.getRandomValues(new Uint8Array(bytes))].map(b => b.toString(16).padStart(2, '0')).join('');

// The document names for a site's prefix: storeFiles(prefix) without ".json", each a valid backend name. A prefix the
// backend cannot name (one starting with a digit) is code 'configuration'.
export function backendDocs(prefix = STORE_PREFIX) {
  const files = storeFiles(prefix);
  const out = {};
  for (const [k, file] of Object.entries(files)) out[k] = docName(file);
  return Object.freeze(out);
}
function docName(file) {
  const name = file.replace(/\.json$/, '');
  try { return checkName(name); }
  catch { throw new StoreError(`${file} cannot be kept in this storage: a name must start with a letter and be at most 64 characters`, { code: 'configuration' }); }
}

// A backend's refusal as a StoreError, so drive-store.mjs reads one kind of error. The backend's error stays as cause.
const RECORD_CODES = ['bad_name', 'bad_columns', 'bad_row', 'bad_value', 'duplicate_row', 'missing_row', 'columns_differ'];
function fromBackend(err) {
  if (!(err instanceof BackendError)) return err;
  const code = err.code === 'not_connected' ? 'not_signed_in' : RECORD_CODES.includes(err.code) ? 'invalid_record' : err.code;
  return new StoreError(err.message, { code, ...(err.status !== undefined ? { status: err.status } : {}) });
}

export class BackendStore {
  #answers = null; // the answers table's name, from its pointer document
  #wrappedKey = null;
  #dataKeyCreated = null;
  #imported = null; // { raw, key }: the data key record last imported, so the same record is imported once

  // config: the site's config, as GoogleStore takes it (storePrefix, responseLabel, productName). backend: a contract
  // backend (backend.mjs checkBackend).
  constructor(config = {}, { questions, backend } = {}) {
    try { checkBackend(backend); } catch (err) { throw new StoreError(err.message, { code: 'configuration' }); }
    this.mode = 'backend';
    this.backend = backend;
    this.config = { ...config };
    this.docs = backendDocs(config.storePrefix ?? STORE_PREFIX);
    this.responseLabel = config.responseLabel === undefined ? RESPONSE_LABEL : config.responseLabel;
    if (this.responseLabel !== null && (!(this.responseLabel instanceof RegExp) || this.responseLabel.global || this.responseLabel.sticky)) {
      throw new StoreError('responseLabel must be null or a regular expression without the g or y flag', { code: 'configuration' });
    }
    this.questions = questions || [];
    this.header = headerRow(this.questions);
    try { checkColumns(this.header); } catch { throw new StoreError('a question id cannot be a column in this storage: use lower case letters, digits and _', { code: 'configuration' }); }
    this.user = null;
    this.key = null;
    this.driveGranted = false;
    this.unusedSheets = []; // GoogleStore's list of spreadsheets made in vain; a pointer written with expect null makes none
  }
  get needsSignIn() { return false; }
  get hasSheet() { return this.#answers !== null; }
  get sheetId() { if (!this.#answers) refused('drive_not_granted', 'no table yet: open the storage first'); return this.#answers; }
  get keyOwner() { if (!this.user) refused('not_signed_in', 'open the storage first'); return LOCAL_OWNER; }
  get dataKeyCreated() { return this.#dataKeyCreated; }
  get storePrefix() { return this.config.storePrefix ?? STORE_PREFIX; }
  #needUser() { if (!this.user) refused('not_signed_in', 'open the storage first'); }
  #needDrive() { this.#needUser(); if (!this.driveGranted) refused('drive_not_granted', 'open the storage first'); }

  async #b(fn) {
    try { return await fn(); } catch (err) { throw fromBackend(err); }
  }
  #table(name, columns) {
    try { return this.backend.table(name, columns); } catch (err) { throw fromBackend(err); }
  }
  #doc(name) { return this.#b(() => this.backend.readDoc(name)); }

  // No account and no window: open the backend and record the local user. Drive access, in GoogleStore's words, comes
  // with it (one step), so grantDrive() asks nothing. interactive is true only for signIn(), inside a tap (the contract;
  // review BS-R2): autoSignIn() and resume() open with interactive false, and resume() passes its signal on.
  async #open(interactive, signal) {
    this.#reset();
    await this.#b(() => this.backend.connect(signal ? { interactive, signal } : { interactive }));
    this.user = { local: true };
    this.driveGranted = true;
    return { local: true };
  }
  signIn() { return this.#open(true); }
  autoSignIn() { return this.#open(false); }
  async resume({ signal } = {}) {
    if (signal?.aborted) return null;
    return this.#open(false, signal);
  }
  async grantDrive({ create = true } = {}) {
    this.#needUser();
    this.driveGranted = true;
    if (create) await this.ensureSpreadsheet();
    else await this.refreshSpreadsheet();
    return [];
  }
  // Ends the session and closes the backend; what it keeps stays kept.
  async signOut() {
    this.#reset();
    try { await this.backend.disconnect(); } catch { /* closed already */ }
  }
  endSession() { this.#reset(); }
  forgetIdentity() { this.dropCache(); }
  // Nothing is cached here (see the top of this file): kept for drive-store.mjs, which calls it after a stale error.
  dropCache() { this.#imported = null; }
  #reset() {
    this.user = null; this.key = null; this.driveGranted = false;
    this.#answers = null; this.#wrappedKey = null; this.#dataKeyCreated = null; this.#imported = null;
  }
  useKey(key) { this.key = key; }

  // A pointer document: { version: 1, table, ...extra }, the table named kind-<24 hex>. Made only with create, with
  // writeDoc's expect null: when another tab wrote one first, that one is used. -> the table's name, or null.
  async #pointed(doc, kind, create, extra = {}) {
    const pattern = pointerPattern(kind);
    const valid = (v) => {
      if (!v || typeof v !== 'object' || Array.isArray(v) || v.version !== 1 || typeof v.table !== 'string' || !pattern.test(v.table) ||
          Object.entries(extra).some(([k, x]) => v[k] !== x)) invalidRecord();
      return v.table;
    };
    const read = await this.#doc(doc);
    if (read) return valid(read.value);
    if (!create) return null;
    try { await this.#b(() => this.backend.writeDoc(doc, { version: 1, table: `${kind}-${randomHex(12)}`, ...extra }, { expect: null })); }
    catch (err) { if (err?.code !== 'changed') throw err; }
    const back = await this.#doc(doc);
    if (!back) invalidRecord();
    return valid(back.value);
  }

  // The answers table, from its pointer (the config document). One that names another table than this session read
  // is a changed record, as in GoogleStore.
  async refreshSpreadsheet() {
    this.#needDrive();
    const table = await this.#pointed(this.docs.config, 'answers', false);
    if (this.hasSheet && table !== this.#answers) invalidRecord();
    if (table) this.#answers = table;
  }
  async ensureSpreadsheet() {
    this.#needDrive();
    await this.refreshSpreadsheet();
    if (this.hasSheet) return;
    if (await this.loadKey() || await this.#doc(this.docs.dataKey)) invalidRecord();
    this.#answers = await this.#pointed(this.docs.config, 'answers', true);
  }
  #answersTable() { return this.#table(this.sheetId, this.header); }

  async saveResponse(resp, { encryptAll = false } = {}) {
    this.#needDrive();
    const cells = await toRow(this.questions, resp, this.key, this.sheetId, { encryptAll });
    const row = Object.fromEntries(this.header.map((h, i) => [h, String(cells[i])]));
    await this.#b(() => this.#answersTable().append([row]));
    return { updatedRange: 'answers: one row appended' };
  }
  // As GoogleStore.listResponses: the key in use is read once the rows are there.
  async listResponses({ olderBefore = null } = {}) {
    this.#needUser();
    if (!this.driveGranted) return [];
    await this.refreshSpreadsheet();
    if (!this.hasSheet) return [];
    const rows = await this.#b(() => this.#answersTable().list());
    const out = [];
    for (const r of rows) {
      const full = this.questions.some(q => !q.confidential && isEncrypted(r[q.id]));
      if (this.questions.some(q => (full || q.confidential) && !isEncrypted(r[q.id]))) invalidRecord();
      const cells = this.header.map((h) => r[h] ?? '');
      try { out.push(await fromRow(this.questions, this.header, cells, this.key, this.sheetId)); }
      catch (err) {
        if (err.code !== 'cell_open_failed' || !(olderBefore > Date.parse(r.saved_at))) throw err;
        out.push({ ...(await fromRow(this.questions, this.header, cells, null, this.sheetId)), older: true });
      }
    }
    return out;
  }
  // The stored names and cells, as GoogleStore's inspection gives them, without G17's _row column (the shape DemoStore's
  // twin sheet has: store.mjs inspection with demo true). Never key material.
  async inspectStorage() {
    this.#needDrive();
    try {
      await this.refreshSpreadsheet();
      const dataKey = Boolean(await this.#doc(this.docs.dataKey));
      const hasKey = dataKey || Boolean(await this.#doc(this.docs.key));
      const keyFile = dataKey ? this.docs.dataKey : this.docs.key;
      if (!this.hasSheet) return inspection(this.questions, null, [], hasKey, true, keyFile, this.docs.config, this.responseLabel);
      const rows = await this.#b(() => this.#answersTable().list());
      return inspection(this.questions, this.sheetId, [this.header, ...rows.map(r => this.header.map(h => r[h]))], hasKey, true, keyFile, this.docs.config, this.responseLabel);
    } catch (err) {
      if (err.code === 'invalid_record') invalidRecord();
      if (err.code === 'timeout') throw err;
      throw new StoreError('Could not inspect the stored check.', { code: 'inspection_failed', status: err.status });
    }
  }
  // Everything this backend keeps, by name (review EM-R2), from its inspect(): every document is this site's (a backend
  // holds one site's data), so a document this store does not know is unknown; a table that no pointer names (the
  // answers, the pains, a further sheet) and that holds rows, such as a sheet's former table after a reopen, is
  // unknown too. -> { sheets, unknown: [{ kind: 'document', name } | { kind: 'table', name, rows }] }
  async contents() {
    this.#needDrive();
    const seen = await this.#b(() => this.backend.inspect());
    const out = storeContents(seen.documents.map(d => d.name), this.storePrefix, { suffix: '' });
    const pointers = [this.docs.config, this.docs.painConfig, ...out.sheets.map(n => docName(sheetFile(n, this.storePrefix)))];
    const named = new Set();
    for (const doc of pointers) {
      const table = (await this.#doc(doc))?.value?.table;
      if (typeof table === 'string') named.add(table);
    }
    for (const t of seen.tables) if (!named.has(t.name) && t.rows > 0) out.unknown.push({ kind: 'table', name: t.name, rows: t.rows });
    return out;
  }
  // A spreadsheet's look (GoogleStore.formatSheet): a table has none, so there is nothing to do.
  async formatSheet() { this.#needDrive(); }

  // The older passphrase-wrapped key: never written over a backend, read and checked as GoogleStore checks it.
  async loadKey() {
    this.#needDrive();
    const blob = (await this.#doc(this.docs.key))?.value ?? null;
    if (this.#wrappedKey && this.#wrappedKey !== blob?.wrappedKey) invalidRecord();
    if (blob) {
      if (!this.hasSheet || blob.version !== 2 || !blob.wrappedKey || !blob.kdf || !blob.wrap) invalidRecord();
      this.#wrappedKey = blob.wrappedKey;
    }
    return blob;
  }
  async loadDataKey() {
    this.#needDrive();
    const record = (await this.#doc(this.docs.dataKey))?.value ?? null;
    this.#dataKeyCreated = null;
    if (!record) return null;
    if (!this.hasSheet) invalidRecord();
    let key;
    if (this.#imported && typeof record.raw === 'string' && this.#imported.raw === record.raw) key = this.#imported.key;
    else {
      try { key = await importDataKey(record); } catch { invalidRecord(); }
      this.#imported = { raw: record.raw, key };
    }
    const created = typeof record.created === 'string' ? Date.parse(record.created) : NaN;
    if (Number.isFinite(created)) this.#dataKeyCreated = created;
    return key;
  }
  // Written once (expect null: never over another), then read back.
  async saveDataKey(record) {
    this.#needDrive();
    if (!this.hasSheet) invalidRecord();
    try { await this.#b(() => this.backend.writeDoc(this.docs.dataKey, record, { expect: null })); }
    catch (err) { if (err?.code === 'changed') invalidRecord(); throw err; }
    if ((await this.#doc(this.docs.dataKey))?.value?.raw !== record.raw) invalidRecord();
  }
  // Agent grants are off over a backend: the data key's bytes never leave.
  async loadDataKeyBytes() { refused('agent_access_off', 'agent access is off in this storage'); }

  // Rows of an older account that the data key cannot open, saved before it was created (GoogleStore.removeOlderRows).
  async removeOlderRows() {
    this.#needDrive();
    const created = this.#dataKeyCreated;
    if (!this.key || !Number.isFinite(created)) invalidRecord();
    await this.refreshSpreadsheet();
    if (!this.hasSheet) return 0;
    const table = this.#answersTable();
    const remove = [];
    for (const r of await this.#b(() => table.list())) {
      const full = this.questions.some(q => !q.confidential && isEncrypted(r[q.id]));
      if (this.questions.some(q => (full || q.confidential) && !isEncrypted(r[q.id]))) invalidRecord();
      try { await fromRow(this.questions, this.header, this.header.map(h => r[h] ?? ''), this.key, this.sheetId); }
      catch (err) {
        if (err.code !== 'cell_open_failed' || !(created > Date.parse(r.saved_at))) invalidRecord();
        remove.push(r.response_id);
      }
    }
    if (!remove.length) return 0;
    await this.#b(() => table.remove(remove));
    return remove.length;
  }
  async removeWrappedKey() {
    this.#needDrive();
    if (!await this.#doc(this.docs.key)) return false;
    if (!await this.#doc(this.docs.dataKey)) invalidRecord();
    await this.#b(() => this.backend.removeDoc(this.docs.key));
    this.#wrappedKey = null;
    if (await this.#doc(this.docs.key)) invalidRecord();
    return true;
  }
  // Whole checks and their pains rows (GoogleStore.removeChecks): each id one row that opens; pains go first. A
  // backend removes a set of rows all at once or not at all.
  async removeChecks(ids) {
    this.#needDrive();
    if (!Array.isArray(ids) || !ids.length || ids.some(id => !validId(id)) || new Set(ids).size !== ids.length) invalidRecord();
    if (!this.key) invalidRecord();
    await this.refreshSpreadsheet();
    if (!this.hasSheet) invalidRecord();
    const table = this.#answersTable();
    const body = await this.#b(() => table.list());
    for (const id of ids) {
      const rows = body.filter(r => r.response_id === id);
      if (rows.length !== 1) invalidRecord();
      try { await fromRow(this.questions, this.header, this.header.map(h => rows[0][h] ?? ''), this.key, this.sheetId); } catch { invalidRecord(); }
    }
    const painId = await this.painSheetId(false);
    if (painId) {
      const pains = this.#table(painId, PAIN_TABLE_COLUMNS);
      const gone = (await this.#b(() => pains.list())).filter(r => ids.includes(r.check_id)).map(r => r.row_id);
      if (gone.length) await this.#b(() => pains.remove(gone));
    }
    await this.#b(() => table.remove(ids));
    return ids.length;
  }

  // The pains table (pain-store.mjs): its name, made on the first write only.
  async painSheetId(create = false) {
    this.#needDrive();
    return this.#pointed(this.docs.painConfig, 'pains', create);
  }
  // rows: pain-store.mjs's, cells already encrypted. The pointer is read again first, as GoogleStore does.
  async appendPainRows(id, rows) {
    this.#needDrive();
    if (await this.painSheetId(false) !== id) sheetChanged();
    const keyed = rows.map(r => ({ row_id: `${r.check_id}_${r.entry}`, ...r }));
    await this.#b(() => this.#table(id, PAIN_TABLE_COLUMNS).append(keyed));
  }
  async readPainRows(id) {
    this.#needDrive();
    const rows = await this.#b(() => this.#table(id, PAIN_TABLE_COLUMNS).list());
    return rows.map(({ row_id: rowId, ...r }) => {
      if (rowId !== `${r.check_id}_${r.entry}`) invalidRecord();
      return r;
    });
  }

  // The person's own questions (B10): a document, versioned; a write with expect refuses with 'changed'.
  async readQuestionOverrides({ withVersion = false } = {}) {
    this.#needDrive();
    const read = await this.#doc(this.docs.questions);
    const doc = read ? read.value : null;
    if (doc !== null && (typeof doc !== 'object' || Array.isArray(doc))) invalidRecord();
    return withVersion ? { doc, version: doc === null ? null : read.version } : doc;
  }
  async writeQuestionOverrides(doc, { expect } = {}) {
    this.#needDrive();
    await this.#write(this.docs.questions, JSON.parse(questionsText(doc)), expect, 'Your questions file was changed in another tab or on another device since it was read.');
    return { saved: true };
  }
  async #write(name, value, expect, changed) {
    try { await this.#b(() => this.backend.writeDoc(name, value, expect === undefined ? {} : { expect })); }
    catch (err) { if (err?.code === 'changed') refused('changed', changed); throw err; }
  }
  // The person's key pairs (B2): written once; when another tab wrote first, its record is kept and returned.
  async readPersonKeys() {
    this.#needDrive();
    const read = await this.#doc(this.docs.personKeys);
    return read ? keysRecord(read.value) : null;
  }
  async writePersonKeys(record) {
    this.#needDrive();
    keysRecord(record);
    try { await this.#b(() => this.backend.writeDoc(this.docs.personKeys, record, { expect: null })); }
    catch (err) { if (err?.code !== 'changed') throw err; }
    const kept = await this.readPersonKeys();
    if (!kept) invalidRecord();
    return kept;
  }
  async readDevices({ withVersion = false } = {}) { return this.#readList(this.docs.devices, withVersion); }
  async writeDevices(doc, { expect } = {}) {
    this.#needDrive();
    await this.#write(this.docs.devices, JSON.parse(devicesText(doc)), expect, 'Your device list was changed in another tab or on another device since it was read.');
    return { saved: true };
  }
  async #readList(name, withVersion) {
    this.#needDrive();
    const read = await this.#doc(name);
    const doc = read ? read.value : null;
    if (doc !== null && (typeof doc !== 'object' || Array.isArray(doc))) invalidRecord();
    return withVersion ? { doc, version: doc === null ? null : read.version } : doc;
  }
  // Grants (B6) are off over a backend: a list there is read, never made (as GoogleStore with agent access off).
  async grantsExist() { this.#needDrive(); return Boolean(await this.#doc(this.docs.grants)); }
  async readGrants({ withVersion = false } = {}) { return this.#readList(this.docs.grants, withVersion); }
  async writeGrants(doc, { expect } = {}) {
    this.#needDrive();
    const value = JSON.parse(grantsText(doc));
    if (!await this.#doc(this.docs.grants)) refused('agent_access_off', 'agent access is off in this storage');
    await this.#write(this.docs.grants, value, expect, 'Your grants list was changed in another tab or on another device since it was read.');
    return { saved: true };
  }
  // Report sharing needs Google Drive: refused as on a site without sharing.
  async shareSnapshot() { refused('disabled', 'sharing is not offered in this storage'); }
  async revokeShare() { refused('disabled', 'sharing is not offered in this storage'); }

  // A further sheet (B13): GoogleStore.openSheet's handle over a table, its pointer the document
  // <prefix>.sheet.<name>. Every answer an enc3 cell bound to the table's name, the row id, the question id and saved_at.
  openSheet(name, questions, { title, typedScore } = {}) {
    this.#needUser();
    const qs = sheetQuestions(questions);
    const typed = sheetTypedScore(typedScore, qs);
    const carrier = typed ? qs[0].id : null;
    const file = docName(sheetFile(name, this.storePrefix));
    const named = sheetTitle(name, title, this.config);
    const header = headerRow(qs);
    try { checkColumns(header); } catch { refused('configuration', 'a question id cannot be a column in this storage: use lower case letters, digits and _'); }
    let known = null;
    const formerIds = [];
    const resolve = async (create) => {
      const got = await this.#pointed(file, `sheet-${name}`, create && known === null, { sheet: name });
      if (known !== null && got !== known) sheetChanged();
      if (got) known = got;
      return got;
    };
    const table = (id) => this.#table(id, header);
    const read = async (id, key) => {
      const rows = await this.#b(() => table(id).list());
      return readSealed(qs, header, rows.map((r) => header.map((h) => r[h] ?? '')), (cells) => fromRow(qs, header, cells, key, id));
    };
    const rowsOf = async (id, resps) => {
      const out = [];
      for (const resp of resps) {
        const cells = await toRow(qs, resp, this.key, id, { sealed: true, carrier });
        out.push(Object.fromEntries(header.map((h, i) => [h, String(cells[i])])));
      }
      return out;
    };
    return Object.freeze({
      name, file, title: named, questions: qs, typedScore: typed,
      find: async () => { this.#needDrive(); return resolve(false); },
      save: async (resp) => {
        this.#needDrive();
        checkSheetRow(qs, resp, typed);
        if (!this.key) refused('key_needed', 'the data key is needed first');
        const id = await resolve(true);
        const rows = await rowsOf(id, [resp]);
        await this.#b(() => table(id).append(rows));
        return { sheetId: id, updatedRange: `${name}: one row appended` };
      },
      append: async (resps) => {
        this.#needDrive();
        checkSheetRows(qs, resps, typed);
        if (!this.key) refused('key_needed', 'the data key is needed first');
        const id = await resolve(true);
        const rows = await rowsOf(id, resps);
        await this.#b(() => table(id).append(rows));
        return { sheetId: id, updatedRange: `${name}: ${rows.length} ${rows.length === 1 ? 'row' : 'rows'} appended` };
      },
      list: async () => {
        this.#needUser();
        if (!this.driveGranted) return [];
        const id = await resolve(false);
        return id ? read(id, this.key) : [];
      },
      reopen: async () => {
        this.#needDrive();
        const got = await this.#pointed(file, `sheet-${name}`, false, { sheet: name });
        if (!got) sheetChanged();
        const changed = known !== null && got !== known;
        if (changed && !formerIds.includes(known)) formerIds.push(known);
        const at = formerIds.indexOf(got);
        if (at >= 0) formerIds.splice(at, 1);
        known = got;
        return { id: known, changed };
      },
      former: async () => {
        this.#needDrive();
        const out = [];
        for (const id of formerIds) {
          try { out.push({ id, rows: await read(id, this.key) }); }
          catch (err) {
            if (err?.code === 'not_signed_in' || err?.code === 'timeout') throw err;
            out.push({ id, error: err?.code || 'request' });
          }
        }
        return out;
      },
      remove: async (ids) => {
        this.#needDrive();
        if (!Array.isArray(ids) || !ids.length || ids.some(id => !validId(id)) || new Set(ids).size !== ids.length || !this.key) invalidRecord();
        const id = await resolve(false);
        if (!id) invalidRecord();
        const body = await this.#b(() => table(id).list());
        for (const rid of ids) {
          const rows = body.filter(r => r.response_id === rid);
          if (rows.length !== 1) invalidRecord();
          const cells = header.map((h) => rows[0][h] ?? '');
          sealedRow(qs, header, cells);
          try { await fromRow(qs, header, cells, this.key, id); } catch { invalidRecord(); }
        }
        await this.#b(() => table(id).remove(ids));
        return ids.length;
      },
    });
  }
}
