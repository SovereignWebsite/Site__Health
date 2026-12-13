// Site configuration for health.sovereignweb.site (overlay of the health-check template's js/config.js; kept by
// cl-1.health.site@dinis in Site__Health overlay/files/; the options are listed in the template's
// docs/keeper/cl-1.health.template/white-label.md). No secrets belong here: an OAuth client ID is public by design.
// clientId: empty until Dinis creates this site's own Web client in the sovereign-web-platform project for the origin
// https://health.sovereignweb.site; while it is empty, Google mode says "not configured" and everything runs in the
// page's memory (mode "demo").
// sharing false: phase one has no sharing with a doctor or anyone (Dinis, 13 Dec 2026 ~18:46Z).
// responseLabel null: the synthetic-only rule is lifted for this live site, where people keep their own data in their
// own Drive (Dinis, 13 Dec 2026 ~18:46Z; recorded in cl-1.health.site's decisions.md).
export const config = Object.freeze({
  mode: 'demo',
  origin: 'https://health.sovereignweb.site',
  clientId: '',
  clientProject: '374618197906',
  spreadsheetTitle: 'Health responses',
  painTitle: 'Health pains',
  storePrefix: 'health',
  productName: 'Health check',
  sharing: false,
  responseLabel: null,
  // Read from template 53bd0dd on (pending its scan): the label written on live saves, and the label rule lifted.
  // The label column is clear text in the person's sheet, so it stays generic, never health content.
  visitLabel: 'Check-up',
  labelRule: null,
});
