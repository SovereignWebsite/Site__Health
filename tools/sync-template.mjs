// Called by tools/sync-template.sh: node tools/sync-template.mjs <template site/ dir> <commit> <repository URL>.
// 1. Removes every file the last sync wrote (site/template.json lists them), so files the template dropped go too.
// 2. Copies the template's site/ except what this repository owns or phase one leaves out (EXCLUDE).
// 3. Rewrites the copied pages the same way every time (overlay/README.md): domain, site name, the top bar to the
//    other health sites, the footer credit, the notice line, and links to pages left out.
// 4. Applies overlay/files/ last (whole files that differ, such as js/config.js) and overlay/pages/ (a page's <main>
//    and its title and description, inside the template's own shell).
// 5. Writes site/template.json: the commit, and for every file its template hash, its written hash and how it was made.
// The template's API (docs/api-guide.md): only the pinned, released version folder is copied (API below), byte for
// byte and checked against its manifest; js/api.mjs is pointed at it and configures it with this site's settings
// (overlay/files/js/health-config.mjs). The template's tools/stamp-assets.mjs comes too, so the build never stamps
// inside the frozen folder.
// Kept by cl-1.health.site@dinis. Nothing here edits a template file in place: run it again to rebuild them all.
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { manifestFor } from './api-release.mjs';

const [from, commit, repository] = process.argv.slice(2);
if (!from || !/^[0-9a-f]{40}$/.test(commit || '')) throw Error('usage: node tools/sync-template.mjs <site dir> <40-hex commit> <repo>');
const site = 'site';
const overlay = 'overlay';
const manifestFile = join(site, 'template.json');
const DOMAIN_FROM = 'https://health-check.template.sovereignweb.site';
const DOMAIN_TO = 'https://health.sovereignweb.site';
// The pinned API version and its manifest's sha256, as cl-1.health.template released it (reviewed and attested).
const API = { version: 'v0.9', line: 'v0', manifestSha256: 'ab52506b62086010f6f217096adbfc05f5cb4a1331cad258095a622baf4f4bd6' };
const API_DIR = `api/${API.line}/${API.version}/`;
// The hub's own API version in progress (cl-8.health.template, 19 Dec 2026: the template is locked, Dinis, so the API's
// next version lives here; cl-8.health.site agreed). It is never copied, rewritten or removed by this sync: it is not in
// the template's copy (api/ is excluded but for API_DIR) and not in template.json's files. Its pin is
// tools/api-release.mjs manifestFor(folder, version, path, false) as JSON, sha256; every change to the folder changes
// this pin in the same reviewed branch. from: where it started (the template's v0.10 at that commit). The deploy serves
// its files under /api/, but nothing links or imports it until it is released here (overlay/README.md).
const API_IN_PROGRESS = { version: 'v0.10', line: 'v0', from: 'https://github.com/SovereignWebsite/Site__Template__Health-Check/tree/4303084077c6eea0c48d1780cf57ea661887714f', manifestSha256: '4dd05107f355a43090c1cfed29abf99fd1fc7e9c965bfb856a1f80e570434390' };
const API_IN_PROGRESS_DIR = `api/${API_IN_PROGRESS.line}/${API_IN_PROGRESS.version}/`;

// Owned by this repository (seeded by SovereignWebsite__IaC or kept here), or left out in phase one.
const EXCLUDE = [
  { path: 'CNAME', why: 'this site' },
  { path: 'keys/', why: 'this site: its own agents' },
  { path: 'llms.txt', why: 'this site' },
  { path: 'admin/index.html', why: 'this site: about this site (seed)' },
  { path: 'admin/agents/', why: "the template's development activity" },
  { path: 'agents/', why: 'this site (seed)' },
  { path: 'policy/', why: 'this site (seed)' },
  { path: 'start/', why: 'this site (seed)' },
  { path: 'data/agents.json', why: 'this site' },
  { path: 'doctor/', why: 'phase one: no doctor view (Dinis, 13 Dec 2026)' },
  { path: 'js/doctor-page.mjs', why: 'phase one: used only by the doctor view' },
  { path: 'assets/doctor.css', why: 'phase one: used only by the doctor view' },
  { path: 'articles/', why: 'doctor and sharing material (Dinis, 13 Dec 2026 ~19:11Z: tight site, no doctor article or presentation)' },
  { path: 'presentations/', why: 'doctor and sharing material (Dinis, 13 Dec 2026 ~19:11Z)' },
  // Tight go-to-market site, capture first (Dinis ~19:11Z; trim agreed by cl-1.health.conductor 19:13Z).
  { path: 'demo/', why: 'tight site: the encryption demo is a template exercise' },
  { path: 'js/demo-page.mjs', why: 'tight site: used only by demo/' },
  { path: 'check/', why: 'tight site: the original check is a template exercise' },
  { path: 'js/check-page.mjs', why: 'tight site: used only by check/' },
  { path: 'assets/check-workspace.css', why: 'tight site: used only by check/' },
  { path: 'admin/digital-me/', why: 'tight site: an administrator tool' },
  { path: 'js/admin-mapping.mjs', why: 'tight site: used only by admin/digital-me/' },
  { path: 'assets/admin-mapping.css', why: 'tight site: used only by admin/digital-me/' },
  { path: 'admin/questions/', why: 'tight site: an administrator tool (test data only)' },
  { path: 'js/admin-questions.mjs', why: 'tight site: used only by admin/questions/' },
  { path: 'assets/admin-questions.css', why: 'tight site: used only by admin/questions/' },
  { path: 'admin/decisions/', why: "tight site: the template's own decisions record (an administrator page)" },
  { path: 'assets/admin-decisions.css', why: 'tight site: used only by admin/decisions/' },
  { path: 'designs/', why: 'the design experiments stay on the template (Dinis, 14 Dec 2026 ~00:56Z)' },
  { path: 'sharing/', why: 'phase one: no sharing with a doctor or anyone (Dinis, 13 Dec 2026)' },
  { path: 'example-sharing/', why: 'phase one: no sharing, not even as an example' },
  { path: 'customise/', why: "the template's page for businesses that want their own version" },
  { path: 'agent-access/', why: 'agent access is off on this site until Dinis decides (cl-1.health.conductor)' },
  { path: 'activity/', why: "the simulated credit's activity: no credit meter here (meter.mjs writes nothing without #hc-credit)" },
  { path: 'js/activity-page.mjs', why: 'used only by activity/' },
  // The visit's pages (js/visit-pages.mjs) stay, live and example twins alike: the visit routes its steps to them
  // (example-history/ and the rest in example mode). Only the sharing step is left out, hidden with sharing off.
  // Shipped by the template but never loaded here (cl-1.google.dev, review HS3-3).
  { path: 'assets/family-bar.css', why: "the template's SovereignWeb bar style (bar removed here)" },
  { path: 'assets/customise.css', why: 'used only by customise/' },
  { path: 'js/observatory.mjs', why: 'used only by template pages left out' },
  { path: 'js/admin-agents.mjs', why: 'used only by admin/agents/' },
  { path: 'api/', why: `the template's API: every version but the pinned ${API_DIR} (latest moves; a version in progress is not for a live site)`, keep: API_DIR },
];
// Pages left out: links to them are removed from lists and footers, and any left elsewhere fail the sync.
const GONE = 'doctor|admin\\/agents|admin\\/digital-me|admin\\/questions|admin\\/decisions|articles|presentations|demo|check|designs|sharing|example-sharing|customise|agent-access|activity';
const excluded = (p) => EXCLUDE.some((e) => (e.path.endsWith('/') ? p.startsWith(e.path) && !(e.keep && p.startsWith(e.keep)) : p === e.path));

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const walk = (dir, base = dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p, base) : [relative(base, p).split('\\').join('/')];
}).sort();
const read = (p) => readFileSync(p, 'utf8');
const partial = (name) => read(join(overlay, 'partials', name)).trimEnd();

// The hub's API in progress must be there, untouched, and as pinned (API_IN_PROGRESS): checked before anything is
// removed or written, so a mismatch stops the sync with nothing changed (review AL-R1).
const inProgressDir = join(site, API_IN_PROGRESS_DIR);
if (!existsSync(inProgressDir)) throw Error(`${API_IN_PROGRESS_DIR} is missing: the hub's own API in progress`);
const pinNow = sha(Buffer.from(JSON.stringify(manifestFor(inProgressDir, API_IN_PROGRESS.version, `/${API_IN_PROGRESS_DIR}`, false))));
if (pinNow !== API_IN_PROGRESS.manifestSha256) throw Error(`${API_IN_PROGRESS_DIR} does not match its pin (sha256 ${pinNow}); change the folder and the pin in one reviewed branch`);
// 1. Remove what the last sync wrote (never the hub's API in progress).
if (existsSync(manifestFile)) {
  for (const p of Object.keys(JSON.parse(read(manifestFile)).files)) {
    if (p.startsWith(API_IN_PROGRESS_DIR)) throw Error(`template.json lists ${p}, inside the hub's own ${API_IN_PROGRESS_DIR}`);
    rmSync(join(site, p), { force: true });
  }
  // and the folders that left empty
  const prune = (dir) => {
    for (const n of readdirSync(dir)) { const d = join(dir, n); if (statSync(d).isDirectory()) prune(d); }
    if (dir !== site && readdirSync(dir).length === 0) rmSync(dir, { recursive: true });
  };
  prune(site);
}

// 2 and 3. Copy, and rewrite pages.
const files = {};
const counts = { copied: 0, transformed: 0, overlay: 0, excluded: 0 };
// The health family bar, drawn from overlay/files/family/family.json with the same familyLinks() the copied module
// uses in other health sites' pages (Dinis, 15 Dec 2026 ~21:03Z: "build and connect all these sites together").
const { familyLinks } = await import(pathToFileURL(join(overlay, 'files', 'family', 'health-family.mjs')).href);
const family = JSON.parse(read(join(overlay, 'files', 'family', 'family.json')));
const escHtml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const topBar = '<nav class="health-sites" aria-label="Health family" data-health-family>' +
  familyLinks(family, new URL(DOMAIN_TO).host).map((l) => `<a href="${escHtml(l.url)}"${l.current ? ' aria-current="page"' : ''}>${escHtml(l.name)}</a>`).join('') + '</nav>';
// Only addresses familyLinks() accepts (live, https, host root) are linked, as in the bar (Semgrep nit on 65b0b65).
const linkable = new Set(familyLinks(family, new URL(DOMAIN_TO).host).map((l) => l.url));
// The hub's routes (home page): each family site's body areas, from family.json; anything else is marked in a check-up.
// hub.mjs reads them from these list items (data-regions), so the figure and the list cannot disagree.
const hubRoutes = '<ul class="hub-routes">\n' + family.sites.filter((f) => f.part).map((f) => {
  const linked = linkable.has(f.url);
  return `  <li data-regions="${escHtml((f.regions || ['*whole']).join(' '))}"${linked ? '' : ' data-not-live'}>${linked ? `<a href="${escHtml(f.url)}">${escHtml(f.name)}</a>` : `<strong>${escHtml(f.name)}</strong> (not live yet)`}: ${escHtml(f.part)}</li>`;
}).join('\n') + '\n  <li data-regions="*"><a href="/google/">Check in</a>: anywhere else, marked on your own body map in a check-up</li>\n</ul>';
// The home page's "Health family" list: every site, live ones linked.
const familyList = '<ul class="health-family-list">\n' + family.sites.map((f) =>
  `  <li>${linkable.has(f.url) ? `<a href="${escHtml(f.url)}">${escHtml(f.name)}</a>` : `<strong>${escHtml(f.name)}</strong> (not live yet)`}: ${escHtml(f.about)}</li>`).join('\n') + '\n</ul>';
const credit = partial('footer-credit.html');
const footAbout = partial('foot-about.html');
const notice = partial('notice-line.html');
// Build the public menu from the same manifest as the family bar. The account
// switch still owns the signed-in links, independently of the clinic action.
const hub = family.sites.find((s) => s.id === 'health');
const platform = family.sites.find((s) => s.id === 'platform');
const mastNav = '<nav class="local-links" aria-label="Health check">' + hub.menu.links.map(([label, url]) => {
  if (!/^\/[a-z-]+\/$/.test(url)) throw Error('Expected a local Health page');
  return `<a href="${escHtml(url)}">${escHtml(label)}</a>`;
}).join('') + '</nav>';
const [clinicLabel, clinicUrl] = hub.menu.clinic;
if (clinicUrl !== platform.url + 'work-with-us/#clinicians') throw Error('Unexpected clinic destination');
const clinicLink = linkable.has(platform.url)
  ? `<a class="clinic" href="${escHtml(clinicUrl)}">${escHtml(clinicLabel)} <span aria-hidden="true">↗</span></a>` : '';
// Each stylesheet's dark rules sit in assets/dark/<name>.css, linked right after it (darkLinks), so a page takes only
// the dark rules of the stylesheets it loads, in the same order as the light ones.
const style = '<script src="/js/health-theme.js"></script>\n<link rel="stylesheet" href="/family/health-family.css">\n<link rel="stylesheet" href="/assets/health-site.css">\n<link rel="stylesheet" href="/assets/dark/health-site.css">';
const darkLinks = (s) => s.replace(/<link rel="stylesheet" href="([^"]*?)assets\/([\w-]+)\.css(?:\?[^"]*)?">/g, (m, pre, n) => `${m}\n<link rel="stylesheet" href="${pre}assets/dark/${n}.css">`);
// A light sheet's own device-dark block (prefers-color-scheme: dark) would override a visitor's Light choice on a dark
// device. In the sheets that pages with the switch load, it is kept only for when scripts do not run (no data-theme
// then); its hand-made colours come back through the dark sheet (dark-theme.mjs). The dark block below checks the list.
const SWITCH_SHEETS = new Set(['assets/admin-timeline.css']);
const deviceDarkOff = (css) => css.replace(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{/g, '@media (prefers-color-scheme:dark) and (scripting:none){');
const OBS = '<script defer src="/assets/obs/config.js"></script>\n<script defer src="/assets/obs/sg-obs.js"></script>';
const OBS_HOST = 'https://dev.send.sgraph.ai';
const pages = JSON.parse(read(join(overlay, 'pages.json')));
const overlaid = new Set(Object.keys(pages));

function transform(html, path) {
  let s = html.split(DOMAIN_FROM).join(DOMAIN_TO);
  s = s.replace(/(<meta property="og:site_name" content=")Health check template(")/, '$1Health$2')
    .replace(/(<meta property="og:image:alt" content=")Health check template(")/, '$1Health, sponsored by OmKneeHealth$2')
    .replace(/(<title>[^<]*): Health check template<\/title>/, '$1: Health</title>')
    .replace(/(<meta (?:property="og:title"|name="twitter:title") content="[^"]*): Health check template"/g, '$1: Health"');
  // The template's own SovereignWeb bar (family-bar, from 8fd6e02) gives way to the health family bar
  // (AgileCell__Service__Health family.md): one bar at the top, and the deploy's quality check refuses a second strip.
  s = s.replace(/<nav class="family-bar"[\s\S]*?<\/nav>\n?/, '')
    .replace(/<link rel="stylesheet" href="[^"]*assets\/family-bar\.css">\n?/, '')
    .replace(/<script type="module" src="[^"]*js\/family-bar\.mjs"><\/script>\n?/, '');
  // Visit counting (sg-obs v1.2.0, overlay/files/assets/obs/; Dinis, 15 Dec 2026 ~17:12Z): on every page, its config first,
  // both deferred, and the one host its notes go to added to the page's connect-src.
  s = s.replace(/<\/head>/, `${OBS}\n</head>`);
  s = s.replace(/(<meta http-equiv="Content-Security-Policy" content="[^"]*connect-src 'self')/, `$1 ${OBS_HOST}`);
  // DM Sans from /family/fonts/ (the family files): font-src 'self' (cl-1.health.conductor, 15 Dec 2026 ~22:59Z).
  s = s.replace(/(<meta http-equiv="Content-Security-Policy" content="[^"]*?)(; base-uri)/, "$1; font-src 'self'$2");
  const mast = /<header class="mast">/.test(s);
  const foot = s.lastIndexOf('</footer>');
  if (mast) {
    s = darkLinks(s).replace(/<\/head>/, `${style}\n<script type="module" src="/js/health-nav.mjs"></script>\n</head>`).replace(/<header class="mast">/, `${topBar}\n<header class="mast">`);
    s = s.replace('<p class="notice-line">A template, not medical advice. Please enter test data only. Share only with a test account you control.</p>', notice);
    s = s.replace('<p class="footnote">A template, not medical advice. Please enter test data only. Share only with a test account you control.</p>',
      notice.replace('class="notice-line"', 'class="footnote"'));
    s = s.replace('<p class="doc-note">A template, not medical advice. Please enter test data only. Share only with a test account you control.</p>',
      notice.replace('class="notice-line"', 'class="doc-note"'));
    s = s.replace(/<nav aria-labelledby="foot-about">[\s\S]*?<\/nav>/, footAbout);
    // No simulated credit meter in a live site's masthead (meter.mjs does nothing without #hc-credit).
    s = s.replace(/\s*<div id="hc-credit"[^>]*><\/div>/, '');
    // The masthead keeps the template's name, "Health check", as in Dinis's target design (16 Dec 2026); the family bar
    // says "Health" (cl-8.health.site review of cg-1 PR #4, N1).
    // The masthead's own links: the capture journey, how it works and Privacy.
    const here = '/' + path.replace(/index\.html$/, '');
    s = s.replace(/<nav aria-label="Health check">[\s\S]*?<\/nav>/, () => mastNav.replace(`href="${here}"`, `href="${here}" aria-current="page"`) + clinicLink);
    s = s.replace(/<a href="https:\/\/github\.com\/SovereignWebsite\/Site__Template__Health-Check">Source code<\/a>/g,
      '<a href="https://github.com/SovereignWebsite/Site__Health">Source code</a>');
    // The credit goes inside the page's last footer (one contentinfo landmark), or in a new one if it has none.
    s = foot >= 0 ? s.slice(0, s.lastIndexOf('</footer>')) + `${credit}\n</footer>` + s.slice(s.lastIndexOf('</footer>') + 9)
      : s.replace(/<\/body>/, `<footer class="health-foot">\n${credit}\n</footer>\n</body>`);
  }
  // The visit pages' data switch: "Example" reads better on a live site than "Synthetic data" (it opens the example).
  s = s.replace(/(<nav aria-label="Choose data" class="mode-switch">\s*<a [^>]*>)Synthetic data(<\/a>)/, '$1Example$2');
  // Phase one has no sharing (config.sharing false), so the rehearsal's banner names only Drive.
  s = s.replace('<span>Drive and the test doctor’s view are simulated. Reloading clears the visit.</span>', '<span>Drive is simulated. Reloading clears the visit.</span>');
  // List items and footer links for pages this site leaves out.
  s = s.replace(new RegExp(`<li><a href="(?:\\.\\.\\/|\\/)*(?:${GONE})\\/[^"]*">[^<]*<\\/a><\\/li>`, 'g'), '');
  s = s.replace(/<footer>([\s\S]*?)<\/footer>/g, (m) => m.replace(new RegExp(`<a href="(?:\\.\\.\\/)*(?:${GONE})\\/[^"]*">[^<]*<\\/a>`, 'g'), ''));
  // Links to pages this site leaves out fail the sync (checked after the overlay for overlaid pages).
  if (!overlaid.has(path)) refuseGone(s, path);
  return s;
}
function refuseGone(s, path) {
  const gone = new RegExp(`<a [^>]*href="(?:\\.\\.\\/|\\/)*(?:${GONE})\\/[^"]*"[^>]*>`);
  if (gone.test(s)) throw Error(`${path}: a link to a page left out; add a rule to overlay/README.md and here`);
}

// The pinned API version: its manifest must be the released one, and every file in the folder must match it.
const apiManifestPath = join(from, API_DIR, 'manifest.json');
if (!existsSync(apiManifestPath)) throw Error(`${API_DIR}manifest.json is not in the template at this commit`);
if (sha(readFileSync(apiManifestPath)) !== API.manifestSha256) throw Error(`${API_DIR}manifest.json is not the pinned release (sha256 differs)`);
const apiManifest = JSON.parse(read(apiManifestPath));
const listed = new Set(apiManifest.files.map((f) => f.path));
for (const f of apiManifest.files) {
  if (sha(readFileSync(join(from, API_DIR, f.path))) !== f.sha256) throw Error(`${API_DIR}${f.path} does not match its manifest`);
}
for (const p of walk(join(from, API_DIR))) if (p !== 'manifest.json' && !listed.has(p)) throw Error(`${API_DIR}${p} is not in its manifest`);

// js/api.mjs: the one file through which the template's pages reach the API. Point it at the pinned version and
// configure it, once, with this site's settings, locked (site-config.mjs checks every key).
function pinApi(src) {
  if (!src.includes("'../api/latest/")) throw Error('js/api.mjs no longer imports ../api/latest/: look at the template before syncing');
  const pinned = src.split("'../api/latest/").join(`'../${API_DIR}`);
  const head = `import { configure as configureHealthSite } from '../${API_DIR}site-config.mjs';\nimport { healthConfig } from './health-config.mjs';\n` +
    `// Site__Health: this site's settings, set once and locked before any page code runs (tools/sync-template.mjs).\nconfigureHealthSite(healthConfig, { lock: true });\n`;
  const out = head + pinned;
  if (out.split('\n').some((l) => !/^\s*\/\//.test(l) && l.includes('api/latest'))) throw Error('js/api.mjs code still names api/latest after pinning');
  return out;
}

for (const p of walk(from)) {
  if (excluded(p)) { counts.excluded++; continue; }
  const buf = readFileSync(join(from, p));
  const out = join(site, p);
  mkdirSync(dirname(out), { recursive: true });
  let written = buf;
  let how = 'copied';
  if (p.endsWith('.html')) {
    const t = transform(buf.toString('utf8'), p);
    if (t !== buf.toString('utf8')) { written = Buffer.from(t); how = 'transformed'; }
  } else if (SWITCH_SHEETS.has(p)) {
    written = Buffer.from(deviceDarkOff(buf.toString('utf8'))); how = 'transformed';
  } else if (p === 'js/api.mjs') {
    written = Buffer.from(pinApi(buf.toString('utf8'))); how = 'transformed';
  }
  writeFileSync(out, written);
  files[p] = { template: sha(buf), written: sha(written), how };
  counts[how]++;
}

// 4. Overlay: whole files, then pages.
for (const p of walk(join(overlay, 'files'))) {
  const buf = readFileSync(join(overlay, 'files', p));
  mkdirSync(dirname(join(site, p)), { recursive: true });
  cpSync(join(overlay, 'files', p), join(site, p));
  files[p] = { template: files[p]?.template ?? null, written: sha(buf), how: 'overlay' };
  counts.overlay++;
}

for (const [p, page] of Object.entries(pages).sort(([, a], [, b]) => (b.shell ? 1 : 0) - (a.shell ? 1 : 0))) {
  // A page of this site's own, built on another page's shell (its head, masthead and footer as the sync wrote them).
  if (page.shell) {
    if (!files[page.shell] || files[p]) throw Error(`${p}: shell ${page.shell} missing, or ${p} is a template page`);
    const url = `${DOMAIN_TO}/${p.replace(/index\.html$/, '')}`;
    const base = '/' + page.shell.replace(/[^/]*$/, '');
    // The shell's relative links (assets/..., js/..., how-it-works/) are made absolute, so they hold one folder down.
    // Shell pages go first (below), so the shell is the page as the sync wrote it from the template, before its own
    // overlay; the hub's script is stripped all the same, in case a shell page ever carries it.
    const shellHtml = read(join(site, page.shell)).replace(/<script type="module" src="(?:[^"]*\/)?hub\.mjs(?:\?[^"]*)?"><\/script>\n?/g, '')
      .replace(/\b(href|src)="(?![a-z][a-z0-9+.-]*:|\/|#)([^"]*)"/gi, (m, a, v) => { const u = new URL(v, `https://shell.invalid${base}`); return `${a}="${u.pathname}${u.search}${u.hash}"`; })
      .replace(/(<link rel="canonical" href=")[^"]*"/, `$1${url}"`).replace(/(<meta property="og:url" content=")[^"]*"/, `$1${url}"`);
    mkdirSync(dirname(join(site, p)), { recursive: true });
    writeFileSync(join(site, p), shellHtml);
    files[p] = { template: null, written: null, how: 'overlay', shell: page.shell };
  }
  if (!files[p]) throw Error(`${p}: overlay page has no template shell`);
  let s = read(join(site, p));
  const main = page.main ? read(join(overlay, 'pages', page.main)).trimEnd() : null;
  const esc = (v) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const before = s;
  if (main) s = s.replace(/<main id="main"[^>]*>[\s\S]*?<\/main>/, () => main.replace('<!-- health-family-list -->', familyList).replace('<!-- hub-routes -->', hubRoutes));
  if (main && main.includes('data-hub')) s = s.replace('</head>', '<script type="module" src="/js/hub.mjs"></script>\n</head>');
  s = s.replace(/<title>[^<]*<\/title>/, `<title>${page.title}</title>`)
    .replace(/(<meta (?:property="og:title"|name="twitter:title") content=")[^"]*"/g, `$1${esc(page.title)}"`)
    .replace(/(<meta (?:name="description"|property="og:description"|name="twitter:description") content=")[^"]*"/g, `$1${esc(page.description)}"`);
  if (s === before || (main && !s.includes(main.split('<!--')[0]))) throw Error(`${p}: overlay page did not apply`);
  refuseGone(s, p);
  writeFileSync(join(site, p), s);
  files[p] = { ...files[p], written: sha(Buffer.from(s)), how: 'overlay' };
  counts.overlay++;
}

// The template's family-profile test (phase one: no doctor sharing, no agent access, in live, rehearsal and example),
// run here against this site as built: the pinned API instead of api/latest, this site's own locked configuration
// (js/api.mjs, health-config.mjs) and its own site-settings.mjs. Each change must apply exactly once.
const profileSrc = join(from, '..', 'tests', 'family-profile.test.mjs');
if (!existsSync(profileSrc)) throw Error('tests/family-profile.test.mjs is not in the template at this commit');
const profileBuf = readFileSync(profileSrc);
let profile = profileBuf.toString('utf8');
const once = (a, b) => {
  if (profile.split(a).length !== 2) throw Error(`family-profile.test.mjs: expected one ${JSON.stringify(a)}`);
  profile = profile.replace(a, () => b);
};
once("const FAMILY_CONFIG = { sharing: false, productName: 'Family check' };",
  "const FAMILY_CONFIG = null; // Site__Health: js/api.mjs configures and locks this site's own settings (health-config.mjs)\n" +
  "const TEMPLATE_SETTINGS = 'export const siteSettings = Object.freeze({ agentAccess: true, agentAccessDemo: true });';");
once('runChild({ settings: null, config: FAMILY_CONFIG, visits: false })', 'runChild({ settings: TEMPLATE_SETTINGS, config: FAMILY_CONFIG, visits: false })');
once('runChild({ settings: EMPTY_SETTINGS, config: FAMILY_CONFIG, visits: true })', 'runChild({ settings: null, config: FAMILY_CONFIG, visits: true })');
once('cfg.configure(config, { lock: true });', 'if (config) cfg.configure(config, { lock: true });');
if (profile.split("productName: 'Family check' }").length !== 3) throw Error('family-profile.test.mjs: expected two Family check results');
profile = profile.split("productName: 'Family check' }").join("productName: 'Health check' }");
profile = profile.split("'api/latest/").join(`'${API_DIR}`).split("'site/api/latest/").join(`'site/${API_DIR}`);
if (profile.includes('api/latest')) throw Error('family-profile.test.mjs still names api/latest');
profile = `// Copied from the template's tests/family-profile.test.mjs by tools/sync-template.mjs and adapted to this site; do not edit.\n` + profile;
writeFileSync('tests/family-profile.test.mjs', profile);

// The dark theme (tools/dark-theme.mjs): for each stylesheet, its colour rules turned over under :root[data-theme="dark"],
// in assets/dark/ under the same name; pages link each one right after its light sheet. The family's stylesheet has none:
// the family bar is the same dark band on every family site, in both themes.
{
  const { darkRules } = await import(pathToFileURL(join('tools', 'dark-theme.mjs')).href);
  rmSync(join(site, 'assets', 'dark'), { recursive: true, force: true });
  mkdirSync(join(site, 'assets', 'dark'));
  const sheets = readdirSync(join(site, 'assets')).filter((n) => n.endsWith('.css')).sort().map((n) => [n, join(site, 'assets', n)]);
  for (const [n, from] of sheets) {
    const dark = `/* Generated by tools/sync-template.mjs with tools/dark-theme.mjs from ${from.slice(site.length + 1)}. Do not edit. */\n` +
      ':root[data-theme="dark"] { color-scheme: dark }\n' + darkRules(read(from)) + '\n';
    writeFileSync(join(site, 'assets', 'dark', n), dark);
    files[`assets/dark/${n}`] = { template: null, written: sha(Buffer.from(dark)), how: 'generated' };
  }
  for (const p of Object.keys(files)) if (p.endsWith('.html') && files[p].written && read(join(site, p)).includes('health-theme.js')) {
    const h = read(join(site, p)), used = [...h.matchAll(/href="[^"]*assets\/(?!dark\/)([\w-]+)\.css(?:\?[^"]*)?"/g)].map((m) => m[1]);
    const missing = used.filter((n) => !h.includes(`assets/dark/${n}.css"`));
    if (missing.length) throw Error(`${p}: no dark stylesheet after ${missing.join(', ')}`);
    // A device-dark block that only styles the seed pages (header.top: no switch there) is left alone.
    const seedOnly = (css) => [...css.matchAll(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)]
      .every((m) => [...m[1].matchAll(/([^{}]+)\{/g)].every((r) => r[1].split(',').every((x) => x.includes('header.top'))));
    const deviceDark = used.filter((n) => { const css = read(join(site, 'assets', `${n}.css`)).replace(/\/\*[\s\S]*?\*\//g, '');
      return !SWITCH_SHEETS.has(`assets/${n}.css`) && /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{/.test(css) && !seedOnly(css); });
    if (deviceDark.length) throw Error(`${p}: ${deviceDark.join(', ')} follow the device's dark mode over the switch; add them to SWITCH_SHEETS`);
  }
}

// The template's build helper, so the build leaves the frozen API folder and its G17 copy byte for byte.
const tools = {};
const stamper = join(from, '..', 'tools', 'stamp-assets.mjs');
if (!existsSync(stamper)) throw Error('tools/stamp-assets.mjs is not in the template at this commit');
const stamperBuf = readFileSync(stamper);
writeFileSync('tools/stamp-assets.mjs', stamperBuf);
tools['tools/stamp-assets.mjs'] = { template: sha(stamperBuf), written: sha(stamperBuf), how: 'copied' };
tools['tests/family-profile.test.mjs'] = { template: sha(profileBuf), written: sha(Buffer.from(profile)), how: 'transformed' };

writeFileSync(manifestFile, JSON.stringify({
  about: 'This site is a white label of the health-check template: its site/ copied at this commit by tools/sync-template.sh. how: copied (byte for byte), transformed (pages rewritten by the sync, overlay/README.md), overlay (overlay/). Do not edit these files by hand.',
  template: { repository, commit },
  api: { ...API, path: `/${API_DIR}` },
  apiInProgress: { ...API_IN_PROGRESS, path: `/${API_IN_PROGRESS_DIR}`, owner: 'this repository (not copied from the template)' },
  overrides: Object.fromEntries((process.env.SYNC_OVERRIDES || '').split(',').filter(Boolean).map((e) => e.split('='))),
  excluded: EXCLUDE,
  files,
  tools,
}, null, 1) + '\n');
console.log(`synced ${repository} @ ${commit.slice(0, 7)}: ${counts.copied} copied, ${counts.transformed} transformed, ${counts.overlay} overlay, ${counts.excluded} excluded`);
