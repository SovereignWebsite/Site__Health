// The hub's own API version in progress (site/api/v0/v0.10/, site/template.json apiInProgress): its tests, ported
// from Site__Template__Health-Check 4303084 (tests/*.test.mjs that cover only the API) and pointed at that folder.
// .github/ci/site-tests.sh runs only tests/*.test.mjs, so this file imports each one; node:test runs what they register.
import './api/adapt-quick.test.mjs';
import './api/agent-grants.test.mjs';
import './api/backend.test.mjs';
import './api/body-score.test.mjs';
import './api/crypto.test.mjs';
import './api/device.test.mjs';
import './api/entry-log-review.test.mjs';
import './api/entry-log.test.mjs';
import './api/extra-sheets.test.mjs';
import './api/inspect-store.test.mjs';
import './api/pain-store.test.mjs';
import './api/question-overrides.test.mjs';
import './api/questions.test.mjs';
import './api/review-hc57.test.mjs';
import './api/review-hc64.test.mjs';
import './api/review-hc65.test.mjs';
import './api/review-hc66.test.mjs';
import './api/review-hc67.test.mjs';
import './api/sheet-pointers.test.mjs';
import './api/store.test.mjs';
import './api/synthetic.test.mjs';
import './api/timeline.test.mjs';
import './api/drive-store.test.mjs';
import './api/drive-speed.test.mjs';
import './api/release.test.mjs';
import './api/backend-store.test.mjs';
import './api/backend-local.test.mjs';
import './api/backend-words.test.mjs';
import './api/portable.test.mjs';
import './api/drive-tab-copy.test.mjs';
