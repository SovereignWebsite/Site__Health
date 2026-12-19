// "On this device": the local storage backend (API v0.10, backend.mjs contract). Design: Site__Agent__Health
// site/factory/dinis-cruz/cl-8/health.template/designs/2026-12-19-storage-two-backends.md, section 3 and addendum A3,
// A4, A6. Dinis, 19 Dec 2026: "the in memory option should be tab-storage vs device storage (survives tab change and
// browser restart), with device storage the default of the local storage option. Yes, encrypted with PKI generated
// locally (private key never exposed). No paraphrase for now."
//
// localBackend({ kind, prefix, idb, session, storage, now }) -> a contract backend. Two kinds:
//   'device' (the default, id 'local-device')  the browser's database (IndexedDB), database "<prefix>-local-data" with
//              object stores "docs", "tables" and "keys". Survives closing the tab and restarting the browser.
//   'tab'    (id 'local-tab')                   the tab's session storage, items "<prefix>.local.*". Survives a reload
//              of the tab; closing the tab normally removes it (a reopened tab may bring it back: see the sweep below). Its key pair is in IndexedDB, database "<prefix>-local-tabs",
//              object store "keys", under a random tab id that only this tab's session storage holds.
//
// Encryption at rest (addendum A4). On first connect the browser makes an ECDH P-256 key pair whose private half is
// NON-EXTRACTABLE: it is kept as a CryptoKey object in IndexedDB (stored by structured clone, as device-key.mjs keeps
// the device's signing key) and is never exported, printed, sent or written anywhere else. It also makes a random
// 256-bit AES-GCM storage key, kept only wrapped to the public half (person-keys.mjs wrapTo, context
// LOCAL_STORAGE_CONTEXT) beside the data: in the device record of the "keys" store, or in the tab's session storage
// item "<prefix>.local.key". Each connect unwraps it into memory (unwrapWith) as a non-extractable AES key; disconnect()
// forgets it. Every document value and every row is sealed with it: AES-GCM, a fresh 12-byte IV, and additional data
// naming its place (this module's version, the kind, the prefix, then "doc", the name and the version, or "row", the
// table name and the row id), so a sealed value moved to another place does not open. What stays clear at rest:
// document names and versions, table names, their ids and columns (the schema, from the site's questions), row ids
// (so remove and the duplicate check work inside one transaction), the tab id, the public key and timestamps. Every
// cell, including the health store's clear columns (saved_at, label) and its data key record, is sealed.
//
// What this protects, to be said on the page (review LB-R1): no script can export the private key, and what is kept
// is sealed, so a look at the stored values (the browser's developer tools, or another reader of this site's storage)
// shows nothing readable. It does NOT protect a copy of the browser profile or a disk backup: the non-extractable key
// is kept in the same profile's IndexedDB, so such a copy carries the key with the data. Nor does it protect from
// script running on this site's page, or from someone using this same browser profile, which can use the key.
//
// Tab kind, the sweep: a closed tab's session storage is gone but its key pair stays in IndexedDB, so each tab-kind
// connect deletes the key pairs of OTHER tabs of this prefix not seen for SWEEP_AFTER_MS (7 days). A tab notes that it
// was seen at connect and, while connected, at most once an hour on use; while it holds its key pair in memory it puts
// it back if another tab swept it. So a tab loses its data only if it is not used for 7 days, another tab of this site
// connects meanwhile, and the idle tab is then reloaded (or discarded by the browser and restored) before its next use:
// its storage key then no longer unwraps and connect fails with 'refused'. A tab restored after closing (the
// browser's "reopen closed tab" brings its session storage back) can open its data only until it is swept.
//
// Failures are BackendErrors (backend.mjs): storage full -> 'quota'; IndexedDB or session storage missing, blocked or
// failing -> 'unavailable'; a storage key that will not unwrap (its key pair is gone or unusable), or data whose key is
// gone -> 'refused'. After a 'refused' connect, erase() still works, so the page can offer to remove what can no longer
// be opened; nothing else does. 'refused' means only that: the key is gone (review LB-R2).
// A value that will not open on a read (review LB-R2): the device record is read again. Another tab erased this
// storage and set it up again since this backend opened its key: the old key is dropped and the read is tried once
// more with the new one (it then succeeds); if the storage changes again meanwhile, 'changed'. The key pair is gone:
// 'refused'. The key is still the one in use: that one value was changed or moved, 'bad_value' for a document and
// 'bad_row' for a row (the health store reads both as a changed record, invalid_record), never 'refused', so the page
// does not offer to erase everything over one damaged value. A record kept in a shape this module never writes is
// 'bad_value' or 'bad_row' too.
//
// Persistence (device kind): a connect inside a tap (connect({ interactive: true })) asks the browser once per backend to
// keep the data (navigator.storage.persist()), waiting at most PERSIST_WAIT_MS (Firefox may ask the person and answer
// late); a connect at page load (interactive false, as resume() makes) never asks, so no prompt appears unasked
// (review LB-R3). where().persisted is true, false, or null while unknown. Its failure never fails connect. The tab
// kind never asks.
//
// No network and no fetch. Nothing is written to the browser but the database(s) and session storage items above.
import { BackendError, checkBackend, checkName, checkColumns, checkRows, checkSignal, docText, ROW_ID } from './backend.mjs';
import { wrapTo, unwrapWith, exportedJwk, checkJwk } from './person-keys.mjs';
import { toBase64, fromBase64 } from './crypto.mjs';
import { STORE_PREFIX } from './store.mjs';

export const LOCAL_KINDS = Object.freeze(['device', 'tab']);
export const LOCAL_STORAGE_CONTEXT = 'health-check/local-storage/v1';
export const SWEEP_AFTER_MS = 7 * 24 * 60 * 60 * 1000;
export const TOUCH_EVERY_MS = 60 * 60 * 1000;
export const PERSIST_WAIT_MS = 1500;
const SEALED = 'lk1:';
const PLACE = 'health-check/local/v1';
const PREFIX = /^[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)*$/;
const DOCS = 'docs', TABLES = 'tables', KEYS = 'keys', DEVICE_RECORD = 'device';
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };
const GONE = 'The data kept here can no longer be opened: the key that locked it is no longer in this browser. It can only be erased.';

export const localDataDatabase = (prefix) => `${prefix}-local-data`;
export const localTabKeysDatabase = (prefix) => `${prefix}-local-tabs`;

const fail = (code, message) => { throw new BackendError(code, message); };
const enc = new TextEncoder(), dec = new TextDecoder();
const subtle = () => globalThis.crypto.subtle;
const hex = (n) => [...globalThis.crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// A browser failure as a BackendError: a full store is 'quota', anything else 'unavailable'. A BackendError stays.
function asBackend(err) {
  if (err instanceof BackendError) return err;
  if (err?.name === 'QuotaExceededError' || err?.code === 22) return new BackendError('quota', 'This browser has no more room for this site\'s data.');
  return new BackendError('unavailable', 'This browser\'s storage could not be used here.');
}
const guarded = async (fn) => { try { return await fn(); } catch (err) { throw asBackend(err); } };

// ---- IndexedDB, one short-lived connection per call (as device-key.mjs), so another tab's erase is never blocked.
function openDb(idb, name, stores) {
  return new Promise((ok, no) => {
    let r;
    try { r = idb.open(name, 1); } catch (err) { no(err); return; }
    let blocked = false;
    r.onupgradeneeded = () => { const db = r.result; for (const s of stores) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s); };
    r.onsuccess = () => {
      const db = r.result;
      if (blocked) { db.close(); return; }
      db.onversionchange = () => db.close();
      ok(db);
    };
    r.onerror = () => no(r.error);
    r.onblocked = () => { blocked = true; no(new Error('blocked')); };
  });
}
// One transaction: body({ store, get, all, done }) runs at once; get/all call back inside the transaction, so checks and
// writes made in their callbacks are one atomic step. A throw aborts the transaction (nothing is kept) and is the
// result; else -> what done() was given.
async function inTx(idb, dbName, stores, names, mode, body) {
  const db = await openDb(idb, dbName, stores);
  try {
    return await new Promise((ok, no) => {
      let t, out, failure;
      try { t = db.transaction(names, mode); } catch (err) { no(err); return; }
      const step = (fn) => (...a) => {
        if (failure) return;
        try { fn(...a); } catch (err) { failure = err; try { t.abort(); } catch { /* aborted already */ } }
      };
      const get = (store, key, then) => { const r = t.objectStore(store).get(key); r.onsuccess = step(() => then(r.result)); };
      const all = (store, then) => {
        const s = t.objectStore(store), keys = s.getAllKeys();
        keys.onsuccess = step(() => { const values = s.getAll(); values.onsuccess = step(() => then(keys.result.map((k, i) => [k, values.result[i]]))); });
      };
      t.oncomplete = () => (failure ? no(failure) : ok(out));
      t.onabort = () => no(failure ?? t.error ?? new Error('aborted'));
      step(() => body({ store: (n) => t.objectStore(n), get, all, done: (v) => { out = v; } }))();
    });
  } finally { db.close(); }
}
function dropDb(idb, name) {
  return new Promise((ok) => {
    let r;
    try { r = idb.deleteDatabase(name); } catch { ok(); return; }
    // Blocked: another tab has it open for a moment; its contents are already cleared, and it goes when that closes.
    r.onsuccess = r.onerror = r.onblocked = () => ok();
  });
}

// ---- Sealing with the storage key. A value that will not open throws Unopened, which reads turn into a contract code
// (see opening() in localBackend).
class Unopened extends Error {}
async function seal(key, text, place) {
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(place) }, key, enc.encode(text));
  return `${SEALED}${toBase64(iv)}:${toBase64(new Uint8Array(ct))}`;
}
async function unseal(key, sealed, place) {
  try {
    if (typeof sealed !== 'string' || !sealed.startsWith(SEALED)) throw new Error('format');
    const [iv, ct] = sealed.slice(SEALED.length).split(':').map(fromBase64);
    return dec.decode(await subtle().decrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(place) }, key, ct));
  } catch {
    throw new Unopened();
  }
}
// The clear text's size, from the sealed form (AES-GCM adds 16 bytes), without opening it.
const sealedBytes = (sealed) => {
  try { return Math.max(0, fromBase64(sealed.slice(SEALED.length).split(':')[1]).length - 16); } catch { return 0; }
};

// ---- The key pair and the storage key.
const usablePair = (r) => {
  const k = r?.privateKey;
  if (!k || k.type !== 'private' || k.extractable !== false || k.algorithm?.name !== 'ECDH' || k.algorithm?.namedCurve !== 'P-256' ||
      !k.usages?.includes('deriveBits')) return false;
  try { checkJwk(r.publicJwk, 'ecdh', 'public'); return true; } catch { return false; }
};
// A new key pair (private half non-extractable) and a storage key wrapped to it. -> { pair, publicJwk, wrapped, key }
async function makeKeys() {
  const pair = await subtle().generateKey(ECDH, false, ['deriveBits']);
  const publicJwk = exportedJwk(await subtle().exportKey('jwk', pair.publicKey), 'ecdh', 'public');
  const raw = globalThis.crypto.getRandomValues(new Uint8Array(32));
  try {
    const wrapped = await wrapTo(publicJwk, raw, LOCAL_STORAGE_CONTEXT);
    const key = await subtle().importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    return { privateKey: pair.privateKey, publicJwk, wrapped, key };
  } finally { raw.fill(0); }
}
async function unwrapKey(privateKey, wrapped) {
  let raw;
  try { raw = await unwrapWith(privateKey, wrapped, LOCAL_STORAGE_CONTEXT); } catch { return fail('refused', GONE); }
  try { return await subtle().importKey('raw', raw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']); }
  finally { raw.fill(0); }
}

// ---- Where the records are: the same calls over IndexedDB (device) and session storage (tab). A document record is
// { version, sealed }; a table record { id, columns, rows: [[rowId, sealed]] }. update(kind, name, fn): fn(current)
// runs atomically and gives the new record, null to remove it, or undefined to leave it; -> current.
function devicePlace(idb, prefix, onStale) {
  const name = localDataDatabase(prefix), stores = [DOCS, TABLES, KEYS];
  const tx = (names, mode, body) => inTx(idb, name, stores, names, mode, body);
  let keyId = null; // the device record this backend's storage key came from
  const store = (kind) => (kind === 'doc' ? DOCS : TABLES);
  return {
    setKeyId(id) { keyId = id; },
    keyId: () => keyId,
    // The keyId of the device record kept now, or null when there is none.
    storedKeyId: () => tx([KEYS], 'readonly', ({ get, done }) => get(KEYS, DEVICE_RECORD, (rec) => done(rec?.keyId ?? null))),
    read: (kind, n) => tx([store(kind)], 'readonly', ({ get, done }) => get(store(kind), n, (v) => done(v ?? null))),
    // Each write checks, in its own transaction, that the device record is still the one this key came from: another
    // tab may have erased this storage and set it up again, and a write with the old key could never be opened.
    update: (kind, n, fn) => tx([store(kind), KEYS], 'readwrite', ({ store: s, get, done }) => get(KEYS, DEVICE_RECORD, (rec) => {
      if (!rec || rec.keyId !== keyId) { onStale(); fail('changed', 'This storage was erased or set up again in another tab. Read it again before writing.'); }
      get(store(kind), n, (cur) => {
        const next = fn(cur ?? null);
        if (next === null) { if (cur !== undefined) s(store(kind)).delete(n); }
        else if (next !== undefined) s(store(kind)).put(next, n);
        done(cur ?? null);
      });
    })),
    all: () => tx([DOCS, TABLES], 'readonly', ({ all, done }) => all(DOCS, (docs) => all(TABLES, (tables) => done({ docs, tables })))),
    // -> { record, data }: the device record (or null) and whether any document or table is kept.
    keyState: () => tx([KEYS, DOCS, TABLES], 'readonly', ({ store: s, get, done }) => get(KEYS, DEVICE_RECORD, (record) => {
      const a = s(DOCS).count();
      a.onsuccess = () => { const b = s(TABLES).count(); b.onsuccess = () => done({ record: record ?? null, data: a.result + b.result > 0 }); };
    })),
    // add(): two tabs setting up at once keep the first record, and both use it. -> the record kept.
    addKey: (record) => tx([KEYS, DOCS, TABLES], 'readwrite', ({ store: s, get, done }) => get(KEYS, DEVICE_RECORD, (kept) => {
      if (kept) { done(kept); return; }
      s(KEYS).add(record, DEVICE_RECORD);
      done(record);
    })),
    async erase() {
      await tx([DOCS, TABLES, KEYS], 'readwrite', ({ store: s }) => { for (const n of [DOCS, TABLES, KEYS]) s(n).clear(); });
      await dropDb(idb, name);
    },
  };
}
function tabPlace(session, prefix) {
  const base = `${prefix}.local.`;
  const item = (kind, n) => `${base}${kind}.${n}`;
  const get = (k) => session.getItem(k);
  const parse = (text) => {
    if (text === null || text === undefined) return null;
    try { const v = JSON.parse(text); if (plain(v)) return v; } catch { /* below */ }
    return fail('bad_value', 'Something kept in this tab is not in the form this site writes, so it cannot be opened.');
  };
  const keys = () => {
    const out = [];
    for (let i = 0; i < session.length; i++) { const k = session.key(i); if (typeof k === 'string' && k.startsWith(base)) out.push(k); }
    return out;
  };
  return {
    tabItem: `${base}tab`, keyItem: `${base}key`,
    get: (k) => guarded(async () => get(k)),
    set: (k, v) => guarded(async () => session.setItem(k, v)),
    // Session storage is this tab's alone and synchronous: a read, check and write with no await between is atomic.
    read: (kind, n) => guarded(async () => parse(get(item(kind, n)))),
    update: (kind, n, fn) => guarded(async () => {
      const cur = parse(get(item(kind, n)));
      const next = fn(cur);
      if (next === null) session.removeItem(item(kind, n));
      else if (next !== undefined) session.setItem(item(kind, n), JSON.stringify(next));
      return cur;
    }),
    all: () => guarded(async () => {
      const docs = [], tables = [];
      for (const k of keys()) {
        const rest = k.slice(base.length);
        if (rest.startsWith('doc.')) docs.push([rest.slice(4), parse(get(k))]);
        else if (rest.startsWith('table.')) tables.push([rest.slice(6), parse(get(k))]);
      }
      return { docs, tables };
    }),
    hasAny: () => guarded(async () => keys().length > 0),
    erase: () => guarded(async () => { for (const k of keys()) session.removeItem(k); }),
  };
}
// The tab key pairs of one prefix, in IndexedDB.
function tabKeys(idb, prefix) {
  const name = localTabKeysDatabase(prefix);
  const tx = (mode, body) => inTx(idb, name, [KEYS], [KEYS], mode, body);
  return {
    get: (id) => tx('readonly', ({ get, done }) => get(KEYS, id, (v) => done(v ?? null))),
    put: (id, record) => tx('readwrite', ({ store }) => { store(KEYS).put(record, id); }),
    // Deletes every other tab's key pair last seen before cutoff, and notes this tab's as seen at `seen`.
    sweep: (ownId, cutoff, seen) => tx('readwrite', ({ store, all }) => all(KEYS, (entries) => {
      for (const [id, r] of entries) {
        if (id === ownId) { if (r) store(KEYS).put({ ...r, lastSeen: seen }, id); }
        else if (!(Number.isFinite(r?.lastSeen) && r.lastSeen >= cutoff)) store(KEYS).delete(id);
      }
    })),
    async remove(id) {
      const left = await tx('readwrite', ({ store, all, done }) => { if (id) store(KEYS).delete(id); all(KEYS, (entries) => done(entries.filter(([k]) => k !== id).length)); });
      if (left === 0) await dropDb(idb, name);
    },
  };
}

export function localBackend({ kind = 'device', prefix = STORE_PREFIX, idb = globalThis.indexedDB, session = globalThis.sessionStorage,
  storage = globalThis.navigator?.storage, now = () => Date.now() } = {}) {
  if (!LOCAL_KINDS.includes(kind)) throw new TypeError('kind must be "device" or "tab"');
  if (typeof prefix !== 'string' || prefix.length > 64 || !PREFIX.test(prefix)) throw new TypeError('prefix must be letters and digits, joined by - or _');
  const device = kind === 'device';
  const id = device ? 'local-device' : 'local-tab';
  // A device write that finds the storage set up again by another tab forgets this key, so the next call opens the new one.
  const place = device ? devicePlace(idb, prefix, () => { storageKey = null; }) : tabPlace(session, prefix);
  const tabs = device ? null : tabKeys(idb, prefix);
  const placeText = (...parts) => [PLACE, kind, prefix, ...parts].join('\n');
  const docPlace = (name, version) => placeText('doc', name, version);
  const rowPlace = (table, rowId) => placeText('row', table, rowId);

  let connected = false, locked = false;
  let storageKey = null;       // the AES-GCM key, in memory only while connected
  let tab = null;              // tab kind: { id, record } while connected (the record holds the non-extractable key)
  let lastTouch = -Infinity;
  let persisted = null, asked = false;

  const iso = () => new Date(now()).toISOString();
  const needIdb = () => { if (!idb || typeof idb.open !== 'function') fail('unavailable', 'This browser has no database for this site (IndexedDB is off or missing).'); };
  const needSession = () => {
    try { if (!session || typeof session.getItem !== 'function') throw new Error('none'); session.getItem(`${prefix}.local.tab`); }
    catch { fail('unavailable', 'This browser has no tab storage for this site (session storage is off or missing).'); }
  };

  // The storage key: unwrapped from what is kept, or (create) made with a new key pair when nothing is kept.
  // Something kept that cannot be opened is 'refused'. -> the key, or null when nothing is kept and create is false.
  async function openKey(create) {
    if (device) {
      const { record, data } = await guarded(() => place.keyState());
      if (record && usablePair(record)) {
        const key = await unwrapKey(record.privateKey, record.wrapped);
        place.setKeyId(record.keyId);
        return key;
      }
      if (record || data) fail('refused', GONE);
      if (!create) return null;
      const made = await guarded(makeKeys);
      const record0 = { version: 1, keyId: hex(16), privateKey: made.privateKey, publicJwk: made.publicJwk, wrapped: made.wrapped, created: iso() };
      const kept = await guarded(() => place.addKey(record0));
      place.setKeyId(kept.keyId);
      return kept.keyId === record0.keyId ? made.key : unwrapKey(kept.privateKey, kept.wrapped);
    }
    const tabId = await place.get(place.tabItem);
    const wrappedText = await place.get(place.keyItem);
    const record = tabId ? await guarded(() => tabs.get(tabId)) : null;
    if (tabId && wrappedText && record && usablePair(record)) {
      let wrapped;
      try { wrapped = JSON.parse(wrappedText); } catch { fail('refused', GONE); }
      const key = await unwrapKey(record.privateKey, wrapped);
      tab = { id: tabId, record };
      return key;
    }
    if (await place.hasAny()) fail('refused', GONE);
    if (!create) return null;
    const made = await guarded(makeKeys);
    const newId = hex(16);
    const rec = { version: 1, privateKey: made.privateKey, publicJwk: made.publicJwk, created: iso(), lastSeen: now() };
    await guarded(() => tabs.put(newId, rec));
    try {
      await place.set(place.keyItem, JSON.stringify(made.wrapped));
      await place.set(place.tabItem, newId);
    } catch (err) {
      await place.erase().catch(() => {});
      await tabs.remove(newId).catch(() => {});
      throw err;
    }
    tab = { id: newId, record: rec };
    lastTouch = now();
    return made.key;
  }
  async function key(create) {
    if (!storageKey) storageKey = await openKey(create);
    return storageKey;
  }
  // Tab kind: note that this tab was seen, at most once an hour, putting its key pair back if another tab swept it.
  async function touch() {
    if (device || !tab || now() - lastTouch < TOUCH_EVERY_MS) return;
    lastTouch = now();
    tab.record = { ...tab.record, lastSeen: now() };
    try { await tabs.put(tab.id, tab.record); } catch { /* noted next time */ }
  }
  async function ready(signal) {
    checkSignal(signal);
    if (!connected) fail('not_connected', 'Open this storage first.');
    await touch();
  }
  const sameColumns = (a, b) => Array.isArray(a) && a.length === b.length && a.every((c, i) => c === b[i]);
  const checkTable = (rec, cols) => {
    if (rec && (!sameColumns(rec.columns, cols) || typeof rec.id !== 'string' || !Array.isArray(rec.rows))) fail('columns_differ', 'This table is kept with other columns.');
    return rec;
  };
  // A read whose values may not open (review LB-R2, see the top of this file): attempt() reads and opens; on Unopened,
  // a device backend reads its record again and, if another tab set the storage up again, drops the old key and tries
  // once more. bad: the code and words for one value that does not open under the key in use.
  const stale = async () => device && storageKey !== null && (await guarded(() => place.storedKeyId())) !== place.keyId();
  async function opening(attempt, bad) {
    try { return await attempt(); } catch (err) { if (!(err instanceof Unopened)) throw err; }
    if (await stale()) {
      storageKey = null;
      try { return await attempt(); } catch (err) { if (!(err instanceof Unopened)) throw err; }
      if (await stale()) { storageKey = null; fail('changed', 'This storage was erased or set up again in another tab while it was read. Read it again.'); }
    }
    return fail(bad[0], bad[1]);
  }
  const docRecord = (rec) => {
    if (rec && (typeof rec.version !== 'string' || typeof rec.sealed !== 'string')) fail('bad_value', 'A document kept here was changed, so it cannot be opened.');
    return rec;
  };

  const backend = {
    id,
    label: device ? 'On this device, in this browser' : 'For this tab: closing the tab normally removes it',
    needsSignIn: false,
    get connected() { return connected; },
    async connect({ interactive = false, signal } = {}) {
      checkSignal(signal);
      needIdb();
      if (!device) needSession();
      storageKey = null; tab = null;
      try {
        if (!device) {
          const ownId = await place.get(place.tabItem);
          await guarded(() => tabs.sweep(ownId, now() - SWEEP_AFTER_MS, now()));
          lastTouch = now();
        }
        storageKey = await openKey(true);
      } catch (err) {
        const e = asBackend(err);
        storageKey = null; tab = null; connected = false;
        locked = e.code === 'refused';
        throw e;
      }
      locked = false;
      connected = true;
      if (device && !asked && interactive === true) {
        asked = true;
        try {
          if (typeof storage?.persist === 'function') {
            const answer = Promise.resolve(storage.persist()).then((v) => { persisted = v === true; }, () => {});
            let timer;
            await Promise.race([answer, new Promise((ok) => { timer = setTimeout(ok, PERSIST_WAIT_MS); })]);
            clearTimeout(timer);
          }
        } catch { /* never fails connect */ }
      }
      return { connected: true };
    },
    async disconnect() { connected = false; storageKey = null; tab = null; },
    // Which storage this is, read only (portable.mjs, review EG-R2): 'local-device:<prefix>' or 'local-tab:<prefix>'.
    // Two backends of the same kind and prefix in one browser read and write the same storage, so a move between them
    // would only move data onto itself.
    place() { return `${id}:${prefix}`; },
    where() {
      return device
        ? { place: 'device', owner: null, persisted,
          detail: 'Kept in this browser on this device, sealed with a key made in this browser that no script can export, so the stored values show nothing readable. That key is kept in this browser profile with the data: a copy of the profile or a disk backup carries both, and anyone using this browser profile, or any script running on this page, can open it. Clearing this browser\'s site data, or losing the device, removes it. It is not backed up unless you export it or move it.' }
        : { place: 'tab', owner: null, persisted: null,
          detail: 'Kept in this tab only, sealed with a key made in this browser that no script can export. Anyone using this browser profile, or any script running on this page, can open it. It survives a reload of this tab. Closing the tab normally removes it, but if the browser reopens a closed tab (Reopen closed tab, or restoring the last session), that tab may bring it back for up to 7 days. It is not backed up unless you export it or move it.' };
    },
    async readDoc(name, { signal } = {}) {
      await ready(signal);
      checkName(name);
      return opening(async () => {
        const rec = docRecord(await guarded(() => place.read('doc', name)));
        if (!rec) return null;
        const k = await key(false);
        if (!k) fail('refused', GONE);
        return { value: JSON.parse(await unseal(k, rec.sealed, docPlace(name, rec.version))), version: rec.version };
      }, ['bad_value', 'A document kept here was changed or moved, so it cannot be opened.']);
    },
    async writeDoc(name, value, { expect, signal } = {}) {
      await ready(signal);
      checkName(name);
      const text = docText(value);
      const k = await key(true);
      const version = `v${hex(9)}`;
      const sealed = await seal(k, text, docPlace(name, version));
      await guarded(() => place.update('doc', name, (cur) => {
        if (expect !== undefined && expect !== (cur ? cur.version : null)) fail('changed', 'This was changed in another tab or on another device since it was read.');
        return { version, sealed };
      }));
      return { version };
    },
    async removeDoc(name, { signal } = {}) {
      await ready(signal);
      checkName(name);
      if (device && !storageKey && !(await guarded(() => place.read('doc', name)))) return false; // nothing kept, no key
      if (device) await key(false);
      const cur = await guarded(() => place.update('doc', name, (c) => (c ? null : undefined)));
      return cur !== null;
    },
    table(name, columns) {
      checkName(name);
      const cols = checkColumns(columns);
      let seen = null;
      const held = async () => checkTable(await guarded(() => place.read('table', name)), cols);
      return Object.freeze({
        name, columns: cols,
        async find({ signal } = {}) { await ready(signal); const t = await held(); seen = t?.id ?? null; return seen; },
        async append(rows, { signal } = {}) {
          await ready(signal);
          const clean = checkRows(cols, rows);
          const k = await key(true);
          const sealed = await Promise.all(clean.map(async (r) => [r[cols[0]], await seal(k, JSON.stringify(cols.map((c) => r[c])), rowPlace(name, r[cols[0]]))]));
          const fresh = `${id}-${name}-${hex(6)}`;
          const cur = await guarded(() => place.update('table', name, (t) => {
            checkTable(t, cols);
            if (!t) return { id: fresh, columns: [...cols], rows: sealed };
            const have = new Set(t.rows.map((r) => r[0]));
            if (sealed.some(([rid]) => have.has(rid))) fail('duplicate_row', 'A row with this id is already kept.');
            return { ...t, rows: [...t.rows, ...sealed] };
          }));
          seen = cur ? cur.id : fresh;
          return { id: seen, added: clean.length };
        },
        async list({ signal } = {}) {
          await ready(signal);
          return opening(async () => {
            const t = await held();
            if (!t || !t.rows.length) return [];
            const k = await key(false);
            if (!k) fail('refused', GONE);
            const out = [];
            for (const [rid, s] of t.rows) {
              let cells;
              const text = await unseal(k, s, rowPlace(name, rid));
              try { cells = JSON.parse(text); } catch { cells = null; }
              if (!Array.isArray(cells) || cells.length !== cols.length || cells[0] !== rid || cells.some((c) => typeof c !== 'string')) {
                fail('bad_row', 'A row kept here was changed, so it cannot be opened.');
              }
              out.push(Object.fromEntries(cols.map((c, i) => [c, cells[i]])));
            }
            return out;
          }, ['bad_row', 'A row kept here was changed or moved, so it cannot be opened.']);
        },
        async remove(ids, { signal } = {}) {
          await ready(signal);
          if (!Array.isArray(ids) || !ids.length || ids.some((i) => typeof i !== 'string' || !ROW_ID.test(i)) || new Set(ids).size !== ids.length) fail('bad_row', 'Name each row to remove once.');
          if (device && !storageKey && !(await held())) fail('missing_row', 'A row to remove is not there.');
          if (device) await key(false);
          await guarded(() => place.update('table', name, (t) => {
            checkTable(t, cols);
            const kept = t ? t.rows : [];
            for (const i of ids) if (kept.filter((r) => r[0] === i).length !== 1) fail('missing_row', 'A row to remove is not there.');
            const gone = new Set(ids);
            return { ...t, rows: kept.filter((r) => !gone.has(r[0])) };
          }));
          return ids.length;
        },
        async reopen({ signal } = {}) {
          await ready(signal);
          const t = await held();
          const now_ = t?.id ?? null;
          const changed = seen !== null && now_ !== seen;
          seen = now_;
          return { id: now_, changed };
        },
      });
    },
    async inspect({ signal } = {}) {
      await ready(signal);
      const { docs, tables } = await guarded(() => place.all());
      return {
        backend: id,
        documents: docs.filter(([, d]) => d).map(([name, d]) => ({ name, bytes: sealedBytes(d.sealed) })).sort((a, b) => a.name.localeCompare(b.name)),
        tables: tables.filter(([, t]) => t).map(([name, t]) => ({ name, id: t.id, columns: [...t.columns], rows: t.rows.length })).sort((a, b) => a.name.localeCompare(b.name)),
      };
    },
    // Removes this prefix's data, its wrapped storage key and its key pair (this kind only). Works after a 'refused'
    // connect too, so what can no longer be opened can still be removed.
    async erase({ signal } = {}) {
      checkSignal(signal);
      if (!connected && !locked) fail('not_connected', 'Open this storage first.');
      needIdb();
      if (device) await guarded(() => place.erase());
      else {
        const ownId = tab?.id ?? await place.get(place.tabItem);
        await place.erase();
        await guarded(() => tabs.remove(ownId));
      }
      storageKey = null; tab = null; locked = false;
      if (device) place.setKeyId(null);
      return { erased: true };
    },
  };
  return checkBackend(backend);
}
