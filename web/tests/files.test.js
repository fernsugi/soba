// Photos and files next to your words, with a pretend Google Drive. Every file in here is made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GoogleSheets } from '../js/google.js';
import { address, demo, sheet, signedIn, skip, tell, typed } from './kitchen.mjs';

/** Google's answers, one after the other, and a list of what Soba asked. */
function made(...answers) {
  const asked = [], net = async (url, more) => { asked.push([more.method, url, more]); const [status, body] = answers.shift(); return { ok: status === 200, status, json: async () => body }; };
  return { asked, g: new GoogleSheets('one', () => 'made-up', net) };
}
const NUMBER = [200, { ids: ['a1'] }], FOLDER = [200, { files: [{ id: 'f1' }] }], FINE = [200, { id: 'a1' }];
/** A try-out for now: only this address shows the +. */
const FILES = { end: '#files' };
const park = () => ({ name: 'park “1”.jpg', type: 'image/jpeg', data: new Blob(['a park']) });

test('a file goes in the folder “Soba files” in your own Drive, and nobody gets invited', async () => {
  const { asked, g } = made(NUMBER, [200, { files: [] }], [200, { id: 'f1' }], FINE, [200, { ids: ['a2'] }], FINE);
  assert.equal(await g.saveFile(park()), 'https://drive.google.com/file/d/a1/view');
  assert.deepEqual(JSON.parse(asked[2][2].body), { name: 'Soba files', mimeType: 'application/vnd.google-apps.folder', appProperties: { soba: 'files' } });
  const words = await asked[3][2].body.text();
  assert.ok(words.includes('{"id":"a1","name":"park “1”.jpg","parents":["f1"]}') && words.includes('Content-Type: image/jpeg\r\n\r\na park\r\n--'));
  await g.saveFile(park()); assert.equal(asked.length, 6, 'the folder is known now');
  assert.ok(asked.every(([, url, { headers }]) => url.startsWith('https://www.googleapis.com/') && !url.includes('permissions') && headers.Authorization === 'Bearer made-up'));
});
test('the answer got lost? Then the next try never makes a second copy', async () => {
  const { asked, g } = made(NUMBER, FOLDER, [500, {}], [409, {}]), file = park();
  await assert.rejects(g.saveFile(file), /isn’t saved yet/);
  assert.equal(await g.saveFile(file), 'https://drive.google.com/file/d/a1/view');
  assert.ok((await asked[3][2].body.text()).includes('"id":"a1"'));
});
test('every “no” from Drive is about the file, and never closes your sheet', async () => {
  for (const [status, body, words, mark] of [[401, {}, /it’s you/, 'keyEnded'], [403, { error: { errors: [{ reason: 'storageQuotaExceeded' }] } }, /Drive is full/], [403, {}, /isn’t saved yet/], [404, {}, /isn’t saved yet/]]) {
    const { g } = made(NUMBER, FOLDER, [status, body]);
    await assert.rejects(g.saveFile(park()), (e) => words.test(e.message) && !e.wrongSheet && !e.notShared && !e.unclear && (!mark || e[mark]));
  }
  const { asked, g } = made(NUMBER, FOLDER, [404, {}], [200, { files: [{ id: 'f2' }] }], FINE), file = park();
  await assert.rejects(g.saveFile(file)); await g.saveFile(file);
  assert.ok((await asked[4][2].body.text()).includes('"parents":["f2"]'), 'the folder was gone, so it looks for it again');
});

const drop = (p, ...names) => p.run((list) => { const t = new DataTransfer(); for (const n of list) t.items.add(new File([`made up: ${n}`], n, { type: 'text/plain' })); document.querySelector('.talk').dispatchEvent(new DragEvent('drop', { dataTransfer: t, bubbles: true, cancelable: true })); }, names);
const count = (p, n) => p.until((k) => document.querySelectorAll('.file').length === k, n);
const files = async () => (await (await fetch(`${address}/pretend/files`)).json()).filter((f) => f.parents);
const send = (p) => p.run(() => document.querySelector('.talk .send').click());

test('a try-out for now: only the address with #files shows the +, and nothing else changes', { skip }, async () => {
  const look = (p) => p.run(() => [document.querySelectorAll('.plus, .shelf').length, document.querySelectorAll('.talk textarea, .talk .send').length]);
  for (const open of [demo, signedIn]) for (const end of ['', '#file', '#look-files']) {
    const p = await open({ end }); assert.deepEqual(await look(p), [0, 2], `${open.name} ${end}`);
    await drop(p, 'park.txt'); assert.equal(await paste(p, {}, 'park.png'), true, 'the browser does what it always does'); await p.wait(200); await count(p, 0); await p.close();
  }
  const p = await demo({ real: true, ...FILES }); assert.deepEqual(await look(p), [2, 2], 'the real page, too');
  await p.tap('Hall', '.tabs'); await p.wait(300); await p.tap('Home', '.tabs'); await p.wait(300); assert.deepEqual(await look(p), [2, 2], 'also after you looked around');
});
test('your files are saved first, then your words go out with their links', { skip }, async () => {
  const p = await signedIn(FILES);
  await drop(p, 'picnic 🍱.txt', 'noodles.txt'); await count(p, 2);
  await p.tap('What do you need?'); await p.type('Which one is nicer?'); await send(p);
  await p.sees('Sent to the team'); await count(p, 0);
  const all = await files(); assert.deepEqual(all.map((f) => [f.name, f.type, f.size]), [['picnic 🍱.txt', 'text/plain', 24], ['noodles.txt', 'text/plain', 20]]);
  const wish = (await sheet()).Out[2].at(-1);
  assert.equal(wish, `Which one is nicer?\n📎 picnic 🍱.txt\nhttps://drive.google.com/file/d/${all[0].id}/view\n📎 noodles.txt\nhttps://drive.google.com/file/d/${all[1].id}/view`);
  assert.deepEqual(p.errors, []);
});
test('not saved? Then your words and your files both stay, and the next try makes no copy', { skip }, async () => {
  const p = await signedIn(FILES), before = (await sheet()).Out[2].length;
  await drop(p, 'park.txt'); await count(p, 1);
  await p.tap('What do you need?'); await p.type('Look at this');
  await tell('trouble', { kind: 'sick', saving: true }); await send(p); await p.sees('isn’t saved yet');
  assert.equal(await typed(p), 'Look at this'); await count(p, 1); assert.equal((await sheet()).Out[2].length, before);
  await tell('trouble', { kind: 'lost' }); await send(p); await p.sees('No connection right now'); await count(p, 1);
  await tell('trouble', null); await p.wait(300); await send(p); await count(p, 0); await p.sees('Sent to the team');
  assert.equal((await files()).length, 1); assert.equal((await sheet()).Out[2].length, before + 1);
});
test('you go to another page while a file is saved: it still goes out, one time, like words without a file', { skip }, async () => {
  const p = await signedIn(FILES), before = (await sheet()).Out[2].length;
  await drop(p, 'slow.txt'); await count(p, 1); await p.tap('What do you need?'); await p.type('Later');
  await tell('trouble', { kind: 'slow', ms: 500 }); await send(p); await p.sees('Saving slow.txt'); await p.tap('Hall', '.tabs');
  await p.sees('Sent to the team'); await tell('trouble', null); await p.wait(300);
  const wishes = (await sheet()).Out[2]; assert.equal(wishes.length, before + 1); assert.match(wishes.at(-1), /^Later\n📎 slow\.txt\nhttps:\/\/drive\.google\.com\/file\/d\/[^\n]+$/);
  await p.tap('Home', '.tabs'); await p.wait(400); assert.equal(await typed(p), ''); await count(p, 0); assert.equal((await files()).length, 1); assert.deepEqual(p.errors, []);
});
test('you write something else while a file is saved: then it all waits in the box, and “Saving…” ends', { skip }, async () => {
  const p = await signedIn(FILES), before = (await sheet()).Out[2].length;
  await drop(p, 'slow.txt'); await count(p, 1); await p.tap('What do you need?'); await p.type('Later');
  await tell('trouble', { kind: 'slow', ms: 500 }); await send(p); await p.sees('Saving slow.txt'); await p.tap('Hall', '.tabs'); await p.wait(200); await p.tap('Home', '.tabs');
  await p.tap('What do you need?'); await p.type(' today'); await p.until(() => !document.querySelector('.talk .send').disabled); await tell('trouble', null); await p.wait(300);
  assert.equal(await typed(p), 'Later today'); await count(p, 1); assert.equal((await sheet()).Out[2].length, before); assert.equal(await p.run(() => document.body.innerText.includes('Saving slow.txt')), false);
  await send(p); await p.sees('Sent to the team'); assert.match((await sheet()).Out[2].at(-1), /^Later today\n📎 slow\.txt\n/); assert.equal((await files()).length, 1);
});
test('you stay on Home and change your words while a file is saved: nothing goes out until you tap Send again', { skip }, async () => {
  const all = (p) => p.run(() => document.querySelector('.talk textarea').select());
  for (const [first, change, last] of [['', (p) => p.type('New words'), 'New words'], ['Later', (p) => p.type(' today'), 'Later today'], ['Later', async (p) => { await all(p); await p.type('Something else'); }, 'Something else'], ['Later', async (p) => { await all(p); await p.type('Later'); }, '']]) {
    const p = await signedIn(FILES), before = (await sheet()).Out[2].length, saved = (await files()).length;
    await drop(p, 'slow.txt'); await count(p, 1); await p.tap('What do you need?'); if (first) await p.type(first);
    await tell('trouble', { kind: 'slow', ms: 500 }); await send(p); await p.sees('Saving slow.txt'); await change(p);
    if (last) { // Not the same words as in the moment you tapped Send.
      await p.sees('You changed your words. Tap the send button once more.'); await tell('trouble', null); await p.wait(300);
      assert.equal(await typed(p), last); await count(p, 1); assert.equal((await sheet()).Out[2].length, before, last); await send(p);
    }
    await p.sees('Sent to the team'); await count(p, 0); await tell('trouble', null);
    const wishes = (await sheet()).Out[2]; assert.equal(wishes.length, before + 1); assert.equal(wishes.at(-1).split('\n')[0], last || first); assert.equal((await files()).length, saved + 1, 'saved one time');
    assert.equal(await typed(p), ''); assert.deepEqual(p.errors, []); await p.close();
  }
});

/** Pastes like an app does it: a list of kinds with their words, and the names of files. */
const paste = (p, words, ...names) => p.run((all, list) => { const t = new DataTransfer(); for (const [kind, w] of Object.entries(all)) t.setData(kind, w); for (const n of list) t.items.add(new File(['made up'], n, { type: 'image/png' })); return document.querySelector('.talk textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true })); }, words, names);
test('words with a picture of them, like from Excel, are pasted as words. A copied picture comes in as a picture', { skip }, async () => {
  const p = await demo(FILES), html = '<table><tr><td>Eggs</td></tr></table>';
  assert.equal(await paste(p, { 'text/plain': 'Eggs', 'text/html': html }, 'image.png'), true, 'the browser pastes the words by itself'); await count(p, 0);
  assert.equal(await paste(p, { 'text/plain': 'Eggs' }), true); await count(p, 0);
  assert.equal(await paste(p, { 'text/html': '<img src="noodles.png">' }, 'noodles.png'), false); await count(p, 1);
  assert.equal(await paste(p, { 'text/plain': 'park.png' }, 'park.png'), false, 'some computers add the name of the file'); await count(p, 2);
});
test('picked files wait for you when you go to Hall and back, and they’re gone after signing out', { skip }, async () => {
  const p = await signedIn(FILES);
  await drop(p, 'park.txt', 'lake.txt'); await count(p, 2);
  await p.tap('Hall', '.tabs'); await p.wait(400); await p.tap('Home', '.tabs'); await count(p, 2);
  await p.run(() => document.querySelector('.file .off').click()); await count(p, 1); assert.ok(await p.run(() => document.querySelector('.file').innerText.includes('lake.txt')));
  assert.equal(await p.run(() => JSON.stringify(localStorage).includes('lake')), false, 'nothing about them is kept in the browser');
  await p.tap('More', '.tabs'); await p.tap('Sign out'); await p.sees('These files aren’t sent yet, and signing out forgets them: lake.txt'); await p.tap('Sign out', 'dialog'); await p.sees('Just look around');
  await p.tap('Open my Soba'); await p.tap('Taro'); await p.tap('My Soba'); await p.sees('3 things for you'); await count(p, 0);
});
test('two clicks on the same x take out one file, not two', { skip }, async () => {
  const p = await demo(FILES);
  await drop(p, 'a.txt', 'b.txt', 'c.txt'); await count(p, 3);
  await p.run(() => { const x = document.querySelector('.file .off'); x.click(); x.click(); }); await p.wait(200);
  assert.deepEqual(await p.run(() => [...document.querySelectorAll('.filename')].map((e) => e.innerText)), ['b.txt', 'c.txt']);
});
test('back on Home while a file is still being saved: you see it waiting, and then it goes out', { skip }, async () => {
  const p = await signedIn(FILES), before = (await sheet()).Out[2].length;
  await drop(p, 'slow.txt'); await count(p, 1); await tell('trouble', { kind: 'slow', ms: 500 }); await send(p); await p.wait(100);
  await p.tap('Hall', '.tabs'); await p.wait(300); await p.tap('Home', '.tabs'); await count(p, 1);
  assert.deepEqual(await p.run(() => [document.querySelector('.plus input').disabled, document.querySelector('.talk .send').disabled]), [true, true]);
  await count(p, 0); await p.sees('Sent to the team'); await tell('trouble', null);
  assert.equal(await p.run(() => document.querySelector('.plus input').disabled), false); assert.equal(await typed(p), ''); assert.equal((await files()).length, 1);
  const wishes = (await sheet()).Out[2]; assert.equal(wishes.length, before + 1); assert.match(wishes.at(-1), /^📎 slow\.txt\nhttps:/);
});
test('a file without a size, or one that is too big, stays out', { skip }, async () => {
  const p = await demo(FILES);
  for (const size of [undefined, NaN, 10 * 1024 * 1024 + 1]) {
    await p.run((n) => { const f = new File(['x'], 'odd.txt'); Object.defineProperty(f, 'size', { value: n === null ? NaN : n }); const e = new ClipboardEvent('paste', { bubbles: true, cancelable: true }); Object.defineProperty(e, 'clipboardData', { value: { files: [f], types: ['Files'], getData: () => '' } }); document.querySelector('.talk textarea').dispatchEvent(e); }, size);
    await p.sees('odd.txt is too big'); await count(p, 0);
  }
});
