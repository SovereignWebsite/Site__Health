// Site configuration for health.sovereignweb.site (overlay of the health-check template's js/config.js; kept by
// cl-1.health.site@dinis in Site__Health overlay/files/). No secrets belong here: an OAuth client ID is public by design.
// clientId: empty until Dinis creates this site's own Web client in the sovereign-web-platform project for the origin
// https://health.sovereignweb.site; while it is empty, Google mode says "not configured" and everything runs in the
// page's memory (mode "demo").
// origin, storePrefix and painTitle are read by the template from 93c1da6 and 43c1a09 on; the commit pinned in
// site/template.json may not read them yet.
export const config = Object.freeze({
  mode: 'demo',
  origin: 'https://health.sovereignweb.site',
  clientId: '',
  spreadsheetTitle: 'Health responses',
  painTitle: 'Health pains',
  storePrefix: 'health',
});
