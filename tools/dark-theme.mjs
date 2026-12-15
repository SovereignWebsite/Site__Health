// Health's dark theme (Motion Lab), made from the site's own light stylesheets. Since 15 Dec 2026 the hub owns its
// copies of the template's pages (Dinis ~23:01Z: the template is wrapped up; cl-1.health.conductor 23:03Z: "do the
// site-wide dark theme properly"). Rather than hand-edit the copied CSS, the sync writes assets/dark/<name>.css for each
// stylesheet, linked right after it: for every rule that sets a colour, the same selector under :root[data-theme="dark"]
// with that colour's lightness turned over (hue and saturation kept). Text and its background move together, so contrast is broadly kept; axe checks both
// themes. Shadows are left as they are. Kept by cl-1.health.site@dinis.

const NAMED = { white: [255, 255, 255, 1], black: [0, 0, 0, 1] };
// Literal colours only: rgb()/rgba() of plain numbers (never rgb(var(--x))), hex of 3, 4, 6 or 8 digits not inside url(),
// white and black. Linear in the length of the value.
const COLOUR = /(?<!url\(\s*['"]?)#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\b|rgba?\([\d.,%\s/]+\)|\b(?:white|black)\b/g;
const PROPS = /^(--[\w-]+|color|background(-color|-image)?|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-color)?|outline(-color)?|fill|stroke|text-decoration(-color)?|caret-color|accent-color|column-rule(-color)?|stop-color)$/;

function parse(c) {
  if (NAMED[c]) return NAMED[c];
  if (c[0] === '#') {
    let h = c.slice(1);
    if (h.length <= 4) h = [...h].map((x) => x + x).join('');
    const n = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    return [...n, h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  const p = c.match(/[\d.]+%?/g).map((v, i) => (v.endsWith('%') ? (i < 3 ? 2.55 : 0.01) * parseFloat(v) : parseFloat(v)));
  return [p[0], p[1], p[2], p[3] ?? 1];
}
function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function toRgb([h, s, l]) {
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
}
// Lightness turned over, kept inside 0.07 (the darkest surface, near Motion Lab's paper #02091b) and 0.96.
export function darkColour(c) {
  const [r, g, b, a] = parse(c);
  const [h, s, l] = toHsl([r, g, b]);
  const L = Math.min(0.96, Math.max(0.07, 1 - l));
  // Near-greys (paper, ink, lines) take Motion Lab's navy hue rather than turning muddy when flipped.
  const chroma = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
  const [H, S] = chroma < 0.12 ? [218, L < 0.5 ? 0.42 : 0.18] : [h, s];
  const [R, G, B] = toRgb([H, S, L]);
  const hex = '#' + [R, G, B].map((v) => v.toString(16).padStart(2, '0')).join('');
  return a < 1 ? `rgba(${R}, ${G}, ${B}, ${+a.toFixed(3)})` : hex;
}
// :where() adds no specificity, so each dark rule weighs what its light rule weighs and the cascade stays as in light
// (a generic dark "button" rule must not beat a light ".metrics button"). The variables on :root keep :root's weight.
// Selectors split on commas outside (), [] and quotes, so :is(a, b) and [title="a, b"] stay whole.
function selectors(sel) {
  const out = []; let depth = 0, quote = '', cur = '';
  for (const ch of sel) {
    if (quote) { if (ch === quote) quote = ''; } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++; else if (ch === ')' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  return out.concat(cur).map((x) => x.trim()).filter(Boolean);
}
const ROOT = /^(:root|html)(?![\w-])/;
const scope = (sel) => selectors(sel).map((x) =>
  ROOT.test(x) ? x.replace(ROOT, ':root[data-theme="dark"]') : `:where(:root[data-theme="dark"]) ${x}`).join(', ');
// Parts drawn on a dark stage in both themes keep their light colours: the hub's Digital Me, the template's Digital Me
// portrait (its views, angle, shape and size controls and caption) on the check-up, Digital Me and history pages, and the
// pages' dark left rail (aside: its steps and collapse button). Their
// rules are written again in the dark sheet as they are, with the light :root values in place of var(), so that a
// generic dark rule of the same weight (".me-desk select") does not win inside the stage.
const KEEP = /\.hub-(figure|areas|controls|note|pick)\b|\.me-(portrait|views|art|marks|current|recording)\b|\.desk-|\.rail-(portrait|cue)\b|(^|[\s>,])aside\b|#steps\b|\.nav-(toggle|resize)\b/;
const VAR = /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g;

// One stylesheet in, its dark rules out (at-rules kept around them; @font-face, @keyframes, print and
// forced-colors blocks left out).
// The rules of a block, each under the dark scope, declarations as they are.
const scoped = (body) => [...body.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, sel, decls]) => `${scope(sel.trim())} { ${decls.trim()} }`).join('\n');

export function darkRules(css, vars) {
  const out = [], own = [];
  css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  // The light values of the sheet's own :root variables, for the kept rules.
  if (!vars) {
    vars = {};
    for (const m of css.matchAll(/(?:^|})\s*:root\s*\{([^}]*)\}/g)) for (const d of m[1].split(';')) { const k = d.indexOf(':'); if (k > 0 && d.trim().startsWith('--')) vars[d.slice(0, k).trim()] = d.slice(k + 1).trim(); }
  }
  const light = (v) => { for (let i = 0; i < 4 && VAR.test(v); i++) { VAR.lastIndex = 0; v = v.replace(VAR, (m, n, f) => vars[n] ?? f ?? m); } VAR.lastIndex = 0; return v; };
  let i = 0;
  const block = (start) => { let depth = 0; for (let j = start; j < css.length; j++) { if (css[j] === '{') depth++; else if (css[j] === '}' && --depth === 0) return j; } return css.length; };
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) break;
    const head = css.slice(i, open).trim(), close = block(open), body = css.slice(open + 1, close);
    i = close + 1;
    if (head.startsWith('@')) {
      // A sheet's own dark block (the sync keeps it off in the light sheet where the switch is): its hand-made dark
      // colours, as they are, under the dark scope, after the turned-over rules so they win.
      if (/^@media\b/.test(head) && /prefers-color-scheme:\s*dark/.test(head)) { own.push(scoped(body)); continue; }
      if (/^@media\b/.test(head) && !/print|forced-colors|prefers-color-scheme/.test(head)) {
        const inner = darkRules(body, vars);
        if (inner) out.push(`${head} {\n${inner}\n}`);
      }
      continue;
    }
    if (KEEP.test(head)) {
      const kept = body.split(';').map((d) => d.trim()).filter(Boolean).flatMap((d) => {
        const k = d.indexOf(':'); if (k < 0) return [];
        const prop = d.slice(0, k).trim(), val = d.slice(k + 1).trim();
        if (!PROPS.test(prop) || prop.startsWith('--') || !(COLOUR.test(val) || /var\(|transparent|inherit|currentcolor/i.test(val))) { COLOUR.lastIndex = 0; return []; }
        COLOUR.lastIndex = 0;
        return [`${prop}: ${light(val)}`];
      });
      if (kept.length) out.push(`${scope(head)} { ${kept.join('; ')} }`);
      continue;
    }
    const decls = body.split(';').map((d) => d.trim()).filter(Boolean).flatMap((d) => {
      const k = d.indexOf(':'); if (k < 0) return [];
      const prop = d.slice(0, k).trim(), val = d.slice(k + 1).trim();
      if (!PROPS.test(prop) || !COLOUR.test(val)) return [];
      COLOUR.lastIndex = 0;
      return [`${prop}: ${val.replace(COLOUR, (m) => darkColour(m))}`];
    });
    if (selectors(head).some((x) => ROOT.test(x))) decls.push('color-scheme: dark');
    if (decls.length) out.push(`${scope(head)} { ${decls.join('; ')} }`);
  }
  return out.concat(own).join('\n');
}
