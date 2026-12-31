// A try-out for the look only: “Files” in More, with made-up files. Nothing is loaded, saved or shared.
import { h } from './dom.js';
const p = (d, more) => h('path', { d, ...more }), r = (x, y, width, height, fill, rx = 0) => h('rect', { x, y, width, height, rx, fill });
const paper = (color, lines) => [r(0, 0, 96, 96, color), r(24, 16, 48, 64, '#fff', 5), lines.map((w, i) => r(31, 28 + i * 10, w, 4, color, 2))];
export const FILES = [
  { id: 'list', name: 'Shopping list.pdf', from: 'Pipi', when: 'Today, 12:05', size: '48 KB', art: () => paper('#c9543f', [34, 26, 32, 20, 28]) },
  { id: 'park', name: 'Picnic place.jpg', from: 'You', when: 'Today, 11:40', size: '1.8 MB', art: () => [r(0, 0, 96, 96, '#8fc7ee'), p('M0 68 30 30 52 58 66 42 96 72V96H0z', { fill: '#5b6f86' }), r(0, 70, 96, 26, '#74ae5b')] },
  { id: 'card', name: 'Noodle party card.png', from: 'Mochi', when: 'Yesterday', size: '620 KB', art: () => [r(0, 0, 96, 96, '#fbe3c0'), h('circle', { cx: 48, cy: 48, r: 30, fill: '#c9443a' }), h('circle', { cx: 48, cy: 48, r: 21, fill: '#ffca60' })] },
  { id: 'plan', name: 'Trip plan.docx', from: 'Tofu', when: 'Dec 28', size: '95 KB', art: () => paper('#3a69b0', [34, 34, 22, 30, 16]) },
];
export const thumb = (f, look = '') => h('svg', { class: `thumb ${look}`, viewBox: '0 0 96 96', 'aria-hidden': 'true' }, f.art());
