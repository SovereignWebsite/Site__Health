// Site configuration for health.sovereignweb.site (overlay of the health-check template's js/config.js; kept by
// cl-1.health.site@dinis in Site__Health overlay/files/; the options are listed in the template's
// docs/keeper/cl-1.health.template/white-label.md). No secrets belong here: an OAuth client ID is public by design.
// clientId: this site's own Web client, health-hub, in the sovereign-web-platform project, for the origin
// https://health.sovereignweb.site (created by Dinis 13 Dec 2026 ~19:30Z; recorded in Site__Agent__GCP 4e7b09a,
// site/factory/dinis-cruz/cl-1/gcp/clients.json). Public by design.
// sharing false: phase one has no sharing with a doctor or anyone (Dinis, 13 Dec 2026 ~18:46Z).
// responseLabel null: the synthetic-only rule is lifted for this live site, where people keep their own data in their
// own Drive (Dinis, 13 Dec 2026 ~18:46Z; recorded in cl-1.health.site's decisions.md).
export const config = Object.freeze({
  mode: 'demo',
  origin: 'https://health.sovereignweb.site',
  clientId: '374618197906-vkv41iaj8igqjvj87q4mrg7dbdf7bqfo.apps.googleusercontent.com',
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
  // Keep the sign-in, sealed, in the same tab for up to an hour so a reload does not ask again (template 75fd07e,
  // G17 v0.9.0). Dinis, 14 Dec 2026 ~00:35Z: "yes, keep sign-in across reloads on all sites". The privacy page says so.
  staySignedIn: true,
});
