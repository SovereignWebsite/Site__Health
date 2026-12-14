// This site's settings for the template's API (overlay; kept by cl-1.health.site@dinis in Site__Health
// overlay/files/). js/api.mjs passes them, once and locked, to configure() from the pinned API version's
// site-config.mjs, which checks every key and refuses an unknown one. No secrets belong here: an OAuth client ID is
// public by design.
// clientId: this site's own Web client, health-hub, in the sovereign-web-platform project, for the origin
// https://health.sovereignweb.site (created by Dinis 13 Dec 2026 ~19:30Z; recorded in Site__Agent__GCP 4e7b09a,
// site/factory/dinis-cruz/cl-1/gcp/clients.json).
// sharing false: phase one has no sharing with a doctor or anyone (Dinis, 13 Dec 2026 ~18:46Z).
// responseLabel and labelRule null: the synthetic-only rule is lifted for this live site, where people keep their own
// data in their own Drive (Dinis, 13 Dec 2026 ~18:46Z). visitLabel stays generic: the label column is clear text.
// staySignedIn: Dinis, 14 Dec 2026 ~00:35Z, "yes, keep sign-in across reloads on all sites".
export const healthConfig = Object.freeze({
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
  visitLabel: 'Check-up',
  labelRule: null,
  staySignedIn: true,
});
