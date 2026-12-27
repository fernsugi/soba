// A tiny way to draw a page: say how it should look, and only what changed is touched.
// All words go in as plain text, never as code.

const DRAWING = new Set(['svg', 'g', 'path', 'circle', 'ellipse', 'rect']);
let deep = 0;
const births = [];

/** h('button', { class: 'gold', onclick: go }, 'Send it') */
export function h(tag, props, ...kids) {
  return { tag, props: props ?? {}, kids: kids.flat(Infinity).filter((k) => k != null && k !== false && k !== '').map((k) => (typeof k === 'object' ? k : { text: String(k) })) };
}

/** Makes what's inside `parent` look like `now`. `old` is what it was drawn from. */
export function draw(parent, old, now) {
  deep += 1;
  try { change(parent, old, now); } finally { deep -= 1; }
  if (!deep) for (const born of births.splice(0)) born(); // Everything is on the page now, so it can get the cursor or scroll.
}
function change(parent, old, now) {
  const left = new Set(old);
  for (const v of now) {
    const twin = [...left].find((o) => o.tag === v.tag && o.props?.key === v.props?.key);
    if (!twin) { make(v); continue; }
    left.delete(twin);
    v.el = twin.el;
    if (v.tag === undefined) { if (v.text !== twin.text) v.el.data = v.text; continue; }
    dress(v.el, twin.props, v.props);
    // A box to type in looks after itself, so drawing never interrupts your words.
    if (v.props.own) { v.own = twin.own; v.own.renew(v.props); } else draw(v.el, twin.kids, v.kids);
    choose(v);
  }
  for (const o of left) { o.props?.leave?.(o.el); o.el.remove(); }
  let spot = parent.firstChild;
  for (const v of now) { // What's in its place already isn't moved, so it keeps the cursor and the scroll.
    if (v.el === spot) spot = spot.nextSibling;
    else parent.insertBefore(v.el, spot);
  }
}

function make(v) {
  if (v.tag === undefined) { v.el = document.createTextNode(v.text); return; }
  v.el = DRAWING.has(v.tag) ? document.createElementNS('http://www.w3.org/2000/svg', v.tag) : document.createElement(v.tag);
  dress(v.el, {}, v.props);
  if (v.props.own) v.own = v.props.own(v.el, v.props); else draw(v.el, [], v.kids);
  choose(v);
  if (v.props.born) births.push(() => v.props.born(v.el));
  if (v.own?.born) births.push(v.own.born);
}
/** A list to pick from shows its choice only once the choices are there. */
function choose({ el, tag, props }) { if (tag === 'select' && el.value !== props.value) el.value = props.value; }

const NOT_SHOWN = new Set(['key', 'own', 'born', 'leave', 'about']);
function dress(el, old, now) {
  for (const k of new Set([...Object.keys(old), ...Object.keys(now)])) {
    const v = now[k];
    if (NOT_SHOWN.has(k) || (k === 'value' && el.tagName === 'SELECT')) continue;
    if (k.startsWith('on')) el[k] = v ?? null;
    else if (v === old[k]) continue;
    else if (v == null || v === false) el.removeAttribute(k);
    else el.setAttribute(k, v === true ? '' : v);
  }
}
