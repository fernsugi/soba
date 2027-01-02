// The pages with a pretend Google: signing in, writing and saving.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { address, browser, focused, sheet, signedIn, skip, tell, texts, typed } from './kitchen.mjs';

test('the buttons wait until you’ve read a long one', { skip }, async () => {
  const p = await signedIn();
  await tell('friend', { tab: 'In', row: 4, col: 3, value: 'A long story. '.repeat(40) });
  await p.run(() => store.refresh()); await p.sees('Read all');
  assert.equal(await p.run(() => document.querySelector('.focus').innerText.includes('Blue bowl')), false);
  await p.wait(650); await p.tap('Read all'); await p.sees('Blue bowl');
});
test('typed words are still there after you close the page, and gone after signing out', { skip }, async () => {
  const p = await signedIn();
  await p.tap('What do you need?'); await p.type('Buy more eggs');
  await p.go(`${address}/dev/pretend.html?test`);
  await p.sees('Pick another sheet');
  // Every choice is a real button, and they all look alike.
  assert.deepEqual(await p.run(() => [...document.querySelectorAll('.start button')].map((b) => [b.className, b.innerText.replace(/\s+/g, ' ')])), [['door gold', '🍜 Open my Soba'], ['door', '📄 Pick another sheet'], ['door', '🌱 Start new'], ['door', '👀 Just look around']]);
  await p.tap('Open my Soba'); await p.tap('Miso'); await p.sees('3 things for you');
  assert.equal(await typed(p), 'Buy more eggs');
  await p.tap('More', '.tabs'); await p.tap('Sign out'); await p.sees('You didn’t send this yet'); await p.sees('Buy more eggs');
  await p.tap('Sign out'); await p.sees('Your AI team');
  assert.equal(await p.run(() => localStorage.length), 0);
  assert.ok(!(await p.run(() => document.documentElement.outerHTML)).includes('eggs'));
});
test('change a task, and move it to Bin', { skip }, async () => {
  const p = await signedIn();
  await p.tap('Tasks', '.tabs'); await p.tap('Build the demo app'); await p.wait(650);
  const pick = (label, value) => p.run((l, v) => { const s = [...document.querySelectorAll('.pick')].find((x) => x.innerText.startsWith(l)).querySelector('select'); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, label, value);
  await pick('Priority', ''); await p.sees('Not set'); await pick('Status', 'Done');
  await p.until(async () => !store.saving);
  let now = await sheet();
  assert.deepEqual([now.Task[3][2], now.Task[4][2]], ['', 'Done']);
  await p.tap('Move to Bin'); await p.sees('No open tasks'); await p.sees('Undo');
  await p.run(() => store.wentAway());
  now = await sheet();
  assert.equal(now.Task[2][2], '');
  assert.match(now.Bin.at(-1)[1], /^Task \| What\?: Build the demo app/);
});
test('reply to an item, then change the reply', { skip }, async () => {
  const p = await signedIn();
  await p.tap('Write a reply'); await p.sees('Why');
  assert.equal(await focused(p), 'TEXTAREA', 'the box is ready to type');
  await p.type('Green, please'); await p.tap('Send'); await p.sees('2 things for you'); await p.sees('Reply saved');
  await p.tap('Which bowls'); await p.sees('You replied'); await p.wait(650); assert.match(await p.run(() => document.querySelector('.you').innerText), /^You\s+Green, please\s+Edit$/); await p.tap('Edit');
  assert.equal(await typed(p), 'Green, please');
  await p.type(' 💚'); await p.tap('Save'); await p.sees('Reply changed');
  assert.equal((await sheet()).In[5][2], 'Green, please 💚');
  await p.tap('Edit'); await p.type(' no'); await p.tap('Cancel');
  assert.equal((await sheet()).In[5][2], 'Green, please 💚');
  assert.deepEqual(p.errors, []);
});
test('Custom shows your wishes in the order of the sheet, and nothing there can be changed', { skip }, async () => {
  const p = await signedIn();
  await p.tap('More', '.tabs'); await p.tap('Custom'); await p.sees('Call me Captain');
  assert.deepEqual(await texts(p, '.wish h2'), ['Call me Captain ⚓️', 'Short answers, please']);
  const cards = await p.run(() => [...document.querySelectorAll('.card.wish')].map((e) => [e.querySelector('.topping').innerHTML, e.getBoundingClientRect().top, e.getBoundingClientRect().bottom]));
  assert.equal(cards.length, 2); assert.notEqual(cards[0][0], cards[1][0], 'every wish has its own topping'); assert.ok(cards[1][1] - cards[0][2] >= 8, 'and its own card, with space in between');
  assert.equal(await p.run(() => document.querySelectorAll('.wish .time').length), 0); // No time: a wish counts today, too.
  assert.equal(await p.run(() => document.querySelectorAll('.scroll button, .scroll input, .scroll textarea').length), 0);
  await tell('friend', { tab: 'Custom', row: 5, col: 2, value: 'More tea' }); await p.run(() => store.refresh()); await p.sees('More tea'); // Row 4 stays empty.
  assert.deepEqual(await texts(p, '.wish h2'), ['Call me Captain ⚓️', 'Short answers, please', 'More tea'], 'a new wish comes last, and an empty row is no card');
  for (const row of [2, 3, 5]) await tell('friend', { tab: 'Custom', row, col: 2, value: '' });
  await p.run(() => store.refresh()); await p.sees('Plain noodles so far!');
  assert.deepEqual(p.errors, []);
});
test('“Start new” makes a fresh sheet, opens it, and shows how to invite the first AI', { skip }, async () => {
  const p = await browser.page();
  await tell('again', {}); await p.go(`${address}/dev/pretend.html?test`);
  await p.tap('Start new'); await p.tap('Close this window'); await p.sees('Your AI team');
  await p.tap('Start new'); await p.tap('Miso'); await p.sees('Your sheet is ready! 🎉');
  await p.tell('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: address }).catch(() => {});
  await p.run(() => { const real = navigator.clipboard.writeText.bind(navigator.clipboard); navigator.clipboard.writeText = (words) => { window.copied = words; return window.broken ? Promise.reject(new Error('no')) : real(words); }; });
  await p.tap('Copy the words'); await p.sees('Copied!'); // One tap copies the words, and the page shows what to do with them.
  await p.sees('Which app do you have?');
  const open = () => p.run(() => [...document.querySelectorAll('details[open] summary')].map((e) => e.innerText.trim())), touch = (name) => p.run((n) => [...document.querySelectorAll('summary')].find((e) => e.innerText.trim() === n).click(), name);
  assert.deepEqual(await open(), [], 'everything starts folded away');
  await touch('Muse'); await p.sees('Open Settings, then Connectors.'); await touch('ChatGPT'); await p.sees('Not every account has the same timer.'); assert.deepEqual(await open(), ['ChatGPT'], 'only one app is open');
  await p.run(() => store.refresh()); await p.wait(200); assert.deepEqual(await open(), ['ChatGPT'], 'and it stays open when Soba looks at the sheet again');
  await touch('See the words'); await p.sees('My Soba link: https://docs.google.com/spreadsheets/d/new-soba/edit');
  assert.equal(await p.run(() => window.copied === document.querySelector('.greeting .words').innerText), true, 'the same words as on the page');
  await p.tap('Back'); await p.run(() => { window.broken = true; }); await p.sees('Your sheet is ready! 🎉');
  await p.tap('Copy the words'); await p.sees('Copying didn’t work. Mark the words below and copy them.'); await p.sees('My Soba link:');
  await p.tap('Back'); await p.tap('What do you need?'); await p.type('Hello?'); await p.tap('Send'); await p.sees('With the team');
  await p.run(() => store.wentAway()); assert.equal((await sheet('new-soba')).Out[2][2], 'Hello?');
  await p.go(`${address}/dev/pretend.html?test`); await p.tap('Open my Soba'); await p.tap('Miso'); await p.sees('Hello?');
  assert.deepEqual(p.errors, []);
});
test('messages come from the top and never sit on a button', { skip }, async () => {
  const p = await signedIn(), box = (q) => p.run((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && [r.left, r.top, r.right, r.bottom]; }, q);
  const apart = (a, b) => a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1];
  const say = async () => { await p.run(() => store.say('Demo words')); await p.wait(350); return box('.toast'); };
  let t = await say(); assert.ok(t[1] >= 0 && t[3] < (await box('.scroll'))[1] + 10, 'on the title’s place'); assert.equal(await p.run(() => getComputedStyle(document.querySelector('.header > div')).opacity), '0');
  await p.tap('Tasks', '.tabs'); await p.tap('Build the demo app'); t = await say(); assert.ok(apart(t, await box('.header button')), 'Back stays free'); assert.ok(t[3] < 150);
  await p.tap('Back'); await p.tap('More', '.tabs'); await p.tap('Bin'); t = await say(); assert.ok(apart(t, await box('.header .round:last-child')), 'the little book, too');
  assert.deepEqual(p.errors, []);
});
test('Hall shows names only when a message isn’t for everyone', { skip }, async () => {
  const p = await signedIn();
  for (const [row, value] of [[66, 'Mochi, Tofu, Pipi, Everyone'], [65, 'Everyone'], [64, 'Mochi, Tofu'], [63, 'Everyone but Tofu'], [62, 'Mochi、Everyone']]) await tell('friend', { tab: 'Hall', row, col: 4, value });
  await p.run(() => store.refresh()); await p.tap('Hall', '.tabs'); await p.sees('Demo message 62');
  assert.deepEqual(await texts(p, '.to'), ['to Mochi, Tofu', 'to Everyone but Tofu']);
  await p.close();
});
