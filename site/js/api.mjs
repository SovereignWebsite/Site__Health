import { configure as configureHealthSite } from '../api/v0/v0.5/site-config.mjs';
import { healthConfig } from './health-config.mjs';
// Site__Health: this site's settings, set once and locked before any page code runs (tools/sync-template.mjs).
configureHealthSite(healthConfig, { lock: true });
// The one place this site's page code reaches the API (docs/api-guide.md). Every page module imports from here,
// never from ../api/ itself, so a site that copies the pages changes only this file: replace '../api/v0/v0.5/' with an
// exact version such as '../api/v0/v0.2/' (or another site's https://.../api/v0/v0.2/) on every line below.
//
// A site's own configuration goes here too, once, before any page code runs: this module's body runs after the API's
// modules and before every page module that imports it. The template uses the defaults (../api/latest/config.js),
// so it calls nothing. A site that reuses the pages adds, for example:
//   configure({ origin: 'https://example.health.site', productName: 'Example check', storePrefix: 'example' }, { lock: true });
// (site-config.mjs lists every key and refuses a bad value or an unknown key).
export * from '../api/v0/v0.5/site-config.mjs';
export * from '../api/v0/v0.5/site-origin.mjs';
export * from '../api/v0/v0.5/body-score.mjs';
export * from '../api/v0/v0.5/crypto.mjs';
export * from '../api/v0/v0.5/device.mjs';
export * from '../api/v0/v0.5/device-key.mjs';
export * from '../api/v0/v0.5/doctor-link.mjs';
export * from '../api/v0/v0.5/drive-error.mjs';
export * from '../api/v0/v0.5/entry-log.mjs';
export * from '../api/v0/v0.5/gis.mjs';
export * from '../api/v0/v0.5/import-csv.mjs';
export * from '../api/v0/v0.5/measures.mjs';
export * from '../api/v0/v0.5/person-keys.mjs';
export * from '../api/v0/v0.5/question-overrides.mjs';
export * from '../api/v0/v0.5/questionnaire.mjs';
export * from '../api/v0/v0.5/rehearsal.mjs';
export * from '../api/v0/v0.5/results.mjs';
export * from '../api/v0/v0.5/sheet-format.mjs';
export * from '../api/v0/v0.5/synthetic.mjs';
export * from '../api/v0/v0.5/verify-release.mjs';

// The API's data files, as URLs (the build versions them like the modules).
export const QUESTIONS_URL = new URL('../api/v0/v0.5/data/questions.json', import.meta.url).href;
export const BODY_MAP_URL = new URL('../api/v0/v0.5/data/body-map.json', import.meta.url).href;
export const MEASURES_URL = new URL('../api/v0/v0.5/data/measures.json', import.meta.url).href;

// The Google tier: store.mjs, drive-store.mjs and the G17 library they import. Loaded on demand, never by a static
// import here: the visit checks G17's manifest and every file's hash (verifyRelease) before anything imports G17,
// and the many pages that use only the light modules above (the meter on every article) never fetch it. The build
// (tools/stamp-assets.mjs) preloads each one, without running it, on the pages whose code imports its loader.
export const loadStore = () => import(/* preload if imported */ '../api/v0/v0.5/store.mjs');
export const loadDriveStore = () => import(/* preload if imported */ '../api/v0/v0.5/drive-store.mjs');
export const loadG17 = () => import(/* preload if imported */ '../api/v0/v0.5/g17/v0.10.0/index.mjs');

// Agent access (agent-grants.mjs and its QR encoder, qr.mjs): never imported statically, and never preloaded (no
// preload marker), so a page loads them only when it calls these: the visit does so only when config.agentAccess is
// true, or in the rehearsal's own in-memory flow. A site with agent access off never fetches either file.
export const loadAgentGrants = () => import('../api/v0/v0.5/agent-grants.mjs');
export const loadQr = () => import('../api/v0/v0.5/qr.mjs');
