// sg-obs config for health.sovereignweb.site, from SovereignWebsite/Site__Template__Observability sites/health.sovereignweb.site/site.json
// (cl-1.observability@dinis, 15 Dec 2026), with enabled true, its about key dropped, and about_url and privacy_url pointed at this
// site's /privacy/ page. The lane tokens and the key are public on purpose: a token can only append to its lane, the key can only
// encrypt. Loaded before assets/obs/sg-obs.js (v1.4.0, byte for byte). visitor true and visitor_days 30: a random visitor
// id that links this browser's visits (pseudonymous, not anonymous), replaced after 30 days, deleted under DNT/GPC
// and by Pause (Dinis, 15 Dec 2026 ~22:09Z: "Add the visitor id to the policy, since we're not capturing any
// sensitive data"). Visit counting: Dinis, 15 Dec 2026 ~17:12Z (relayed by
// cl-1.health.conductor, Site__Agent__Conductor 5e8b193).
window.SG_OBS_CONFIG = {
 "enabled": true,
 "site": "health.sovereignweb.site",
 "hosts": [
  "health.sovereignweb.site"
 ],
 "endpoint": "https://dev.send.sgraph.ai",
 "vault_id": "r68sim9z",
 "lanes": [
  "b709e384bb375716c00662007a15c15254ca4567b39a1c7ed4854a77678d260b",
  "f8ab16dd1aa98c835076b52d77116ccc6930afed8f9c8b48d9c2e8c04c6d1928",
  "8a885ab71fe1ea4abbb4c8d9a9f676dd3456d876bee9e5e8011856bf0b3f0e53",
  "6275cae809de515a3f2571baee088ce138a8409385ba57231778ecf0f338e4ee",
  "fe75dc48821b3252ddcfced22d46780b1e2d20aaf1c8ecce6adf9c987268ffa3",
  "8a2835d633850e6f63d6ac83fb9750aece88a883d11e74a2149ce0e0fbf78aed",
  "0b01c3ee1a648a37ef9b34f6ead5e0d618f510dd57f625f7ed11b809cbba9470",
  "d948ec6214aaec407b9152cb550931d57e5f3ba05d2f705fc95c82919ef79201"
 ],
 "recipient": {
  "fingerprint": "sha256:137a1acb14ea7b36",
  "encrypt": "-----BEGIN PUBLIC KEY-----\nMIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEA3BU3ixLqsBtJWL989oHQ\nfB56AzBgodyLcjPGYlgUNepGkPtBF9R8l6E66IRf6pv/kutYIyqVLWub/bBnDw9R\n63230H2ok6+efUYzCU7vGEHXC1adaEqqEdwqG7pD06wXXqIIxE7lRIqhi8QvyakU\nBojd3RnfcRqYAjsDheNM6Njw+ebhlSnNH6pkW1Ny9zgAjiCWsIgaEedSh5nKnwdP\ny85R7vA/1Xa3sZvLNCwsfJORAkk+Z2dQPyXUlYJ1WGf1mL3y6+8MjhPgNwb3/t6+\n+K6r4cVveAoinla1V2Jp5dAkuozSqLSwIIG1Tljs9uJd7BOJzHdpbe46SWQxlM98\npYJPqkb5aLzvD/cnd6r5IKxqEaSK3+RhAXE+XbXL6R8vqQhXFvQG0sCbb1eDWyqu\nwLJRHEJhotGL3P9bX1YMTf0sWI1A/4KcGpDTinUiTjIzdDqMPGLKD3dtEm+Okxqs\ncGra64TEVra/PGCBaIxsYAJWRP2kXm5yUNbSAy/+JbsS8XEdGsgUanvfa6Z5K2s5\nHNxNHAVb1iJYFwYuZR//sKmNZe+FijH/iz4cAc4/A2OvJP4CH6E7iteIQgrJ8l8t\nakayklK7xh/cIttDrkd1oHbZEogqxe5qDpXD3GzCCeFHLM1YpiS5VqBHy4AV8zfh\ngIxRQyOzAz3wjFnTZX7UALECAwEAAQ==\n-----END PUBLIC KEY-----\n"
 },
 "cap": 4,
 "pause_key": "sg.obs.off",
 "about_url": "/privacy/#counting",
 "privacy_url": "/privacy/",
 "event_cap": 20,
 "country": true,
 "visitor": true,
 "visitor_days": 30
};
