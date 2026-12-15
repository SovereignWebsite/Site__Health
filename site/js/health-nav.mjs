// The signed-in journey on Site__Health (overlay; kept by cl-1.health.site@dinis). The template does this in its
// SovereignWeb bar (js/family-bar.mjs), which this site does not carry (it carries the health family bar instead);
// signed in, the navigation links Digital Me, History and My data, and the home page's main door reads "Your Digital
// Me". Home is the hub since 15 Dec 2026, so a signed-in visitor stays on it (no redirect to /digital-me/ any more:
// cl-1.health.conductor, 23:03Z, under Dinis's ~22:59Z "keep conducting"; it replaces the 14 Dec redirect).
// Presence only, as the template's: signedInHere() looks at the storage's key names (G17's sealed sign-in), never
// reads, decrypts or sends the entry. Nothing is written and nothing goes over the network.
import { signedInHere } from './family-bar.mjs';

const SIGNED_IN = [['/digital-me/', 'Digital Me'], ['/history/', 'History'], ['/my-data/', 'My data'], ['/privacy/', 'Privacy']];

function browserStores(win) {
  const get = (name) => { try { return win[name]; } catch { return null; } };
  return { get session() { return get('sessionStorage'); }, get local() { return get('localStorage'); } };
}

export function mountHealthNav(doc, stores = browserStores(doc.defaultView || globalThis)) {
  const nav = doc.querySelector('header.mast nav[aria-label="Health check"]');
  // The page's own signed-out links, kept as nodes (no innerHTML: Semgrep SH5-1).
  const signedOut = nav ? [...nav.childNodes].map((n) => n.cloneNode(true)) : [];
  let showing = 'out';
  const path = () => (doc.location?.pathname || '/').replace(/index\.html$/, '');
  const heroActions = [...doc.querySelectorAll('main a.google-login')];
  const heroText = heroActions.map((a) => [a.textContent, a.getAttribute('href')]);
  function draw() {
    const signedIn = signedInHere(stores);
    if (nav) {
      if (signedIn) {
        showing = 'in';
        nav.replaceChildren(...SIGNED_IN.map(([href, label]) => {
          const a = doc.createElement('a');
          a.href = href;
          a.textContent = label;
          if (path() === href) a.setAttribute('aria-current', 'page');
          return a;
        }));
      } else if (showing === 'in') {
        showing = 'out';
        nav.replaceChildren(...signedOut.map((n) => n.cloneNode(true)));
      }
    }
    heroActions.forEach((a, i) => {
      a.textContent = signedIn ? 'Your Digital Me' : heroText[i][0];
      a.setAttribute('href', signedIn ? '/digital-me/' : heroText[i][1]);
    });
    return signedIn;
  }
  draw();
  const win = doc.defaultView;
  const later = () => { draw(); win?.setTimeout?.(draw, 1500); };
  const chip = doc.getElementById('session');
  const watch = chip && win?.MutationObserver ? new win.MutationObserver(later) : null;
  watch?.observe(chip, { childList: true, subtree: true, characterData: true });
  win?.addEventListener?.('pageshow', draw);
  doc.addEventListener?.('visibilitychange', draw);
  return () => {
    watch?.disconnect();
    win?.removeEventListener?.('pageshow', draw);
    doc.removeEventListener?.('visibilitychange', draw);
  };
}

// Visit counting (sg-obs, assets/obs/): the example (/visit/?example=...) is counted as /visit/, so it is marked with one
// event, 'visit.example', to tell it apart. This is the only event this site's own code sends: a fixed name, no value,
// so nothing of a check-up, an answer or a score can enter one. sg-obs loads deferred before this module runs.
export function markExample(win) {
  const loc = win?.location;
  if (!loc || !/^\/visit\/?$/.test(loc.pathname || '') || !/[?&]example=/.test(loc.search || '')) return false;
  const send = () => win.SGObs?.event?.('visit.example') === true;
  if (win.SGObs) return send();
  win.addEventListener?.('load', send, { once: true });
  return false;
}

// The Light/Dark switch (Site__Health__Skeleton PR #7's pattern), in the masthead. A choice is kept in this browser
// (localStorage "sovereign-health.appearance", named on the privacy page); with none, the page follows the device.
// js/health-theme.js applies it before the page paints; this only draws the switch and records a choice.
export const APPEARANCE_KEY = 'sovereign-health.appearance';
export function mountThemeSwitch(doc, win = doc.defaultView) {
  const header = doc.querySelector('header.mast');
  if (!header || header.querySelector('.theme-switch')) return null;
  const root = doc.documentElement;
  const device = win?.matchMedia?.('(prefers-color-scheme: dark)');
  const chosen = () => { try { const v = win.localStorage.getItem(APPEARANCE_KEY); return v === 'light' || v === 'dark' ? v : null; } catch { return null; } };
  const group = doc.createElement('div');
  group.className = 'theme-switch';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Appearance');
  const buttons = ['light', 'dark'].map((mode) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = mode === 'light' ? 'Light' : 'Dark';
    b.setAttribute('data-mode', mode);
    b.addEventListener('click', () => {
      root.setAttribute('data-theme', mode);
      try { win.localStorage.setItem(APPEARANCE_KEY, mode); } catch { /* kept for this page only */ }
      show();
    });
    return b;
  });
  const show = () => { for (const b of buttons) b.setAttribute('aria-pressed', String(root.getAttribute('data-theme') === b.getAttribute('data-mode'))); };
  device?.addEventListener?.('change', () => { if (!chosen()) { root.setAttribute('data-theme', device.matches ? 'dark' : 'light'); show(); } });
  group.append(...buttons);
  header.append(group);
  show();
  return group;
}

if (typeof document !== 'undefined') { mountHealthNav(document); mountThemeSwitch(document); markExample(window); }
