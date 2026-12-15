// The health family bar, from family.json (same folder, same host: no cross-origin load). Every health site copies
// this folder (family.json, health-family.mjs, health-family.css) byte for byte and puts, at the top of each page:
//   <link rel="stylesheet" href="/family/health-family.css">
//   <script type="module" src="/family/health-family.mjs"></script>
//   <nav class="health-sites" aria-label="Health family" data-health-family></nav>
// The links are drawn into that empty nav; the site the page is on is marked aria-current="page". A site whose
// "live" is false is left out until it serves over HTTPS. No innerHTML: links are built node by node.
// Site__Health draws the same links into its pages when it builds them (tools/sync-template.mjs uses familyLinks).
// Kept by cl-1.health.site@dinis (SovereignWebsite/Site__Health overlay/files/family/).

export const FAMILY_URL = '/family/family.json';

// The links to draw: live sites only, in order, each { name, url, current }. host: the page's own host.
export function familyLinks(family, host) {
  const sites = Array.isArray(family?.sites) ? family.sites : [];
  return sites
    .filter((s) => s && s.live === true && typeof s.name === 'string' && /^https:\/\/[a-z0-9.-]+\/$/.test(s.url || ''))
    .map((s) => ({ name: s.name, url: s.url, current: new URL(s.url).host === host }));
}

// Draw the links into each empty nav[data-health-family] of doc.
export function drawFamilyBar(doc, family, host) {
  const links = familyLinks(family, host);
  for (const nav of doc.querySelectorAll('nav[data-health-family]')) {
    if (nav.children.length) continue;
    let mine = null;
    for (const l of links) {
      const a = doc.createElement('a');
      a.setAttribute('href', l.url);
      if (l.current) { a.setAttribute('aria-current', 'page'); mine = a; }
      a.textContent = l.name;
      nav.append(a);
    }
    // On a phone the bar scrolls sideways: bring this site's own link into view.
    if (mine && mine.getBoundingClientRect && nav.scrollWidth > nav.clientWidth) {
      nav.scrollLeft += mine.getBoundingClientRect().left - nav.getBoundingClientRect().left - 16;
    }
  }
  return links.length;
}

export async function mountFamilyBar(win) {
  const doc = win.document;
  // A nav with only whitespace inside still counts as empty (review FAM-1).
  if (![...doc.querySelectorAll('nav[data-health-family]')].some((n) => !n.children.length)) return 0;
  try {
    const res = await win.fetch(FAMILY_URL, { credentials: 'omit' });
    if (!res.ok) return 0;
    return drawFamilyBar(doc, await res.json(), win.location.host);
  } catch { return 0; }
}

if (typeof window !== 'undefined' && window.document) mountFamilyBar(window);
