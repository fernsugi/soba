// The made-up helpers of “Just look around”: first on their own, then in a real Chrome.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LookAround } from '../js/friends.js';
import { BOOK_WISH, Soba } from '../js/sheet.js';
import { address, browser, skip, texts } from './kitchen.mjs';

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), STEP = 20;
function make() {
  let news = 0;
  const sheet = new LookAround(() => { news += 1; }, STEP), soba = new Soba(sheet), card = async (words, tab = 'Out') => (await soba.load()).items[tab].find((i) => i.cells[0].startsWith(words));
  /** Waits for the next `n` things that the helpers do. */
  const more = async (n) => { const from = news; for (let i = 0; i < 200 && news < from + n; i += 1) await wait(5); assert.equal(news, from + n); };
  return { sheet, soba, card, more, news: () => news, hall: async () => (await soba.load()).hall.slice(63).map((m) => [m.from, m.to, m.text]), bin: async () => (await soba.load()).bin.at(-1) };
}

test('a wish: one takes it, they talk in Hall, the answer comes, and your reply brings the last step', async () => {
  const { soba, card, more, hall } = make();
  await soba.ask('Dinner with eggs?'); assert.equal((await card('Dinner')).state, 'Waiting for the team');
  await more(1); assert.equal((await card('Dinner')).state, 'The team is on it');
  await more(2); let c = await card('Dinner'); assert.deepEqual([c.state, c.quick, c.said], ['Your answer is here', ['Yes, please', 'No, thanks'], '']); assert.match(c.cells[1], /Fry two eggs[^]*\n— Mochi$/);
  assert.deepEqual(await hall(), [['Mochi', 'Everyone', '“Dinner with eggs?” is mine! 🙋 Does anybody have an idea?'], ['Tofu', 'Mochi', 'Yes, I have one! I’ll tell you.'], ['Mochi', 'Everyone', 'Thank you! The answer is on Home. 🎉']]);
  await soba.reply(c, 'Yes, please'); await more(1); c = await card('Dinner');
  assert.deepEqual([c.state, c.quick, c.said], ['Your answer is here', [], ''], 'no question any more, so Home shows “All done”'); assert.match(c.cells[1], /2 eggs/);
});
test('they can’t understand every wish, and then they say so', async () => {
  for (const [wish, words] of [['Write me a poem', /only a made-up helper/], ['Dinner without eggs, please', /only a made-up helper/], ['卵なしの夕食', /only a made-up helper/], ['Breakfast? I’m allergic to eggs', /only a made-up helper/], ['夕食は何がいい？', /Fry two eggs/], ['저녁 뭐 먹지?', /Fry two eggs/], [BOOK_WISH, /Your Book is ready/]]) {
    const { soba, card, more } = make(); await soba.ask(wish); await more(3); assert.match((await card(wish)).cells[1], words, wish);
  }
});
test('your reply to a card that was there from the start: it goes to Bin, or the shopping list comes', async () => {
  const { soba, card, more, bin, hall, news } = make();
  await soba.reply(await card('Which bowls', 'In'), 'Blue bowl'); await more(1); assert.equal(await card('Which bowls', 'In'), undefined);
  assert.match((await bin()).text ?? JSON.stringify(await bin()), /Which bowls for the noodle party\?[^]*Your reply: Blue bowl/);
  await soba.reply(await card('Email', 'Draft'), 'Shorter, please'); await wait(STEP * 3); assert.deepEqual([news(), (await card('Email', 'Draft')).said], [1, 'Shorter, please'], 'they can’t write you a new letter, so it waits');
  await soba.reply(await card('Email', 'Draft'), 'send'); await more(1); assert.equal(await card('Email', 'Draft'), undefined); assert.match((await hall()).at(-1)[2], /The mail to Demo Friend is out! .*Nobody really gets it/);
  await soba.reply(await card('Give me two'), 'Cold soba'); await more(1); const c = await card('Give me two'); assert.match(c.cells[1], /Soba noodles[^]*\n— Pipi$/); assert.equal(c.said, '');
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
  await p.tap('What do you need?'); await p.type('Dinner with eggs?'); await p.tap('Send'); await row('Waiting for the team'); await row('The team is on it'); await row('Your answer is here'); await p.sees('4 things for you');
  await p.tap('Hall', '.tabs'); await p.sees('“Dinner with eggs?” is mine!'); await p.tap('Home', '.tabs');
  await p.tap('You: Dinner with eggs?'); await p.sees('Shall I write you a shopping list?'); assert.deepEqual(await texts(p, '.quick button'), ['Yes, please', 'No, thanks']);
  assert.deepEqual([p.errors, p.asked.filter((u) => !u.startsWith(address)), await p.run(() => localStorage.length)], [[], [], 0], 'nothing leaves the page, and nothing is kept');
  await p.go(`${address}/?again`); await p.sees('Just look around'); await p.close();
});
