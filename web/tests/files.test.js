// Photos and files next to your words, with a pretend Google Drive. Every file in here is made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GoogleSheets } from '../js/google.js';
import { address, count, demo, drop, files, send, sheet, signedIn, skip, tell, typed } from './kitchen.mjs';

/** Google's answers, one after the other, and a list of what Soba asked. */
function made(...answers) {
  const asked = [], net = async (url, more) => { asked.push([more.method, url, more]); const answer = answers.shift(); if (!answer) throw new TypeError('no net'); const [status, body, head] = answer; return { ok: status === 200, status, headers: new Headers(head), json: async () => body }; };
  return { asked, g: new GoogleSheets('one', () => 'made-up', net) };
}
const NUMBER = [200, { ids: ['a1'] }], FOLDER = [200, { files: [{ id: 'f1' }] }], FINE = [200, { id: 'a1' }], UP = 'https://www.googleapis.com/upload/drive/v3/files?', START = [200, {}, { Location: `${UP}uploadType=resumable&upload_id=u1` }];
/** You tapped Send, and a file is still on its way. */
const WAITS = 'Uploading… Then it goes out by itself.';
const park = (size) => ({ name: 'park “1”.jpg', type: 'image/jpeg', data: new Blob([size ? 'x'.repeat(size) : 'a park']) });
const ready = async (g, file) => { await g.bringFile(file); return file; };

test('a file goes in the folder “Soba files” in your own Drive, and nobody gets invited', async () => {
  const { asked, g } = made(NUMBER, [200, { files: [] }], [200, { id: 'f1' }], FINE, [200, { ids: ['a2'] }], FINE), file = await ready(g, park());
  assert.equal(file.link, 'https://drive.google.com/file/d/a1/view'); assert.equal(asked.length, 1, 'only its number: a small file goes up with your words'); await g.saveFile(file);
  assert.deepEqual(JSON.parse(asked[2][2].body), { name: 'Soba files', mimeType: 'application/vnd.google-apps.folder', appProperties: { soba: 'files' } });
  const words = await asked[3][2].body.text();
  assert.ok(words.includes('{"id":"a1","name":"park “1”.jpg","parents":["f1"]}') && words.includes('Content-Type: image/jpeg\r\n\r\na park\r\n--'));
  await g.saveFile(await ready(g, park())); assert.equal(asked.length, 6, 'the folder is known now');
  assert.ok(asked.every(([, url, { headers }]) => url.startsWith('https://www.googleapis.com/') && !url.includes('permissions') && headers.Authorization === 'Bearer made-up'));
});
test('a big file goes up in pieces. The last one waits for Send, so before that it’s no file in your Drive', async () => {
  const K = 262144;
  for (const [size, first] of [[K, 0], [K + 1, K], [2 * K, K], [2 * K + 9, 2 * K]]) {
    const { asked, g } = made(NUMBER, ...(first ? [FOLDER, START, [308, {}, { Range: `bytes=0-${first - 1}` }]] : []), ...(first ? [FINE] : [FOLDER, FINE])), file = await ready(g, park(size)); assert.equal(asked.length, first ? 4 : 1);
    if (first) {
      assert.deepEqual(asked[2].slice(0, 2), ['POST', `${UP}uploadType=resumable&fields=id`]); assert.deepEqual(JSON.parse(asked[2][2].body), { id: 'a1', name: 'park “1”.jpg', parents: ['f1'] }); assert.equal(asked[2][2].headers['X-Upload-Content-Length'], size);
      assert.deepEqual(asked[3].slice(0, 2), ['PUT', START[2].Location]); assert.equal(asked[3][2].headers['Content-Range'], `bytes 0-${first - 1}/${size}`); assert.equal(asked[3][2].body.size, first); assert.equal(asked[3][2].headers.Authorization, undefined, 'its long address is enough, so your key stays out of it');
    }
    await g.saveFile(file); const [, , last] = asked.at(-1); assert.equal(asked.length, first ? 5 : 3);
    if (first) { assert.equal(last.headers['Content-Range'], `bytes ${first}-${size - 1}/${size}`); assert.equal(last.body.size, size - first); }
    await g.saveFile(file); assert.equal(asked.length, first ? 5 : 3, 'it’s there, so there’s nothing to do');
  }
});
test('the pieces don’t get there, or Google answers in an odd way? Then the whole file goes up at Send', async () => {
  const big = 600000, [whole, kind] = [[200, { id: 'a1' }], (x) => x[1].includes('uploadType=multipart')];
  for (const early of [[FOLDER, [400, {}]], [FOLDER, [200, {}]], [FOLDER, [200, {}, { Location: 'https://example.com/upload/' }]], [FOLDER, START, [500, {}]], [FOLDER, START, [308, {}]], [[503, {}], FOLDER], [null, FOLDER], [FOLDER, null], [FOLDER, START, null]]) {
    const { asked, g } = made(NUMBER, ...early, whole), file = await ready(g, park(big)); await g.saveFile(file); assert.ok(kind(asked.at(-1))); assert.ok(asked.at(-1)[2].body.size > big); assert.ok(asked.every(([, url]) => url.startsWith('https://www.googleapis.com/')));
  }
  for (const last of [[404, {}], [308, {}, { Range: 'bytes=0-9' }], [500, {}]]) { const { asked, g } = made(NUMBER, FOLDER, START, [308, {}, { Range: 'bytes=0-524287' }], last, whole); await g.saveFile(await ready(g, park(big))); assert.ok(kind(asked.at(-1)), 'Google forgot the pieces'); }
  { const { asked, g } = made(NUMBER, FOLDER, START, [308, {}, { Range: 'bytes=0-524287' }], null, whole), file = await ready(g, park(big)); await assert.rejects(g.saveFile(file), /No connection/); await g.saveFile(file); assert.ok(kind(asked.at(-1)), 'no net at Send: you hear it, and the next try brings the whole file'); }
  await assert.rejects(ready(made(null).g, park(big)), /No connection/, 'without a number there is no link'); await assert.rejects(ready(made(NUMBER, FOLDER, [401, {}]).g, park(big)), (e) => e.keyEnded);
  const { asked, g } = made(NUMBER, FOLDER, START, [308, {}, { Range: 'bytes=0-262143' }], FINE); await g.saveFile(await ready(g, park(big))); assert.equal(asked.at(-1)[2].headers['Content-Range'], `bytes 262144-${big - 1}/${big}`, 'it has less than we sent, so the rest is longer');
});
test('a photo with more than 5 MB always takes the way for big files, also when the pieces didn’t get there', async () => {
  const size = 5000001, all = `bytes 0-${size - 1}/${size}`, last = (asked) => [asked.at(-1)[0], asked.at(-1)[1], asked.at(-1)[2].headers['Content-Range'], asked.at(-1)[2].body.size];
  for (const early of [[FOLDER, START, null], [FOLDER, START, [503, {}]], [null, FOLDER]]) { const { asked, g } = made(NUMBER, ...early, START, FINE), file = await ready(g, park(size)); await g.saveFile(file); assert.ok(file.saved); assert.deepEqual(last(asked), ['PUT', START[2].Location, all, size]); }
  for (const [later, count] of [[[[409, {}]], 5], [[START, [409, {}]], 6], [[[200, {}], FINE], 6], [[START, [200, {}], FINE], 7]]) { const { asked, g } = made(NUMBER, FOLDER, START, null, ...later), file = await ready(g, park(size)); await g.saveFile(file); assert.ok(file.saved, 'there already, or an odd answer'); assert.equal(asked.length, count); }
  const { asked, g } = made(NUMBER, FOLDER, START, null, START, [500, {}], START, FINE), file = await ready(g, park(size)); await assert.rejects(g.saveFile(file), /isn’t saved yet/); await g.saveFile(file); assert.deepEqual(last(asked), ['PUT', START[2].Location, all, size], 'the next try starts again');
});
test('the answer got lost? Then the next try never makes a second copy', async () => {
  const { asked, g } = made(NUMBER, FOLDER, [500, {}], [409, {}]), file = await ready(g, park());
  await assert.rejects(g.saveFile(file), /isn’t saved yet/); assert.ok(!file.saved && file.maybe, 'Google had a problem, so nobody knows');
  await g.saveFile(file); assert.ok(file.saved); assert.ok((await asked[3][2].body.text()).includes('"id":"a1"'));
});
test('only a last step without a clear answer leaves it open if your file is there', async () => {
  const PART = [308, {}, { Range: 'bytes=0-524287' }], open = async (size, ...answers) => { const { g } = made(NUMBER, ...answers), file = await ready(g, park(size)); assert.ok(!file.maybe, 'not before Send'); await assert.rejects(g.saveFile(file)); assert.ok(!file.saved); return !!file.maybe; };
  for (const [size, ...answers] of [[0, FOLDER, null], [0, FOLDER, [503, {}]], [600000, FOLDER, START, PART, null], [600000, FOLDER, START, PART, [500, {}], [403, {}]], [6e6, FOLDER, START, null, START, null]]) assert.equal(await open(size, ...answers), true, JSON.stringify(answers));
  for (const [size, ...answers] of [[0, null], [0, FOLDER, [403, {}]], [600000, FOLDER, START, PART, [404, {}], [403, {}]], [6e6, FOLDER, START, null, null], [6e6, FOLDER, START, null, START, [400, {}], [400, {}]]]) assert.equal(await open(size, ...answers), false, JSON.stringify(answers));
});
test('every “no” from Drive is about the file, and never closes your sheet', async () => {
  const FULL = { error: { errors: [{ reason: 'storageQuotaExceeded' }] } };
  for (const [status, body, words, mark] of [[401, {}, /it’s you/, 'keyEnded'], [403, FULL, /Drive is full/], [403, {}, /isn’t saved yet/], [404, {}, /isn’t saved yet/]]) {
    const { g } = made(NUMBER, FOLDER, [status, body]), file = await ready(g, park());
    await assert.rejects(g.saveFile(file), (e) => words.test(e.message) && !e.wrongSheet && !e.notShared && !e.unclear && (!mark || e[mark]));
  }
  await assert.rejects(ready(made(NUMBER, FOLDER, [403, FULL]).g, park(600000)), /Drive is full/, 'you hear it when you pick a big one, and not only at Send'); await assert.rejects(ready(made([500, {}]).g, park()), /isn’t saved yet/);
  const { asked, g } = made(NUMBER, FOLDER, [404, {}], [200, { files: [{ id: 'f2' }] }], FINE), file = await ready(g, park());
  await assert.rejects(g.saveFile(file)); await g.saveFile(file);
  assert.ok((await asked[4][2].body.text()).includes('"parents":["f2"]'), 'the folder was gone, so it looks for it again');
});

test('the folder is in the trash? Then your next photo gets a new folder, and never lands in the trash', async (t) => {
  let now = 1e12; t.mock.method(Date, 'now', () => now);
  const LOOK = 'GET https://www.googleapis.com/drive/v3/files/f1?fields=trashed', homes = async (asked) => (await Promise.all(asked.filter((a) => a[0] === 'POST' && a[1].includes('multipart')).map((a) => a[2].body.text()))).map((x) => /"parents":\["(\w+)"\]/.exec(x)[1]);
  const go = async (later, ...answers) => { now = 1e12; const { asked, g } = made(NUMBER, FOLDER, FINE, NUMBER, ...answers); await g.saveFile(await ready(g, park())); now += later; const file = await ready(g, park()), no = await g.saveFile(file).then(() => '', (e) => e.message); return { asks: asked.slice(4).map(([how, url]) => `${how} ${url}`), homes: await homes(asked), no }; };
  const soon = await go(59000, FINE); assert.deepEqual([soon.asks.length, soon.homes], [1, ['f1', 'f1']], 'a moment ago it was fine, so nobody asks again');
  const fine = await go(61000, [200, { trashed: false }], FINE); assert.deepEqual([fine.asks[0], fine.asks.length, fine.homes], [LOOK, 2, ['f1', 'f1']]);
  for (const gone of [[200, { trashed: true }], [404, {}]]) { const x = await go(61000, gone, [200, { files: [] }], [200, { id: 'f2' }], FINE); assert.deepEqual([x.asks[0], x.homes, x.no], [LOOK, ['f1', 'f2'], ''], 'you notice nothing'); }
  const late = await go(61000, null); assert.deepEqual([late.homes, late.no], [['f1'], 'No connection right now. Please try again.']);
});
test('five photos at the same time look at the folder only once, also after a while', async (t) => {
  let now = 1e12; t.mock.method(Date, 'now', () => now);
  const asked = [], g = new GoogleSheets('one', () => 'made-up', async (url) => { asked.push(url); await null; return { ok: true, status: 200, headers: new Headers(), json: async () => (url.includes('generateIds') ? { ids: [`a${asked.length}`] } : url.includes('fields=trashed') ? { trashed: true } : url.includes('/drive/v3/files?q') ? { files: [] } : { id: `new${asked.length}` }) }; });
  for (const round of [1, 2]) {
    const list = await Promise.all([1, 2, 3, 4, 5].map(() => ready(g, park()))); asked.length = 0; await Promise.all(list.map((f) => g.saveFile(f)));
    assert.deepEqual(['fields=trashed', 'appProperties', '/drive/v3/files?fields=id', 'multipart'].map((x) => asked.filter((url) => url.includes(x)).length), [round - 1, 1, 1, 5], `only one new folder, round ${round}`); now += 61000;
  }
});
test('every box for words has the +, and the address from the try-out still works', { skip }, async () => {
  const look = (p) => p.run(() => [document.querySelectorAll('.plus, .shelf').length, document.querySelectorAll('.talk textarea, .talk .send').length]);
  for (const open of [demo, signedIn]) for (const end of ['', '#files']) { const p = await open({ end }); assert.deepEqual(await look(p), [2, 2], `${open.name} ${end}`); await p.close(); }
  const p = await demo({ real: true }); assert.deepEqual(await look(p), [2, 2], 'the real page, too');
  await p.tap('Hall', '.tabs'); await p.wait(300); await p.tap('Home', '.tabs'); await p.wait(300); assert.deepEqual(await look(p), [2, 2], 'also after you looked around');
});
test('your words go out with the names and links of your files', { skip }, async () => {
  const p = await signedIn();
  await drop(p, 'picnic 🍱.txt', 'noodles.txt'); await count(p, 2);
  await p.tap('What do you need?'); await p.type('Which one is nicer?'); await send(p);
  await p.sees('Sent to the team'); await count(p, 0);
  const all = (await files()).sort((a, b) => b.size - a.size); assert.deepEqual(all.map((f) => [f.name, f.type, f.size]), [['picnic 🍱.txt', 'text/plain', 24], ['noodles.txt', 'text/plain', 20]]); // They go up at the same time, so any of them can be there first.
  const wish = (await sheet()).Out[2].at(-1);
  assert.equal(wish, `Which one is nicer?\n📎 picnic 🍱.txt\nhttps://drive.google.com/file/d/${all[0].id}/view\n📎 noodles.txt\nhttps://drive.google.com/file/d/${all[1].id}/view`);
  assert.deepEqual(p.errors, []);
});
test('not saved? Then your words and your files both stay, and the next try makes no copy', { skip }, async () => {
  const p = await signedIn();
  await drop(p, 'lake.txt'); await p.until(() => document.querySelector('.file.there')); await send(p); await p.sees('Sent to the team'); await p.until(() => !store.saving); // Now the folder is there.
  const before = (await sheet()).Out[2].length, stays = async (state) => { await p.until((k) => document.querySelector(`.file.${k}`) && !document.querySelector('.talk .send').disabled, state); assert.equal(await typed(p), 'Look at this'); await count(p, 1); assert.equal((await sheet()).Out[2].length, before); };
  await p.tap('What do you need?'); await p.type('Look at this');
  await tell('trouble', { kind: 'noNet' }); await drop(p, 'park.txt'); await p.sees('No connection right now'); await stays('not'); await send(p); await stays('not');
  await tell('trouble', { kind: 'sick', saving: true }); await send(p); await p.sees('isn’t saved yet'); await stays('there'); assert.equal((await files()).length, 1);
  await tell('trouble', { kind: 'lost' }); await send(p); await p.gone('isn’t saved yet'); await p.sees('No connection right now'); await stays('there'); assert.equal((await files()).length, 2, 'it got there, and only the answer was lost');
  await tell('trouble', null); await p.wait(300); await send(p); await count(p, 0); await p.sees('Sent to the team'); await p.until(() => !store.saving);
  assert.equal((await files()).length, 2); assert.equal((await sheet()).Out[2].length, before + 1);
});
test('you tap Send and go to another page while a file is on its way: it still goes out, one time, like words without a file', { skip }, async () => {
  const p = await signedIn(), before = (await sheet()).Out[2].length;
  await tell('trouble', { kind: 'slow', ms: 500 }); await drop(p, 'big.txt'); await count(p, 1); await p.tap('What do you need?'); await p.type('Later');
  await send(p); await p.sees(WAITS); await p.tap('Hall', '.tabs');
  await p.sees('Sent to the team'); await tell('trouble', null); await p.wait(300);
  const wishes = (await sheet()).Out[2]; assert.equal(wishes.length, before + 1); assert.match(wishes.at(-1), /^Later\n📎 big\.txt\nhttps:\/\/drive\.google\.com\/file\/d\/[^\n]+$/);
  await p.tap('Home', '.tabs'); await p.wait(400); assert.equal(await typed(p), ''); await count(p, 0); assert.equal((await files()).length, 1); assert.deepEqual(p.errors, []);
});
test('you tap Send, and then you write something else while a file is on its way: it all waits in the box, and the note about it ends', { skip }, async () => {
  const p = await signedIn(), before = (await sheet()).Out[2].length;
  await tell('trouble', { kind: 'slow', ms: 500 }); await drop(p, 'big.txt'); await count(p, 1); await p.tap('What do you need?'); await p.type('Later');
  await send(p); await p.sees(WAITS); await p.tap('Hall', '.tabs'); await p.wait(200); await p.tap('Home', '.tabs');
  await p.tap('What do you need?'); await p.type(' today'); await p.until(() => !document.querySelector('.talk .send').disabled); await tell('trouble', null); await p.wait(300);
  assert.equal(await typed(p), 'Later today'); await count(p, 1); assert.equal((await sheet()).Out[2].length, before); await p.gone(WAITS);
  await send(p); await p.sees('Sent to the team'); assert.match((await sheet()).Out[2].at(-1), /^Later today\n📎 big\.txt\n/); assert.equal((await files()).length, 1);
});
test('you stay on Home and change your words while a file is on its way: nothing goes out until you tap Send again', { skip }, async () => {
  const all = (p) => p.run(() => document.querySelector('.talk textarea').select());
  for (const [first, change, last] of [['', (p) => p.type('New words'), 'New words'], ['Later', (p) => p.type(' today'), 'Later today'], ['Later', async (p) => { await all(p); await p.type('Something else'); }, 'Something else'], ['Later', async (p) => { await all(p); await p.type('Later'); }, '']]) {
    const p = await signedIn(), before = (await sheet()).Out[2].length, saved = (await files()).length;
    await tell('trouble', { kind: 'slow', ms: 500 }); await drop(p, 'big.txt'); await count(p, 1); await p.tap('What do you need?'); if (first) await p.type(first);
    await send(p); await p.sees(WAITS); await change(p);
    if (last) { // Not the same words as in the moment you tapped Send.
      await p.sees('You changed something. Tap the send button once more.'); await tell('trouble', null); await p.wait(300);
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
  const p = await demo(), html = '<table><tr><td>Eggs</td></tr></table>';
  assert.equal(await paste(p, { 'text/plain': 'Eggs', 'text/html': html }, 'image.png'), true, 'the browser pastes the words by itself'); await count(p, 0);
  assert.equal(await paste(p, { 'text/plain': 'Eggs' }), true); await count(p, 0);
  assert.equal(await paste(p, { 'text/html': '<img src="noodles.png">' }, 'noodles.png'), false); await count(p, 1);
  assert.equal(await paste(p, { 'text/plain': 'park.png' }, 'park.png'), false, 'some computers add the name of the file'); await count(p, 2);
});
test('picked files wait for you when you go to Hall and back, and they’re gone after signing out', { skip }, async () => {
  const p = await signedIn();
  await drop(p, 'park.txt', 'lake.txt'); await count(p, 2);
  await p.tap('Hall', '.tabs'); await p.wait(400); await p.tap('Home', '.tabs'); await count(p, 2);
  await p.run(() => document.querySelector('.file .off').click()); await count(p, 1); assert.ok(await p.run(() => document.querySelector('.file').innerText.includes('lake.txt')));
  assert.equal(await p.run(() => JSON.stringify(localStorage).includes('lake')), false, 'nothing about them is kept in the browser');
  await p.tap('More', '.tabs'); await p.tap('Sign out'); await p.sees('These files aren’t sent yet, and signing out forgets them: lake.txt'); await p.tap('Sign out', 'dialog'); await p.sees('Just look around');
  await p.tap('Open my Soba'); await p.tap('Taro'); await p.tap('My Soba'); await p.sees('3 things for you'); await count(p, 0);
});
test('two clicks on the same x take out one file, not two', { skip }, async () => {
  const p = await demo();
  await drop(p, 'a.txt', 'b.txt', 'c.txt'); await count(p, 3);
  await p.run(() => { const x = document.querySelector('.file .off'); x.click(); x.click(); }); await p.wait(200);
  assert.deepEqual(await p.run(() => [...document.querySelectorAll('.filename')].map((e) => e.innerText)), ['b.txt', 'c.txt']);
});
test('back on Home while a file is still on its way: you see it waiting, and then it goes out', { skip }, async () => {
  const p = await signedIn(), before = (await sheet()).Out[2].length;
  await tell('trouble', { kind: 'slow', ms: 500 }); await drop(p, 'big.txt'); await count(p, 1); await send(p); await p.wait(100);
  await p.tap('Hall', '.tabs'); await p.wait(300); await p.tap('Home', '.tabs'); await count(p, 1);
  assert.deepEqual(await p.run(() => [document.querySelector('.plus input').disabled, document.querySelector('.talk .send').disabled]), [true, true]);
  await count(p, 0); await p.sees('Sent to the team'); await tell('trouble', null);
  assert.equal(await p.run(() => document.querySelector('.plus input').disabled), false); assert.equal(await typed(p), ''); assert.equal((await files()).length, 1);
  const wishes = (await sheet()).Out[2]; assert.equal(wishes.length, before + 1); assert.match(wishes.at(-1), /^📎 big\.txt\nhttps:/);
});
test('a file without a size, or one that is too big, stays out', { skip }, async () => {
  const p = await demo();
  for (const size of [undefined, NaN, 10 * 1024 * 1024 + 1]) {
    await p.run((n) => { const f = new File(['x'], 'odd.txt'); Object.defineProperty(f, 'size', { value: n === null ? NaN : n }); const e = new ClipboardEvent('paste', { bubbles: true, cancelable: true }); Object.defineProperty(e, 'clipboardData', { value: { files: [f], types: ['Files'], getData: () => '' } }); document.querySelector('.talk textarea').dispatchEvent(e); }, size);
    await p.sees('odd.txt is too big'); await count(p, 0);
  }
});
