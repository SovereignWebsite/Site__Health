// Site__Health is a white label of the health-check template (tools/sync-template.sh). These checks fail the deploy
// if a synced file was edited by hand, if a page of the doctor view came back, or if the overlay stopped applying.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync('site/template.json', 'utf8'));
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

test('the manifest pins one full template commit', () => {
  assert.match(manifest.template.commit, /^[0-9a-f]{40}$/);
  assert.equal(manifest.template.repository, 'https://github.com/SovereignWebsite/Site__Template__Health-Check');
});

test('every synced file is as the sync wrote it (no hand edits)', () => {
  const changed = Object.entries(manifest.files).filter(([p, f]) => !existsSync(`site/${p}`) || sha(`site/${p}`) !== f.written).map(([p]) => p);
  assert.deepEqual(changed, []);
});

test('copied files are byte for byte the template', () => {
  const differ = Object.entries(manifest.files).filter(([, f]) => f.how === 'copied' && f.template !== f.written).map(([p]) => p);
  assert.deepEqual(differ, []);
});

test('phase one: no doctor view, articles or presentations, no link to them', () => {
  assert.equal(existsSync('site/doctor/index.html'), false);
  assert.equal(existsSync('site/articles'), false);
  assert.equal(existsSync('site/presentations'), false);
  assert.equal(existsSync('site/js/doctor-page.mjs'), false);
  for (const p of Object.keys(manifest.files).filter((p) => p.endsWith('.html'))) {
    assert.doesNotMatch(readFileSync(`site/${p}`, 'utf8'), /<a [^>]*href="[^"]*(doctor|articles|presentations)\/[^"]*"/, p);
  }
});

test('the overlay applied: config, domain, credit', () => {
  const config = readFileSync('site/js/config.js', 'utf8');
  assert.match(config, /origin: 'https:\/\/health\.sovereignweb\.site'/);
  assert.match(config, /storePrefix: 'health'/);
  for (const [p, f] of Object.entries(manifest.files).filter(([p]) => p.endsWith('.html'))) {
    const s = readFileSync(`site/${p}`, 'utf8');
    // The template's address appears only as a link to it ("based on the health check template"), never in a head.
    assert.doesNotMatch(s.split('<a href="https://health-check.template.sovereignweb.site/">').join(''), /health-check\.template\.sovereignweb\.site/, p);
    if (/<header class="mast">/.test(s)) {
      assert.match(s, /Technology by <a href="https:\/\/riskmandate\.ai\/">RiskMandate<\/a>/, p);
      assert.match(s, /aria-current="page">Health</, p);
      assert.doesNotMatch(s, /Please enter test data only/, p);
      assert.match(s, /OmKneeHealth/, p);
      assert.match(s, /<nav class="health-sites"/, p);
      assert.equal((s.match(/<footer\b/g) || []).length, 1, `${p}: one footer`);
    }
    assert.notEqual(f.how, undefined);
  }
});

test('the privacy page says what Dinis asked for', () => {
  const s = readFileSync('site/privacy/index.html', 'utf8');
  assert.match(s, /special category data under UK GDPR/);
  assert.match(s, /information, not medical advice/i);
  assert.match(s, /Deleting your data/);
  assert.match(s, /does not share your data with a doctor/);
});

// cl-1.google.dev, review of bf4d8ba (M1): before 9ffd155 the template hard-coded its own origin and app data file
// names in its JavaScript, so a Google client here would have used the health check's key and sheet.
test('no Google client id while any synced script still names the template domain', () => {
  const config = readFileSync('site/js/config.js', 'utf8');
  const clientId = (config.match(/clientId:\s*'([^']*)'/) || [])[1];
  assert.notEqual(clientId, undefined, 'config.js names a clientId');
  const leaks = Object.keys(manifest.files).filter((p) => /\.(m?js)$/.test(p))
    // code only: comment lines (// and *) are left out, as they cannot reach Google.
    .filter((p) => readFileSync(`site/${p}`, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
      .some((l) => l.includes('health-check.template.sovereignweb.site')));
  if (clientId !== '') {
    assert.deepEqual(leaks, [], 'a client id needs every synced script free of the template domain');
    assert.match(config, /sharing: false/, 'phase one: a client id needs sharing off');
    assert.match(config, /storePrefix: 'health'/);
  }
});

test("this repository's own seed pages carry the family bar and footer", () => {
  for (const p of ['start', 'agents', 'admin', 'policy']) {
    const s = readFileSync(`site/${p}/index.html`, 'utf8');
    assert.match(s, /<nav class="health-sites" aria-label="Health family">/, p);
    assert.match(s, /Technology by <a href="https:\/\/riskmandate\.ai\/">RiskMandate<\/a>/, p);
    assert.match(s, /\/assets\/health-site\.css/, p);
  }
});

test('the design pages carry the family bar and credit, with one footer landmark', () => {
  for (const p of ['designs/lab/index.html', 'designs/feedback/index.html']) {
    const s = readFileSync(`site/${p}`, 'utf8');
    assert.match(s, /<nav class="health-sites" aria-label="Health family">/, p);
    assert.match(s, /Information, not medical advice/, p);
    assert.match(s, /Based on the <a href="https:\/\/health-check\.template\.sovereignweb\.site\/">health check template<\/a>/, p);
    assert.ok((s.match(/<footer\b/g) || []).length <= 1, `${p}: one footer`);
  }
  assert.doesNotMatch(readFileSync('site/designs/lab/common.js', 'utf8'), /terms\//);
});
