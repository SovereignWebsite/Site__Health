// Step 5a (start-choice): /start/ says where your data is kept, with two choices side by side. "In your Google Drive"
// is today's flow; "On this device" is described and marked coming next, with nothing that acts and nothing written
// (cl-8.health.conductor's decision, 19 Dec 2026, option (1); wording rules from cl-8.security gen 6, rules 1, 2, 3, 8).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const start = readFileSync('site/start/index.html', 'utf8');
const home = readFileSync('site/index.html', 'utf8');
const privacy = readFileSync('site/privacy/index.html', 'utf8');

const between = (s, open, close) => {
  const i = s.indexOf(open);
  assert.notEqual(i, -1, `found ${open}`);
  const j = s.indexOf(close, i);
  assert.notEqual(j, -1, `found ${close} after ${open}`);
  return s.slice(i, j + close.length);
};
const section = between(start, '<section class="where" id="where-your-data-is-kept"', '</section>');
const drive = between(section, '<article class="choice" id="choice-drive"', '</article>');
const device = between(section, '<article class="choice" id="choice-device"', '</article>');
const homeLine = (home.match(/<p class="fine" id="hub-where">[\s\S]*?<\/p>/) || [''])[0];
const privacyLine = (privacy.match(/<p id="device-choice">[\s\S]*?<\/p>/) || [''])[0];
const text = (html) => html.replace(/<[^>]+>/g, ' ');

test('/start/ keeps its own content and adds both choices, same size and style', () => {
  assert.match(start, /<h1>Your site, and how to take it over<\/h1>/);
  assert.match(start, /<h2>4\. It is yours<\/h2>/);
  assert.match(section, /<h2 id="where-title">Where your data is kept<\/h2>/);
  assert.match(drive, /<h3 id="choice-drive-title">In your Google Drive<\/h3>/);
  assert.match(device, /<h3 id="choice-device-title">On this device<\/h3>/);
  assert.equal((section.match(/<article class="choice" /g) || []).length, 2, 'two choices, one class');
  assert.match(drive, /<a href="\/google\/">Sign in with Google<\/a>/, 'Drive goes to the sign-in, as today');
});

test('"On this device" is marked coming next and has nothing that acts', () => {
  assert.match(device, /Coming next/);
  assert.doesNotMatch(device, /<(form|button|input|select|textarea|a|script)\b/i);
  assert.doesNotMatch(device, /\son[a-z]+=|data-action|data-choice|href=/i);
  // The page itself loads no script beyond the visit counting it already had.
  assert.deepEqual([...start.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]),
    ['<script defer src="/assets/obs/config.js">', '<script defer src="/assets/obs/sg-obs.js">']);
  assert.doesNotMatch(section, /<(form|button|input|select|script)\b/i);
});

test('the device wording says only what holds (cl-8.security rules 1, 2, 3, 8)', () => {
  const t = text(device).replace(/\s+/g, ' ');
  assert.match(t, /Kept in this browser, on this device/);
  assert.match(t, /Sealed with a key made in this browser that no script can export/);
  assert.match(t, /stored values show nothing readable/);
  assert.match(t, /A copy of the browser profile or a disk backup carries the key and the data/);
  assert.match(t, /Anyone using this browser profile, or any script running on the page, can open it/);
  assert.match(t, /Clearing this site's data, a private window or the browser freeing space can remove it/);
  assert.match(t, /No account means no recovery/);
  assert.match(t, /Nothing of it is sent to Google or anyone else/);
});

test('the differences table has its five rows', () => {
  const rows = [...section.matchAll(/<th scope="row">([^<]+)<\/th>/g)].map((m) => m[1]);
  assert.deepEqual(rows, ['Where it is kept', 'Who can see it', 'If you clear this browser or lose the device',
    'On your other devices', 'Moving it later']);
  assert.match(section, /Moving between them comes later/);
});

test('no banned word in the new text', () => {
  for (const [name, html] of [['start', section], ['home', homeLine], ['privacy', privacyLine]]) {
    assert.ok(html.length > 0, `${name} has its new text`);
    const t = text(html);
    assert.doesNotMatch(t, /\bsecure|encrypted-safe|only you\b/i, name);
    assert.doesNotMatch(t, /\bprivate\b(?! window)/i, `${name}: "private" only as in "a private window"`);
  }
});

test('the home line says where Digital Me is kept today and links to the section', () => {
  assert.match(homeLine, /kept today in your own Google Drive/);
  assert.match(homeLine, /<a href="\/start\/#where-your-data-is-kept">/);
  assert.match(start, /id="where-your-data-is-kept"/);
});

test('privacy says the device choice is coming and that nothing of it is written today', () => {
  assert.match(privacyLine, /Coming next: a choice to keep your data on this device/);
  assert.match(privacyLine, /sealed with a key made in this browser that no script can export/);
  assert.match(privacyLine, /None of it is written today/);
  // 5a writes no new key: the storage list is unchanged and names no remembered choice or device store.
  const manifest = JSON.parse(readFileSync('site/template.json', 'utf8'));
  assert.equal(manifest.api.path, '/api/v0/v0.9/', 'pages still on the pinned v0.9');
  const storage = readFileSync(`site${manifest.api.path}data/storage.json`, 'utf8');
  assert.doesNotMatch(storage, /local-data|local-tabs|storage-choice|\.local\./);
});

test('no em dash in any page step 5a changed', () => {
  for (const [name, s] of [['start', start], ['home', home], ['privacy', privacy]]) {
    assert.doesNotMatch(s, /\u2014/, name);
  }
});
