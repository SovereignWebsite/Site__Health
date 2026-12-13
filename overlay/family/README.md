# The health family bar and footer: reference markup

Per AgileCell__Service__Health family.md (03ed58f; Dinis, 13 Dec 2026 about 19:11Z). Site__Health holds the reference; every health site copies it, changing only `aria-current="page"` to its own link. A change starts here and goes to every keeper (through cl-1.health.conductor).

- Bar: [../partials/top-bar.html](../partials/top-bar.html), above the site's own header on every page. Order: Health, My Knee Score, Health metrics, Supplements. A site that does not answer yet is left out (the deploy's link check fails on a dead link): Health metrics is out until metrics.health.sovereignweb.site is live.
- Footer: [../partials/footer-credit.html](../partials/footer-credit.html), inside the page's one footer: Technology by RiskMandate (https://riskmandate.ai/), sponsor OmKneeHealth, information not medical advice, the site's Privacy page, based on the health check template.
- CSS: [../files/assets/health-site.css](../files/assets/health-site.css) (`.health-sites`, `.health-credit`, `.health-foot`). No inline styles (the pages' CSP is style-src 'self').
