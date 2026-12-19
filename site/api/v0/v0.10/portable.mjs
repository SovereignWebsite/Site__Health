// Export, import and move a person's data between the places a health site keeps it (API v0.10). Design: Site__Agent__Health
// site/factory/dinis-cruz/cl-8/health.template/designs/2026-12-19-storage-two-backends.md, section 5 and addendum A6.
// Dinis (relayed): "we make the data easy to change, easy to move, but we just make it very clear that, by the way, this
// is on your local devices".
//
// Everything here works through a health store's own actions (drive-store.mjs createHealthStore, over Google Drive or
// a storage backend), never around them: what is read is what the store decrypts and checks, and what is written goes
// through the store's own writes, so the target's encryption, checks and duplicate refusals apply. Each store must be
// open (signed in, with Drive access granted) before it is passed here.
//
// The file, format 'health-export/1' (exportData; exportFile makes it a download):
//   { format, site, api, exportedAt, source, counts, checks, pains, sheets, questions, leftOut }
//   source     where it came from: 'gdrive' | 'local-device' | 'local-tab' | 'memory' (the store's kind)
//   counts     { checks, pains, sheets: { name: n } }: how many of each the file holds (checked on import)
//   checks     [{ id, savedAt, label, answers: { questionId: value } }], answers in clear
//   pains      [{ checkId, entries: [{ area, level, kind }] }], one item per check that has ratings of where it hurts
//   sheets     { name: [row] } for each further sheet the caller names: an answered row { id, savedAt, label, answers },
//              a typed score { id, savedAt, label, typed: true, score, source, date, note }
//   questions  the person's own questions and changes (question-overrides.mjs), or null
//   leftOut    { checks, pains, sheets: { name: n } }: rows the store could not read and so left out (older locked
//              checks, rows not sealed), so the person is told the file is not everything
// The file is NOT encrypted (EXPORT_WARNING says so, for the page to show). It never holds key material: no data key,
// wrapped key, person or device keys, device list, grants, token, account id or file id. It is built field by field
// from what the store's read actions give, and then scanned (keyMaterial) before it is returned; a file to import is
// scanned the same way and refused if anything key-like is in it.
//
// Import (checkImport, planImport, importData): the file is parsed, size-limited, scanned and checked against the
// site's questions and sheets before anything is written; rows are matched by id against what the target holds, and a
// row whose id is already there is skipped, never overwritten. Move (moveData) is a list of everything the source
// keeps (the store's contents(), review EM-R2), export, plan, import, then a read back of the target compared with the
// source by count and row id; anything the source keeps that was not moved (rows it could not read, a further sheet
// whose questions were not given, a document or table it does not know) is named and makes the move not ok. A move
// never erases or changes the source: that is eraseSource, a separate call the page makes once the person confirms,
// which takes only an ok and complete move of this same source, made on this page,
// into a lasting place (this device or Google Drive, never a tab or this page's memory), with the target still holding
// what was moved and the source unchanged since. A move between two stores that keep their data in one place is
// refused (code 'same_place'). The CSV import (import-csv.mjs) is unchanged.
import { validateAnswers, tidyAnswers } from './questionnaire.mjs';
import { sheetRowOk, sheetQuestions, sheetTypedScore, checkSheetName, STORE_PREFIX } from './store.mjs';
import { typedRow, localToday, TYPED_SOURCE } from './typed-score.mjs';
import { PAIN_KINDS, PAIR_IDS } from './pain-store.mjs';
import { validateOverrides } from './question-overrides.mjs';
import { isEncrypted } from './crypto.mjs';
import { bandFor } from './body-score.mjs';

export const EXPORT_FORMAT = 'health-export/1';
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const EXPORT_SOURCES = Object.freeze(['gdrive', 'local-device', 'local-tab', 'memory']);
export const EXPORT_WARNING = 'This file is not encrypted: it holds your health data in plain text, so anyone who gets a copy of it can read it.';
// A sheet's append takes at most 500 rows (drive-store.mjs sheet().append).
const APPEND_BATCH = 500;
const MAX_DEPTH = 32;
const MAX_ENTRIES = 200;

export class PortableError extends Error {
  constructor(code, message, { errors, cause, partial } = {}) {
    super(message);
    this.name = 'PortableError';
    this.code = code;
    if (errors) this.errors = errors;
    if (partial) this.partial = partial;
    if (cause) this.cause = cause;
  }
}
const fail = (code, message, more) => { throw new PortableError(code, message, more); };

const validId = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,256}$/.test(v);
const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const AREA = /^[a-z][a-z_]{0,39}$/;
const copy = (v) => JSON.parse(JSON.stringify(v));
// JSON with every object's keys in order, so two values compare whatever order their keys were written in.
const stable = (v) => JSON.stringify(v, (_, x) => (plain(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
const same = (a, b) => stable(a) === stable(b);

// ---- Key material: names a field of the file may never have, and values it may never hold.
// Compared in lower case. Keys of a map (answers by question id, sheets by name, changes by question id) are names the
// site chose and are checked elsewhere against its questions and sheets; every other key is a field name.
export const KEY_FIELDS = Object.freeze(['raw', 'key', 'keys', 'datakey', 'wrapped', 'wrappedkey', 'wrap', 'kdf', 'privatekey',
  'private', 'publickey', 'publicjwk', 'jwk', 'kty', 'd', 'sealed', 'secret', 'password', 'passphrase', 'token', 'accesstoken',
  'access_token', 'refreshtoken', 'refresh_token', 'idtoken', 'id_token', 'sub', 'email', 'account', 'fileid', 'file_id',
  'sheetid', 'spreadsheetid', 'permissionid', 'personkeys', 'devices', 'device', 'grants', 'fingerprint']);
const KEY_SET = new Set(KEY_FIELDS);
const MAPS = new Set(['answers', 'sheets', 'changed']);
// -> [{ where, why }]: every key-like field and encrypted value in v, at most `limit`.
// A person's own words are not looked at for the encrypted prefixes (review EM-N1): an answer (a value in an answers
// map) and a typed score's note are what the store decrypted, or what the person typed, so a note that happens to
// start "enc3:" or "lk1:" is still their note, and the store encrypts it again when it is written. Only a string, never
// an object, is let through there; every field name is still checked.
export function keyMaterial(v, limit = 20) {
  const found = [];
  const walk = (x, where, depth, isMap, words = false) => {
    if (found.length >= limit) return;
    if (depth > MAX_DEPTH) { found.push({ where, why: 'nested too deeply' }); return; }
    if (typeof x === 'string') {
      if (!words && (isEncrypted(x) || x.startsWith('lk1:'))) found.push({ where, why: 'an encrypted value' });
      return;
    }
    if (Array.isArray(x)) { x.forEach((y, i) => walk(y, `${where}[${i}]`, depth + 1, false)); return; }
    if (x && typeof x === 'object') {
      const answers = isMap && /(^|\.|\])answers$/.test(where);
      for (const k of Object.keys(x)) {
        const at = where ? `${where}.${k}` : k;
        if (!isMap && KEY_SET.has(k.toLowerCase())) found.push({ where: at, why: 'a key-like field' });
        walk(x[k], at, depth + 1, MAPS.has(k) && !isMap, answers || (!isMap && k === 'note' && x.typed === true));
      }
    }
  };
  walk(v, '', 0, false);
  return found.slice(0, limit);
}

// ---- The caller's further sheets: [{ name, questions, typedScore?, title? }], checked once.
function sheetSpecs(sheets = []) {
  if (!Array.isArray(sheets)) fail('configuration', 'sheets must be a list of { name, questions, typedScore }.');
  const out = new Map();
  for (const s of sheets) {
    let qs, typed;
    try {
      checkSheetName(s?.name);
      qs = sheetQuestions(s.questions);
      typed = sheetTypedScore(s.typedScore, qs);
    } catch (err) { fail('configuration', `A sheet cannot be used: ${err.message}`); }
    if (out.has(s.name)) fail('configuration', `The sheet ${s.name} is named twice.`);
    out.set(s.name, { name: s.name, questions: qs, typedScore: typed, title: s.title });
  }
  return out;
}
const sheetOptions = (spec) => ({ ...(spec.typedScore ? { typedScore: spec.typedScore } : {}), ...(spec.title !== undefined ? { title: spec.title } : {}) });

// ---- Reading everything through the store's own read actions. -> the file's body without its header.
async function readAll(store, specs) {
  const leftOut = { checks: 0, pains: 0, sheets: {} };
  const checks = [];
  for (const item of await store.history()) {
    if (item.older || item.locked?.length) { leftOut.checks++; continue; }
    checks.push({ id: item.id, savedAt: item.savedAt, label: item.label, answers: copy(item.answers) });
  }
  const known = new Set(checks.map((c) => c.id));
  const pains = [];
  for (const [checkId, list] of Object.entries(await store.pains())) {
    // Ratings of a check the file does not hold (an older locked one) cannot be imported without it.
    if (!known.has(checkId)) { leftOut.pains++; continue; }
    pains.push({ checkId, entries: list.map(({ area, level, kind }) => ({ area, level, kind })) });
  }
  const sheets = {};
  for (const spec of specs.values()) {
    const rows = await store.sheet(spec.name, spec.questions, sheetOptions(spec)).list();
    sheets[spec.name] = rows.map((r) => (r.typed
      ? { id: r.id, savedAt: r.savedAt, label: r.label, typed: true, score: r.score, source: r.source, date: r.date, note: r.note }
      : { id: r.id, savedAt: r.savedAt, label: r.label, answers: copy(r.answers) }));
    if (rows.skipped?.length) leftOut.sheets[spec.name] = rows.skipped.length;
  }
  const doc = await store.questionOverrides();
  return { checks, pains, sheets, questions: doc === null || doc === undefined ? null : copy(doc), leftOut };
}

// The file of everything the person keeps in store. options: site (a slug, default 'health-check'), apiVersion
// (default 'v0.10'), now (a Date), sheets (the further sheets to include). -> the file as a plain object.
export async function exportData(store, options = {}) {
  return exportFrom(store, options, (specs) => readAll(store, specs));
}
// exportData, with the body read by read(specs) (moveData gives the snapshot it fingerprinted).
async function exportFrom(store, { site = STORE_PREFIX, apiVersion = 'v0.10', now = new Date(), sheets = [] } = {}, read) {
  if (typeof site !== 'string' || !SLUG.test(site) || site.length > 64) fail('configuration', 'site must be a short name of lower case letters, digits and hyphens.');
  if (typeof apiVersion !== 'string' || !/^v\d+\.\d+(?:\.\d+)?$/.test(apiVersion)) fail('configuration', 'apiVersion must read like v0.10.');
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) fail('configuration', 'now must be a Date.');
  const source = store?.kind;
  if (!EXPORT_SOURCES.includes(source)) fail('configuration', 'This store does not say where its data is kept (kind).');
  const body = await read(sheetSpecs(sheets));
  const out = {
    format: EXPORT_FORMAT, site, api: apiVersion, exportedAt: now.toISOString(), source,
    counts: { checks: body.checks.length, pains: body.pains.length, sheets: Object.fromEntries(Object.entries(body.sheets).map(([n, rows]) => [n, rows.length])) },
    checks: body.checks, pains: body.pains, sheets: body.sheets, questions: body.questions, leftOut: body.leftOut,
  };
  // Built from known fields only; scanned all the same, so a change elsewhere can never carry key material out.
  const found = keyMaterial(out);
  if (found.length) fail('key_material', `The export was stopped: it would have held ${found[0].why} at ${found[0].where}.`);
  return out;
}

// The download: health-data-<site>-<YYYY-MM-DD>.json, the date where the person is.
export function exportFile(data) {
  if (!plain(data) || data.format !== EXPORT_FORMAT || typeof data.site !== 'string' || !SLUG.test(data.site)) fail('configuration', 'Give the object exportData made.');
  const at = new Date(data.exportedAt);
  if (!Number.isFinite(at.getTime())) fail('configuration', 'Give the object exportData made.');
  return { filename: `health-data-${data.site}-${localToday(at)}.json`, type: 'application/json', text: `${JSON.stringify(data, null, 2)}\n` };
}

// ---- Checking a file's contents. -> { errors: [{ code, message, where? }], data: a clean copy or null }.
const HEADER = ['format', 'site', 'api', 'exportedAt', 'source', 'counts', 'checks', 'pains', 'sheets', 'questions', 'leftOut'];
const exactly = (o, keys) => plain(o) && Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));
function checkData(d, { questions = null, sheets = [], labelRule = null, areaIds = null } = {}) {
  const errors = [];
  const err = (code, message, where) => { if (errors.length < 50) errors.push({ code, message, ...(where ? { where } : {}) }); };
  if (!plain(d)) { err('not_export', 'This is not a health data export file.'); return { errors, data: null }; }
  if (d.format !== EXPORT_FORMAT) { err('unknown_format', `This file is not in a format this site reads (it reads ${EXPORT_FORMAT}).`); return { errors, data: null }; }
  const keys = keyMaterial(d);
  if (keys.length) {
    for (const k of keys) err('key_material', `This file holds ${k.why} (${k.where}). Files with keys or encrypted values are refused: export again from this site.`, k.where);
    return { errors, data: null };
  }
  const extra = Object.keys(d).filter((k) => !HEADER.includes(k));
  if (extra.length) err('unknown_field', `This file has fields this site does not know: ${extra.slice(0, 5).join(', ')}.`);
  if (typeof d.site !== 'string' || !SLUG.test(d.site)) err('bad_header', 'The file does not say which site it came from.', 'site');
  if (typeof d.api !== 'string' || d.api.length > 20) err('bad_header', 'The file does not say which API version made it.', 'api');
  if (typeof d.exportedAt !== 'string' || !Number.isFinite(Date.parse(d.exportedAt))) err('bad_header', 'The file does not say when it was made.', 'exportedAt');
  if (!EXPORT_SOURCES.includes(d.source)) err('bad_header', 'The file does not say where its data came from.', 'source');
  let specs;
  try { specs = sheetSpecs(sheets); } catch (e) { err('configuration', e.message); return { errors, data: null }; }
  const qs = Array.isArray(questions) ? questions : null;
  const label = (v) => typeof v === 'string' && v.length <= 120 && (labelRule === null || labelRule.test(v));

  // Checks: each a complete, valid check (as the health store checks one before it saves it).
  const checks = [];
  if (!Array.isArray(d.checks)) err('bad_checks', 'The file\'s checks must be a list.', 'checks');
  else {
    const seen = new Set();
    d.checks.forEach((c, i) => {
      const where = `checks[${i}]`;
      if (!exactly(c, ['id', 'savedAt', 'label', 'answers']) || !validId(c.id) || typeof c.savedAt !== 'string' ||
          !Number.isFinite(Date.parse(c.savedAt)) || !label(c.label) || !plain(c.answers)) {
        err('invalid_check', 'A check needs an id, a saved time, a label and its answers, and nothing else.', where); return;
      }
      if (seen.has(c.id)) { err('duplicate_id', `The check ${c.id} is in the file twice.`, where); return; }
      seen.add(c.id);
      let answers = c.answers;
      if (qs) {
        const ids = new Set(qs.map((q) => q.id));
        const unknown = Object.keys(answers).filter((k) => !ids.has(k));
        if (unknown.length) { err('invalid_answers', `The check ${c.id} answers questions this site does not ask: ${unknown.slice(0, 3).join(', ')}.`, where); return; }
        // A text answer is optional (v0.8): one not given is none.
        answers = tidyAnswers(qs, { ...Object.fromEntries(qs.filter((q) => q.type === 'text').map((q) => [q.id, null])), ...answers });
        const v = validateAnswers(qs, answers);
        if (!v.ok) { err('invalid_answers', `The check ${c.id} has an answer this site does not accept (${v.errors[0].id}: ${v.errors[0].message})`, `${where}.answers.${v.errors[0].id}`); return; }
      } else if (Object.values(answers).some((v) => v !== null && typeof v === 'object')) {
        err('invalid_answers', `The check ${c.id} has an answer that is not a single value.`, where); return;
      }
      checks.push({ id: c.id, savedAt: c.savedAt, label: c.label, answers: copy(answers) });
    });
  }
  const checkIds = new Set(checks.map((c) => c.id));

  // Where it hurts: one item per check in the file, each rating a known area, a whole level 0 to 10 and a kind.
  const pains = [];
  const areas = Array.isArray(areaIds) ? new Set([...areaIds, ...PAIR_IDS]) : null;
  if (!Array.isArray(d.pains)) err('bad_pains', 'The file\'s ratings of where it hurts must be a list.', 'pains');
  else {
    const seen = new Set();
    d.pains.forEach((p, i) => {
      const where = `pains[${i}]`;
      if (!exactly(p, ['checkId', 'entries']) || !validId(p.checkId) || !Array.isArray(p.entries) || !p.entries.length || p.entries.length > MAX_ENTRIES) {
        err('invalid_pains', 'Ratings of where it hurts need a check id and a list of entries.', where); return;
      }
      if (seen.has(p.checkId)) { err('duplicate_id', `The ratings for ${p.checkId} are in the file twice.`, where); return; }
      seen.add(p.checkId);
      if (!checkIds.has(p.checkId)) { err('pains_without_check', `The ratings for ${p.checkId} have no check in the file.`, where); return; }
      const bad = p.entries.find((e) => !exactly(e, ['area', 'level', 'kind']) || typeof e.area !== 'string' || !AREA.test(e.area) ||
        (areas && !areas.has(e.area)) || !Number.isInteger(e.level) || e.level < 0 || e.level > 10 || !PAIN_KINDS.includes(e.kind));
      if (bad) { err('invalid_pains', `A rating for ${p.checkId} is not valid: a known area, a whole level from 0 to 10 and a kind.`, where); return; }
      // The kind is the band of the level (pain-store.mjs, v0.9): the store writes that band whatever kind it is given,
      // so a kind that disagrees would be changed without a word. It is refused instead (review EM-N2).
      const off = p.entries.find((e) => e.kind !== bandFor(e.level));
      if (off) { err('invalid_pains', `A rating for ${p.checkId} gives the kind ${off.kind} for level ${off.level}, but this site keeps the kind of a level as ${bandFor(off.level)}.`, where); return; }
      pains.push({ checkId: p.checkId, entries: p.entries.map(({ area, level, kind }) => ({ area, level, kind })) });
    });
  }

  // Further sheets: only those the caller names, each row checked as the health store checks one.
  const outSheets = {};
  if (!plain(d.sheets)) err('bad_sheets', 'The file\'s sheets must be an object of lists.', 'sheets');
  else {
    for (const [name, rows] of Object.entries(d.sheets)) {
      const spec = specs.get(name);
      if (!spec) { err('unknown_sheet', `This site does not keep a sheet named ${String(name).slice(0, 40)}.`, `sheets.${name}`); continue; }
      if (!Array.isArray(rows)) { err('bad_sheets', `The sheet ${name} must be a list of rows.`, `sheets.${name}`); continue; }
      const seen = new Set(), clean = [];
      rows.forEach((r, i) => {
        const where = `sheets.${name}[${i}]`;
        let item, stored;
        if (plain(r) && r.typed === true) {
          const fields = ['id', 'savedAt', 'label', 'typed', 'score', 'date', 'note', ...(Object.hasOwn(r, 'source') ? ['source'] : [])];
          if (!spec.typedScore || !exactly(r, fields) || (Object.hasOwn(r, 'source') && r.source !== TYPED_SOURCE)) {
            err('invalid_row', `A typed score in the sheet ${name} is not one this site takes.`, where); return;
          }
          stored = typedRow(spec.questions, { id: r.id, label: r.label, savedAt: r.savedAt, score: r.score, date: r.date, note: r.note });
          item = { id: r.id, savedAt: r.savedAt, label: r.label, typed: true, score: r.score, source: TYPED_SOURCE, date: r.date, note: r.note };
        } else {
          if (!exactly(r, ['id', 'savedAt', 'label', 'answers']) || !plain(r.answers)) { err('invalid_row', `A row of the sheet ${name} needs an id, a saved time, a label and its answers.`, where); return; }
          stored = { id: r.id, savedAt: r.savedAt, label: r.label, answers: tidyAnswers(spec.questions, r.answers) };
          item = { ...stored, answers: copy(stored.answers) };
        }
        if (!sheetRowOk(spec.questions, stored, labelRule, spec.typedScore)) { err('invalid_row', `A row of the sheet ${name} has an answer or a value this site does not accept.`, where); return; }
        if (seen.has(item.id)) { err('duplicate_id', `The row ${item.id} is in the sheet ${name} twice.`, where); return; }
        seen.add(item.id);
        clean.push(item);
      });
      outSheets[name] = clean;
    }
  }

  // The person's own questions: checked as question-overrides.mjs checks the file it keeps.
  let doc = null;
  if (d.questions !== null && d.questions !== undefined) {
    try { doc = qs ? validateOverrides(d.questions, { questions: qs }) : (plain(d.questions) && d.questions.version === 1 ? copy(d.questions) : fail('invalid_overrides', 'The questions file needs "version": 1.')); }
    catch (e) { err('invalid_questions', `Your own questions in this file cannot be used: ${e.message}`, 'questions'); }
  }

  // The counts the file gives must be what it holds: a file cut short or edited by hand is refused.
  const c = d.counts;
  if (!plain(c) || !plain(c.sheets)) err('counts_differ', 'The file does not say how many rows it holds.', 'counts');
  else {
    if (Array.isArray(d.checks) && c.checks !== d.checks.length) err('counts_differ', `The file says it holds ${c.checks} checks but holds ${d.checks.length}.`, 'counts.checks');
    if (Array.isArray(d.pains) && c.pains !== d.pains.length) err('counts_differ', `The file says it holds ratings for ${c.pains} checks but holds ${d.pains.length}.`, 'counts.pains');
    if (plain(d.sheets)) {
      for (const name of new Set([...Object.keys(c.sheets), ...Object.keys(d.sheets)])) {
        const n = Array.isArray(d.sheets[name]) ? d.sheets[name].length : 0;
        if (c.sheets[name] !== n) err('counts_differ', `The file says the sheet ${String(name).slice(0, 40)} holds ${c.sheets[name] ?? 0} rows but it holds ${n}.`, `counts.sheets.${name}`);
      }
    }
  }
  if (d.leftOut !== undefined && !plain(d.leftOut)) err('bad_header', 'The file\'s note of rows left out is not readable.', 'leftOut');
  if (errors.length) return { errors, data: null };
  return {
    errors,
    data: {
      format: EXPORT_FORMAT, site: d.site, api: d.api, exportedAt: d.exportedAt, source: d.source,
      counts: { checks: checks.length, pains: pains.length, sheets: Object.fromEntries(Object.entries(outSheets).map(([n, r]) => [n, r.length])) },
      checks, pains, sheets: outSheets, questions: doc, leftOut: plain(d.leftOut) ? copy(d.leftOut) : { checks: 0, pains: 0, sheets: {} },
    },
  };
}

// A file the person chose, as text. options: questions (the site's), sheets (its further sheets), labelRule (what a
// label must match, or null), areaIds (the body map's areas, or null for any area id's shape).
// -> { ok, errors: [{ code, message, where? }], data } (data: the file, checked and copied, or null).
export function checkImport(text, options = {}) {
  const refuse = (code, message) => ({ ok: false, errors: [{ code, message }], data: null });
  if (typeof text !== 'string') return refuse('not_export', 'Choose a health data export file (.json).');
  if (text.length > MAX_IMPORT_BYTES || new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) return refuse('too_large', `This file is larger than ${MAX_IMPORT_BYTES / 1024 / 1024} MB, so it is not read.`);
  let parsed;
  try { parsed = JSON.parse(text); } catch { return refuse('not_json', 'This file is not a health data export: it is not JSON.'); }
  let checked;
  try { checked = checkData(parsed, options); }
  catch (err) { return refuse(err?.code || 'not_export', err?.message || 'This file cannot be read.'); }
  return { ok: checked.errors.length === 0, errors: checked.errors, data: checked.data };
}

// What an import would do: { add, skip, differ }. add holds the rows to write ({ checks, pains, sheets, questions });
// skip and differ hold ids ({ checks: [id], pains: [checkId], sheets: { name: [id] }, questions: true/false }). A row whose
// id the target already holds is skipped, never overwritten; differ names those whose content is not the same, so the
// page can say so. existing: what the target holds, as exportData gives it (checks, pains, sheets, questions).
export function planImport(data, existing = {}) {
  const add = { checks: [], pains: [], sheets: {}, questions: null };
  const skip = { checks: [], pains: [], sheets: {}, questions: false };
  const differ = { checks: [], pains: [], sheets: {}, questions: false };
  const byId = (list, id = 'id') => new Map((list || []).map((r) => [r[id], r]));
  const split = (rows, have, id, into, kind, name) => {
    for (const r of rows || []) {
      const old = have.get(r[id]);
      if (!old) { (name ? into.add.sheets[name] : into.add[kind]).push(r); continue; }
      (name ? into.skip.sheets[name] : into.skip[kind]).push(r[id]);
      const a = kind === 'pains' ? sortEntries(old.entries) : old, b = kind === 'pains' ? sortEntries(r.entries) : r;
      if (!same(a, b)) (name ? into.differ.sheets[name] : into.differ[kind]).push(r[id]);
    }
  };
  const into = { add, skip, differ };
  split(data.checks, byId(existing.checks), 'id', into, 'checks');
  split(data.pains, byId(existing.pains, 'checkId'), 'checkId', into, 'pains');
  for (const [name, rows] of Object.entries(data.sheets || {})) {
    add.sheets[name] = []; skip.sheets[name] = []; differ.sheets[name] = [];
    split(rows, byId(existing.sheets?.[name]), 'id', into, 'sheets', name);
  }
  if (data.questions) {
    if (existing.questions) { skip.questions = true; differ.questions = !same(existing.questions, data.questions); }
    else add.questions = data.questions;
  }
  return { add, skip, differ };
}
const sortEntries = (entries = []) => [...entries].sort((a, b) => (a.area < b.area ? -1 : a.area > b.area ? 1 : 0));

// A plan's rows (or ids) as counts per kind.
const tally = (plan) => ({
  checks: plan.checks.length, pains: plan.pains.length,
  sheets: Object.fromEntries(Object.entries(plan.sheets).map(([n, r]) => [n, r.length])), questions: plan.questions ? 1 : 0,
});

// Writes a plan's rows through the store's own writes. done counts what was written so far (for a stop part way).
async function writePlan(store, data, existing, add, specs, areaIds, done) {
  for (const c of add.checks) { await store.save(c); done.checks++; }
  if (add.pains.length) {
    await store.history(); // savePains needs the history open
    const savedAt = new Map([...data.checks, ...existing.checks].map((c) => [c.id, c.savedAt]));
    const areas = Array.isArray(areaIds) ? areaIds : [...new Set(data.pains.flatMap((p) => p.entries.map((e) => e.area)))];
    for (const p of add.pains) {
      await store.savePains({ checkId: p.checkId, savedAt: savedAt.get(p.checkId), pains: p.entries.map(({ area, level }) => ({ area, level })), areaIds: areas });
      done.pains++;
    }
  }
  for (const [name, rows] of Object.entries(add.sheets)) {
    if (!rows.length) continue;
    const spec = specs.get(name);
    const handle = store.sheet(name, spec.questions, sheetOptions(spec));
    done.sheets[name] = 0;
    const answered = rows.filter((r) => !r.typed);
    for (let i = 0; i < answered.length; i += APPEND_BATCH) {
      const batch = answered.slice(i, i + APPEND_BATCH).map(({ id, savedAt, label, answers }) => ({ id, savedAt, label, answers }));
      await handle.append(batch);
      done.sheets[name] += batch.length;
    }
    for (const r of rows.filter((x) => x.typed)) {
      await handle.saveTyped({ id: r.id, label: r.label, date: r.date, score: r.score, note: r.note });
      done.sheets[name]++;
    }
  }
  if (add.questions) {
    // expect null: written only if the target still has none; one written meanwhile is kept, never replaced.
    try { await store.saveQuestionOverrides(add.questions, { expect: null }); done.questions = 1; }
    catch (err) { if (err?.code !== 'changed') throw err; done.questionsKept = true; }
  }
}

// Import a file's data (checkImport's data, or exportData's) into store, through its own writes, so its encryption
// applies. options: questions, sheets, labelRule, areaIds (as checkImport). Checked again first: nothing is written
// unless all of it is valid. -> { added, skipped, differ }, added and skipped as counts per kind. A write that stops
// part way throws code 'import_stopped' with partial (what was added); importing the same file again adds the rest.
export async function importData(store, data, options = {}) {
  const { errors, data: clean } = checkData(data, options);
  if (errors.length) fail('invalid_import', `This file cannot be imported: ${errors[0].message}`, { errors });
  const specs = sheetSpecs(options.sheets);
  const existing = await readAll(store, specs);
  const plan = planImport(clean, existing);
  const done = { checks: 0, pains: 0, sheets: {}, questions: 0 };
  try { await writePlan(store, clean, existing, plan.add, specs, options.areaIds ?? null, done); }
  catch (err) { fail('import_stopped', `The import stopped part way (${err?.message || 'an error'}). Import the same file again to add the rest.`, { cause: err, partial: done }); }
  const added = { checks: done.checks, pains: done.pains, sheets: Object.fromEntries(Object.keys(plan.add.sheets).map((n) => [n, done.sheets[n] ?? 0])), questions: done.questions };
  const skipped = tally({ ...plan.skip, questions: plan.skip.questions || Boolean(done.questionsKept) });
  return { added, skipped, differ: plan.differ };
}

// The ids per kind, for comparing a source with a target.
const idsOf = (body) => ({
  checks: body.checks.map((c) => c.id), pains: body.pains.map((p) => p.checkId),
  sheets: Object.fromEntries(Object.entries(body.sheets).map(([n, rows]) => [n, rows.map((r) => r.id)])),
});

// What a source keeps, for a move (review EM-R2): the store's own list of everything it holds (contents()), never a
// list the caller names. -> { sheets: [name], unknown: [{ kind, name, rows? }] }, checked.
async function inventory(store) {
  if (typeof store?.contents !== 'function') fail('configuration', 'This store cannot list what it keeps (contents), so a move from it cannot be checked.');
  const c = await store.contents();
  if (!plain(c) || !Array.isArray(c.sheets) || !Array.isArray(c.unknown) || c.sheets.some((n) => typeof n !== 'string')) fail('configuration', 'This store did not list what it keeps.');
  return { sheets: [...c.sheets].sort(), unknown: c.unknown.map((u) => ({ kind: String(u?.kind), name: String(u?.name), ...(Number.isInteger(u?.rows) ? { rows: u.rows } : {}) })) };
}
// A fingerprint of everything a source holds: what its read actions give (readAll, with the sheets the move used) and
// its list of contents. SHA-256 over the values in a fixed key order. Kept in this page's memory only.
// -> { body, contents, print }: what was read, and its fingerprint.
async function snapshot(store, specs) {
  const contents = await inventory(store);
  const body = await readAll(store, specs);
  const hash = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable({ body, contents })));
  return { body, contents, print: [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('') };
}
// The moves this page made that came back ok and complete, by their result object: { from, specs, print, to, toKind,
// moved }, moved being the data the move compared with the target's read-back (review TC-R1). eraseSource takes only
// one of these, so a result built by hand, or edited (ok set to true), never allows an erase.
const completeMoves = new WeakMap();
// The places a move may go to before its source is erased (review EG-R1): somewhere that lasts. A tab goes when it is
// closed and the page's memory when the page is closed or reloaded, so neither is ever the only copy.
const LASTING = Object.freeze(['local-device', 'gdrive']);
const SAME_PLACE = 'Your data would be moved to the place it is already kept, so nothing is moved and nothing can be erased. Choose another place to move it to.';
// Two stores keep their data in one place (review EG-R2): the same store object, or the same place() (store.place():
// the same backend object, or a local backend of the same kind and prefix, which in one browser is the same storage).
function samePlace(a, b) {
  if (a === b) return true;
  const where = (s) => (typeof s?.place === 'function' ? s.place() : null);
  const pa = where(a), pb = where(b);
  return pa !== null && pa !== undefined && pa === pb;
}
const noneLeft = (leftOut) => leftOut.checks === 0 && leftOut.pains === 0 && Object.values(leftOut.sheets).every((n) => n === 0);

// Move everything from one store to another: list what the source keeps (contents()), export it, plan against what `to`
// holds, import, then read `to` back and compare counts and row ids per kind. The source is only read, never changed or
// erased (eraseSource is a separate step, after the person confirms). options: sheets (the questions of the source's
// further sheets), site, apiVersion, now, questions, labelRule, areaIds.
// -> { ok, complete, moved, skipped, mismatches, leftOut, notMoved, error, source }:
//   moved, skipped   counts per kind (moved from the read-back)
//   mismatches       [{ kind, sheet?, id?, reason, expected?, found? }] (reason 'missing': a source row not in the target;
//                    'kept_different': the target already had that id with other content, kept as it was; 'count': the
//                    target holds another number of rows than it held before plus those moved)
//   leftOut          { checks, pains, sheets: { name: n } }: rows the source holds but could not read, so not moved
//                    (older locked checks, rows not sealed), as in the export
//   notMoved         [{ kind, name, reason }]: what the source holds that was not moved at all: a further sheet whose
//                    questions the caller did not give (kind 'sheet', reason 'no_questions'), or a document or table this
//                    store does not know (reason 'unknown')
//   error            { code, message } when the import stopped
//   complete         nothing left out and nothing not moved
//   ok               complete, no error and no mismatch. Only then may eraseSource erase the source.
export async function moveData(from, to, options = {}) {
  if (!from || !to) fail('configuration', 'Choose two different places to move between.');
  // Refused before anything is read or written (review EG-R2): no move result exists, so no erase can follow.
  if (samePlace(from, to)) fail('same_place', SAME_PLACE);
  const { sheets = [], site, apiVersion, now, questions = null, labelRule = null, areaIds = null } = options;
  const specs = sheetSpecs(sheets);
  // One read of the source: what is moved is exactly what is fingerprinted, so an erase later compares with it.
  const snap = await snapshot(from, specs);
  const held = snap.contents;
  const notMoved = [
    ...held.sheets.filter((n) => !specs.has(n)).map((name) => ({ kind: 'sheet', name, reason: 'no_questions' })),
    ...held.unknown.map((u) => ({ kind: u.kind, name: u.name, ...(u.rows !== undefined ? { rows: u.rows } : {}), reason: 'unknown' })),
  ];
  const data = await exportFrom(from, { sheets, ...(site ? { site } : {}), ...(apiVersion ? { apiVersion } : {}), ...(now ? { now } : {}) }, () => copy(snap.body));
  const print = snap.print;
  const { errors, data: clean } = checkData(data, { questions, sheets, labelRule, areaIds });
  if (errors.length) fail('invalid_import', `This data cannot be moved: ${errors[0].message}`, { errors });
  const leftOut = copy(data.leftOut);
  const before = await readAll(to, specs);
  const plan = planImport(clean, before);
  const done = { checks: 0, pains: 0, sheets: {}, questions: 0 };
  let error = null;
  try { await writePlan(to, clean, before, plan.add, specs, areaIds, done); }
  catch (err) { error = { code: err?.code || 'request', message: err?.message || 'The move stopped part way.' }; }
  const after = await readAll(to, specs);

  const mismatches = [];
  const src = idsOf(clean), had = idsOf(before), now_ = idsOf(after);
  const moved = { checks: 0, pains: 0, sheets: {}, questions: 0 };
  const compare = (kind, srcIds, hadIds, nowIds, sheet) => {
    const have = new Set(nowIds), old = new Set(hadIds);
    let n = 0;
    for (const id of srcIds) {
      if (!have.has(id)) mismatches.push({ kind, ...(sheet ? { sheet } : {}), id, reason: 'missing' });
      else if (!old.has(id)) n++;
    }
    const expected = hadIds.length + n;
    if (nowIds.length !== expected) mismatches.push({ kind, ...(sheet ? { sheet } : {}), reason: 'count', expected, found: nowIds.length });
    return n;
  };
  moved.checks = compare('checks', src.checks, had.checks, now_.checks);
  moved.pains = compare('pains', src.pains, had.pains, now_.pains);
  for (const name of Object.keys(src.sheets)) moved.sheets[name] = compare('sheets', src.sheets[name], had.sheets[name] || [], now_.sheets[name] || [], name);
  // What arrived must read back as it left.
  const afterBy = (list, id = 'id') => new Map(list.map((r) => [r[id], r]));
  const content = (kind, rows, have, id, sheet, norm = (x) => x) => {
    const kept = new Set(sheet ? plan.skip.sheets[sheet] : plan.skip[kind]);
    for (const r of rows) {
      const got = have.get(r[id]);
      if (got && !same(norm(got), norm(r))) mismatches.push({ kind, ...(sheet ? { sheet } : {}), id: r[id], reason: kept.has(r[id]) ? 'kept_different' : 'differs' });
    }
  };
  content('checks', clean.checks, afterBy(after.checks), 'id');
  content('pains', clean.pains, afterBy(after.pains, 'checkId'), 'checkId', undefined, (p) => ({ ...p, entries: sortEntries(p.entries) }));
  for (const [name, rows] of Object.entries(clean.sheets)) content('sheets', rows, afterBy(after.sheets[name] || []), 'id', name);
  if (clean.questions) {
    if (!after.questions) mismatches.push({ kind: 'questions', reason: 'missing' });
    else if (!same(after.questions, clean.questions)) mismatches.push({ kind: 'questions', reason: before.questions ? 'kept_different' : 'differs' });
    else if (!before.questions) moved.questions = 1;
  }
  const skipped = tally(plan.skip);
  const complete = noneLeft(leftOut) && notMoved.length === 0;
  const result = { ok: complete && !error && mismatches.length === 0, complete, moved, skipped, mismatches, leftOut, notMoved, error, source: clean.counts };
  if (result.ok) completeMoves.set(result, { from, specs, print, to, toKind: to.kind, moved: clean });
  return result;
}

// Erase what the source keeps, once the person has confirmed, after a move from it (review EM-R2). Refused (code
// 'erase_refused') unless moveResult is the result moveData gave on this page for this same store and that move was ok
// and complete. Then, in this order:
//   same_place      the move's source and target turn out to be one place (review EG-R2; moveData refuses such a move
//                   first, so this is a second guard).
//   tab_only_copy   the move went into a tab's storage (store kind 'local-tab'): a tab is never a safe only copy (it
//                   goes when the tab is closed), so the source is not erased whatever the move gave (decision by
//                   cl-8.health.conductor, 19 Dec 2026: "a tab is never the only copy").
//   target_not_lasting  the move went anywhere else that is not a lasting place (review EG-R1): only this device
//                   ('local-device') and Google Drive ('gdrive') are. This page's memory ('memory') is gone when the
//                   page is closed or reloaded, so it never allows an erase either.
//   target_changed  the target the move wrote to is read again now (review TC-R1): it must still hold every check,
//                   rating of where it hurts, row of each further sheet the move used, and the person's questions, with
//                   the content the move compared. A row gone or changed, or a target that cannot be read (closed,
//                   signed out, erased, its tab gone), refuses.
//   source_changed  the source must still hold exactly what it held when it was moved: its fingerprint is taken again,
//                   and a check, a row, a sheet or anything else added, removed or changed since refuses.
// Both reads run inside the source's own erase action (eraseStorage({ check }), review TC-N3): the erase is a queued
// write of the source store, so no other action of that store (a save from this page) can run between the source's
// fingerprint and the erase; the target is read just before the fingerprint, in the same action. Another tab keeps
// its own queue, so a write from another tab to the same device storage is not held back by this one: the gap left is
// the time between the last read of the fingerprint and the backend's erase, with no wait for anything else between.
// A store over a backend (device, tab or memory) then erases everything this site keeps there (backend.mjs erase())
// and is closed. Everything means everything, by design (review TC-N1): the person keys, the device list, any agent
// grants and the data key go with the checks and rows, so nothing of the account is left in that place; the moved
// copy has its own. Google Drive is refused (code 'erase_refused'): removing Drive files is the person's own step in
// Drive, or removeChecks check by check.
export async function eraseSource(from, moveResult) {
  if (!from || !EXPORT_SOURCES.includes(from.kind)) fail('configuration', 'This store does not say where its data is kept (kind).');
  if (from.kind === 'gdrive') fail('erase_refused', 'This site does not erase your Google Drive. Remove the files in Google Drive yourself, or delete checks one by one.');
  if (typeof from.eraseStorage !== 'function') fail('configuration', 'This store cannot erase what it keeps.');
  const move = moveResult && typeof moveResult === 'object' ? completeMoves.get(moveResult) : undefined;
  if (!move || move.from !== from) fail('erase_refused', 'Nothing is erased without a complete move of everything kept here, made just now. Move your data first, then erase.');
  if (samePlace(move.from, move.to)) fail('same_place', SAME_PLACE);
  if (move.toKind === 'local-tab' || move.to.kind === 'local-tab') {
    fail('tab_only_copy', 'Your data was moved into a browser tab\'s storage, which goes when that tab is closed. A tab is never a safe only copy, so what is kept here is not erased. Move it to this device or to Google Drive first.');
  }
  if (!LASTING.includes(move.toKind) || !LASTING.includes(move.to.kind)) {
    fail('target_not_lasting', 'Your data was moved into this page\'s memory, or another place that does not last: memory is gone when the page is closed or reloaded. It is never a safe only copy, so what is kept here is not erased. Move it to this device or to Google Drive first.');
  }
  const check = async () => {
    await targetHolds(move.to, move.specs, move.moved);
    if ((await snapshot(from, move.specs)).print !== move.print) {
      fail('source_changed', 'What is kept here changed after it was moved, so it is not erased. Move it again, then erase.');
    }
  };
  const out = await from.eraseStorage({ check });
  completeMoves.delete(moveResult);
  return out;
}

// The target of a move still holds what the move compared (eraseSource, review TC-R1): every row id of every kind, with
// the same content, and the person's questions. Otherwise code 'target_changed'.
async function targetHolds(to, specs, moved) {
  const changed = (why) => fail('target_changed', `The place your data was moved to ${why}, so what is kept here is not erased. Check it, move your data again, then erase.`);
  let now;
  try { now = await readAll(to, specs); }
  catch (err) { throw new PortableError('target_changed', 'The place your data was moved to cannot be read now (it may be closed, signed out, erased or its tab gone), so what is kept here is not erased. Open it, move your data again, then erase.', { cause: err }); }
  const holds = (rows, have, id, norm = (x) => x) => {
    const by = new Map(have.map((r) => [r[id], r]));
    return rows.every((r) => by.has(r[id]) && same(norm(by.get(r[id])), norm(r)));
  };
  if (!holds(moved.checks, now.checks, 'id')) changed('no longer holds every check that was moved');
  const painsNorm = (p) => ({ ...p, entries: sortEntries(p.entries) });
  if (!holds(moved.pains, now.pains, 'checkId', painsNorm)) changed('no longer holds every rating of where it hurts that was moved');
  for (const [name, rows] of Object.entries(moved.sheets)) {
    if (!holds(rows, now.sheets[name] || [], 'id')) changed(`no longer holds every row of the ${name} sheet that was moved`);
  }
  if (moved.questions && !(now.questions && same(now.questions, moved.questions))) changed('no longer holds your questions as they were moved');
}
