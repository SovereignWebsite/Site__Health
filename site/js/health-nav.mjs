// The signed-in journey on Site__Health (overlay; kept by cl-1.health.site@dinis). The template does this in its
// SovereignWeb bar (js/family-bar.mjs), which this site does not carry (it carries the health family bar instead);
// cl-1.health.conductor's decision, 14 Dec 2026 (the site's job is capture): keep the template's signed-in redirect
// from home to Digital Me, and link Digital Me, History and My data from the signed-in navigation.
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
  const logos = [...doc.querySelectorAll('header.mast a.brand')];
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
    for (const a of logos) a.setAttribute('href', signedIn ? '/digital-me/' : '/');
    heroActions.forEach((a, i) => {
      a.textContent = signedIn ? 'Open your Digital Me' : heroText[i][0];
      a.setAttribute('href', signedIn ? '/digital-me/' : heroText[i][1]);
    });
    return signedIn;
  }
  // As the template (Dinis, 14 Dec: "if I come here and I'm logged in, I should go to this page"): signed in, the home
  // page opens Digital Me in its place; ?home keeps the home page.
  if (draw() && path() === '/' && !/[?&]home\b/.test(doc.location?.search || '')) {
    doc.location.replace('/digital-me/');
    return () => {};
  }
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

if (typeof document !== 'undefined') { mountHealthNav(document); markExample(window); }
