// Markdown: what the signs of **bold**, lists and links become. The first tests need no page. The others look with a real Chrome.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { sample } from '../js/demo.js';
import { bare, marks } from '../js/marks.js';
import { has, Item, voices } from '../js/sheet.js';
import { address, signedIn, skip, tell, texts } from './kitchen.mjs';

/** The iPhone app follows these, too. In “shows” each piece is its words, how they look, and the address of a link. */
const EXAMPLES = JSON.parse(readFileSync(new URL('markdown.json', import.meta.url), 'utf8'));
const LOOKS = ['big', 'bold', 'slanted', 'gone', 'code', 'soft', 'site'];
const pieces = (text, how) => marks(text, how).map(({ words, url, ...look }) => {
  assert.deepEqual(Object.keys(look).filter((k) => !LOOKS.includes(k)), []);
  const looks = LOOKS.filter((k) => look[k]).join(' ');
  return url ? [words, looks, url] : looks ? [words, looks] : [words];
});
for (const { what, text, shows, ...how } of EXAMPLES) test(`Markdown: ${what}`, () => assert.deepEqual(pieces(text, how), shows));

test('words without signs come out just as they are', () => {
  for (const words of Object.values(sample()).flat(2)) { assert.equal(bare(words), words); assert.deepEqual(marks(words, { cut: true }).length, words ? 1 : 0); }
});
test('a link always leads to the web, never into the page', () => {
  for (const to of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'file:///x', 'vbscript:x', '//x.example', '/x', '#x', 'https://', 'https:///x y', 'blob:https://x.example/1', ' javascript:alert(1)', 'java\tscript:alert(1)']) {
    for (const text of [`[a](${to})`, `[a](<${to}>)`, `![a](${to})`, `<${to}>`, `**[a](${to})**`, `[https://ok.example](${to})`]) {
      for (const how of [{}, { exact: true }, { cut: true }]) for (const { url } of marks(text, how)) if (url) assert.match(new URL(url).protocol, /^https?:$/, text);
    }
  }
});
test('a very long text is quick, also when somebody makes it hard on purpose', () => {
  const N = 50000, sp = ' '.repeat(N), hard = ['[', '[a](', '![a](b "', '**a ', '*a **b _c ~~d ', '`a ``', '(´', '> ', '- ', '#', '# ', '\\', '|', '***a*b**', '[a](https://a.b) ', '**a\n', '```\na\n', '- a\n  ', '|a|b|\n|-|-|\n'].map((x) => x.repeat(N / x.length));
  hard.push(`https://a${'.'.repeat(N)}b`, `-${sp}`, `- [ ]${sp}`, `# a${sp}b`, `>${sp}>x`, `|${sp}a${sp}|b|\n|-|-|`, `1.${sp}`, `**https://a${'*.'.repeat(N / 2)}b`, `[a](${'b'.repeat(N)}…`, Array.from({ length: 300 }, (_, i) => '`'.repeat(i + 1)).join(' '));
  for (const text of hard) for (const how of [{}, { cut: true }, { exact: true }]) { const from = performance.now(); marks(text, how); assert.ok(performance.now() - from < 1500, JSON.stringify(text.slice(0, 20))); }
});
test('stars never hide a name, a ⏳ or an app to open', () => {
  for (const sign of ['— Mochi', '— **Mochi**', '**— Mochi**', '*— Mochi*', '_— Mochi 🍜_']) assert.deepEqual(voices(`Hi!\n${sign}`, ['Mochi']), [{ name: 'Mochi', text: 'Hi!' }], sign);
  const out = (words) => new Item('Out', 3, ['Lunch?', words, '']);
  for (const words of ['⏳ Still on it', '**⏳ Still on it**', '## ⏳ Still on it', 'Done: one\n**— Mochi**\n*⏳ Now two*']) assert.equal(out(words).stillGoing, true, words);
  for (const words of ['Done', '**Done** ⏳ no more', '⏳ One\n**— Mochi**\nAll done']) assert.equal(out(words).stillGoing, false, words);
  assert.equal(new Item('In', 3, ['Ready?', '', 'Open **ChatGPT**, then type: yes', '']).app?.name, 'ChatGPT');
  assert.equal(new Item('In', 3, ['Ready?', '', 'Don’t open **ChatGPT** yet', '']).app, null);
});
test('the search finds the words you see, and the signs in the sheet', () => {
  const words = 'A **very** good [little place](https://soba.example/x) near my_house';
  for (const find of ['very good', 'VERY', '**very**', 'little place near', 'soba.example', 'my_house', 'myhouse']) assert.equal(has(words, find), true, find);
  for (const find of ['bad', 'very bad', '~~', '**good**x']) assert.equal(has(words, find), false, find);
});

const SIGNS = /\*\*|~~|`|\]\(|^#|\n[#>-] /;
/** Signed in to the pretend Google, with these boxes in the sheet: [tab, row, column, words]. */
async function withWords(boxes, options) {
  const p = await signedIn(options);
  for (const [tab, row, col, value] of boxes) await tell('friend', { tab, row, col, value });
  await p.run(() => store.refresh());
  await p.wait(650); // The card waits a moment before you can tap.
  return p;
}
const made = (p, where) => p.run((q) => Object.fromEntries(['strong', 'em', 's', 'code', '.head', 'a'].map((tag) => [tag, [...document.querySelectorAll(`${q} :is(${tag})`)].map((e) => e.innerText)]).filter(([, all]) => all.length)), where);
const NOTE = '# The plan\nWe need **two** *big* ~~small~~ bowls.\n- Look at [our list](https://list.example/a_b)\n- or https://soba.example/c_d.\n1. Type `npm i`\n   - [x] **Done**\n<b>x</b><img src=x onerror=alert(1)>';

test('Markdown on Home and on its page: bold, lists and links, and no signs', { skip }, async () => {
  const p = await withWords([['In', 3, 3, 'Which **bowl**?'], ['In', 4, 3, NOTE]]);
  await p.sees('Which bowl?');
  assert.deepEqual(await made(p, '.focus .open'), { strong: ['bowl', 'The plan', 'two', 'Done'], em: ['big'], s: ['small'], code: ['npm i'], '.head': ['The plan'] }, 'the card is one button, so a link in it is only words');
  assert.match(await p.words(), /our list \(list\.example\)/);
  await p.tap('Which bowl?'); await p.sees('Blue bowl');
  assert.deepEqual(await made(p, '.read :is(h1, .words)'), { strong: ['bowl', 'The plan', 'two', 'Done'], em: ['big'], s: ['small'], code: ['npm i'], '.head': ['The plan'], a: ['our list', 'https://soba.example/c_d'] });
  assert.deepEqual(await p.run(() => [...document.querySelectorAll('.read .words a')].map((a) => [a.href, a.target, a.rel])), [['https://list.example/a_b', '_blank', 'noopener noreferrer'], ['https://soba.example/c_d', '_blank', 'noopener noreferrer']]);
  const seen = await p.words();
  assert.ok(seen.includes('• Look at our list (list.example)\n• or https://soba.example/c_d.\n1. Type npm i\n\u2003✅ Done\n<b>x</b><img src=x onerror=alert(1)>'), seen);
  assert.equal(await p.run(() => document.querySelectorAll('.app :is(b, img, iframe, script)').length), 0, 'words never become a part of the page');
  assert.deepEqual([p.errors, p.asked.filter((u) => !u.startsWith(address))], [[], []], 'nothing comes from other places');
  await p.close();
});
test('a message you send keeps every sign: you see what the other person gets', { skip }, async () => {
  const letter = 'Hi **you**, look: [here](https://bad.example/x)\n- one', p = await withWords([['Draft', 5, 3, letter], ['Draft', 4, 3, 'Ann *B*'], ['Draft', 6, 3, 'You **asked** for it.']]);
  assert.deepEqual((await texts(p, '.row .title')).filter((t) => t.startsWith('To ')), ['To Ann *B*']);
  await p.tap('To Ann'); await p.sees('Send it');
  assert.equal(await p.run(() => document.querySelector('.letter').innerText), letter);
  assert.deepEqual([await made(p, '.read :is(h1, .words)'), await texts(p, '.read h1')], [{ strong: ['asked'], a: ['https://bad.example/x'] }, ['To Ann *B*']]);
  await p.tap('Back'); await p.wait(650);
  await p.tap('Red bowl'); await p.sees('2 things for you'); await p.sees('To Ann *B*'); // Now it's the card on Home.
  assert.ok((await texts(p, '.focus .words'))[0].startsWith('Hi **you**, look: [here](https://bad.example/x) - one'));
  await p.close();
});
test('Markdown in Hall, Tasks, Book, Custom and Bin', { skip }, async () => {
  const long = `${'One line of news.\n'.repeat(4)}Here is **the best part of it all, and it goes on ${'and on '.repeat(40)}until here**.`;
  const p = await withWords([['Task', 3, 3, 'Build the **demo** app'], ['Task', 7, 3, NOTE], ['Hall', 66, 5, `**News!** ${NOTE.slice(11)}`], ['Hall', 65, 5, long], ['Custom', 3, 2, 'Rules:\n- **Short** answers'],
    ['Book', 2, 2, 'The **noodle** party'], ['Book', 2, 3, '## Decided\n- You picked **Jan 9**.'], ['Role', 4, 4, 'Reading `list.txt`'], ['Bin', 24, 2, 'Out | Your request: Find the **big** bowl | Agent’s answer: It’s in the **old** box. | Your reply: ok']]);
  await p.tap('Hall', '.tabs'); await p.sees('News!');
  assert.doesNotMatch(await p.run(() => document.querySelector('.hall article').innerText), SIGNS);
  assert.match((await made(p, '.hall article:nth-of-type(2)')).strong[0], /^the best part of it all.*…$/, 'the short start ends the bold words, too');
  await p.tap('Tasks', '.tabs'); assert.deepEqual(await texts(p, '.row .title'), ['Build the demo app']);
  await p.tap('Build the demo app'); await p.sees('The plan'); assert.doesNotMatch(await p.run(() => document.querySelector('.read').innerText), SIGNS);
  await p.tap('More', '.tabs'); await p.tap('Custom'); await p.sees('Rules:'); assert.equal(await p.run(() => [...document.querySelectorAll('.wish h2')].at(-1).innerText), 'Rules:\n• Short answers');
  await p.tap('Back'); await p.tap('The bros'); await p.sees('Reading list.txt'); await p.tap('Back');
  await p.tap('Book'); await p.sees('The noodle party'); assert.deepEqual((await texts(p, '.lines'))[0], 'The noodle party Decided');
  await p.tap('The noodle party'); await p.sees('You picked Jan 9.'); await p.tap('Back'); await p.tap('Back');
  await p.tap('Bin'); await p.tap('Search'); await p.type('the old box'); await p.sees('Find the big bowl'); assert.match((await texts(p, '.row .more')).join(), /in the old box/);
  await p.tap('Find the big bowl'); await p.sees('It’s in the old box.');
  assert.deepEqual(p.errors, []);
  await p.close();
});
test('Markdown on a small phone with big letters: nothing sticks out', { skip }, async () => {
  const wide = `# ${'Verylongword'.repeat(6)}\n\`${'code'.repeat(30)}\`\n**${'bold'.repeat(30)}**\n[${'name'.repeat(20)}](https://${'long.'.repeat(12)}example/x)\n| ${'a'.repeat(40)} | ${'b'.repeat(40)} |\n|---|---|\n| 1 | 2 |`;
  const p = await withWords([['In', 4, 3, wide]], { width: 320, height: 568 });
  await p.run(() => { document.documentElement.style.fontSize = '30px'; });
  for (const step of [null, 'Which bowls']) {
    if (step) { await p.tap(step); await p.sees('Verylongword'); }
    assert.deepEqual(await p.run(() => [...document.querySelectorAll('.words *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > innerWidth); }).map((e) => e.innerText.slice(0, 20))), []);
    assert.ok(await p.run(() => { const s = document.querySelector('.scroll'); return s.scrollWidth <= s.clientWidth; }));
  }
  await p.close();
});
