// Photos and files next to your words, with a pretend Google Drive. Every file in here is made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GoogleSheets } from '../js/google.js';
import { address, sheet, signedIn, skip, tell, typed } from './kitchen.mjs';

/** Google's answers, one after the other, and a list of what Soba asked. */
function made(...answers) {
  const asked = [], net = async (url, more) => { asked.push([more.method, url, more]); const [status, body] = answers.shift(); return { ok: status === 200, status, json: async () => body }; };
  return { asked, g: new GoogleSheets('one', () => 'made-up', net) };
}
const NUMBER = [200, { ids: ['a1'] }], FOLDER = [200, { files: [{ id: 'f1' }] }], FINE = [200, { id: 'a1' }];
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

test('your files are saved first, then your words go out with their links', { skip }, async () => {
  const p = await signedIn();
  await drop(p, 'picnic 🍱.txt', 'noodles.txt'); await count(p, 2);
  await p.tap('What do you need?'); await p.type('Which one is nicer?'); await send(p);
  await p.sees('Sent to the team'); await count(p, 0);
  const all = await files(); assert.deepEqual(all.map((f) => [f.name, f.type, f.size]), [['picnic 🍱.txt', 'text/plain', 24], ['noodles.txt', 'text/plain', 20]]);
  const wish = (await sheet()).Out[2].at(-1);
  assert.equal(wish, `Which one is nicer?\n📎 picnic 🍱.txt\nhttps://drive.google.com/file/d/${all[0].id}/view\n📎 noodles.txt\nhttps://drive.google.com/file/d/${all[1].id}/view`);
  assert.deepEqual(p.errors, []);
});
test('not saved? Then your words and your files both stay, and the next try makes no copy', { skip }, async () => {
  const p = await signedIn(), before = (await sheet()).Out[2].length;
  await drop(p, 'park.txt'); await count(p, 1);
  await p.tap('What do you need?'); await p.type('Look at this');
  await tell('trouble', { kind: 'sick', saving: true }); await send(p); await p.sees('isn’t saved yet');
  assert.equal(await typed(p), 'Look at this'); await count(p, 1); assert.equal((await sheet()).Out[2].length, before);
  await tell('trouble', { kind: 'lost' }); await send(p); await p.sees('No connection right now'); await count(p, 1);
  await tell('trouble', null); await p.wait(300); await send(p); await count(p, 0); await p.sees('Sent to the team');
  assert.equal((await files()).length, 1); assert.equal((await sheet()).Out[2].length, before + 1);
});
test('you go to another page while a file is saved: nothing is lost, and nothing goes out by itself', { skip }, async () => {
  const p = await signedIn(), before = (await sheet()).Out[2].length;
  await drop(p, 'slow.txt'); await count(p, 1); await p.tap('What do you need?'); await p.type('Later');
  await tell('trouble', { kind: 'slow', ms: 500 }); await send(p); await p.wait(100); await p.tap('Hall', '.tabs');
  await p.wait(2600); await tell('trouble', null); await p.tap('Home', '.tabs'); await p.wait(400);
  assert.match(await typed(p), /^Later\n📎 slow\.txt\nhttps:\/\/drive\.google\.com\/file\/d\//); assert.equal((await sheet()).Out[2].length, before);
});
