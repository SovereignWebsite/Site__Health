// Counts the Google requests one visit makes with the test stand-in (no timings: counts only). Not a test; run by hand:
//   node tests/api/count-calls.mjs
import { fakeGoogle, questions, installDeviceStorage } from './helpers.mjs';
import { createDriveStore } from '../../site/api/v0/v0.10/drive-store.mjs';
import { memoryDeviceStore } from '../../site/api/v0/v0.10/device-key.mjs';
import { config } from '../../site/api/v0/v0.10/config.js';
import { syntheticUsers } from '../../site/api/v0/v0.10/synthetic.mjs';
installDeviceStorage({ after() {} });
const g = fakeGoogle();
const make = () => createDriveStore({ clientId: config.clientId, questions, env: g.env, deviceKeys: memoryDeviceStore(), deviceName: 'Test device' });
const kind = (f) => {
  const u = new URL(f.url); const p = decodeURIComponent(u.pathname);
  const q = u.searchParams.get('q'); const name = q ? /name = '([^']+)'/.exec(q)?.[1] : '';
  return `${f.method} ${u.hostname.split('.')[0]} ${p.replace(/[A-Za-z0-9_-]{12,}/g, '<id>')}${name ? ' name=' + name : ''}${u.searchParams.get('alt') ? ' alt=media' : ''}`;
};
const answers = Object.fromEntries(questions.filter(q => q.type !== 'text').map(q => [q.id, q.type === 'scale' ? (q.min ?? 0) : (q.options?.[0]?.value ?? q.options?.[0] ?? 0)]));
// Setup: a person with checks and two further sheets.
const first = make();
await first.signIn(); await first.grantDrive();
const resp = syntheticUsers(questions)[0].response;
for (let i = 0; i < 3; i++) await first.save({ ...resp, id: `synthetic-${i}`, label: `Synthetic check ${i}` });
const sheetQs = [{ id: 'note', type: 'text', label: 'A note', confidential: true }];
console.error('setup done');
// The visit measured: a fresh page with the kept sign-in, then read history, then two further sheets.
const page = make();
const before = g.log.fetches.length;
await page.signIn(); await page.grantDrive();
const afterSign = g.log.fetches.length;
await page.history();
const afterHistory = g.log.fetches.length;
for (const name of ['paper', 'about']) { try { await page.sheet(name, sheetQs).list(); } catch (e) { console.error(name, e.code || e.message); } }
const end = g.log.fetches.length;
const calls = g.log.fetches.slice(before).map(kind);
const counts = {};
for (const c of calls) counts[c] = (counts[c] || 0) + 1;
console.log(JSON.stringify({ signIn: afterSign - before, history: afterHistory - afterSign, furtherSheets: end - afterHistory, total: end - before, byKind: counts }, null, 1));
