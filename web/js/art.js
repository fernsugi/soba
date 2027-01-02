// The smiling bowl, the helpers' little faces and the small pictures. All drawn by us.
import { h } from './dom.js';
import { say } from './words.js';

const c = (cx, cy, r, more) => h('circle', { cx, cy, r, ...more });
const e = (cx, cy, rx, ry, more) => h('ellipse', { cx, cy, rx, ry, ...more });
const p = (d, more) => h('path', { d, ...more });
const pen = (width, more) => ({ class: 'pen', 'stroke-width': width, ...more });

/** Awake when something needs you, happy closed eyes when all is clear, asleep without a net. */
export function bowl(mood = 'happy', look = '') {
  const hump = (x, y, r) => [c(x, y, r, { class: 'noodle' }), [0.7, 0.4].map((k) => c(x, y, r * k, { class: 'strand' }))];
  const eyes = (d) => [33.5, 66.5].map((x) => p(d(x), { class: 'line', 'stroke-width': 2.8 }));
  return h('svg', { class: `bowl ${look}`, viewBox: '0 0 100 84', 'aria-hidden': 'true' },
    h('svg', { width: 100, height: 41, viewBox: '0 0 100 41' }, hump(25, 41, 20), hump(75, 41, 20), hump(50, 39, 27)), // Noodles stay above the rim.
    p('M7 41H93C93 61 80 75 64 78H36C20 75 7 61 7 41Z', { class: 'pot' }),
    h('rect', { x: 4, y: 37.5, width: 92, height: 7, rx: 3.5, class: 'rim' }), h('rect', { x: 36, y: 76, width: 28, height: 6, rx: 2, class: 'rim' }),
    [25.5, 74.5].map((x) => e(x, 61.8, 4.6, 3, { class: 'cheek' })),
    mood === 'happy' ? [33.5, 66.5].map((x) => c(x, 54.4, 3.8, { class: 'dot' }))
      : mood === 'resting' ? eyes((x) => `M${x - 4} 56.5Q${x} 50.5 ${x + 4} 56.5`) : eyes((x) => `M${x - 4} 55Q${x} 58.5 ${x + 4} 55`),
    mood === 'asleep' ? e(50, 63.75, 3, 3.25, { class: 'dot' }) : p('M42.5 61Q45 66.4 48.2 67Q52.6 66.8 58.5 58.8', { class: 'line', 'stroke-width': 3.4 })); // The smile is a soft ✓.
}

/** A helper's little face. Only the bowl has pink cheeks, so the bowl stays the star. Closed eyes mean: free. */
export function face(color, resting = false) {
  return h('svg', { class: `face f${color}`, viewBox: '0 -8 100 100', 'aria-hidden': 'true' },
    c(50, 42, 50, { class: 'skin' }),
    resting ? [32, 68].map((x) => p(`M${x - 7} 40Q${x} 29 ${x + 7} 40`, { class: 'line', 'stroke-width': 5.5 })) : [32, 68].map((x) => c(x, 36, 6, { class: 'dot' })),
    p('M38 50Q42 59 47.5 60Q54.5 60 64 47', { class: 'line', 'stroke-width': 6 }));
}

/** Every wish in Custom is a topping on your noodles, so each one gets its own small picture. Same board as the bowl, same six as in the iPhone app. */
const at = (far, turn, y = 42) => [50 + far * Math.cos(turn), y + far * Math.sin(turn)].map((n) => +n.toFixed(2));
const ring = (n, far, from = 0) => Array.from({ length: n }, (_, i) => at(far, from + (i * 2 * Math.PI) / n));
const round = { 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
const TOPPINGS = [
  () => [e(50, 42, 31, 26, { fill: '#fffdf6', stroke: '#e3cfa2', 'stroke-width': 2.5 }), c(51, 43, 14, { fill: '#ffca60' }), e(46, 38, 3.5, 3, { fill: '#fff', opacity: 0.8 })], // Egg
  () => [[36, 35, 13], [64, 32, 10], [57, 58, 12]].map(([x, y, r]) => c(x, y, r, { fill: '#e4f3cf', stroke: '#5c9f57', 'stroke-width': 6 })), // Spring onion
  () => [[[50, 42, 23], ...ring(10, 22).map((o) => [...o, 8])].map(([x, y, r]) => c(x, y, r, { fill: '#fffdf6' })), // Naruto, the fish cake with a pink swirl
    p(`M50 42L${Array.from({ length: 44 }, (_, i) => at((i + 1) * 0.4, (i + 1) * 0.24).join(' ')).join('L')}`, { fill: 'none', stroke: '#ee8fa3', 'stroke-width': 5, ...round })],
  () => [c(50, 42, 29, { fill: '#f8e7c6', stroke: '#ddbe86', 'stroke-width': 3 }), [[50, 42, 3.5], ...ring(7, 17, -Math.PI / 2).map((o) => [...o, 5])].map(([x, y, r]) => c(x, y, r, { fill: '#c49a5c' }))], // Lotus root
  () => h('g', { transform: 'rotate(-10 50 42)' }, h('rect', { x: 26, y: 18, width: 48, height: 48, rx: 7, fill: '#33613f' }), p('M34 30H66M34 42H66M34 54H66', { stroke: '#8dbe9a', 'stroke-width': 3.2, ...round })), // Nori
  () => [p('M34.41 54A18 18 0 1 1 64.74 55.32', { fill: 'none', stroke: '#f0835f', 'stroke-width': 16, ...round }), // Shrimp, with its stripes and its tail
    p([195, 235, 275, 315].map((d) => [11.5, 24.5].map((far) => at(far, (d * Math.PI) / 180, 45).join(' '))).map(([a, b]) => `M${a}L${b}`).join(''), { stroke: '#ffd9c7', 'stroke-width': 3.6, ...round }), p('M62 58 50 60 55 66 52 74 66 64Z', { fill: '#d9603c' })],
];
/** The same wish keeps its topping, and neighbors never look alike. Row 2 is the first wish in the sheet. */
export const topping = (row) => h('svg', { class: 'topping', viewBox: '0 0 100 84', 'aria-hidden': 'true' }, TOPPINGS[Math.max(0, row - 2) % TOPPINGS.length]());

/** A small sign for each kind of file. A photo, a sound and a film look like what they are, and the rest is a page in its own color. */
const box = (x, y, width, height, fill, rx = 0) => h('rect', { x, y, width, height, rx, fill });
const page = (color, lines = [34, 26, 32, 20, 28]) => [box(0, 0, 96, 96, color), box(24, 16, 48, 64, '#fff', 5), lines.map((w, i) => box(31, 28 + i * 10, w, 4, color, 2))];
const SIGNS = {
  photo: () => [box(0, 0, 96, 96, '#8fc7ee'), c(72, 24, 9, { fill: '#ffe08a' }), p('M0 68 30 30 52 58 66 42 96 72V96H0z', { fill: '#5b6f86' }), box(0, 72, 96, 24, '#74ae5b')],
  paper: () => page('#c9543f'), words: () => page('#3a69b0', [34, 34, 22, 30, 16]), slides: () => [page('#c98a1f', []), box(31, 34, 34, 24, '#c98a1f', 3)],
  table: () => [page('#3f7f57', []), [0, 1, 2].map((y) => [0, 1].map((x) => box(31 + x * 18, 28 + y * 14, 15, 10, '#3f7f57', 2)))],
  sound: () => [box(0, 0, 96, 96, '#7a5ba6'), [[22, 24], [35, 44], [48, 60], [61, 36], [74, 20]].map(([x, tall]) => box(x - 4, 48 - tall / 2, 8, tall, '#fff', 4))],
  film: () => [box(0, 0, 96, 96, '#4a5560'), p('M36 28 70 48 36 68z', { fill: '#fff' })],
  box: () => page('#8a7350', []), other: () => page('#7b8794', [34, 26, 32]),
};
export const fileSign = (kind) => h('svg', { class: 'thumb', viewBox: '0 0 96 96', 'aria-hidden': 'true' }, SIGNS[kind]());

/** Small pictures on a 24 × 24 board. “under” has the color of what's below the picture. */
const PICTURES = {
  file: () => [p('M6.5 2.5H14L19.5 8v11a2.5 2.5 0 0 1-2.5 2.5H6.5A2.5 2.5 0 0 1 4 19V5a2.5 2.5 0 0 1 2.5-2.5z'), p('M8 12.5h7.5M8 16.3h5', pen(1.5, { class: 'pen under' }))],
  home: () => [p('M3 11.2 12 3.8l9 7.4', pen(2.1)), p('M17 4.6h2v4h-2z'), p('M5.2 12.4 12 6.9l6.8 5.5v6.8a1.6 1.6 0 0 1-1.6 1.6h-2.9v-4.9a.9.9 0 0 0-.9-.9h-2.8a.9.9 0 0 0-.9.9v4.9H6.8a1.6 1.6 0 0 1-1.6-1.6z')],
  hall: () => [p('M4.4 3.2h7.8a3 3 0 0 1 3 3v.6H11a4.2 4.2 0 0 0-4.2 4.2v3.2l-2.4 2.3v-2.4A3 3 0 0 1 1.4 11V6.2a3 3 0 0 1 3-3z'), p('M11 8.2h8.6a3 3 0 0 1 3 3v4.6a3 3 0 0 1-3 3v2.7l-3-2.7H11a3 3 0 0 1-3-3v-4.6a3 3 0 0 1 3-3z')],
  tasks: () => [c(5.6, 7.2, 3.5), p('m4.1 7.3 1.1 1.2 1.9-2.5', pen(1.3, { class: 'pen under' })), c(5.6, 16.8, 2.8, pen(1.5)), p('M12 7.2h9.4M12 16.8h9.4', pen(1.7))],
  more: () => [[3.5, 3.5], [12.8, 3.5], [3.5, 12.8], [12.8, 12.8]].map(([x, y]) => h('rect', { x, y, width: 7.7, height: 7.7, rx: 1.8 })),
  bros: () => [c(12, 7.8, 3.1), p('M6.8 18.3c0-3.5 2.2-5.9 5.2-5.9s5.2 2.4 5.2 5.9z'), c(4.9, 9, 2.3), p('M.6 17.7c0-2.9 1.6-4.9 4.2-4.9.7 0 1.3.1 1.8.4-1 1.2-1.5 2.7-1.5 4.5z'), c(19.1, 9, 2.3), p('M23.4 17.7c0-2.9-1.6-4.9-4.2-4.9-.7 0-1.3.1-1.8.4 1 1.2 1.5 2.7 1.5 4.5z')],
  bin: () => [h('rect', { x: 2.5, y: 4, width: 19, height: 4.3, rx: 1.2 }), p('M4 9.6h16v8.6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z'), p('M9.5 12.7h5', pen(1.6, { class: 'pen under' }))],
  trash: () => [p('M9 4.7V3.8a1.3 1.3 0 0 1 1.3-1.3h3.4A1.3 1.3 0 0 1 15 3.8v.9', pen(1.6)), h('rect', { x: 3.4, y: 4.7, width: 17.2, height: 3, rx: 1.3 }), p('M5.3 9.2h13.4l-.9 10.1a2.4 2.4 0 0 1-2.4 2.2H8.6a2.4 2.4 0 0 1-2.4-2.2z'), p('M10 12.5v5.3M14 12.5v5.3', pen(1.5, { class: 'pen under' }))],
  book: () => [p('M11.3 6.3C9.6 4.9 6.7 4.3 3 4.5a.9.9 0 0 0-.8.9v12.2c0 .5.4.9.9.9 3.3-.1 6 .4 8.2 1.7zM12.7 6.3c1.7-1.4 4.6-2 8.3-1.8.5 0 .8.4.8.9v12.2c0 .5-.4.9-.9.9-3.3-.1-6 .4-8.2 1.7z')],
  books: () => [h('rect', { x: 2.6, y: 4, width: 5, height: 16, rx: 1.1 }), h('rect', { x: 8.9, y: 6.6, width: 4.6, height: 13.4, rx: 1.1 }), p('m15.2 6.9 3-.8a1 1 0 0 1 1.2.7l3 11.3a1 1 0 0 1-.7 1.2l-2.9.8a1 1 0 0 1-1.2-.7L14.5 8.100a1 1 0 0 1 .7-1.200z')],
  newbook: () => [p('M7 3.6h9.8a1.6 1.6 0 0 1 1.6 1.6v5a5.6 5.6 0 0 0-6.3 8.4H7.2a1.3 1.3 0 0 0 0 2.6h5.9v.2H7A2.9 2.9 0 0 1 4.1 18.500V6.500A2.9 2.9 0 0 1 7 3.6z'), p('M8.300 7.6h6', pen(1.5, { class: 'pen under' })), p('M18 12.8v7M14.5 16.300h7', pen(2.1))],
  custom: () => [p('M21.2 2.8a2.2 2.2 0 0 1 0 3.1l-7.1 7.1-3.1-3.1 7.1-7.1a2.2 2.2 0 0 1 3.1 0z'), p('m9.7 11.1 3.2 3.2c.8 3.2-1.4 6.5-5.5 6.9-2 .2-3.9-.2-5.4-1.2 1.6-.5 2.2-1.5 2.4-3 .4-3 2.4-5.1 5.3-5.9z')],
  ask: () => [p('M8.3 8.9a3.8 3.8 0 1 1 6.3 2.9c-1.3 1.1-2.5 1.7-2.5 3.4', pen(2.6)), c(12.1, 18.9, 1.6)],
  mail: () => [h('rect', { x: 2.2, y: 5, width: 19.6, height: 14, rx: 2.2 }), p('m3 6.8 7.7 6.6a2 2 0 0 0 2.6 0L21 6.8M3 17.6l5.6-5M21 17.6l-5.6-5', pen(1.4, { class: 'pen under' }))],
  answer: () => [p('M5.5 3.5h13a3.5 3.5 0 0 1 3.5 3.5v7a3.5 3.5 0 0 1-3.5 3.5h-6.3L8 21v-3.5H5.5A3.5 3.5 0 0 1 2 14V7a3.5 3.5 0 0 1 3.5-3.5z'), p('M6.5 8.5h11M6.5 12.3h7', pen(1.5, { class: 'pen under' }))],
  check: () => p('m5.5 12.8 4.3 5L18.5 6.3', pen(2.8)),
  clock: () => [c(12, 12, 9.5), p('M12 6.8V12l3.4 2.2', pen(1.7, { class: 'pen under' }))],
  search: () => [c(10.3, 10.3, 6.5, pen(2.1)), p('m15.3 15.3 5.2 5.2', pen(2.3))],
  clear: () => [c(12, 12, 9.5), p('m8.7 8.7 6.6 6.6m0-6.6-6.6 6.6', pen(1.7, { class: 'pen under' }))],
  go: () => p('m9 5.5 6.5 6.5L9 18.5', pen(2.7)),
  back: () => p('M15 4.5 7.5 12l7.5 7.5', pen(2.6)),
  pencil: () => [p('m4 20 .9-3.9L16 5l3 3L7.9 19.1z'), p('m17.4 3.6 3 3 .6-.6a1.4 1.4 0 0 0 0-2l-1-1a1.4 1.4 0 0 0-2 0z')],
  up: () => p('M12 20V4.5M5.5 10.8 12 4.3l6.5 6.5', pen(2.8)),
  open: () => [h('rect', { x: 3, y: 3, width: 18, height: 18, rx: 4.2, ...pen(2) }), p('m8.3 15.7 7-7M9.8 8.3h5.9v5.9', pen(2))],
  down: () => [p('M12 3.5v11.3M7 10.2l5 5 5-5', pen(2)), p('M4 16v2.600a1.900 1.900 0 0 0 1.900 1.900h12.200a1.900 1.900 0 0 0 1.900-1.900V16', pen(2))],
  share: () => [p('M12 14.500V3.400M7.800 7.300 12 3.200l4.200 4.100', pen(2)), p('M8 10.200H6.300a1.800 1.800 0 0 0-1.800 1.800v6.700a1.800 1.800 0 0 0 1.800 1.800h11.400a1.800 1.800 0 0 0 1.800-1.800V12a1.800 1.800 0 0 0-1.800-1.800H16', pen(2))],
  close: () => p('M5.500 5.500l13 13M18.500 5.500l-13 13', pen(3.2)),
  again: () => [p('M19.4 10.2A7.8 7.8 0 1 0 19.6 14.300', pen(2.4)), p('M20.2 4.600v5.700h-5.700', pen(2.4))],
  plus: () => p('M12 5v14M5 12h14', pen(2.4)),
  dots: () => [5, 12, 19].map((x) => c(x, 12, 2)),
  globe: () => [c(12, 12, 9.2, pen(1.8)), p('M2.8 12h18.4M12 2.8c2.7 2.6 4 5.7 4 9.2s-1.3 6.6-4 9.2c-2.7-2.6-4-5.7-4-9.2s1.3-6.6 4-9.2z', pen(1.8))],
  choose: () => p('m8 9.5 4-4.2 4 4.2M8 14.5l4 4.2 4-4.2', pen(2)),
};
export const icon = (name, look = '') => h('svg', { class: `icon ${look}`, viewBox: '0 0 24 24', 'aria-hidden': 'true' }, PICTURES[name]());
/** How much of a file is up: the ring fills. A small piece is there from the start, and the last one waits for Google's answer. */
export const filling = (part) => h('svg', { class: 'ring', viewBox: '0 0 36 36', role: 'img', 'aria-label': say('Uploading…') }, h('circle', { class: 'rail', cx: 18, cy: 18, r: 14 }), h('circle', { cx: 18, cy: 18, r: 14, pathLength: 100, 'stroke-dasharray': `${Math.round(8 + part * 84)} 100` }));
