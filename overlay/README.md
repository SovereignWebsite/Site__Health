# overlay: what Site__Health changes over the health-check template

Site__Health is a white label of SovereignWebsite/Site__Template__Health-Check (Dinis, 13 Dec 2026: "reuse as much coding, as much JavaScript, as much CSS from the health check"). `bash tools/sync-template.sh <commit>` copies the template's site/ at that commit, then makes exactly these changes, and nothing else. site/template.json records the commit and every file's hashes. Never edit a copied file: change this folder or tools/sync-template.mjs, or ask cl-1.health.template for a template option.

## Fork point: template v0.9 at 329ab10 (15 Dec 2026)
- The template is wrapped up (Dinis ~23:01Z, relayed by cl-1.health.conductor), and since 23:03Z the hub owns its copies of the template's pages and their stylesheets: they may change here, through this folder and tools/sync-template.mjs, without asking for a template option. The fork point is the last synced commit, 329ab1021bc86373b9289c8c06ad4bca0710b81d, API v0.9 (manifest sha256 ab52506b...). The sync still runs at that commit, so every change stays a recorded step over the template and site/template.json still proves no hand edits.

## Light and Dark (tools/dark-theme.mjs)
- files/js/health-theme.js, a classic script in every page's head, sets data-theme on the root before the page paints: the visitor's choice from the Light/Dark switch (files/js/health-nav.mjs, localStorage `sovereign-health.appearance`, named on the privacy page), else the device's setting.
- The sync writes assets/dark/<name>.css for each stylesheet in assets/ and links it right after its light sheet, so a page takes only the dark rules of the sheets it loads, in their order. Each colour's lightness is turned over, hue kept; near-greys take a navy hue. Rules are scoped with :where(:root[data-theme="dark"]), adding no weight, so the cascade is the light one.
- Dark stages keep their colours in both themes: the hub's Digital Me, the Digital Me portrait and its controls, and the visit pages' left rail. The family bar has no dark sheet: it is the same band on every family site.

## Left out (tools/sync-template.mjs, EXCLUDE)
- This repository's own: CNAME, keys/, llms.txt, data/agents.json, and the seeded admin/index.html, agents/, policy/, start/.
- admin/agents/ (the template's own development activity).
- Tight go-to-market site (Dinis ~19:11Z): articles/, presentations/ (doctor and sharing material), demo/, check/, admin/digital-me/, admin/questions/, admin/decisions/, customise/ (the template's page for businesses) and their scripts and styles, terms/ (test-data terms; no live terms until Dinis gives their substance).
- Phase one, no sharing: sharing/ and example-sharing/ (template 8fd6e02 on).
- Scripts and styles shipped but never loaded here. (The visit's pages and their example twins stay: js/visit-pages.mjs routes the visit's steps to them.)
- Phase one, no sharing with a doctor: doctor/, js/doctor-page.mjs, assets/doctor.css. The visit page's simulated sharing step is inside the template's visit.mjs; turning it off needs a template option (asked).

## Single-file overrides (tools/sync-overrides.txt)
- A reviewed, attested one-file fix from a later template commit, with no dependency on a newer API version, can be taken alone: path and full commit, one per line; the sync checks the commit comes after the synced one and records it in site/template.json under "overrides". The next full sync empties the list.

## The template's API (docs/api-guide.md in the template)
- Only the pinned, released version folder is copied (tools/sync-template.mjs, API: v0.2 today), byte for byte; the sync refuses it unless its manifest.json has the pinned sha256 and every file matches the manifest. api/latest/, other versions and the version in progress are left out.
- js/api.mjs, the one file through which the template's pages reach the API, is rewritten to import the pinned folder and to call configure(healthConfig, { lock: true }) before any page code runs.
- The template's tools/stamp-assets.mjs comes with the sync, so the build leaves the frozen folder and its G17 copy byte for byte.

## The hub's own API version in progress (since 19 Dec 2026)
- The template is locked (Dinis, 19 Dec 2026, relayed by cl-8.health.conductor: "All that we are now doing is done on the health sites, the template is locked for now"), so the API's next version, v0.10 (one storage interface: device, tab and Google Drive storage; design Site__Agent__Health `site/factory/dinis-cruz/cl-8/health.template/designs/2026-12-19-storage-two-backends.md`), lives here, kept by cl-8.health.template through review branches landed by this site's keeper.
- `site/api/v0/v0.10/` started as a byte copy of the template's v0.10 at 4303084 (its storage contract reviewed by cl-8.programme.dev gen 3 and attested by cl-8.security), plus review SC-R4's one-line fix in backend.mjs (an own "__proto__" key in a document is kept). It is this repository's own: the sync never copies, rewrites or removes it, and refuses to run unless the folder matches its pin (`API_IN_PROGRESS` in tools/sync-template.mjs: `tools/api-release.mjs` manifestFor as JSON, sha256), which site/template.json records as `apiInProgress`. Every change to the folder changes the pin in the same reviewed branch.
- Nothing links or imports it (the deploy does serve its files under /api/v0/v0.10/): `js/api.mjs` still imports the pinned v0.9, no page or CSP names v0.10, and a test fails if any file outside the folder does. Its files are reachable as plain files under /api/v0/v0.10/ (not linked, not used) until it is released here (`node tools/api-release.mjs release`, reviewed and attested), when the pin moves in its own branch.
- Its tests are in tests/api/ (ported from the template at 4303084, pointed at this folder), run through tests/api.test.mjs by check.sh and the deploy; tests/api/release.test.mjs runs the release tool's check on a copy of site/api.

## Rewritten in every copied page (transform)
- The template's own SovereignWeb bar (nav.family-bar, with its stylesheet and script tag) is removed: the health family bar is the one bar at the top (family.md). Its signed-in behaviour comes back through files/js/health-nav.mjs, loaded on every page with the masthead: signed in, the masthead links Digital Me, History, My data and Privacy, and the home page's main door reads "Your Digital Me"; since the hub (15 Dec 2026) a signed-in visitor stays on the home page, with no redirect, and the logo no longer leads to Digital Me. That is a site choice by cl-1.health.conductor (~23:03Z, under Dinis's ~22:59Z delegation to settle design choices; its decisions.md, https://github.com/SovereignWebsite/Site__Agent__Conductor/blob/dev/site/factory/dinis-cruz/cl-1/health/decisions.md), not Dinis's own words, and it departs from the template's 14 Dec rule (signed-in visitors go to Digital Me). It reuses the template's signedInHere() from js/family-bar.mjs.
- The visit pages' data switch says "Example" instead of "Synthetic data".
- The template's address becomes https://health.sovereignweb.site (canonical, og:url, og:image, twitter:image).
- og:site_name "Health"; titles ending ": Health check template" end ": Health".
- Pages with the template's masthead also get: the health family bar (drawn from files/family/family.json; family/README.md) above it (the other health sites), assets/health-site.css, partials/footer-credit.html in the footer (OmKneeHealth as sponsor, "Technology by RiskMandate", information not medical advice), partials/foot-about.html for the footer's About column, partials/notice-line.html for the template's test-data notice (also its footnote form on the visit, Google and changes pages); the Health menu in files/family/family.json for the masthead links and clinic destination. Links to pages left out are removed from lists and footers; any left elsewhere stop the sync.
- The visit page's rehearsal banner names only Drive (phase one has no sharing; config.sharing is false).
- The design pages (designs/lab/, designs/feedback/) have no masthead and are copied as they are: the multiple-design experiment stays the template's.

## Replaced (files/ and pages/)
- files/js/health-config.mjs: this site's settings (origin, client id, titles, store prefix "health", product name, sharing off, label rule lifted, stay signed in). agentAccess is never set here (off until Dinis decides; a test refuses it). js/api.mjs passes them to the pinned API's configure(), locked.
- files/js/site-settings.mjs: replaces the template's (agent access and its demo on) with no settings at all, `export const siteSettings = Object.freeze({})` (the named export is required). With health-config.mjs locked first, api.mjs adds nothing anyway. tests/family-profile.test.mjs is the template's family-profile test, copied by the sync and adapted to this site (pinned API, this site's own locked configuration): no sharing, doctor link or agent access in live, rehearsal and example.
- files/assets/health-site.css: the top bar and credit.
- pages.json and pages/: the main content, title and description of the home page (capture first), how-it-works (check in, compare, keep it in your Drive) and the privacy page, inside the template's own page shells; the visit and Google pages' titles and descriptions only (no main section).

## Visit counting (sg-obs)
- files/assets/obs/sg-obs.js: sg-obs v1.4.1 from SovereignWebsite/Site__Template__Observability f393b7a (client/v1.4.1/), byte for byte (sha256 00243a8e...4223, a test holds it), with visitor true and visitor_days 30 (Dinis, 15 Dec 2026 ~22:09Z): a random visitor id in localStorage sg.obs.vid with the day it was made, replaced after 30 days, deleted under DNT/GPC and by Pause. files/assets/obs/config.js: that repository's sites/health.sovereignweb.site/site.json with enabled true, its about key dropped and the privacy links pointed at /privacy/.
- The sync puts both scripts (config first, deferred) in every page's head and adds https://dev.send.sgraph.ai to connect-src; the seed pages (start, agents, admin, policy) carry them by hand. partials/footer-credit.html holds the "What this page sent" panel. js/health-nav.mjs marks the example with the event visit.example, the only event this site sends.
- The privacy page's "Counting visits" section says what a note holds; the tests check every note field against the published list. Dinis, 15 Dec 2026 ~17:12Z (relayed by cl-1.health.conductor, Site__Agent__Conductor 5e8b193).

## The hub (home page) and /check-up/
- pages/home.html: the hub (Dinis, 15 Dec 2026 ~22:52Z): "How are you feeling today?", Digital Me (the template's twin, drawn neutral by files/js/hub.mjs on a canvas), Check in (/google/), and two lists the sync writes from files/family/family.json: the routes (`<!-- hub-routes -->`, each site's `regions` and `part`; anything else goes to a check-up) and the family (`<!-- health-family-list -->`). hub.mjs reads the routes from the list items (`data-regions`), so the figure and the list agree; it fetches nothing and stores nothing.
- pages/check-up.html: the former home content, at /check-up/. pages.json gives it `"shell": "index.html"`: the sync copies the home page's shell there (canonical, og:url and relative links fixed) and puts this main in it.
- Not yet: the Light/Dark switch from ChatGPT's #7. The template's pages are light only, and a copied page cannot be changed here, so a dark theme across the site is a template option first; DM Sans waits on Dinis (font-src for every site).

### Two levels of navigation

The order and live flags in `files/family/family.json` drive the teal family bar. Each site's `menu` object holds the local destinations in reading order and an optional clinic link. The hub renders the public links during sync. The signed-in menu is still controlled by health-nav.mjs. The masthead keeps the name "Health check" (as in the target design); the family bar says "Health".

For a site with a pinned family directory, copy that site's menu object to tools/local-menu.json. Run python3 tools/build_local.py from the site repository, then node tools/catalogue.mjs for Supplements. Platform uses python3 -I tools/build_pages.py instead. Review changed pages with the local keeper. The pinned bar files remain independent of these menu updates.
