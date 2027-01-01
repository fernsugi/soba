// The made-up helpers of “Just look around”: first on their own, then in a real Chrome.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LookAround } from '../js/friends.js';
import { BOOK_WISH, Soba } from '../js/sheet.js';
import { story } from '../js/story.js';
import { speak } from '../js/words.js';
import { address, browser, demo, signedIn, skip, texts } from './kitchen.mjs';

const honest = /only a made-up helper/;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), STEP = 20;
function make() {
  let news = 0;
  const sheet = new LookAround(() => { news += 1; }, STEP), soba = new Soba(sheet), card = async (words, tab = 'Out') => (await soba.load()).items[tab].find((i) => i.cells[0].startsWith(words));
  /** Waits for the next `n` things that the helpers do. */
  const more = async (n) => { const from = news; for (let i = 0; i < 200 && news < from + n; i += 1) await wait(5); assert.equal(news, from + n); };
  return { sheet, soba, card, more, news: () => news, hall: async () => (await soba.load()).hall.slice(story().Hall.length - 3).map((m) => [m.from, m.to, m.text]), bin: async () => (await soba.load()).bin.at(-1) };
}

test('a wish: one takes it, they talk in Hall, the answer comes, and your reply brings the last step', async () => {
  const { soba, card, more, hall } = make();
  await soba.ask('Dinner with eggs?'); assert.equal((await card('Dinner')).state, 'Waiting for the team');
  await more(1); assert.equal((await card('Dinner')).state, 'The team is on it');
  await more(2); let c = await card('Dinner'); assert.deepEqual([c.state, c.quick, c.said], ['Your answer is here', ['Yes, please', 'No, thanks'], '']); assert.match(c.cells[1], /Fry two eggs[^]*\n— ChatGPT$/);
  assert.deepEqual(await hall(), [['ChatGPT', 'Everyone', '“Dinner with eggs?” is mine! 🙋 Does anybody have an idea?'], ['Claude', 'ChatGPT', 'Yes, I have one! I’ll tell you.'], ['ChatGPT', 'Everyone', 'Thank you! The answer is on Home. 🎉']]);
  await soba.reply(c, 'Yes, please'); await more(1); c = await card('Dinner');
  assert.deepEqual([c.state, c.quick, c.said], ['Your answer is here', [], ''], 'no question any more, so Home shows “All done”'); assert.match(c.cells[1], /2 eggs/);
});
test('they can’t understand every wish, and then they say so', async () => {
  const eggs = /Fry two eggs/;
  for (const [words, ...wishes] of [
    [honest, 'Write me a poem', 'Dinner without eggs, please', '卵なしの夕食', 'Breakfast? I’m allergic to eggs', 'Book a table for dinner', 'Cancel my lunch with Ann', 'What time is dinner?', 'アンとの昼食をキャンセルして', '저녁 약속 취소해 줘'],
    [eggs, 'Eggs, please', 'What’s for dinner?', 'An easy lunch idea', '夕食は何がいい？', '今夜、何食べよう？', '저녁 뭐 먹지?', '오늘 저녁 뭐 먹지?'], // The first page asks “What’s for dinner?”, in every language.
    [/Your Book is ready/, BOOK_WISH],
  ]) await Promise.all(wishes.map(async (wish) => { const { soba, card, more } = make(); await soba.ask(wish); await more(3); assert.match((await card(wish)).cells[1], words, wish); }));
});
test('your reply to a card that was there from the start: it goes to Bin, or the shopping list comes', async () => {
  const { soba, card, more, bin, hall, news } = make();
  await soba.reply(await card('Which bowls', 'In'), 'Blue bowl'); await more(1); assert.equal(await card('Which bowls', 'In'), undefined);
  assert.match(JSON.stringify(await bin()), /Which bowls for the noodle party\?[^]*Blue bowl/); assert.deepEqual((await hall()).at(-1), ['Claude', 'Everyone', '“Blue bowl”, got it! This one is done. ✨']);
  const mail = await card('Email', 'Draft'); await soba.reply(mail, 'Shorter, please'); await more(1); const same = await card('Email', 'Draft');
  assert.deepEqual([same.cells.slice(0, 3), same.said, same.needsYou, news()], [mail.cells.slice(0, 3), '', true, 2], 'they can’t write you a new mail, so the same one comes back'); assert.match(same.cells[3], /only a made-up helper[^]*\n— Gemini$/);
  await soba.reply(await card('Email', 'Draft'), 'send'); await more(1); assert.equal(await card('Email', 'Draft'), undefined); assert.match((await hall()).at(-1)[2], /The mail to Emma is out! .*Nobody really gets it/);
  await soba.reply(await card('Give me two'), 'Cold soba'); await more(1); const c = await card('Give me two'); assert.match(c.cells[1], /Soba noodles[^]*\n— Gemini$/); assert.equal(c.said, '');
});
test('your own words: a question never gets a goodbye, and a button also counts when you write it yourself', async () => {
  const list = /Soba noodles/, gone = undefined;
  for (const [tab, start, result, ...replies] of [
    ['Out', 'Give me two', honest, 'Can I do it without soy sauce?', 'Cold soba, but without egg', 'Nice idea, and for five people?', 'Something warm', 'Thanks! How long does it take?', '???'],
    ['Out', 'Give me two', list, 'cold soba, please!', 'Cold', 'I’d love the cold soba 🙏', 'COLD SOBA sounds good', '👍', 'Yes', 'Thank you so much!'], ['Out', 'Give me two', /can of tuna/, 'rice', 'Rice and tuna, thanks'],
    ['In', 'Which bowls', gone, 'red', 'Green ones', 'Blue bowl, please', '💛'], ['In', 'Which bowls', honest, 'Do we have green ones?', '緑のはある？'],
  ]) await Promise.all(replies.map(async (words) => {
    const { soba, card, more, bin } = make(), was = await card(start, tab); await soba.reply(was, words); await more(1); const now = await card(start, tab);
    if (!result) { assert.equal(now, undefined, words); assert.ok(JSON.stringify(await bin()).includes(words), words); return; }
    assert.match(now.cells.at(tab === 'In' ? 2 : 1), result, words); assert.deepEqual([now.cells[0], now.said, now.needsYou], [was.cells[0], '', true], words); if (result === honest) assert.deepEqual(now.quick, ['Nice!', 'How do I start?'], words);
  }));
  const { soba, card, more } = make(), write = async (words) => { await soba.reply(await card('Give me two'), words); await more(1); return card('Give me two'); };
  assert.match((await write('Hm, not today')).cells[1], honest); assert.match((await write('how do i start')).cells[1], /Start new/); assert.match((await write('And then?')).cells[1], honest); assert.equal(await write('nice, thank you'), undefined);
});
test('you write while they still work: the answer comes anyway, and only once', async () => {
  for (const [wish, words, result] of [['Dinner with eggs?', 'For two, please', /Fry two eggs/], ['Dinner with eggs?', 'Thanks!', /Fry two eggs/], ['Write me a poem', 'A short one', honest]]) {
    const { soba, card, more, news } = make(); await soba.ask(wish); await more(1); await soba.reply(await card(wish), words); await more(1); await wait(STEP * 4);
    const now = await card(wish); assert.match(now.cells[1], result, words); assert.deepEqual([now.said, now.needsYou, news()], ['', true, 2], words);
  }
  const { soba, card, more } = make(); await soba.reply(await card('Find a quiet'), 'Any news?'); await more(1); assert.match((await card('Find a quiet')).cells[1], honest, 'the one they have from the start');
});
test('you change your wish or put it away: your newest words count, and nothing comes back', async () => {
  const { sheet, soba, card, more, news } = make();
  await soba.ask('Lunch?'); await soba.rewrite(await card('Lunch?'), 'A poem?'); await more(3); await wait(STEP * 4);
  assert.equal(news(), 3, 'only one of the two rounds goes on'); assert.match((await card('A poem?')).cells[1], /only a made-up helper/);
  await soba.ask('Breakfast?'); await more(1); await soba.moveToBin(await card('Breakfast?')); await wait(STEP * 5);
  assert.equal(await card('Breakfast?'), undefined); assert.equal(sheet.get('Out', 4, 6), '');
});
test('the short link opens “Just look around” right away, and a wish gets its answer on Home', { skip }, async () => {
  const p = await browser.page(), row = (words) => p.until((w) => [...document.querySelectorAll('.row, .focus')].some((e) => e.innerText.includes('Dinner with eggs?') && e.innerText.includes(w)), words);
  await p.go(`${address}/?again#look`); await p.sees('3 things for you'); assert.equal(await p.run(() => location.search + location.hash), '?again', 'it counts only once');
  await p.tap('What do you need?'); await p.type('Dinner with eggs?'); await p.tap('Send'); await row('Waiting for the team'); await row('The team is on it');
  await p.tap('What do you need?'); await p.type('And'); await wait(7000); const left = Date.now(); await p.run(() => document.activeElement.blur()); await row('Your answer is here'); await p.sees('4 things for you');
  assert.ok(Date.now() - left < 4000, 'the answer came while you were typing, and it shows as soon as you leave the box');
  await p.tap('Hall', '.tabs'); await p.sees('“Dinner with eggs?” is mine!'); await p.tap('Home', '.tabs');
  await p.tap('You: Dinner with eggs?'); await p.sees('Shall I write you a shopping list?'); assert.deepEqual(await texts(p, '.quick button'), ['Yes, please', 'No, thanks']);
  assert.deepEqual([p.errors, p.asked.filter((u) => !u.startsWith(address)), await p.run(() => localStorage.length)], [[], [], 0], 'nothing leaves the page, and nothing is kept');
  await p.go(`${address}/?again`); await p.sees('Just look around'); await p.close();
});
test('the small label says that the helpers are made up, and your own sheet never does', { skip }, async () => {
  const p = await demo({ real: true });
  for (const tab of ['Home', 'Hall', 'Tasks', 'More']) { await p.tap(tab, '.tabs'); assert.deepEqual(await texts(p, '.status'), ['Made-up helpers and data'], tab); }
  await p.tap('The bros'); await p.sees('it isn’t made by OpenAI, Anthropic or Google'); await p.close();
  const mine = await signedIn(); await mine.tap('More', '.tabs'); await mine.tap('The bros'); await mine.sees('Invite an AI');
  assert.doesNotMatch(await mine.run(() => document.querySelector('.app').innerText), /made.up|OpenAI/i); await mine.close();
});
test('the story is in your language, it always just happened, and everything in it works', async () => {
  for (const [code, pick, thanks] of [['en', 'The cold soba, please', 'Thanks!'], ['ja', '冷たいそばをお願いします', 'ありがとうございます！'], ['ko', '냉소바로 부탁해요', '고마워요 😊']]) {
    const list = JSON.parse(readFileSync(new URL(`../lang/${code}.json`, import.meta.url), 'utf8')), w = (words) => list[words] ?? assert.fail(words); await speak([code], ['ja', 'ko'], async () => list);
    const { soba, more, bin } = make(), s = await soba.load(), all = [s.items.In[0], s.items.Draft[0], s.items.Out[0]];
    assert.deepEqual(all.map((i) => i.quick), [[w('Blue bowl'), w('Red bowl')], [], [w('Cold soba'), w('Rice and tuna')]], code); assert.equal(s.needs, 3); assert.equal(s.items.Out[1].state, w('The team is on it'));
    assert.deepEqual(s.openTasks.map((i) => i.title), [w('Plan the noodle party'), w('Find a present for Dad'), w('Compare two phone plans')]); assert.deepEqual(s.bros.map((b) => b.name), ['ChatGPT', 'Claude', 'Gemini']);
    assert.deepEqual(s.book.map((p) => [p.chapter, p.title]), [['Party', 'The noodle party'], ['Party', 'Who brings what'], ['Good to know', 'Best soba near the station']].map((p) => p.map(w)));
    assert.deepEqual(s.bin.map((b) => b.item.tab), ['Out', 'Out', 'Draft', 'In', 'Task']); assert.equal(s.custom.length, 2);
    const times = s.hall.map((m) => m.time); assert.ok(times.every((t) => Date.now() - Date.parse(t.replace(/ \S+$/, '')) < 2 * 864e5)); assert.deepEqual(times, times.toSorted());
    // Everything the helpers can say there is in your language, too.
    const mine = new Set(Object.values(list).flatMap((x) => x.split('\n')));
    await soba.reply(all[2], pick); await more(1); const answer = (await soba.load()).items.Out[0].cells[1]; assert.equal(answer.split('\n— ')[0], w('🛒 You need:\n• Soba noodles\n• 2 eggs\n• Soba sauce\n\nEnjoy!')); assert.ok(answer.split('\n').every((l) => !l || mine.has(l) || l === '— Gemini'));
    await soba.reply((await soba.load()).items.Out[0], thanks); await more(1); assert.ok(JSON.stringify(await bin()).includes(thanks), 'a thank you is enough, so the card is done');
    await soba.reply(all[1], 'send'); await more(1); assert.match(JSON.stringify(await bin()), new RegExp(w('Emma')));
  }
  await speak([], []);
});
