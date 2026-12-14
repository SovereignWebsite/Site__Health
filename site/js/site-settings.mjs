// Site__Health's own settings for the template's page glue (js/api.mjs adds them only to keys not yet configured, and
// not at all once the configuration is locked, which health-config.mjs does). None: agent access and its demo stay
// off until Dinis decides (cl-1.health.conductor, 14 Dec 2026). The named export is required: api.mjs imports
// { siteSettings }, and a bare default export fails to load.
export const siteSettings = Object.freeze({});
