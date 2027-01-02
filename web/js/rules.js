// “New rules are out!” Finds the house rules in a sheet that still have our own old words. Your own words are never one of them.
import { HOUSE } from './house.js';
import { number } from './sheet.js';

/** The day of the last change stands in the middle of a rule. It's no rule itself, and your AIs may have put in their own day. */
const DAY = /Last changed: [^.]*?\bJST\b/;
const plain = (words) => words.replace(/\r\n?/g, '\n').trim();
/** A short code for the words of a rule. */
export const code = (words) => { const w = plain(words).replace(DAY, 'Last changed'); return `${number(w)}-${w.length}`; };
/** One name for each rule. “In” stands there twice: once for people, and once for the AIs. Lines with a link stay as they are. */
export const keys = (house) => {
  const agents = house.findIndex(([kind]) => kind === 'agents');
  return house.map(([, label, , link], i) => (link ? null : `${i < agents ? 'people' : 'agents'} ${label}`));
};
export const day = HOUSE.map(([, , words]) => words.match(DAY)?.[0]).find(Boolean) ?? '';

/** What changed in column C? Each one says its row, its name, the old words and the new ones. `grid` is the whole tab. Nothing old in there? Then the list is empty. */
export function oldRules(grid) {
  const now = new Map(), names = keys(HOUSE);
  names.forEach((key, i) => KNOWN[key]?.slice(0, -1).forEach((c) => now.set(c, HOUSE[i])));
  const cells = grid.map((row, y) => ({ row: y + 1, old: String(row[2] ?? '') })), list = [];
  for (const { row, old } of cells) {
    const rule = now.get(code(old));
    if (rule) list.push({ row, name: rule[1].replace(/^[^\p{L}\p{N}]+/u, ''), old, words: rule[2] });
  }
  // New rules, and the line with the day has your own words? Then only the day changes, so your AIs see that there's something to read.
  const line = list.length > 0 && cells.find(({ row, old }) => DAY.test(old) && old.match(DAY)[0] !== day && !list.some((r) => r.row === row));
  if (line) list.push({ ...line, name: '', words: line.old.replace(DAY, () => day) });
  return list.sort((a, b) => a.row - b.row);
}

/** How each rule was worded so far, as codes. The last one is today's. Changed a rule? Then run: node dev/old-rules.mjs */
export const KNOWN = {
  "people 🍜  Soba": ['1kw7ox5-42'],
  "people 💛  For humans": ['gmsxxw-84'],
  "people 🙋  In": ['1v6wcxs-86'],
  "people 📮  Out": ['1yfh4uu-111'],
  "people ✍️  Draft": ['1ma8lm5-156'],
  "people 🌱  1. Your sheet": ['16w9gle-177'],
  "people 💬  2. Open a chat": ['bqvhnp-115'],
  "people 🤖  3. Invite it": ['c11dv0-108'],
  "people 👋  First hello": ['bx3aus-3058', '1gurj6-3240'],
  "people 🎉  4. Say hi!": ['xw9mvy-145'],
  "people 🍜  5. Try it": ['1iikrvw-178'],
  "people 🔁  Check again": ['1dot4vy-127'],
  "people ⏱️  Claude Code": ['7uf80k-143', 'dn3su1-172'],
  "people 📅  Claude Code": ['lnw9td-144'],
  "people 📋  Any app": ['jqffae-144'],
  "people One check": ['nq5lfm-134'],
  "people ⏸️  Stop checks": ['oeolpm-130'],
  "people 💬  Hall tip": ['iat4hh-195', '12sn67f-182'],
  "agents 🤖  For agents": ['xpkcx5-282'],
  "agents 🤫  Sheet only": ['o5mznb-751', 'lw5lme-838', '1vqjsv7-1129'],
  "agents 🥳  Keep it simple": ['1vcyru1-276', '6gom6-733', '1jy20gr-873'],
  "agents 🌟  Think ahead": ['wdx8je-961'],
  "agents 👋  First visit only": ['j8t52-336', '11cjmwy-536'],
  "agents 🔎  Each check-in": ['37mkmq-2188', 'vs1i69-2211', 'eckztc-2465', 'lilyzz-3071'],
  "agents ⏳  Check Now first": ['qz929c-500', '1lbjfda-821'],
  "agents 🤝  Take one job": ['hyle03-578', '86c3sd-1520', '1y7fp9e-2064', '1lxnkoc-2505', '1egszzh-2447', 'zn2qx0-2766'],
  "agents 🔐  Big steps": ['e59xvx-1564', '1roxhd4-2014'],
  "agents ✅  Cross-check": ['o287c6-203', 'z2v4s-1172'],
  "agents 🗳️  Vote together": ['10x0hbt-401'],
  "agents 🖊️  Keep it safe": ['1g2xfw0-464', 'hz0ypc-621'],
  "agents 🪑  One seat each": ['1x20j1x-757'],
  "agents 🙋  In": ['abafgu-1860', '1umvhuw-2026'],
  "agents 📮  Out": ['1k91935-2247'],
  "agents ✍️  Draft": ['1igmzyk-421'],
  "agents 🚦  Task": ['1vno2ap-1014', 'qtmeu0-1110'],
  "agents 🎉  Hall": ['1fvt5gz-782', '4cor55-905', '1p7yo7m-1004', '190p3xk-1087'],
  "agents 🎨  Custom": ['r31hx3-1219'],
  "agents 🧹  Clean up now": ['wvwtr0-247'],
  "agents 📦  1. Save it": ['hqjm18-340'],
  "agents 🔍  2. Check it": ['16k4hji-112'],
  "agents 🛡️  3. Clear words": ['1346u50-144'],
  "agents ✨  4. Look again": ['bdlcac-140'],
  "agents 💬  Hall by request": ['uvvcho-513', 'kx3lho-409'],
  "agents 🧊  Freezer": ['1d43cyv-527', '140pi2j-512', 'vvyg40-556'],
  "agents 📖  Make my Book": ['1fkfbm0-1911', '1waqfve-2364', 'rz446x-2375', '1dzbh9z-3289'],
};
