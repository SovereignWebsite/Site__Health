// Stand-ins for the browser storage the local backend uses (site/api/v0/v0.10/backend-local.mjs): IndexedDB, session
// storage and navigator.storage. Node has none of them. Shared by tests/api/backend-local.test.mjs and
// tests/api/backend-words.test.mjs.
// IndexedDB: databases of object stores; values kept by structured clone (as IndexedDB does, CryptoKey objects
// included); requests answered in order, a task later; a transaction commits when no request is left, and is aborted
// (every change undone) when a callback throws or a request fails. A request made after the transaction is no longer
// active throws, as in a browser (so code that awaits other promises inside a transaction fails here too).
export function fakeIdb() {
  const dbs = new Map();
  const state = { failOpen: false, quotaFull: false, opens: 0 };
  const later = (fn) => setTimeout(fn, 0);
  const database = (stores) => ({
    objectStoreNames: { contains: (s) => stores.has(s) },
    createObjectStore(s) { stores.set(s, new Map()); },
    close() {},
    transaction(names, mode) {
      names = [names].flat();
      for (const n of names) if (!stores.has(n)) throw new DOMException('No such store', 'NotFoundError');
      const snapshot = names.map((n) => [n, new Map(stores.get(n))]);
      const queue = [];
      let finished = false, active = true, scheduled = false;
      queueMicrotask(() => { active = false; });
      const tx = {
        error: null,
        abort() {
          if (finished) throw new DOMException('Finished', 'InvalidStateError');
          finished = true;
          for (const [n, m] of snapshot) { const live = stores.get(n); live.clear(); for (const [k, v] of m) live.set(k, v); }
          later(() => tx.onabort?.());
        },
        objectStore(n) {
          if (!names.includes(n)) throw new DOMException('Not in this transaction', 'NotFoundError');
          const entries = () => stores.get(n);
          const op = (write, run) => {
            if (finished || !active) throw new DOMException('Transaction inactive', 'TransactionInactiveError');
            if (write && mode !== 'readwrite') throw new DOMException('Read only', 'ReadOnlyError');
            const req = { result: undefined, error: null };
            queue.push({ req, run });
            pump();
            return req;
          };
          const sorted = () => [...entries().keys()].sort();
          const quota = () => { if (state.quotaFull) throw new DOMException('Full', 'QuotaExceededError'); };
          return {
            get: (k) => op(false, () => structuredClone(entries().get(k))),
            getAll: () => op(false, () => sorted().map((k) => structuredClone(entries().get(k)))),
            getAllKeys: () => op(false, () => sorted()),
            count: () => op(false, () => entries().size),
            put: (v, k) => op(true, () => { quota(); entries().set(k, structuredClone(v)); return k; }),
            add: (v, k) => op(true, () => { quota(); if (entries().has(k)) throw new DOMException('Key exists', 'ConstraintError'); entries().set(k, structuredClone(v)); return k; }),
            delete: (k) => op(true, () => { entries().delete(k); }),
            clear: () => op(true, () => { entries().clear(); }),
          };
        },
      };
      function pump() {
        if (scheduled) return;
        scheduled = true;
        later(function next() {
          scheduled = false;
          if (finished) return;
          const item = queue.shift();
          if (!item) { finished = true; tx.oncomplete?.(); return; }
          try { item.req.result = item.run(); } catch (err) {
            item.req.error = err; tx.error = err;
            item.req.onerror?.();
            if (!finished) tx.abort();
            return;
          }
          active = true;
          try { item.req.onsuccess?.(); } catch { if (!finished) tx.abort(); return; } finally { active = false; }
          if (!finished) { scheduled = true; later(next); }
        });
      }
      pump();
      return tx;
    },
  });
  const idb = {
    open(name) {
      const request = {};
      state.opens++;
      later(() => {
        if (state.failOpen) { request.error = new DOMException('Not allowed', 'InvalidStateError'); request.onerror?.(); return; }
        const fresh = !dbs.has(name);
        if (fresh) dbs.set(name, new Map());
        request.result = database(dbs.get(name));
        if (fresh) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
    deleteDatabase(name) {
      const request = {};
      later(() => { dbs.delete(name); request.onsuccess?.(); });
      return request;
    },
  };
  return { idb, dbs, state };
}
export function fakeSession({ limit = Infinity } = {}) {
  const items = new Map();
  const used = () => [...items].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    items,
    getItem: (k) => (items.has(k) ? items.get(k) : null),
    setItem(k, v) {
      const before = items.get(k);
      items.set(k, String(v));
      if (used() > limit) { if (before === undefined) items.delete(k); else items.set(k, before); throw new DOMException('Full', 'QuotaExceededError'); }
    },
    removeItem(k) { items.delete(k); },
    key: (i) => [...items.keys()][i] ?? null,
    get length() { return items.size; },
  };
}
export function fakeStorage(answer = true) {
  const s = { calls: 0, persist: async () => { s.calls++; if (answer instanceof Error) throw answer; return answer; } };
  return s;
}
