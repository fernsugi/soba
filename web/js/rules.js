// “New rules are out!” Finds the house rules in a sheet that still have our own old words, word for word. Your own words are never one of them.
import { HOUSE } from './house.js';
import { number } from './sheet.js';

/** One rule starts with the day of the last change. That's no rule itself, and your AIs write their own day there, in their own way. */
const DAY = /^Last changed: [\s\S]*?(?=\. Is it the same)/;
export const body = (words) => words.replace(DAY, '');
/** Stands behind the old day while the new rules go in, one by one. Did it stop in the middle? Then it's still there, your AIs see that something is going on, and Soba offers to finish it. */
const HALF = ' (new rules are going in, not finished yet)', isHalf = (words) => (words.match(DAY)?.[0] ?? '').endsWith(HALF);
export const half = (words) => (isHalf(words) ? words : words.replace(DAY, (day) => day + HALF));
/** Did it stop in the middle last time? */
export const stopped = (list) => list.some((r) => isHalf(r.old));
/** Which rule in the list says the day? It gets its new words last, when all the others are in. Did somebody write that line in their own way? Then there's none, and nobody could see when all rules are in. So Soba changes nothing. */
export const dayLine = (list) => list.find((r) => DAY.test(r.old) && DAY.test(r.words));
/** One name for each rule. “In” stands there twice: once for people, and once for the AIs. */
export const keys = (house) => { const agents = house.findIndex(([kind]) => kind === 'agents'); return house.map(([, label], i) => `${i < agents ? 'people' : 'agents'} ${label}`); };
/** A short mark for today's rules. So “Later” knows when there are newer ones. */
export const mark = (house = HOUSE) => number(house.map((rule) => rule[2]).join('\n'));

/**
 * What can change in a sheet? Each one says its row, its label, the old words and the new ones. `grid` is the whole tab, and `time` is now.
 * A rule counts only when its label is ours, and its words are exactly an older wording of this very rule. One word is different? Then somebody wrote it, and it stays.
 */
export async function oldRules(grid, time) {
  const lines = grid.map((row, y) => ({ row: y + 1, label: String(row[1] ?? ''), old: String(row[2] ?? '') })), names = keys(HOUSE);
  const rules = (line) => HOUSE.map((rule, i) => ({ words: rule[2], key: names[i], label: rule[1] })).filter((r) => r.label === line.label);
  const today = (line) => rules(line).some((r) => body(r.words) === body(line.old));
  const first = lines.find((l) => l.label === HOUSE.find(([kind]) => kind === 'agents')[1] && DAY.test(l.old)), open = first && isHalf(first.old);
  if (!open && !lines.some((l) => rules(l).length && !today(l))) return []; // All of them are today's, like in most sheets.
  const { OLD } = await import('./old-rules.js'), list = [];
  for (const line of lines) {
    const rule = !today(line) && rules(line).find((r) => OLD[r.key]?.some((w) => body(w) === body(line.old)));
    if (rule) list.push({ ...line, words: rule.words });
  }
  // New rules also get a new day, or your AIs think that nothing has changed. The other words on that line stay, if they're yours.
  if (first && (open || list.length)) {
    const same = list.find((l) => l.row === first.row), words = (same?.words ?? first.old).replace(DAY, () => `Last changed: ${time}`);
    if (same) same.words = words; else list.push({ ...first, words });
  }
  return list.sort((a, b) => a.row - b.row);
}

/** The sentences that are new in a rule, and the ones that go away. So you see what changes, without reading all of it two times. */
export function difference({ old, words }) {
  const parts = (text) => text.split(/(?<=[.!?…][”")]?(?:\s*\p{Extended_Pictographic}\uFE0F?)?)\s+|\n+/u).filter((s) => s.trim()), a = parts(old), b = parts(words);
  const only = (list, other) => list.filter((s) => !other.includes(s)).join(' '), news = only(b, a), gone = only(a, b);
  return news || gone ? { news, gone } : { news: words, gone: old };
}
