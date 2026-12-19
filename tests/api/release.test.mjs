// tools/api-release.mjs (from Site__Template__Health-Check 4303084), run on a copy of this site's API folder: the
// pinned v0.9 matches its manifest, v0.10 is the one version in progress, and no file imports from outside its folder.
// The copy gets the latest/ and index.json the tool expects; the site itself has neither (tests/template-sync.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { check, sync, versions } from '../../tools/api-release.mjs';

test('api-release check passes on the hub\'s API: v0.9 released and intact, v0.10 in progress, imports inside', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'hub-api-'));
  try {
    cpSync(new URL('../../site/api', import.meta.url), tmp, { recursive: true });
    assert.equal(sync(tmp), 'v0.10');
    const { errors, notes } = check(tmp);
    assert.deepEqual(errors, []);
    assert.ok(notes.some((n) => /v0\.10: in progress/.test(n)), notes.join('\n'));
    assert.deepEqual(versions(tmp).map((v) => [v.version, v.released]), [['v0.9', true], ['v0.10', false]]);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
