// Soba speaks English, Korean and Japanese, and is ready for more. These checks make sure that every sentence can be translated, that nothing breaks without a translation, and that long or unusual words fit.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { madeUp } from '../dev/pretend-words.js';
import { collect, written } from '../dev/words.mjs';
import { DemoSheet } from '../js/demo.js';
import { invite } from '../js/invite.js';
import { KINDS, when } from '../js/sheet.js';
import { days, language, LANGUAGES, pick, say, speak } from '../js/words.js';
import { address, browser, sheet, skip, tell } from './kitchen.mjs';

const holes = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
/** Emojis and line breaks. */
const signs = (s) => (s.match(/\p{Extended_Pictographic}\uFE0F?|\n/gu) ?? []).join('');
/** The spaces that keep two words together. A language may need more of them. */
const ties = (s) => s.split('\u00A0').length - 1;
/** Every list we have, by its code. */
const LISTS = Object.fromEntries(readdirSync(new URL('../lang', import.meta.url)).filter((f) => f.endsWith('.json') && f !== 'en.json').map((f) => [f.slice(0, -5), JSON.parse(readFileSync(new URL(`../lang/${f}`, import.meta.url), 'utf8'))]));

test('lang/en.json has every sentence of Soba', () => {
  const { sentences, odd } = collect(), list = written();
  assert.deepEqual(odd, [], 'put plain words in say(…), without pieces');
  assert.deepEqual(Object.keys(list), sentences, 'run “node dev/words.mjs” after you change a sentence');
  assert.ok(Object.entries(list).every(([a, b]) => a === b));
});
test('every language: known sentences only, and the same things in curly brackets', () => {
  assert.deepEqual([...LANGUAGES].sort(), Object.keys(LISTS).sort(), 'LANGUAGES in js/words.js and the files in lang/ belong together');
  for (const [code, list] of Object.entries(LISTS)) {
    for (const [english, mine] of Object.entries(list)) {
      assert.ok(Object.hasOwn(written(), english), `${code}: Soba doesn’t say “${english}” any more`);
      if (!mine.trim()) continue;
      assert.equal(holes(mine), holes(english), `${code}: the curly brackets in “${mine}”`);
      assert.equal(signs(mine), signs(english), `${code}: the emojis and line breaks in “${mine}”`);
      assert.ok(ties(mine) >= ties(english), `${code}: the space that never breaks in “${mine}”`);
    }
    assert.equal(new Set(KINDS.map((kind) => list[kind] || kind)).size, KINDS.length, `${code}: every button in Bin needs its own name`);
  }
});
test('Korean and Japanese have every sentence, in their own letters', () => {
  const NAMES = /\b(schedule every 30 minutes, check my Soba sheet|My Soba|Soba files|Soba|Google Sheets API|Google Sheets(?=[(（]|만 | 옆의 |だけ|の横)|Google|AI|Claude|ChatGPT|Gemini|OpenAI|Anthropic|Excel|Freezer|OK|Connectors|Settings|Always allow|Auto|Code|Local|loop(?: 30m(?: Mochi)?)?|Turbo|Plugins|Marketplace|Antigravity)(?![a-z])/gi; // The last ones are names of buttons and lines you type, in other apps.
  for (const [code, letter] of [['ko', /\p{Script=Hangul}/u], ['ja', /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u]]) {
    assert.deepEqual(Object.keys(LISTS[code]), Object.keys(written()), code);
    for (const mine of Object.values(LISTS[code])) {
      assert.doesNotMatch(mine.replace(/\{\w+\}/g, '').replace(NAMES, ''), /[a-z]/i, `${code}: English in “${mine}”`);
      assert.ok(letter.test(mine) || mine === 'OK', `${code}: “${mine}”`);
    }
  }
  // Some small Korean words change with the sound before them, and Soba can't hear how a name ends. So they never stand right after one.
  for (const mine of Object.values(LISTS.ko)) assert.doesNotMatch(mine, /\}[”’]?(이|가|은|는|을|를|과|와|로|으로|라고|이라고)(?!\p{L})/u);
});
test('days and dates in Korean and Japanese', async () => {
  for (const [code, ...right] of [['ko', '3일', '21:10', '12월 6일 21:10', '2025년 12월 26일'], ['ja', '3日', '21:10', '12月6日 21:10', '2025年12月26日']]) {
    await speak([code], [code], async () => LISTS[code]);
    assert.deepEqual([days(3), ...['2026-12-27 21:10 JST', '2026-12-06 21:10 JST', '2025-12-26'].map((t) => when(t, '2026-12-27'))], right);
    const zone = process.env.TZ;
    try { for (const tz of ['America/Los_Angeles', 'Asia/Tokyo', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) { process.env.TZ = tz; assert.deepEqual([when('2026-12-06 21:10 JST', '2026-12-27'), when('2025-12-26', '2026-12-27')], right.slice(2), `${code}: you travel to ${tz}, and the page stays open`); } } finally { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
  }
  await speak([], []);
});
test('the invitation is in English, and asks your AI to write in your language', async () => {
  const english = invite('my link');
  assert.doesNotMatch(english, /Write to me in/);
  for (const [code, name] of [['ko', 'Korean'], ['ja', 'Japanese']]) {
    await speak([code], [code], async () => LISTS[code]);
    const lines = invite('my link').split('\n'), more = lines.findIndex((l) => l.startsWith(`- Write to me in ${name}, here and in the sheet. In a draft, use the language of the person who gets it.`));
    assert.ok(more > lines.indexOf('Always:') && more < lines.findIndex((l) => l.startsWith('- If you set a timer')), 'one of the rules that go into a timer, too');
    assert.equal(lines.toSpliced(more, 1).join('\n'), english);
  }
  await speak([], []);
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
const wrong = (sheet, real) => {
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
  // Made-up words may be too long for a title. Real ones have to fit.
  if (real) for (const e of document.querySelectorAll('.header h1, .name, .name-tag, nav.side .title')) if (e.scrollWidth > e.clientWidth) out.push(`the title is too long: ${shown(e)}`);
  if (innerWidth !== screen.width && screen.width < 700) out.push(`the page is ${innerWidth} wide on a phone of ${screen.width}`);
  return [...new Set(out)];
};
// The biggest letters of an iPhone make Soba's words 53 points tall. 720 × 450 is a computer window at 200%.
const SIZES = [[320, 568, 17, true], [375, 812, 17, true], [375, 812, 34, true], [390, 844, 53, true], [844, 390, 17, true], [720, 450, 16, false], [860, 760, 16, false], [1440, 900, 16, false]];
const NOTE = 'A long note from Google. '.repeat(6).trim();
/** Everything in the made-up sheet as one long line, the names of other apps, and the words you give a new AI: those stay in English. The made-up language calls itself German, so the AI is asked to write in German. */
await speak(['de'], ['de'], async () => ({ Home: 'Daheim' }));
const SHEET = [...Object.values(new DemoSheet().tabs).flat(2), invite('x'), NOTE, 'Claude Code ChatGPT Muse Antigravity (Gemini)'].join(' ').replace(/\s+/g, ' ');
await speak([], []);
const MOMENT = 60, SCHIFF = 'Donaudampfschifffahrtsgesellschaft', NOTICE = 'Benachrichtigungseinstellungen';
/** Opens Soba in a real or a made-up language and goes from page to page. Everything that looks wrong comes back in one list. */
async function walk([width, height, size, phone], kind, steps, look = wrong, more = '') {
  const real = LISTS[kind] ?? (kind === 'en' && written()), p = await browser.page({ width, height, scale: 1, phone }), w = real ? (s) => real[s] : madeUp[kind], found = [];
  await p.go(`${address}/dev/pretend.html?test${more}&${real ? 'lang' : 'words'}=${kind}`);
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
    found.push(...(await p.run(look, SHEET, !!LISTS[kind])).map((x) => `${name}: ${x}`));
  }
  found.push(...p.errors); await p.close();
  return found;
}
const PAGES = [['start', () => {}], ['Home', async (p, w) => { await p.tap(w('Just look around')); await p.wait(700); }], ...['Hall', 'Tasks', 'The bros', 'Book', 'Bin', 'Custom', 'How Soba works'].map((name) => [name, (p, w, menu) => menu(name)]),
  ['a task', async (p, w, menu) => { await menu('Tasks'); await p.tap('Build the demo app', '.page'); }],
  ['the Book window', async (p, w, menu) => { await menu('Bin'); await p.tap(w('Make my Book')); }], ['the Book window, away', (p, w) => p.tap(w('Not now'))],
  ['a finished one', (p) => p.run(() => { store.trash = true; document.querySelector('.page .row').click(); })], ['the Delete window', async (p, w) => p.tap(w('Delete'), (await p.run(() => !!document.querySelector('.reading .header'))) ? '.reading .header' : '.header')], ['the Delete window, away', async (p, w) => { await p.tap(w('Keep it')); await p.run(() => history.back()); await p.wait(MOMENT); }],
  ['days without the team', async (p, w, menu) => { await menu('Home'); await p.run(() => { const now = Date.now.bind(Date); Date.now = () => now() + 12.5 * 864e5; return store.refresh(); }); }], ['a card without the team', (p) => p.tap('quiet café')],
  ['invite', async (p, w, menu) => { await menu('The bros'); await p.tap(w('Invite an AI')); }],
  ...[0, 1, 2, 3, 4, 5].map((i) => [`invite, fold ${i + 1}`, (p) => p.run((n) => { document.querySelectorAll('summary')[n].click(); }, i)]),
  ['closing the made-up data', async (p, w, menu) => { await menu('Custom'); await p.wait(MOMENT); if (await p.run(() => !!document.querySelector('.tabs'))) { await p.tap(w('Back')); await p.wait(MOMENT); } await p.tap(w('Close made-up data')); }],
  ['a long note', async (p, w) => { await p.tap(w('Cancel')); await p.run(() => store.say('A long note from Google. '.repeat(6).trim(), 30)); }]];
for (const [kind, name] of [['long', 'with long words'], ['signs', 'with signs and no spaces'], ['ko', 'in Korean'], ['ja', 'in Japanese']]) {
  test(`every page ${name}`, { skip, concurrency: 4 }, async (all) => {
    await Promise.all(SIZES.filter((s, i) => kind === 'long' || (LISTS[kind] ? [0, 1, 3, 7].includes(i) : i % 2 === 1)).map((s) => all.test(`${s[0]} × ${s[1]}, letters ${s[2]}`, async () => assert.deepEqual(await walk(s, kind, PAGES), []))));
  });
}
test('Soba takes the language of your browser, and only its own words end their lines in that way', { skip }, async () => {
  for (const [wanted, code, look, breaks] of [['ko-KR,ko', 'ko', '그냥 둘러보기', 'keep-all'], ['ja-JP,ja', 'ja', 'ちょっと見てみる', 'auto-phrase'], ['fr-FR,fr', 'en', 'Just look around', 'normal']]) {
    const p = await browser.page();
    await p.tell('Emulation.setUserAgentOverride', { userAgent: await p.run(() => navigator.userAgent), acceptLanguage: wanted });
    await p.go(`${address}/`); await p.tap(look); await p.until(() => document.querySelector('.focus .words'));
    const [page, ...found] = await p.run(() => [document.documentElement.lang, ...['.tag', '.lines .state', '.focus .words', '.focus .big', '.lines .title'].map((x) => getComputedStyle(document.querySelector(x)).wordBreak)]);
    assert.deepEqual([page, ...found], [code, breaks, breaks, 'normal', 'normal', 'normal']);
    assert.deepEqual(p.errors, []); await p.close();
  }
});

test('the search in Bin knows the words you see, and the ones in the sheet', { skip }, async () => {
  for (const [code, high, done] of [['ko', '높음', '완료'], ['ja', '高', '完了']]) {
    const w = (s) => LISTS[code][s], p = await browser.page(), titles = () => p.run(() => [...document.querySelectorAll('.page .rows .title')].map((e) => e.innerText.trim()));
    assert.deepEqual([w('High'), w('Done')], [high, done]);
    await p.go(`${address}/dev/pretend.html?test&lang=${code}`); await p.tap(w('Just look around')); await p.wait(700);
    await p.tap(w('More'), '.tabs'); await p.tap(w('Bin')); await p.tap(w('Search'));
    for (const words of [done, 'done', 'Ｄｏｎｅ', 'Buy the big pot']) { // The third one is typed with wide letters, like on a Japanese keyboard.
      await p.type(words); await p.gone('Demo wish 20'); assert.deepEqual(await titles(), ['Buy the big pot'], `${code}: ${words}`);
      await p.tap(w('Clear')); await p.sees('Demo wish 20');
    }
    assert.deepEqual(p.errors, []); await p.close();
  }
});
const STORY = [...PAGES.slice(1, 8), ...['Which bowls for the noodle party?', 'Give me two easy lunch ideas.', 'Emma'].map((title) => [title, async (p, w, menu) => { await menu('Home'); await p.tap(w(title), '.page'); }])];
test('the small story in “Just look around” fits on every page, too', { skip, concurrency: 4 }, async (all) => {
  await Promise.all(['en', 'ko', 'ja'].flatMap((code) => [0, 1, 3, 7].map((i) => all.test(`${code}, ${SIZES[i].slice(0, 3).join(' × ')}`, async () => assert.deepEqual(await walk(SIZES[i], code, STORY, wrong, '&story'), [])))));
});
test('very big letters: the box you type in leaves room for the cards', { skip, concurrency: 3 }, async (all) => {
  await Promise.all(['en', 'ko', 'ja'].map((code) => all.test(code, async () => {
    const w = (s) => LISTS[code]?.[s] ?? s;
    for (const [width, height] of [[320, 568], [390, 844], [568, 320], [667, 375]]) { // Also on its side.
      const p = await browser.page({ width, height, scale: 1 }), part = (what) => p.run((q) => document.querySelector(q).getBoundingClientRect().height / innerHeight, what);
      await p.go(`${address}/dev/pretend.html?test&lang=${code}`);
      await p.run(() => { document.documentElement.style.fontSize = '53px'; document.querySelector('#pretend').remove(); });
      await p.tap(w('Just look around')); await p.wait(700);
      const cards = await part('.page .scroll'); assert.ok(cards > 0.3, `${width} × ${height}: only ${cards.toFixed(2)} of the page is left for the cards`);
      await p.tap(w('What do you need?')); await p.type('Many words. '.repeat(30));
      const box = await part('.talk textarea'); assert.ok(box < 0.35, `${width} × ${height}: a long request takes ${box.toFixed(2)} of the page`);
      assert.ok(await p.run(() => { const r = document.querySelector('.talk .send').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), 'you can still send it');
      assert.deepEqual(await p.run(() => { // A long request that you didn't send yet: you can still read the cards.
        document.activeElement.blur();
        const big = document.querySelector('.focus .big'), area = document.querySelector('.scroll'), all = document.createRange(), title = getComputedStyle(document.querySelector('.header h1'));
        big.scrollIntoView({ block: 'start' }); all.selectNodeContents(big);
        const line = all.getClientRects()[0], room = area.getBoundingClientRect();
        return { whole: line.top >= room.top - 1 && line.bottom <= room.bottom + 1, free: big.contains(document.elementFromPoint(line.left + 20, line.top + line.height / 2)), title: parseFloat(title.fontSize) <= parseFloat(title.lineHeight) };
      }), { whole: true, free: true, title: true }, `${width} × ${height}: a whole line, nothing on top of it, and a title that isn’t cut off`);
      await p.close();
    }
  })));
});

/** In this made-up language every sentence of Soba stands between ⟦ and ⟧. Words without them have to come from the sheet, or somebody forgot say('…'). */
const forgotten = (sheet) => {
  const out = [];
  const check = (text) => { for (const part of text.replace(/⟦[^⟦⟧]*(?:⟦[^⟦⟧]*⟧[^⟦⟧]*)*⟧/g, '\n').split('\n')) { const s = part.replace(/\s+/g, ' ').replace(/^[^\p{L}]+|[^\p{L}]+$/gu, ''); if (/\p{L}{2}/u.test(s) && !sheet.includes(s) && !/^(Soba|Dez|Tage|(Chat|Wish) \d+.*)$/.test(s)) out.push(s.slice(0, 80)); } };
  for (const e of document.querySelectorAll('#soba *')) {
    if (e.matches('.language option[lang]')) continue; // Language names always use their own alphabet.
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
    ['a long Hall', async (p, w, menu) => { await tell('long', { Hall: 1740, Bin: 1240 }); await p.run(() => store.refresh()); await menu('Hall'); await p.tap(w('Hall is getting long')); }], ['the Book window, away', (p, w) => p.tap(w('Not now'))],
    ['no connection', async (p, w, menu) => { await menu('Home'); await tell('trouble', { kind: 'noNet' }); await p.run(() => store.refresh()); }]];
  const found = [];
  for (const size of [SIZES[0], SIZES[3], SIZES[7]]) for (const kind of ['plain', 'long']) { await tell('trouble', null); await tell('again', {}); found.push(...(await walk(size, kind, STEPS)).filter((x) => !x.includes('ERR_EMPTY_RESPONSE')).map((x) => `${size[0]}, letters ${size[2]}, ${kind}: ${x}`)); }
  assert.deepEqual(found, []);
});

test('no sentence is picked only once, at the start: all of them follow the language button', () => {
  for (const file of readdirSync(new URL('../js', import.meta.url))) assert.doesNotMatch(readFileSync(new URL(`../js/${file}`, import.meta.url), 'utf8'), /^(export )?(const|let) \w+ = (\[*|\{[^=]*?)say\(/m, file);
});

test('More switches language in place and remembers it on this browser', { skip }, async () => {
  const p = await browser.page();
  try {
    await p.tell('Emulation.setUserAgentOverride', { userAgent: await p.run(() => navigator.userAgent), acceptLanguage: 'ja-JP,ja' });
    await p.go(address + '/');
    await p.tap('ちょっと見てみる'); await p.wait(700); await p.tap('その他', '.tabs');
    await p.until(() => document.querySelector('.language select'));
    assert.equal(await p.run(() => document.querySelector('.language select').value), 'auto');
    const globe = () => p.run(() => { const [g, out, line, arrow] = ['.language', '.quit', '.lastline', '.row .icon.end'].map((q) => document.querySelector(q).getBoundingClientRect()), pic = document.querySelector('.language .icon').getBoundingClientRect(), x = (r) => r.left + r.width / 2, y = (r) => r.top + r.height / 2; return { at: [x(g), y(g)].map(Math.round), line: Math.abs(y(g) - y(out)) < 1, thumb: g.width >= 44 && g.height >= 44, middle: Math.abs(x(out) - x(line)) < 1, arrows: Math.abs(pic.right - arrow.right) < 1 }; });
    const first = await globe(), { at, ...looks } = first; assert.deepEqual(looks, { line: true, thumb: true, middle: true, arrows: true }, 'a small globe on the last line, right under the arrows. “Sign out” stays in the middle');
    await p.tap('Sobaの使い方'); await p.wait(650); await p.tap('戻る'); await p.wait(650);
    assert.deepEqual(await globe(), first, 'also when you come back from another page');
    for (const [value, lang, label] of [['en', 'en', 'Language'], ['ja', 'ja', '言語'], ['ko', 'ko', '언어'], ['auto', 'ja', '言語']]) {
      await p.run((v) => {
        const el = document.querySelector('.language select');
        el.value = v; el.dispatchEvent(new Event('change', { bubbles: true }));
      }, value);
      await p.until((code) => document.documentElement.lang === code, lang);
      assert.deepEqual(await p.run(() => {
        const el = document.querySelector('.language select');
        return [el.value, el.getAttribute('aria-label'), localStorage.getItem('soba.language')];
      }), [value, label, value === 'auto' ? null : value]);
      if (value === 'ko') {
        await p.go(address + '/'); await p.tap('그냥 둘러보기'); await p.wait(700); await p.tap('더보기', '.tabs');
        await p.until(() => document.querySelector('.language select')?.value === 'ko');
      }
    }
    assert.deepEqual(p.errors, []);
  } finally { await p.close(); }
});

test('on a computer the button sits on the left. A card you read keeps its own words, and the boxes to type in follow', { skip }, async () => {
  const p = await browser.page({ width: 1280, height: 860, scale: 1, phone: false });
  try {
    await p.go(address + '/'); await p.tap('Just look around'); await p.wait(700); await p.tap('Which bowls');
    const boxes = () => p.run(() => [...document.querySelectorAll('textarea, .search input')].map((e) => [e.placeholder, e.ariaLabel]));
    const switchTo = async (code, mine) => {
      await p.run((v) => { const el = document.querySelector('.side .language select'); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }, code);
      await p.until((w) => document.querySelector('.side').innerText.includes(w), mine('Tasks'));
    };
    const cards = () => p.run(() => [...document.querySelectorAll('main .big, main .words')].map((e) => e.innerText).join('\n')), before = await cards();
    assert.match(before, /Some friends come over on Friday/);
    await p.run(() => { const el = document.querySelectorAll('textarea')[1]; el.focus(); }); await p.type('Half a reply');
    for (const code of ['ko', 'ja', 'en']) {
      const mine = (words) => LISTS[code]?.[words] ?? words;
      await switchTo(code, mine);
      assert.equal(await cards(), before, `${code}: the card stays as it is`);
      assert.deepEqual(await boxes(), [mine('What do you need?'), mine('Your reply')].map((w) => [w, w]));
      assert.equal(await p.run(() => document.querySelectorAll('textarea')[1].value), 'Half a reply', 'so do the words you’re typing');
    }
    await p.tap('Bin', '.side'); await p.wait(300);
    for (const code of ['ja', 'en']) { const mine = (words) => LISTS[code]?.[words] ?? words; await switchTo(code, mine); assert.ok((await boxes()).some(([w, name]) => w === mine('Search') && name === w), `${code}: the search box`); }
    assert.deepEqual(p.errors, []);
  } finally { await p.close(); }
});
