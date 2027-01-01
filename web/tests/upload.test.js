// A photo is on its way the moment you pick it, like in other chats, and every box takes one. With a pretend Google Drive. Every file in here is made up, and one that starts with “big” goes up in pieces.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { count, demo, drop, FILES, files, google, send, sheet, signedIn, skip, tell, typed } from './kitchen.mjs';

const slow = (ms) => tell('trouble', { kind: 'slow', ms }), fine = () => tell('trouble', null), WAITS = 'Uploading… Then it goes out by itself.';
const state = (p, name, n = 1) => p.until((k, m) => document.querySelectorAll(`.file.${k}`).length === m && document.querySelectorAll('.file').length === m, name, n);
const box = async (tab, row, col = 2) => (await sheet())[tab][row - 1]?.[col] ?? '';
/** Waits until your words are in this box of the sheet. An older note on the page may still say “saved”. */
async function gets(words, ...where) { let now; const end = Date.now() + 8000; do { now = await box(...where); if (words.test(now)) return; await new Promise((ok) => { setTimeout(ok, 40); }); } while (Date.now() < end); assert.match(now, words); }
const friend = async (p, tab, row, value, col = 3) => { await tell('friend', { tab, row, col, value }); await p.run(() => { document.activeElement.blur(); return store.refresh(); }); };
const off = (p, n = 0) => p.run((i) => document.querySelectorAll('.file .off')[i].click(), n);
const drive = async () => (await files()).map((f) => f.name).sort();
const open = async (p, card, ...more) => { await p.tap(card); await p.wait(650); for (const words of more) await p.tap(words); };
const link = (name) => new RegExp(`^📎 ${name}\\.txt\\nhttps://drive\\.google\\.com/file/d/file-[\\w-]+/view$`);

test('a file is on its way the moment you pick it. The ring fills, and only Send makes it a file in your Drive', { skip }, async () => {
  const p = await signedIn(FILES), before = (await sheet()).Out[2].length, pieces = () => google.calls.filter((c) => c.startsWith('PUT /pretend/upload/')).length;
  await slow(250); await drop(p, 'big park.txt', 'big lake.txt'); await state(p, 'going', 2); assert.equal(await p.run(() => document.querySelectorAll('.file .ring').length), 2);
  await p.until(() => document.querySelector('.ring circle:last-child').getAttribute('stroke-dasharray') === '92 100'); // All of it is up, and now it waits for Google's answer.
  await state(p, 'there', 2); assert.equal(await p.run(() => document.querySelectorAll('.file .ring, .file .veil').length), 0); await fine();
  assert.equal(pieces(), 2); assert.deepEqual(await drive(), [], 'nothing is in your Drive before you tap Send'); assert.equal((await sheet()).Out[2].length, before);
  await p.tap('What do you need?'); await p.type('Which one?'); await send(p); await count(p, 0); assert.equal(await typed(p), ''); await p.sees('Sent to the team');
  assert.equal(pieces(), 4, 'only the last piece of each went up at Send'); assert.match((await sheet()).Out[2].at(-1), /^Which one\?\n📎 big park\.txt\nhttps.+\n📎 big lake\.txt\nhttps.+$/);
  assert.deepEqual((await files()).map((f) => [f.name, f.type, f.size]).sort(), [['big lake.txt', 'text/plain', 600021], ['big park.txt', 'text/plain', 600021]]); assert.deepEqual(p.errors, []);
});
test('you take a file out before you send, or while it’s on its way: it never becomes a file in your Drive', { skip }, async () => {
  const p = await signedIn(FILES);
  await drop(p, 'big park.txt', 'lake.txt'); await state(p, 'there', 2); await off(p); await count(p, 1);
  await slow(200); await drop(p, 'big cup.txt'); await p.until(() => document.querySelector('.ring circle:last-child')?.getAttribute('stroke-dasharray') === '92 100'); await off(p, 1); await state(p, 'there');
  await drop(p, 'big bowl.txt'); await p.wait(100); await off(p, 1); await state(p, 'there'); await p.wait(900); await fine(); assert.equal(await p.run(() => store.toast), null, 'all is as you wanted it, so there’s nothing to say');
  await send(p); await p.sees('Sent to the team'); assert.match((await sheet()).Out[2].at(-1), link('lake')); assert.deepEqual(await drive(), ['lake.txt']); assert.deepEqual(p.errors, []);
});
test('a file didn’t get on its way? One tap on it tries again', { skip }, async () => {
  const p = await signedIn(FILES);
  await tell('trouble', { kind: 'noNet' }); await drop(p, 'park.txt'); await state(p, 'not'); await p.sees('No connection right now'); await fine();
  await p.tap('Try park.txt again'); await state(p, 'there');
});
test('the photo you just sent is there to see right away, also while its last piece still goes up', { skip }, async () => {
  const p = await signedIn(FILES);
  await p.run(async () => { const c = Object.assign(document.createElement('canvas'), { width: 40, height: 30 }), x = c.getContext('2d'); x.fillStyle = '#0a0'; x.fillRect(0, 0, 40, 30); const t = new DataTransfer(); t.items.add(new File([await new Promise((ok) => { c.toBlob(ok, 'image/png'); })], 'park.png', { type: 'image/png' })); document.querySelector('.talk').dispatchEvent(new DragEvent('drop', { dataTransfer: t, bubbles: true, cancelable: true })); });
  await state(p, 'there'); await slow(700); await send(p); await count(p, 0); await p.tap('More', '.tabs'); await p.tap('Files'); await p.tap('park.png'); await p.until(() => document.querySelector('.onefile canvas')?.width === 40);
  assert.equal(await p.run(() => store.saving), true, 'it’s still on its way'); assert.ok(!google.calls.some((c) => /^GET .*\/files\/file-/.test(c)), 'so nobody asked Google for it'); await p.sees('Sent to the team'); await fine(); assert.deepEqual(p.errors, []);
});
test('a photo is a reply, too: in In, Out and Draft. “send” with a photo is a wish, and sends no letter', { skip }, async () => {
  const p = await signedIn(FILES);
  await open(p, 'Which bowls', 'Your reply'); await drop(p, 'bowl.txt'); await state(p, 'there'); await send(p); await p.sees('Reply saved'); await gets(link('bowl'), 'In', 6);
  await p.wait(650); await open(p, 'Give me two easy', 'Your reply'); await p.type('This one'); await drop(p, 'soup.txt'); await state(p, 'there'); await send(p); await p.sees('Reply saved'); await gets(/^This one\n📎 soup\.txt\nhttps/, 'Out', 5);
  await p.wait(650); await open(p, 'To Demo Friend', 'Ask for a change'); await p.type('send'); await drop(p, 'map.txt'); await state(p, 'there'); await send(p); await p.sees('Changes requested'); await gets(/^send\n📎 map\.txt\nhttps/, 'Draft', 7);
  assert.deepEqual(await drive(), ['bowl.txt', 'map.txt', 'soup.txt']); assert.deepEqual(p.errors, []);
});
test('your reply shows its photo, not a long link', { skip }, async () => {
  const p = await signedIn(FILES);
  await open(p, 'Which bowls', 'Your reply'); await p.type('This blue'); await drop(p, 'bowl.txt'); await state(p, 'there'); await send(p); await p.sees('Reply saved'); await p.wait(650);
  await open(p, 'Which bowls'); await p.sees('You replied'); const said = await p.run(() => document.querySelector('.you').innerText); assert.ok(said.includes('This blue') && said.includes('bowl.txt') && !said.includes('https'), said);
  await p.tap('Back'); await p.wait(650); await open(p, 'Give me two easy', 'Your reply'); await drop(p, 'soup.txt'); await state(p, 'there'); await send(p); await p.sees('Reply saved'); await p.wait(650); await open(p, 'Give me two easy'); await p.sees('soup.txt');
  assert.equal((await p.run(() => [...document.querySelectorAll('.you')].at(-1).innerText)).split('soup.txt').length, 2, 'only a photo? Then its card says the name, and nothing else does');
});
test('you add a photo while you change your reply or your request. Cancel takes it out again', { skip }, async () => {
  const p = await signedIn(FILES);
  await open(p, 'Find a quiet', 'Edit'); await drop(p, 'map.txt'); await state(p, 'there'); await p.tap('Cancel'); await p.gone('Change your request');
  await p.tap('Edit'); await count(p, 0); await drop(p, 'door.txt'); await state(p, 'there'); await send(p); await p.sees('Request changed'); await gets(/^Find a quiet café near the station\.\n📎 door\.txt\nhttps/, 'Out', 3, 3);
  await p.tap('Back'); await friend(p, 'In', 6, 'The blue one'); await p.wait(650); await open(p, 'Which bowls', 'Edit'); await p.type(', like here'); await drop(p, 'bowl.txt'); await state(p, 'there'); await send(p);
  await p.sees('Reply changed'); await gets(/^The blue one, like here\n📎 bowl\.txt\nhttps/, 'In', 6); assert.deepEqual(await drive(), ['bowl.txt', 'door.txt']); assert.deepEqual(p.errors, []);
});
test('you tap Send for a reply and go on: it goes out by itself, and the page you’re on stays', { skip }, async () => {
  const p = await signedIn(FILES), now = () => p.run(() => document.querySelector('.tabs [aria-current=page]').innerText.trim());
  await open(p, 'Which bowls', 'Your reply'); await p.type('Like this'); await slow(350); await drop(p, 'big bowl.txt'); await send(p); await p.sees(WAITS); await p.tap('Back'); await p.tap('Hall', '.tabs');
  await p.sees('Reply saved'); await fine(); assert.match(await now(), /Hall/); await gets(/^Like this\n📎 big bowl\.txt\nhttps/, 'In', 6); await p.gone('Uploading…');
  await p.tap('Home', '.tabs'); await p.wait(650); await open(p, 'Find a quiet', 'Edit'); await slow(350); await drop(p, 'big map.txt'); await send(p); await p.sees('Uploading…'); await p.tap('Back'); await p.tap('Hall', '.tabs'); // The same words, and only a new photo.
  await p.sees('Request changed'); await fine(); assert.match(await now(), /Hall/); await gets(/^Find a quiet café near the station\.\n📎 big map\.txt\nhttps/, 'Out', 3, 3); assert.deepEqual(p.errors, []);
});
test('you tap Send, and then you take a photo out while it still goes up: nothing goes out until you tap Send again', { skip }, async () => {
  const p = await signedIn(FILES), before = (await sheet()).Out[2].length, AGAIN = 'You changed something. Tap the send button once more.';
  await slow(300); await drop(p, 'big park.txt', 'big lake.txt'); await p.tap('What do you need?'); await p.type('Which one?'); await send(p); await p.sees(WAITS); await off(p, 1); await p.sees(AGAIN); await p.gone(WAITS); assert.equal(await typed(p), 'Which one?');
  await state(p, 'there'); await fine(); await p.wait(300); assert.equal((await sheet()).Out[2].length, before); await send(p); await p.sees('Sent to the team'); assert.match((await sheet()).Out[2].at(-1), /^Which one\?\n📎 big park\.txt\nhttps[^\n]+$/);
  await p.gone('Sent to the team'); await slow(300); await drop(p, 'big cup.txt'); await send(p); await p.sees(WAITS); await off(p); await p.gone(WAITS); await p.wait(700); await fine(); await count(p, 0); // No words, and now no photo: there's nothing left to send.
  assert.equal(await p.run(() => document.body.innerText.includes('You changed something')), false); assert.equal((await sheet()).Out[2].length, before + 1); assert.deepEqual(p.errors, []);
});
test('the card changes while your photo waits: you read it again before you send', { skip }, async () => {
  const p = await signedIn(FILES), HINT = 'This changed. Read it again.', shut = () => p.run(() => document.querySelector('.talk .send').disabled);
  await open(p, 'Which bowls', 'Your reply'); await drop(p, 'bowl.txt'); await state(p, 'there'); assert.equal(await shut(), false); await friend(p, 'In', 5, 'I print 500 red ones.'); await p.sees(HINT); await count(p, 1); assert.equal(await shut(), true);
  await p.tap('Back'); await p.wait(650); await open(p, 'Which bowls'); await p.sees(HINT); await p.wait(650); await p.tap('I read it'); await p.gone(HINT); assert.equal(await shut(), false);
  await slow(300); await drop(p, 'big cup.txt'); await send(p); await p.sees('Uploading…'); await p.tap('Back'); await p.tap('Hall', '.tabs'); await tell('friend', { tab: 'In', row: 4, col: 3, value: 'It is for the boss.' }); // Nobody saw these words yet, so nothing lands on them.
  await p.sees('📎 bowl.txt', 'dialog'); await fine(); assert.equal(await box('In', 6), ''); assert.match(await p.run(() => document.querySelector('dialog').innerText), /📎 bowl\.txt\s+https.+\s+📎 big cup\.txt\s+https/); assert.deepEqual((await drive()).length, 2, 'you tapped Send, so they’re in your Drive, and the links work'); assert.deepEqual(p.errors, []);
});
test('the card goes away: your words and the names of your photos come back as a note', { skip }, async () => {
  const away = async (p) => { for (const row of [3, 4, 5]) await tell('friend', { tab: 'In', row, col: 3, value: '' }); await p.run(() => { document.activeElement.blur(); return store.refresh(); }); }, note = (p) => p.run(() => document.querySelector('dialog').innerText);
  let p = await signedIn(FILES);
  await open(p, 'Which bowls', 'Your reply'); await p.type('The blue one, bec'); await drop(p, 'bowl.txt'); await state(p, 'there'); await away(p); await p.sees('The blue one, bec', 'dialog'); assert.match(await note(p), /The blue one, bec\s+📎 bowl\.txt/); assert.ok(!(await note(p)).includes('https'), 'you didn’t send it, so there’s no file and no link'); await p.close();
  p = await signedIn(FILES); await open(p, 'Which bowls', 'Your reply'); await slow(300); await drop(p, 'big bowl.txt'); await p.tap('Back'); await p.tap('Hall', '.tabs'); await away(p); await p.sees('📎 big bowl.txt', 'dialog'); await fine(); assert.ok(!(await note(p)).includes('https')); await p.wait(500); assert.deepEqual(await drive(), []); await p.close();
});
test('each box has its own photos', { skip }, async () => {
  const p = await signedIn(FILES), names = () => p.run(() => [...document.querySelectorAll('.filename')].map((e) => e.innerText));
  await drop(p, 'wish.txt'); await state(p, 'there'); await open(p, 'Which bowls', 'Your reply'); await count(p, 0); await drop(p, 'bowl.txt'); await state(p, 'there'); assert.deepEqual(await names(), ['bowl.txt']);
  await p.tap('Back'); await count(p, 1); assert.deepEqual(await names(), ['wish.txt']); await p.wait(650); await open(p, 'Which bowls'); assert.deepEqual(await names(), ['bowl.txt']);
});
test('a reply didn’t get into your sheet? Your words and your photo come back, and it’s in your Drive only once', { skip }, async () => {
  const p = await signedIn(FILES);
  await open(p, 'Which bowls', 'Your reply'); await p.type('Like this'); await drop(p, 'big bowl.txt'); await state(p, 'there'); await tell('trouble', { kind: 'sick', saving: true }); await send(p); await p.sees('isn’t saved yet'); await fine();
  await p.wait(650); await open(p, 'Which bowls'); assert.equal(await typed(p), 'Like this'); await state(p, 'there'); assert.deepEqual(await drive(), []); await send(p); await gets(/^Like this\n📎 big bowl\.txt\nhttps/, 'In', 6); assert.deepEqual(await drive(), ['big bowl.txt']); assert.deepEqual(p.errors.filter((e) => !e.includes('500')), []);
});
test('you tap Send and switch to another app, and the net goes away: a note has your words, and your photo waits in the box again', { skip }, async () => {
  const p = await signedIn(FILES), note = () => p.run(() => document.querySelector('dialog').innerText);
  await p.tap('What do you need?'); await p.type('Which one?'); await drop(p, 'big park.txt'); await state(p, 'there'); await tell('trouble', { kind: 'noNet' });
  await p.run(() => { store.wentAway({ closing: false }); document.querySelector('.talk .send').click(); }); await p.sees('Which one?', 'dialog'); assert.match(await note(), /Which one\?\s+📎 big park\.txt/); assert.ok(!(await note()).includes('https'), 'it isn’t in your Drive, so there’s no link');
  await fine(); await p.run(() => store.cameBack()); await p.tap('OK', 'dialog'); await state(p, 'there'); assert.equal(await typed(p), ''); assert.deepEqual(await drive(), []);
  await send(p); await p.sees('Sent to the team'); assert.match((await sheet()).Out[2].at(-1), link('big park')); assert.deepEqual(await drive(), ['big park.txt']);
});
test('you tap Send, and the page closes while your photo still goes up: next time a note has its name, and your words are in the box', { skip }, async () => {
  const p = await signedIn(FILES), asks = () => p.run(() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; }), kept = () => p.run(() => localStorage.getItem('soba.unsent'));
  await p.tap('What do you need?'); await p.type('Which one?'); await drop(p, 'lake.txt'); await state(p, 'there'); assert.equal(await asks(), false, 'you didn’t tap Send yet');
  await slow(400); await drop(p, 'big park.txt'); await send(p); await p.sees(WAITS); assert.ok((await kept()).includes('big park.txt')); await p.sees('Sent to the team'); await fine(); await p.until(() => !store.saving); assert.deepEqual([await kept(), await asks()], [null, false], 'it went out, so there’s no note');
  await slow(900); await p.type('And this?'); await drop(p, 'big cup.txt'); await send(p); await p.sees(WAITS); assert.equal(await asks(), true, 'a computer asks before the page closes'); const back = async () => { await p.run(() => location.reload()); await p.wait(400); await fine(); await p.tap('Open my Soba'); await p.tap('Miso'); };
  await back(); await p.sees('📎 big cup.txt', 'dialog'); await p.tap('OK', 'dialog'); await p.gone('big cup.txt'); assert.equal(await typed(p), 'And this?'); await count(p, 0); assert.equal(await kept(), null);
  await slow(900); await drop(p, 'map.txt'); await send(p); await p.sees(WAITS); await back(); await p.sees('📎 map.txt', 'dialog'); assert.deepEqual(await drive(), ['big park.txt', 'lake.txt'], 'a small one is stopped earlier, and it leaves its note, too'); assert.deepEqual(p.errors, []);
});
test('your file got there, but your words didn’t? You take the file out of the box, and Soba says that it’s still in your Drive', { skip }, async () => {
  const p = await signedIn(FILES), say = '“Soba files” in your Drive.', on = (name) => p.run((n) => { const save = store.ask; store.ask = async (words, more) => { for (const f of more.files) if (f.name === n) f.saved = true; store.ask = save; return false; }; }, name);
  await drop(p, 'bowl.txt', 'cup.txt'); await state(p, 'there', 2); await on('bowl.txt'); await send(p); await state(p, 'there', 2);
  await off(p, 1); await count(p, 1); assert.ok(!(await p.words()).includes(say), 'the cup never got there'); await off(p); await count(p, 0); await p.sees(`bowl.txt is still in ${say}`); assert.deepEqual(p.errors, []);
});
test('your photo got there, but Google’s answer got lost? Nobody knows, so Soba says that it may be in your Drive. You send it again? Then it’s there only once', { skip }, async () => {
  const p = await signedIn(FILES), before = (await sheet()).Out[2].length, may = (name) => `${name} may be in “Soba files” in your Drive already.`, lose = async (name) => { await drop(p, name); await state(p, 'there'); await tell('trouble', { kind: 'lost', saving: true }); await send(p); };
  for (const name of ['big lake.txt', 'park.txt']) { // One goes up in pieces, the other one in one go.
    await lose(name); await p.sees('No connection right now'); await fine(); await state(p, 'there'); assert.ok((await drive()).includes(name)); await off(p); await count(p, 0); await p.sees(may(name));
  }
  await lose('cup.txt'); await p.sees('No connection right now'); await fine(); await state(p, 'there'); assert.equal((await sheet()).Out[2].length, before, 'nothing is in your sheet yet'); await send(p); await p.sees('Sent to the team'); assert.match((await sheet()).Out[2].at(-1), link('cup')); assert.deepEqual(await drive(), ['big lake.txt', 'cup.txt', 'park.txt']);
  await p.run(() => store.wentAway({ closing: false })); await lose('bowl.txt'); await p.sees('📎 bowl.txt', 'dialog'); const note = await p.run(() => document.querySelector('dialog').innerText); assert.ok(note.includes('bowl.txt\n(It may be in “Soba files” in your Drive already.)') && !note.includes('https'), `you’re in another app, so a note says it: ${note}`); assert.deepEqual(p.errors.filter((e) => !/ERR_|409/.test(e)), []);
});
test('the page closes while the last piece goes up: next time the note has no link, because nobody knows if your photo got there', { skip }, async () => {
  const p = await signedIn(FILES), kept = () => p.run(() => localStorage.getItem('soba.unsent') ?? '');
  await drop(p, 'big park.txt'); await state(p, 'there'); await slow(1500); await send(p); await count(p, 0); assert.ok((await kept()).includes('(It may be in “Soba files”') && !(await kept()).includes('https'), await kept());
  await p.run(() => location.reload()); await p.wait(400); await fine(); await p.tap('Open my Soba'); await p.tap('Miso'); await p.sees('(It may be in “Soba files” in your Drive already.)', 'dialog'); assert.ok(!(await p.run(() => document.querySelector('dialog').innerText)).includes('https')); assert.deepEqual(p.errors, []);
});
test('you sign out, or open another sheet, while a file is on its way: nothing of it is left here', { skip }, async () => {
  const p = await signedIn(FILES);
  await slow(300); await drop(p, 'big park.txt'); await state(p, 'going'); await p.run(() => store.leave()); await p.sees('Just look around'); await p.wait(1000); await fine(); assert.deepEqual(await drive(), []);
  await p.tap('Open my Soba'); await p.tap('Taro'); await p.tap('My Soba'); await p.sees('3 things for you'); await count(p, 0); assert.equal(await p.run(() => store.toast), null); assert.deepEqual(p.errors, []);
});
test('the + sits inside the box, on the left. It never covers your words or the send button, also with very big letters', { skip }, async () => {
  for (const [width, size] of [[320, 16], [375, 17], [430, 22], [375, 32], [375, 53]]) {
    const p = await demo({ ...FILES, width, height: 740 }); await p.run((n) => document.documentElement.style.setProperty('font-size', `${n}px`, 'important'), size); await p.tap('What do you need?'); await p.type('One\nand two'); await p.wait(100);
    const at = await p.run(() => { const r = (q) => { const { left, right, top, bottom } = document.querySelector(`.talk ${q}`).getBoundingClientRect(); return { left, right, top, bottom }; }, b = document.querySelector('.talk textarea'); return { plus: r('.plus'), input: r('.plus input'), box: r('textarea'), send: r('.send'), words: b.getBoundingClientRect().left + b.clientLeft + parseFloat(getComputedStyle(b).paddingLeft) }; });
    const { plus, input, box: b, send: s, words } = at, where = `${width} ${size} ${JSON.stringify(at)}`;
    assert.ok(plus.left >= b.left && plus.top >= b.top && plus.bottom <= b.bottom && plus.right <= words && input.right <= words + 1, where); assert.ok(b.right <= s.left, where); assert.ok(input.right - input.left >= 44 && input.bottom - input.top >= 44, where);
    await p.close();
  }
});
