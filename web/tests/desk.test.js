// The computer look: the menu, the list and the one you read, side by side. Everything here is made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demo, focused, HALF, sheet, signedIn, skip, tell, texts, typed, WIDE } from './kitchen.mjs';

const parts = (p) => p.run(() => ['.side', '.list', '.reading', '.tabs'].filter((q) => document.querySelector(q)));
const open = (p, words) => p.until((w) => document.querySelector('.reading h1, .reading h2')?.innerText.includes(w), words);
const marked = (p) => texts(p, '.list [aria-current] .title');
const place = (p, to) => p.run((y) => { const s = document.querySelector('.list .scroll'); if (y) s.scrollTop = y; return s.scrollTop; }, to);

test('a wide window: menu, list, and the first thing for you is open already', { skip }, async () => {
  const p = await demo(WIDE);
  assert.deepEqual(await parts(p), ['.side', '.list', '.reading']);
  await open(p, 'Which bowls for the noodle party?');
  assert.deepEqual(await marked(p), ['Your team: Which bowls for the noodle party?']);
  const edges = await p.run(() => ['.side', '.list', '.reading'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left, r.right, r.top, r.bottom].map(Math.round); }));
  assert.deepEqual([edges[0][0], edges[2][1]], [0, 1440]); assert.ok(edges[0][1] <= edges[1][0] && edges[1][1] <= edges[2][0], 'side by side');
  assert.ok(edges.every((e) => e[2] === 0 && e[3] === 860), 'and as tall as the window');
  assert.deepEqual(p.errors, []);
});
test('after your answer the next one comes up by itself, and Undo brings the last one back', { skip }, async () => {
  const p = await demo(WIDE);
  await p.tap('Red bowl'); await p.sees('2 things for you'); await open(p, 'To Demo Friend'); await p.sees('You said “Red bowl”');
  assert.equal(await p.run(() => document.activeElement.innerText), 'To Demo Friend', 'the keyboard goes on with the next one');
  await p.tap('Undo'); await p.sees('3 things for you'); await open(p, 'Which bowls'); await p.wait(650);
  const spot = await p.spot('Red bowl'); for (let i = 0; i < 3; i += 1) await p.tapAt(spot);
  await p.wait(200); assert.match(await p.words(), /2 things for you/, 'a double click never answers the next one'); await p.wait(500);
  await p.tap('Send it'); await open(p, 'lunch ideas'); await p.wait(650);
  await p.tap('Cold soba'); await p.sees('Nothing needs you'); await p.sees('All clear');
  assert.deepEqual(p.errors, []);
});
test('pick another one on the left: your words wait in each of them, and Back goes back', { skip }, async () => {
  const p = await demo(WIDE);
  await p.tap('Your reply', '.reading'); await p.type('Green, pl');
  await p.tap('You: Give me two easy', '.list'); await open(p, 'Give me two easy lunch ideas.'); assert.deepEqual(await marked(p), ['You: Give me two easy lunch ideas.']);
  assert.equal(await typed(p, '.reading'), '');
  await p.run(() => history.back()); await open(p, 'Which bowls'); assert.equal(await typed(p, '.reading'), 'Green, pl');
  await p.tap('You: Give me two easy', '.list'); await p.wait(650); await p.tap('Rice and tuna'); await p.sees('2 things for you'); await open(p, 'Which bowls');
  assert.equal(await typed(p, '.reading'), 'Green, pl');
});
test('Bin, Book and Tasks: pick on the left, read on the right, and the list stays where it was', { skip }, async () => {
  const p = await demo(WIDE);
  await p.tap('Bin', '.side'); await p.sees('Pick one on the left.'); await place(p, 700);
  await p.tap('Demo wish 9', '.list'); await open(p, 'Demo wish 9'); assert.equal(await place(p), 700); assert.deepEqual(await marked(p), ['Demo wish 9']);
  await p.tap('Hall', '.side'); await p.sees('The big pot is here'); assert.deepEqual(await parts(p), ['.side'], 'the chat gets one wide page');
  assert.ok(await p.run(() => document.querySelector('.scroll > .column').getBoundingClientRect().width) <= 46 * 16, 'and no line gets too long');
  await p.run(() => history.back()); await open(p, 'Demo wish 9'); assert.equal(await place(p), 700);
  await p.tap('Book', '.side'); await p.tap('The noodle party', '.list'); await open(p, 'The noodle party'); await p.sees('You picked Jan 9.');
  await p.tap('Tasks', '.side'); await p.tap('Build the demo app', '.list'); await p.sees('Priority');
  assert.deepEqual(await texts(p, '.side [aria-current]'), ['Tasks']);
  assert.deepEqual(p.errors, []);
});
test('with a keyboard Enter sends, Shift + Enter starts a new line, and picking Japanese letters sends nothing', { skip }, async () => {
  const p = await demo(WIDE), mine = () => p.run(() => [...document.querySelectorAll('.list .row')].filter((r) => r.innerText.includes('One')).length);
  await p.tap('What do you need?'); await p.type('One'); await p.key('Enter', 8); await p.type('Two'); assert.equal(await typed(p, '.list'), 'One\nTwo');
  await p.tell('Input.imeSetComposition', { text: 'そば', selectionStart: 2, selectionEnd: 2 }); await p.key('Enter'); await p.wait(100); assert.equal(await mine(), 0);
  await p.type('蕎麦'); await p.key('Enter'); await p.key('Enter'); await p.sees('Sent to the team');
  assert.equal(await mine(), 1, 'and both at once is never two'); assert.equal(await focused(p), 'TEXTAREA', 'you can go on typing');
});
test('a smaller window has the menu and one page, and nothing gets lost when the size changes', { skip }, async () => {
  const p = await demo(HALF);
  assert.deepEqual(await parts(p), ['.side']); await p.sees('Which bowls for the noodle party?');
  await p.tap('What do you need?'); await p.type('Half a tho');
  for (const [w, h, now] of [[1440, 860, ['.side', '.list', '.reading']], [375, 812, ['.tabs']], [844, 390, ['.tabs']], [860, 760, ['.side']]]) {
    await p.size(w, h, 1, false); await p.until((q) => ['.side', '.list', '.reading', '.tabs'].filter((x) => document.querySelector(x)).join() === q, now.join());
    assert.equal(await p.run(() => [...document.querySelectorAll('.talk textarea')].map((t) => t.value).find(Boolean)), 'Half a tho', `${w} × ${h}`);
  }
  await p.tap('You: Find a quiet'); await p.sees('Edit'); await p.tap('Back'); await p.sees('3 things for you');
  assert.deepEqual(p.errors, []);
});
test('a browser that says “the cursor left” in the middle of a redraw never stops your reply', { skip }, async () => {
  const p = await signedIn(WIDE);
  await p.run(() => { const { remove } = Element.prototype; Element.prototype.remove = function () { if (this.contains(document.activeElement)) document.activeElement.onblur?.(); return remove.call(this); }; });
  await p.tap('Your reply'); await p.type('The blue one'); await tell('friend', { ask: 'Soup or salad?' });
  await p.run(() => store.refresh()); await p.key('Enter'); await p.sees('Reply saved'); await open(p, 'Soup or salad?');
  assert.equal((await sheet()).In[5][2], 'The blue one');
  assert.deepEqual(p.errors, []);
});
test('with only a keyboard you can read a long text to its end', { skip }, async () => {
  const p = await signedIn(WIDE);
  await tell('friend', { tab: 'In', row: 4, col: 3, value: 'One more line.\n'.repeat(120) }); await p.run(() => store.refresh()); await p.sees('One more line.');
  const at = () => p.run(() => document.activeElement.matches('.reading .scroll'));
  for (let i = 0; i < 40 && !(await at()); i += 1) await p.key('Tab');
  assert.ok(await at(), 'Tab gets you there'); assert.equal(await p.run(() => document.activeElement.getAttribute('aria-label')), 'The one you read');
  await p.key('End'); await p.until(() => document.querySelector('.reading .scroll').scrollTop > 500);
});
test('a friend’s news never changes the one you’re reading', { skip }, async () => {
  const p = await signedIn(WIDE);
  await p.tap('Red bowl'); await open(p, 'To Demo Friend');
  await tell('friend', { ask: 'Soup or salad?' }); await p.run(() => store.wentAway()); await p.run(() => store.refresh());
  await p.sees('Soup or salad?'); await open(p, 'To Demo Friend');
  await p.tap('Move to Bin', '.reading'); await p.sees('Undo'); await open(p, 'Soup or salad?');
  await p.run(() => store.wentAway()); assert.match((await sheet()).Bin.at(-1)[1], /^Draft \| Where\?: Email/);
  assert.deepEqual(p.errors, []);
});
