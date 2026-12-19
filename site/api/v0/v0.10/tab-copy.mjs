// The Google Drive store's tab copy (API v0.10, design 2026-12-19-storage-two-backends.md addendum A5; Dinis, relayed:
// "Yes when using drive also leverage local storage (on tab) for performance"). Used by drive-store.mjs only, with
// createHealthStore({ tabCopy: true }) and no backend.
//
// After each successful Drive read of history(), pains() and a further sheet's list(), the health store keeps what it
// read here, in a local tab backend (backend-local.mjs, kind 'tab', prefix "<storePrefix>-copy"): the tab's session
// storage, every value sealed at rest with a key made in this browser (addendum A4). A page in the same tab can then
// draw at once from the copy (history({ cached: true }) and the like), with no Google request, and calls the normal
// read, which reads Drive again and replaces the copy.
//
// Documents kept (their names are clear at rest, as every local backend's are; their values are sealed):
//   owner          { v, owner }: the Google account (its sub) the copy belongs to
//   history        { v, owner, shape, copiedAt, value }: what history() gave
//   pains          the same, for pains()
//   sheet.<name>   the same, for a further sheet's list(): value { rows, skipped, unreadable }
// The account's sub is only ever inside a sealed value, never in a name or in clear. shape is a SHA-256 of the
// questions (and a sheet's typed score rule) the value was read with: a copy read with other questions is not given.
// A copy of another account than the one asking is never given: it is erased at once (claim(), get(), put()).
//
// Every failure here is kept here: the copy is a speed-up, so a copy that cannot be read, written or opened is given as
// none (and erased where it can be), and the action it serves goes on as without it. Nothing here makes a request.
import { localBackend } from './backend-local.mjs';

const V = 1;
const OWNER = 'owner';
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

// The shape of what a value was read with: a hash of the JSON given, so the copy never shows rows read with other questions.
export async function copyShape(value) {
  return hex(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value))));
}
export const copyPrefix = (storePrefix) => `${storePrefix}-copy`;

// prefix: the site's storePrefix. idb, session: stand-ins for IndexedDB and session storage (tests); default the browser's.
// -> { get(sub, name, shape), put(sub, name, shape, value, copiedAt), drop(names), claim(sub), erase() }
export function createTabCopy({ prefix, idb, session, now } = {}) {
  const tab = localBackend({ kind: 'tab', prefix: copyPrefix(prefix),
    ...(idb ? { idb } : {}), ...(session ? { session } : {}), ...(now ? { now } : {}) });
  let off = false;        // this tab cannot keep a copy at all: every call is then a no-op
  let opening = null;
  // Opened once; a key that no longer opens (another tab of this site swept it) is erased and made again.
  async function ready() {
    if (off) return false;
    if (tab.connected) return true;
    opening ??= (async () => {
      try { await tab.connect(); }
      catch (err) {
        if (err?.code !== 'refused') throw err;
        await tab.erase();
        await tab.connect();
      }
    })().finally(() => { opening = null; });
    try { await opening; return true; } catch { off = true; return false; }
  }
  async function erase() {
    if (!(await ready())) return;
    try { await tab.erase(); } catch { off = true; }
  }
  // A step that fails leaves no copy behind that could be out of date: all is erased, and if even that fails, the copy
  // is turned off for this page.
  async function safely(fn, fallback) {
    try {
      if (!(await ready())) return fallback;
      return await fn();
    } catch {
      await erase();
      return fallback;
    }
  }
  const readValue = async (name) => (await tab.readDoc(name))?.value ?? null;
  // The owner kept: erased when it is another account. -> true when the copy is (now) this account's or empty.
  async function owned(sub, write) {
    const kept = await readValue(OWNER);
    if (kept && kept.owner === sub && kept.v === V) return true;
    if (kept) await tab.erase();
    if (write) await tab.writeDoc(OWNER, { v: V, owner: sub });
    return !kept || write;
  }
  return Object.freeze({
    // At sign-in: a copy of another account is erased at once.
    claim: (sub) => safely(async () => { await owned(sub, false); }),
    // -> { value, copiedAt } for this account and shape, or null.
    get: (sub, name, shape) => safely(async () => {
      if (!(await owned(sub, false))) return null;
      const doc = await readValue(name);
      if (!doc || doc.v !== V || doc.owner !== sub || doc.shape !== shape || typeof doc.copiedAt !== 'string') return null;
      return { value: doc.value, copiedAt: doc.copiedAt };
    }, null),
    // After a Drive read that succeeded. A value the tab cannot keep (too large, or the tab's storage is full) leaves no
    // copy of that name: the older one is removed.
    put: (sub, name, shape, value, copiedAt) => safely(async () => {
      await owned(sub, true);
      try { await tab.writeDoc(name, { v: V, owner: sub, shape, copiedAt, value }); }
      catch (err) { await tab.removeDoc(name); if (err?.code !== 'bad_value' && err?.code !== 'quota') throw err; }
    }),
    // Before a write to Drive: what it may change is no longer given from the copy.
    drop: (names) => safely(async () => { for (const n of names) await tab.removeDoc(n); }),
    erase,
  });
}
