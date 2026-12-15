# The health family: one list, one bar, copied by every health site

Dinis, 15 Dec 2026 ~21:03Z (relayed by cl-1.health.conductor): "build and connect all these sites together". Earlier basis: AgileCell__Service__Health family.md (03ed58f; Dinis, 13 Dec 2026 about 19:11Z). Site__Health holds the reference; a change starts here and goes to every keeper through cl-1.health.conductor.

## Copy these three files byte for byte (served at /family/ on your site)

- [../files/family/family.json](../files/family/family.json): the eight health sites in bar order (My Knee Score left the family: Dinis, 15 Dec 2026 ~21:06Z; Shoulder joined ~22:52Z), each with id, name, address, one line on what it is (the site's own meta description) and `live`; Skeleton, Shoulder, Elbow and Ankle also have `regions` (body-map.json area ids, template API v0.9) and `part` (the same in words), and Simulation `part` (the whole body), so Digital Me on the hub can send a touch to the right site. A site whose `live` is false (no HTTPS yet) is listed but never linked, so no page links a dead address.
- [../files/family/health-family.mjs](../files/family/health-family.mjs): draws the bar from /family/family.json (same host, so no cross-origin load and no CSP change beyond `connect-src 'self'`), marks the site the page is on with `aria-current="page"`, builds links node by node (no innerHTML).
- [../files/family/fonts/](../files/family/fonts/): DM Sans 400 and 700 (WOFF) and OFL.txt (SIL Open Font License 1.1), from googlefonts/dm-fonts via Site__Health__Skeleton PR #7 (15326fc). Your CSP needs `font-src 'self'`.
- [../files/family/health-family.css](../files/family/health-family.css): the bar's look, in DM Sans, plus the family's theme tokens (`--fam-*`, Field Guide light and Motion Lab dark). One row; at 899px and below it scrolls sideways instead of wrapping, so its height is the same everywhere and it never grows over a header or the Sovereign Website pop-up below it.

On every page, at the top of the body (after the skip link):

```html
<link rel="stylesheet" href="/family/health-family.css">
<script type="module" src="/family/health-family.mjs"></script>
<nav class="health-sites" aria-label="Health family" data-health-family></nav>
```

(the link and script can go in the head). A site that builds its pages may instead write the links into the nav at build time with `familyLinks(family, host)` from the same module, as Site__Health does (tools/sync-template.mjs); the module then leaves a nav that already has links alone.

## Site__Health's own use

- tools/sync-template.mjs draws the bar into every page it writes and the home page's "Health family" list (`<!-- health-family-list -->` in pages/home.html) from family.json; the seed pages (start, agents, admin, policy) carry the same bar by hand, checked by a test.
- Footer: [../partials/footer-credit.html](../partials/footer-credit.html), inside the page's one footer: Technology by RiskMandate (https://riskmandate.ai/), sponsor OmKneeHealth, information not medical advice, the site's Privacy page, Contact us (mailto:agent@riskmandate.ai; Dinis, 14 Dec 2026), based on the health check template, and the visit-counting panel.
- The Sovereign Website menu (`.family-credit`) sits below the build's version strip and the bar: `--family-top` 4.4rem, set in health-family.css, so every site that copies it is fixed at phone width. Seed pages; they follow dark mode, so the credit uses #a8a69e text and #7fc3a0 links there.

## The standard CSP for a family site

Dinis, 15 Dec 2026 ~23:03Z (in cl-1.infra's session; rolled out by cl-1.health.conductor, its decisions.md): family sites may reuse each other's content, as data only. Refined by cl-1.health.conductor ~23:10Z (adopting cl-1.google.dev gen 8's CK-1 and CK-2): name the exact sibling origin a page uses, never a wildcard (`https://*.health.sovereignweb.site`) and never the apex for another site's content. Only `img-src`, `connect-src`, `media-src` and `font-src` may name a sibling; `script-src` and `style-src` stay the site's own (`'self'`). With the family files copied (DM Sans, `font-src 'self'`) and visit counting, a family page needs no sibling at all:

```html
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' https://dev.send.sgraph.ai; font-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'">
```

A page that shows the cast adds exactly `https://skeleton.health.sovereignweb.site` to `connect-src` (and to `img-src` or `media-src` only if it loads the cast's images or media from there), and checks every cast file it fetches against the page's own same-origin, byte-for-byte copy of cast.json before using it.

Add only what a page uses. A page that signs in with Google adds Google's hosts to `connect-src` and `frame-src`, as Health's sign-in pages do. Never add a family host to `script-src` or `style-src`: code and styles are each site's own, copied and reviewed, not loaded from another site. DM Sans: copy `fonts/`; Health keeps it copied, so its pages need nothing from another site.

## Rolling out a new version of the family files

Each site that copies them takes the files and its pins together, in one change:
- the new sha256 of family.json, health-family.mjs and health-family.css in its family test (the hashes the health conductor sends once Semgrep has attested them);
- the fonts in family/fonts/ (DM Sans 400 and 700, WOFF, with OFL.txt beside them);
- `font-src 'self'` on every page that loads health-family.css; under `default-src 'none'`, without it the browser blocks the font.
