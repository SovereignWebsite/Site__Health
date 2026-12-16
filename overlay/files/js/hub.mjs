// The hub's first screen (home page): Digital Me as a way in. Touch a body area and the page says where to go for it:
// the family site whose family.json "regions" include that area, or a check-up for anything else. The routes come
// from the list the sync writes under the figure (li[data-regions]), so the figure and the list cannot disagree.
// The figure is the template's own twin (twin-view.mjs, twin-mesh.mjs: Site__Template__Health-Check at the pinned 329ab10),
// drawn neutral: no one's data. Licence: the template had no LICENSE file at 329ab10; SovereignWebsite__IaC seeded the
// Apache License 2.0 into it at e8052a0 and into this site at 77bfe08 (both 15 Dec 2026, ~10:51Z), same organisation. Dinis, 15 Dec 2026 ~22:52Z (relayed by
// cl-1.health.conductor): health.sovereignweb.site becomes the hub, Digital Me on its first screen.
import { twinView } from './twin-view.mjs';

// The route for a body area: the list item whose data-regions names it, else the "*" (check-up) item.
export function routeFor(items, id) {
  if (!id) return null;
  const words = (li) => (li.getAttribute('data-regions') || '').split(/\s+/);
  if (id === 'whole') return items.find((li) => words(li).includes('*whole')) || null;
  return items.find((li) => words(li).includes(id)) || items.find((li) => words(li).includes('*')) || null;
}

// Areas that share a route with the chosen one, so the figure lights them together.
export function linkedAreas(item, id) {
  const all = (item?.getAttribute('data-regions') || '').split(/\s+/).filter((w) => w && !w.startsWith('*'));
  return all.filter((w) => w !== id);
}

const areaName = (id) => id === 'whole' ? 'whole body' : id.replace(/_/g, ' ').replace(/\b(left|right) /, '$1 ').replace(/ foot$/, ' and foot').replace(/ hand$/, ' and hand');

export function mountHub(doc) {
  const figure = doc.querySelector('[data-hub]');
  const canvas = figure?.querySelector('canvas');
  const caption = doc.getElementById('hub-pick');
  const items = [...doc.querySelectorAll('.hub-routes li[data-regions]')];
  if (!figure || !canvas || !caption || !items.length || !canvas.getContext?.('2d')) return null;
  const state = { selected: null, shape: 'neutral', size: 'regular', angle: 0, inside: false, values: new Map(), linked: [] };
  let view = null;
  const show = (id) => {
    const item = routeFor(items, id || null);
    state.selected = id && id !== 'whole' ? id : null;
    state.linked = id === 'whole' ? [] : linkedAreas(item, state.selected);
    caption.textContent = '';
    if (!item) { caption.textContent = 'Select a body area.'; }
    else {
      const link = item.querySelector('a');
      const lead = doc.createElement('span');
      lead.textContent = areaName(id).replace(/^./, (c) => c.toUpperCase()) + ': ';
      caption.append(lead);
      if (link) {
        const a = doc.createElement('a');
        a.setAttribute('href', link.getAttribute('href'));
        a.textContent = item.getAttribute('data-regions') === '*' ? 'mark it in a check-up' : 'go to ' + link.textContent;
        caption.append(a);
      } else {
        caption.append(doc.createTextNode((item.querySelector('strong')?.textContent || 'its site') + ' is not live yet'));
      }
    }
    view?.draw(state);
  };
  view = twinView(canvas, (id) => show(id), (angle, inside) => { state.angle = angle; state.inside = inside; view.draw(state); });
  // The region buttons and the figure's own controls (Site__Health__Skeleton PR #10's pattern).
  for (const b of figure.querySelectorAll('button[data-area]')) b.addEventListener('click', () => show(b.getAttribute('data-area')));
  const shape = figure.querySelector('select[data-control="shape"]'), size = figure.querySelector('select[data-control="size"]');
  shape?.addEventListener('change', () => { state.shape = shape.value; view.draw(state); });
  size?.addEventListener('change', () => { state.size = size.value; view.draw(state); });
  figure.querySelector('button[data-action="rotate"]')?.addEventListener('click', () => { state.angle = (state.angle + 45) % 360; view.draw(state); });
  figure.querySelector('button[data-action="reset"]')?.addEventListener('click', () => {
    Object.assign(state, { angle: 0, shape: 'neutral', size: 'regular' });
    if (shape) shape.value = 'neutral';
    if (size) size.value = 'regular';
    show(null);
  });
  figure.hidden = false;
  view.draw(state);
  return { show, state };
}

if (typeof document !== 'undefined') mountHub(document);
