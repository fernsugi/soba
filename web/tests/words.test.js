// Soba speaks English today, and is ready for more. These checks make sure that every sentence can be translated, that nothing breaks without a translation, and that long or unusual words fit.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { madeUp } from '../dev/pretend-words.js';
import { collect, written } from '../dev/words.mjs';
import { DemoSheet } from '../js/demo.js';
import { invite } from '../js/invite.js';
import { language, LANGUAGES, pick, say, speak } from '../js/words.js';
import { address, browser, sheet, skip, tell } from './kitchen.mjs';

const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
const LISTS = readdirSync(new URL('../lang', import.meta.url)).filter((f) => f.endsWith('.json') && f !== 'en.json').map((f) => f.slice(0, -5));

test('lang/en.json has every sentence of Soba', () => {
  const { sentences, odd } = collect(), list = written();
  assert.deepEqual(odd, [], 'put plain words in say(…), without pieces');
  assert.deepEqual(Object.keys(list), sentences, 'run “node dev/words.mjs” after you change a sentence');
  assert.ok(Object.entries(list).every(([a, b]) => a === b));
});
test('every language: known sentences only, and the same things in curly brackets', () => {
  assert.deepEqual([...LANGUAGES].sort(), LISTS.sort(), 'LANGUAGES in js/words.js and the files in lang/ belong together');
  for (const code of LISTS) {
    const list = JSON.parse(readFileSync(new URL(`../lang/${code}.json`, import.meta.url), 'utf8'));
    for (const [english, mine] of Object.entries(list)) {
      assert.ok(Object.hasOwn(written(), english), `${code}: Soba doesn’t say “${english}” any more`);
      if (mine.trim()) assert.equal(holes(mine), holes(english), `${code}: the curly brackets in “${mine}”`);
    }
  }
});
test('a missing or empty translation shows in English, and your own words are never changed', async () => {
  assert.equal(say('Hello'), 'Hello');
  await speak(['ko-KR'], ['ko'], async () => ({ Home: '홈', Hall: '  ', '{n} things for you': '할 일 {n}개', 'You said “{words}”': '“{words}”라고 했어요', Bad: 7 }));
  assert.deepEqual([language, say('Home'), say('Hall'), say('Tasks'), say('Bad'), say('constructor'), say('{n} things for you', { n: 3 })], ['ko', '홈', 'Hall', 'Tasks', 'Bad', 'constructor', '할 일 3개']);
  assert.equal(say('You said “{words}”', { words: 'put {n} or {words} there, $& too' }), '“put {n} or {words} there, $& too”라고 했어요');
  assert.equal(say('to {name}', {}), 'to {name}');
  // No connection, an empty file or something odd: then all of it is in English.
  for (const get of [async () => { throw new Error('no net'); }, async () => ({}), async () => null, async () => 'words']) { await speak(['ko'], ['ko'], get); assert.deepEqual([language, say('Home')], ['en', 'Home']); }
});
test('your browser’s first language that Soba speaks wins', () => {
  const ready = ['ko', 'pt-BR', 'zh-Hans', 'zh-Hant'];
  for (const [wanted, found] of [[['ko-KR'], 'ko'], [['KO'], 'ko'], [['fr', 'ko'], 'ko'], [['en-GB', 'ko'], 'en'], [['fr'], 'en'], [[], 'en'], [['pt-BR'], 'pt-BR'], [['pt'], 'en'], [['zh-TW'], 'zh-Hant'], [['zh-Hant-HK'], 'zh-Hant'], [['zh-HK'], 'zh-Hant'], [['zh-CN'], 'zh-Hans'], [['zh'], 'zh-Hans'], [['zh-Hans-SG'], 'zh-Hans']]) assert.equal(pick(wanted, ready), found, wanted.join());
  assert.equal(pick(['zh-TW'], ['zh-Hans']), 'en'); // Not the same letters, so English is kinder.
});

/** What sticks out of its box, what is cut off, and what makes the page scroll sideways. One line may end with “…”, but only where it's meant to. */
const wrong = () => {
  const out = [], shown = (e) => e.innerText.replace(/\s+/g, ' ').slice(0, 45), walk = document.createTreeWalker(document.querySelector('#soba'), NodeFilter.SHOW_TEXT), words = document.createRange();
  while (walk.nextNode()) {
    const e = walk.currentNode.parentElement, box = (e.closest('button, .button, .tag, .card, .toast, .door, dialog, .page, .side') ?? document.querySelector('#soba')).getBoundingClientRect();
    if (e.closest('.ghost, .badge, select, .chips, .line') || getComputedStyle(e).textOverflow === 'ellipsis') continue;
    for (const m of walk.currentNode.data.matchAll(/\S+/g)) { // Word by word: a space at the end of a line may stick out, nobody sees it.
      words.setStart(walk.currentNode, m.index); words.setEnd(walk.currentNode, m.index + m[0].length);
      if ([...words.getClientRects()].some((r) => r.width && (r.left < box.left - 1 || r.right > box.right + 1))) { out.push(`sticks out: ${shown(e)}`); break; }
    }
  }
  // The little arrow at the end of a card stands 5 points further right, on purpose.
  for (const b of document.querySelectorAll('#soba button, #soba .button')) if (b.clientWidth && !b.closest('.tabs') && (b.scrollWidth > b.clientWidth + 5 || b.scrollHeight > b.clientHeight + 2)) out.push(`cut off: ${shown(b)}`);
  for (const b of document.querySelectorAll('.button, .plain, .choices button, .tabs button, .side > button, .chips button, .row')) if (b.clientHeight && b.clientHeight < 40) out.push(`too small to tap: ${shown(b)}`);
  for (const part of [document.scrollingElement, ...document.querySelectorAll('.scroll, .side, .start-page, dialog')]) if (part.scrollWidth > part.clientWidth + 1) out.push(`scrolls sideways: ${part.className || part.localName}`);
  if (innerWidth !== screen.width && screen.width < 700) out.push(`the page is ${innerWidth} wide on a phone of ${screen.width}`);
  return [...new Set(out)];
};
// The biggest letters of an iPhone make Soba's words 53 points tall. 720 × 450 is a computer window at 200%.
const SIZES = [[320, 568, 17, true], [375, 812, 17, true], [375, 812, 34, true], [390, 844, 53, true], [844, 390, 17, true], [720, 450, 16, false], [860, 760, 16, false], [1440, 900, 16, false]];
const NOTE = 'A long note from Google. '.repeat(6).trim();
/** Everything in the made-up sheet as one long line, and the words you give a new AI: those stay in English. */
const SHEET = [...Object.values(new DemoSheet().tabs).flat(2), invite('x'), NOTE].join(' ').replace(/\s+/g, ' ');
const MOMENT = 60, SCHIFF = 'Donaudampfschifffahrtsgesellschaft', NOTICE = 'Benachrichtigungseinstellungen';
/** Opens Soba in a made-up language and goes from page to page. Everything that looks wrong comes back in one list. */
async function walk([width, height, size, phone], kind, steps, look = wrong) {
  const p = await browser.page({ width, height, scale: 1, phone }), w = madeUp[kind], found = [];
  await p.go(`${address}/dev/pretend.html?test&words=${kind}`);
  await p.run((s) => { document.documentElement.style.fontSize = `${s}px`; document.querySelector('#pretend').remove(); }, size);
  const back = async () => { if (await p.run((t) => !!document.querySelector(`.page [aria-label="${CSS.escape(t)}"]`), w('Back'))) { await p.tap(w('Back')); await p.wait(MOMENT); } };
  const menu = async (name) => {
    if (!(await p.run(() => !!document.querySelector('.tabs')))) return p.tap(w(name), '.side');
    if (['Home', 'Hall', 'Tasks', 'More'].includes(name)) return p.tap(w(name), '.tabs');
    await p.tap(w('More'), '.tabs'); await p.until(() => document.querySelector('.tabs button:last-child[aria-current]')); await p.wait(MOMENT); await back(); // It may still show the last room.
    return p.tap(w(name), '.page');
  };
  for (const [name, step] of steps) {
    await step(p, w, menu); await p.wait(MOMENT);
    found.push(...(await p.run(look, SHEET)).map((x) => `${name}: ${x}`));
  }
  found.push(...p.errors); await p.close();
  return found;
}
const PAGES = [['start', () => {}], ['Home', async (p, w) => { await p.tap(w('Just look around')); await p.wait(700); }], ...['Hall', 'Tasks', 'The bros', 'Book', 'Bin', 'Custom', 'How Soba works'].map((name) => [name, (p, w, menu) => menu(name)]),
  ['a task', async (p, w, menu) => { await menu('Tasks'); await p.tap('Build the demo app', '.page'); }],
  ['the Book window', async (p, w, menu) => { await menu('Bin'); await p.tap(w('Make my Book')); }], ['the Book window, away', (p, w) => p.tap(w('Not now'))],
  ['days without the team', async (p, w, menu) => { await menu('Home'); await p.run(() => { const now = Date.now.bind(Date); Date.now = () => now() + 12.5 * 864e5; return store.refresh(); }); }], ['a card without the team', (p) => p.tap('quiet café')],
  ['invite', async (p, w, menu) => { await menu('The bros'); await p.tap(w('Invite an AI')); }],
  ['closing the made-up data', async (p, w, menu) => { await menu('Custom'); await p.wait(MOMENT); if (await p.run(() => !!document.querySelector('.tabs'))) { await p.tap(w('Back')); await p.wait(MOMENT); } await p.tap(w('Close made-up data')); }],
  ['a long note', async (p, w) => { await p.tap(w('Cancel')); await p.run(() => store.say('A long note from Google. '.repeat(6).trim(), 30)); }]];
for (const kind of ['long', 'signs']) {
  test(`every page with ${kind === 'long' ? 'long words' : 'signs and no spaces'}`, { skip, concurrency: 4 }, async (all) => {
    await Promise.all(SIZES.filter((s, i) => kind === 'long' || i % 2 === 1).map((s) => all.test(`${s[0]} × ${s[1]}, letters ${s[2]}`, async () => assert.deepEqual(await walk(s, kind, PAGES), []))));
  });
}

/** In this made-up language every sentence of Soba stands between ⟦ and ⟧. Words without them have to come from the sheet, or somebody forgot say('…'). */
const forgotten = (sheet) => {
  const out = [];
  const check = (text) => { for (const part of text.replace(/⟦[^⟦⟧]*(?:⟦[^⟦⟧]*⟧[^⟦⟧]*)*⟧/g, '\n').split('\n')) { const s = part.replace(/\s+/g, ' ').replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''); if (/\p{L}{2}/u.test(s) && !sheet.includes(s) && !/^(Soba|Dez|Tage|(Chat|Wish) \d+.*)$/.test(s)) out.push(s.slice(0, 80)); } };
  for (const e of document.querySelectorAll('#soba *')) {
    if ([...e.childNodes].some((n) => n.nodeType === 3) && !e.closest('.line')) check([...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(''));
    for (const a of ['aria-label', 'placeholder', 'title', 'alt']) if (e.hasAttribute(a)) check(e.getAttribute(a));
  }
  return [...new Set(out)];
};
test('no sentence was forgotten', { skip }, async (all) => {
  const SIGNED = [['Home', async (p, w) => { await p.tap(w('Open my Soba')); await p.tap('Miso'); await p.tap('My Soba'); await p.until(() => store.data?.needs > 0); await p.wait(700); }],
    ['a long Hall', async (p, w, menu) => { await tell('long', { Hall: 1740, Bin: 1240 }); await p.run(() => store.refresh()); await menu('Hall'); await p.tap(w('Hall is getting long')); }], ['away', async (p, w, menu) => { await p.tap(w('Not now')); await menu('Home'); }],
    ['a reply', async (p) => { await p.wait(700); await p.tap('Blue bowl'); await p.until(() => document.querySelector('.toast')); }],
    ['a reply that may be lost', async (p) => { await tell('trouble', { kind: 'lost' }); await p.sees('The connection dropped'); }],
    ['all fine again', async (p) => { await tell('trouble', null); await p.run(() => store.refresh()); }],
    ...['unclear', 'slowDown', 'sick', 'noNet', 'notShared'].map((kind) => [kind, async (p) => { await tell('trouble', { kind }); await p.run(() => store.refresh()); }])]; // The last one leads back to the first page.
  for (const size of [SIZES[1], SIZES[7]]) await all.test(`${size[0]} × ${size[1]}`, async () => {
    assert.deepEqual(await walk(size, 'marked', PAGES, forgotten), []);
    await tell('again', {}); assert.deepEqual((await walk(size, 'marked', SIGNED, forgotten)).filter((x) => !/Failed to load resource/.test(x)), []); await tell('again', {});
  });
});

/** Words that other people write in the sheet: long German ones, Japanese, Chinese, Korean and Arabic. */
const FRIENDS = [
  ['In', '新しい表紙はどちらがいいですか明日の朝までに決めて印刷所に送りたいのですぐに返事をもらえるととても助かります', `${NOTICE} ${SCHIFF}`, `Pick one: ${NOTICE} / ${SCHIFF}`],
  ['In', 'أي غلاف نستخدم للعرض؟', 'نحتاج إلى صورة واحدة، من فضلك.', 'Pick one: الأول / الثاني'],
  ['Out', '请把所有的会议记录整理成一页简短的总结并且翻译成日文和韩文然后放到书里让大家都可以看到', '모든회의록을한페이지로정리해서일본어와한국어로번역했습니다책에서확인해주세요정말감사합니다', ''],
  ['Draft', NOTICE.repeat(3), 'אלחנדרה', 'שלום! האם יום שלישי מתאים לך? אני מכיר מקום קטן ונחמד.', 'なるべく早く返事が必要なのでこの下書きを確認してください'],
];
/** Only this one thing waits for you, so it's the big card on Home. */
async function only(p, [tab, ...words]) {
  const tabs = await sheet(), set = (t, row, col, value) => tell('friend', { tab: t, row, col, value }), old = [];
  for (const t of ['In', 'Out', 'Draft']) for (const row of [3, 4, 5, 6, 7]) for (let col = 3; col <= (tabs[t][row - 1]?.length ?? 0); col += 1) if (tabs[t][row - 1][col - 1] !== '') old.push(set(t, row, col, ''));
  await Promise.all(old); await Promise.all(words.map((value, n) => set(tab, 3 + n, 3, value)));
  await p.run(() => store.refresh()); await p.until((n) => store.data?.needs === n, 1); await p.wait(MOMENT);
}
test('Arabic and Hebrew start on the right, everything else on the left', { skip }, async () => {
  await tell('again', {});
  const p = await browser.page();
  await p.go(`${address}/dev/pretend.html?test`); await p.tap('Open my Soba'); await p.tap('Miso'); await p.tap('My Soba'); await p.until(() => store.data?.needs > 0);
  /** How far the first line of the title is from the left and from the right edge. */
  const edges = () => p.run(() => { const e = document.querySelector('.focus .big'), r = document.createRange(); r.selectNodeContents(e); const line = r.getClientRects()[0], box = e.getBoundingClientRect(); return [line.left - box.left, box.right - line.right].map(Math.round); });
  await only(p, FRIENDS[1]); const [left, right] = await edges(); assert.ok(right < 2 && left > 20, `Arabic: ${left}, ${right}`);
  await only(p, ['In', 'Soup or salad?', 'A friend asks.', 'Pick one: Soup / Salad']); const [l, r] = await edges(); assert.ok(l < 2 && r > 20, `English: ${l}, ${r}`);
  await p.close();
});
test('words in many languages inside the cards', { skip }, async () => {
  const STEPS = [['Home', async (p, w) => { await p.tap(w('Open my Soba')); await p.tap('Miso'); await p.tap('My Soba'); await p.until(() => store.data?.needs > 0); }],
    ...FRIENDS.flatMap((f) => [[`the card ${f[2].slice(0, 9)}`, async (p, w, menu) => { await menu('Home'); await only(p, f); }], [`the page ${f[2].slice(0, 9)}`, (p) => p.run(() => document.querySelector('.focus .open')?.click())]]),
    ['a long Hall', async (p, w, menu) => { await tell('long', { Hall: 1740, Bin: 1240 }); await p.run(() => store.refresh()); await menu('Hall'); await p.tap(w('Hall is getting long')); }], ['the Freezer window, away', (p, w) => p.tap(w('Not now'))],
    ['no connection', async (p, w, menu) => { await menu('Home'); await tell('trouble', { kind: 'noNet' }); await p.run(() => store.refresh()); }]];
  const found = [];
  for (const size of [SIZES[0], SIZES[3], SIZES[7]]) for (const kind of ['plain', 'long']) { await tell('trouble', null); await tell('again', {}); found.push(...(await walk(size, kind, STEPS)).filter((x) => !x.includes('ERR_EMPTY_RESPONSE')).map((x) => `${size[0]}, letters ${size[2]}, ${kind}: ${x}`)); }
  assert.deepEqual(found, []);
});
