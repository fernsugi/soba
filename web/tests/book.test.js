// Every page that Soba brings along for your Book is easy to read: one bold line first, then small headlines with short lists. And your AIs find the same rules in a new sheet and on GitHub.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { blank } from '../js/blank.js';
import { HOUSE } from '../js/house.js';
import { marks } from '../js/marks.js';
import { story } from '../js/story.js';
import { LANGUAGES } from '../js/words.js';

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
/** The rules for your AIs. The last one is “Make my Book”, with a little page to copy from at its end. */
const rules = HOUSE.slice(HOUSE.findIndex(([look]) => look === 'agents') + 1).map(([, , words]) => words), [book, example] = rules.pop().split('\n\nA page looks like this:\n');

test('every Book page that Soba brings along is easy to read, in every language', () => {
  const first = blank().sheets.find((s) => s.properties.title === 'Book').data[0].rowData[1].values[2].userEnteredValue.stringValue;
  const made = story().Book.map(([, , words]) => words).filter((words) => words?.includes('\n')), lists = LANGUAGES.map((code) => JSON.parse(read(`../lang/${code}.json`)));
  assert.equal(made.length, 3);
  for (const page of [example, first, ...made, ...lists.flatMap((list) => made.map((words) => list[words]))]) {
    const [top, ...parts] = page.split(/\n\n(?=## )/);
    assert.match(top, /^\*\*[^*\n]+\*\*[^*\n]*$/); assert.ok(parts.length, page);
    for (const part of parts) assert.match(part, /^## [^\n]+(?:\n(?:-|\d\.) [^\n]+){1,5}$/);
    assert.doesNotMatch(marks(page, { heads: true }).map((bit) => bit.words).join(''), /\*\*|^(?:#|- )/m); // Soba shows the look, not the signs.
  }
});
test('the rules for your AIs are the same in a new sheet and on GitHub', () => {
  const page = read('../../docs/house-rules.md');
  for (const words of [...rules, book]) assert.ok(page.includes(words), words);
  assert.ok(page.includes(`A page looks like this:\n\n\`\`\`markdown\n${example}\n\`\`\``), 'there the little page stands in a box');
});
