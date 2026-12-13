# Site__Health
health.sovereignweb.site: The top-level health and wellness site, including Digital Me: your health data stays in your own Google Drive, with a Google sign-in.

## A white label of the health check
This site's pages, JavaScript and CSS come from [Site__Template__Health-Check](https://github.com/SovereignWebsite/Site__Template__Health-Check), copied at one reviewed commit by `bash tools/sync-template.sh <commit>`. [site/template.json](site/template.json) names the commit and holds every file's hashes; [overlay/](overlay/README.md) holds the only changes (domain, Google client, the top bar to the other health sites, the sponsor and technology credit, the privacy page). Never edit a synced file: `tests/template-sync.test.mjs` fails the deploy if one changes.

Phase one: people's own data stays in their own browser or Google Drive; no sharing with a doctor or anyone else; information, not medical advice.
