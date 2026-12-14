#!/usr/bin/env bash
# After a deploy: check that GitHub Pages serves every built file whole, at the exact URLs the live pages use
# (with their ?v= deploy stamp), and that every module a live script imports is whole too.
# GitHub Pages has served 0-byte files after a successful deploy (Site__Health 2954306, 14 Dec 2026; My Knee Score
# before it); the cure was re-running the Pages job. Exit 1 lists every empty or short file.
#   bash tools/verify-live.sh [https://health.sovereignweb.site]
# Kept by cl-1.health.site@dinis.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
base="${1:-https://$(head -1 site/CNAME | tr -d '[:space:]')}"
node .github/ci/build.mjs >/dev/null
BASE="$base" node --input-type=module <<'EOF'
import { readFileSync, existsSync } from 'node:fs';
import { globSync } from 'node:fs';
const base = process.env.BASE.replace(/\/$/, '');
const pages = globSync('_site/**/*.html').map((p) => '/' + p.slice('_site/'.length).replace(/index\.html$/, ''));
const seen = new Map();
const local = (u) => { const p = '_site' + new URL(u).pathname; return existsSync(p) ? readFileSync(p).length : null; };
async function check(url, from) {
  if (seen.has(url) || !url.startsWith(base)) return;
  const res = await fetch(url);
  const buf = Buffer.from(await res.arrayBuffer());
  const want = local(url);
  seen.set(url, { status: res.status, bytes: buf.length, want, from });
  if (/\.(m?js)(\?|$)/.test(url)) {
    for (const m of buf.toString('utf8').matchAll(/(?:import|from)\s*\(?\s*['"]([^'"]+\.m?js[^'"]*)['"]/g)) {
      await check(new URL(m[1], url).href, url);
    }
  }
}
for (const p of pages) {
  const url = base + p;
  const res = await fetch(url);
  const html = await res.text();
  seen.set(url, { status: res.status, bytes: Buffer.byteLength(html), want: local(url.endsWith('/') ? url + 'index.html' : url), from: 'page' });
  for (const m of html.matchAll(/(?:href|src)="([^"#]+\.(?:css|m?js)(?:\?[^"]*)?)"/g)) await check(new URL(m[1], url).href, url);
}
const bad = [...seen].filter(([, r]) => r.status !== 200 || r.bytes === 0 || (r.want !== null && r.bytes < r.want * 0.5));
console.log(`checked ${seen.size} live URLs from ${pages.length} pages`);
for (const [u, r] of bad) console.log(`BAD ${u}: ${r.status}, ${r.bytes} bytes (build ${r.want ?? '?'})`);
process.exit(bad.length ? 1 : 0);
EOF
