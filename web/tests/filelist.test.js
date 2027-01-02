// “Files” in More: every file that somebody mentions in the sheet. Every file in here is made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allFiles, fileAt, filesIn, withoutFiles } from '../js/filelist.js';
import { GoogleSheets } from '../js/google.js';
import { Binned, Item, Snapshot } from '../js/sheet.js';
import { demo, files, sheet, signedIn, skip, tell, WIDE } from './kitchen.mjs';

const D = 'https://drive.google.com/file/d/', DOC = 'https://docs.google.com/document/d/abcdef';

test('a link to a file counts, a folder or a web page doesn’t', () => {
  for (const [url, id, kind] of [[`${D}a_1-b/view?usp=sharing`, 'a_1-b', 'other'], ['https://drive.google.com/open?id=a1', 'a1', 'other'], [`${DOC}/edit#gid=0`, 'abcdef', 'words'], ['https://docs.google.com/spreadsheets/u/0/d/abcdef/edit', 'abcdef', 'table'], ['https://food.example/menu%20one.pdf?x=1', 'https://food.example/menu%20one.pdf?x=1', 'paper']]) {
    const f = fileAt(url); assert.deepEqual([f?.id, f?.kind], [id, kind], url);
  }
  for (const url of ['https://drive.google.com/drive/folders/abc', 'https://food.example/', 'https://food.example/a.html', 'http://food.example/a.pdf', 'https://docs.google.com/document/d/e/2PACX/pub', 'https://drive.google.com.bad.example/file/d/a1/view', 'https://drive.google.com/open?id=%3Cb%3E', 'no link']) assert.equal(fileAt(url), null, url);
});
test('the name comes from the words around the link, and each file is there once', () => {
  const list = filesIn(`Look:\n📎 park.jpg\n${D}a1/view\nand [**Trip** plan.docx](${D}b2/view), again ${D}a1/view\n${DOC}/edit`);
  assert.deepEqual(list.map((f) => [f.id, f.name, f.kind]), [['a1', 'park.jpg', 'photo'], ['b2', 'Trip plan.docx', 'words'], ['abcdef', '', 'words']]);
  assert.deepEqual(filesIn(`[https://bank.example/x.pdf](https://bad.example/y.pdf)`).map((f) => [f.name, f.site]), [['y.pdf', 'bad.example']], 'a false name never hides the real place');
  assert.deepEqual(filesIn(`1) cat.wav (voice, 3 MB): ${D}c1/view\n“tea.mp3”、${D}c2/view\nSee v1.2 of it: ${D}c3/view\nlist.pdf is not here: ${DOC}/edit`).map((f) => [f.name, f.kind]), [['cat.wav', 'sound'], ['tea.mp3', 'sound'], ['', 'other'], ['list.pdf', 'paper']]);
  assert.deepEqual(filesIn(`See https://x.example/y.pdf and ${D}a1/view\n猫の写真.jpg：${D}a2/view\nmenu.pdf ${D}a3/view, tea.mp3 ${D}a4/view、${D}a5/view`).map((f) => f.name), ['y.pdf', '', '猫の写真.jpg', 'menu.pdf', 'tea.mp3', ''], 'a name belongs to one link only');
  assert.deepEqual(filesIn('📎 Mochi, look at 52', { own: true }), []);
  assert.deepEqual(filesIn('📎 lake.txt', { own: true }).map((f) => [f.name, f.url]), [['lake.txt', '']]);
  assert.deepEqual(filesIn('📎 lake.txt'), []);
});
test('your words stand alone, and the file has its own card', () => {
  assert.equal(withoutFiles(`Which one?\n📎 park.jpg\n${D}a1/view`), 'Which one?');
  assert.equal(withoutFiles(`📎 park.jpg\n${D}a1/view`), '📎 park.jpg'); assert.equal(withoutFiles(`📎 park.jpg\n${D}a1/view`, false), '', 'a reply needs no title'); assert.equal(withoutFiles(`Blue\n📎 park.jpg\n${D}a1/view`, false), 'Blue');
  assert.equal(withoutFiles(`See ${D}a1/view`), `See ${D}a1/view`);
  for (const [text, rest] of [[`Here you go:\n\n📎 park.jpg\n${D}a1/view\n\nDo you like it?`, 'Here you go:\n\nDo you like it?'], [`One\n📎 park.jpg\n${D}a1/view\n📎 lake.jpg\n${D}b1/view\nTwo`, 'One\nTwo'], ['One\n\n\nTwo', 'One\n\n\nTwo'], [`📎 Call Mom\nSee ${D}a1/view`, `📎 Call Mom\nSee ${D}a1/view`]]) assert.equal(withoutFiles(text, false), rest);
  const own = '📎 Our sheet\nhttps://docs.google.com/spreadsheets/d/my-soba/edit'; assert.equal(withoutFiles(own, false, 'my-soba'), own, 'your own sheet has no card, so its link stays'); assert.equal(withoutFiles(own, false, 'another'), '');
});
test('all files: open things first, then the newest, with who and when', () => {
  const s = new Snapshot();
  s.bros = [{ name: 'Mochi' }, { name: 'Pipi' }];
  s.items.Out = [new Item('Out', 3, [`Nice?\n📎 park.jpg\n${D}a1/view`, `Yes!\n${D}m1/view\n— Mochi\n\n[List.pdf](${D}p1/view)\n— Pipi`, ''])];
  s.hall = [{ time: '2030-01-02 09:00 JST', from: 'Pipi', to: 'Mochi', text: `Old one ${D}h1/view` }, { time: '2030-01-04 09:00 JST', from: 'Pipi', to: 'Mochi', text: `[Card.png](${D}h2/view), and ${D}a1/view, and the sheet https://docs.google.com/spreadsheets/d/my-soba/edit` }];
  s.bin = [new Binned(2, '2030-01-03 10:00 JST', `Out | Your request: Tea?\n📎 tea.txt\n${D}t1/view | Agent’s answer: Fine | Your reply: `)];
  assert.deepEqual(allFiles(s, 'my-soba', 'You').map((f) => [f.id, f.name, f.from, f.time.slice(0, 10)]), [['a1', 'park.jpg', 'You', '2030-01-04'], ['m1', '', 'Mochi', ''], ['p1', 'List.pdf', 'Pipi', ''], ['h2', 'Card.png', 'Pipi', '2030-01-04'], ['t1', 'tea.txt', 'You', '2030-01-03'], ['h1', '', 'Pipi', '2030-01-02']]);
});
test('only a photo of a normal size is loaded, and only with your own key', async () => {
  for (const [about, calls] of [[{ mimeType: 'image/png', size: '9' }, 2], [{ mimeType: 'image/svg+xml', size: '9' }, 1], [{ mimeType: 'text/html', size: '9' }, 1], [{ mimeType: 'image/png', size: '99999999' }, 1], [{ mimeType: 'image/png' }, 1], [{ mimeType: 'image/png', size: '9', trashed: true }, 1]]) {
    const asked = [], g = new GoogleSheets('one', () => 'made-up', async (url, more) => { if (!url.includes('/files?q=')) asked.push([url, more]); return { ok: true, status: 200, json: async () => about, blob: async () => 'a photo' }; });
    assert.equal(await g.photo('a/1'), calls === 2 ? 'a photo' : null); assert.equal(asked.length, calls);
    assert.ok(asked.every(([url, more]) => url.startsWith('https://www.googleapis.com/drive/v3/files/a%2F1?') && more.method === 'GET' && more.headers.Authorization === 'Bearer made-up'));
  }
});
test('a big photo has enough time, also on a very slow net', async (t) => {
  const times = []; t.mock.method(AbortSignal, 'timeout', (ms) => { times.push(Math.round(ms / 1000)); return new AbortController().signal; });
  for (const size of ['40000', '2400000', '10000000']) await new GoogleSheets('one', () => 'made-up', async () => ({ ok: true, status: 200, json: async () => ({ mimeType: 'image/jpeg', size }), blob: async () => 'a photo' })).photo('a1');
  assert.deepEqual(times, [25, 60, 62, 25, 60, 180, 25, 60, 560], 'a short look for “Soba pictures”, then a question about the photo, then the photo');
});

const count = (p, n) => p.until((k) => document.querySelectorAll('.file').length === k, n);
const send = (p) => p.run(() => document.querySelector('.talk .send').click());
test('not Soba’s photo means no photo, but a bad moment means: ask again', async () => {
  const g = (status) => new GoogleSheets('one', () => 'made-up', async () => ({ ok: false, status, json: async () => ({}) }));
  for (const status of [403, 404]) assert.equal(await g(status).photo('a1'), null);
  for (const status of [401, 429, 500]) await assert.rejects(g(status).photo('a1'));
});
/** One small made-up picture: 1 × 1, a PNG. And Google's answers, one after the other: a number and its words. */
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const team = (...answers) => { const asked = [], g = new GoogleSheets('one', () => 'made-up', async (url, more) => { asked.push([more.method, decodeURIComponent(url).replaceAll('+', ' '), more]); const x = answers.shift(); if (!x) throw new TypeError('no net'); const [status, body] = x; return { ok: status === 200, status, headers: new Headers(), json: async () => body, text: async () => JSON.stringify(body) }; }); return { asked, g }; };
const CLOSED = [404, {}], ALBUM = [200, { files: [{ id: 'album' }] }], NONE = [200, { files: [] }], tabs = (...names) => [200, { sheets: names.map((title) => ({ properties: { title } })) }], cells = (...list) => [200, { valueRanges: [{ values: list.map((x) => (x === '' ? [] : [x])) }] }];
const LOOK = "GET https://www.googleapis.com/drive/v3/files?q=mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and 'me' in owners and appProperties has { key='soba' and value='pictures' }&fields=files(id)&pageSize=1&orderBy=createdTime", TABS = 'GET https://sheets.googleapis.com/v4/spreadsheets/album?fields=sheets.properties.title', READ = (id) => `GET https://sheets.googleapis.com/v4/spreadsheets/album/values:batchGet?ranges='${id}'!A1:A30`, FILE = (id) => `GET https://www.googleapis.com/drive/v3/files/${id}?fields=mimeType,size,trashed`;
const lines = (asked) => asked.splice(0).map(([how, url]) => `${how} ${url}`);
test('a picture that one of your AIs put in “Soba pictures” for you: one tab for each, and a big one goes on in the next boxes', async () => {
  const { asked, g } = team(ALBUM, tabs('Sheet1', 'lake-1', 'lake-2'), cells(DOT), cells(DOT.slice(0, 50), DOT.slice(50, 90), `${DOT.slice(90)}\n`)), blob = await g.photo('lake-1');
  assert.equal(blob.type, 'image/png'); assert.equal(Buffer.from(await blob.arrayBuffer()).toString('base64'), DOT.split(',')[1]); assert.deepEqual(lines(asked), [LOOK, TABS, READ('lake-1')], 'your Drive isn’t asked for the file at all');
  assert.equal((await g.photo('lake-2')).size, blob.size, 'in three boxes'); assert.deepEqual(lines(asked), [READ('lake-2')], 'the names of the tabs are known for the whole card');
  const big = `data:image/webp;base64,${'A'.repeat(1_400_000)}`; assert.equal((await team(ALBUM, tabs('big'), cells(...big.match(/.{1,50000}/g))).g.photo('big')).size, 1_050_000);
});
test('looking at a photo never makes anything in your Drive, and without “Soba pictures” it asks for it only once a minute', async (t) => {
  let now = 1e12; t.mock.method(Date, 'now', () => now); const { asked, g } = team(NONE, CLOSED, CLOSED, NONE, CLOSED, ALBUM, tabs('a4'), cells(DOT), tabs('x'));
  for (const id of ['a1', 'a2']) assert.equal(await g.photo(id), null); assert.deepEqual(lines(asked), [LOOK, FILE('a1'), FILE('a2')]);
  now += 60000; assert.equal(await g.photo('a3'), null); assert.deepEqual(lines(asked), [LOOK, FILE('a3')]); now += 60000; assert.ok(await g.photo('a4')); assert.deepEqual(lines(asked), [LOOK, TABS, READ('a4')]);
});
test('your own photo never waits for “Soba pictures”: no net for that one question, or Google says no? Then it still comes', async () => {
  for (const bad of [[[500, {}]], [[403, {}]], [null], [ALBUM, [429, {}]], [ALBUM, [404, {}]], [ALBUM, tabs('another')]]) {
    const answers = [...bad, [200, { mimeType: 'image/jpeg', size: '9' }]], g = new GoogleSheets('one', () => 'made-up', async () => { const x = answers.length ? answers.shift() : [200, {}]; if (!x) throw new TypeError('no net'); const [status, body] = x; return { ok: status === 200, status, json: async () => body, text: async () => JSON.stringify(body), blob: async () => 'my photo' }; }); assert.equal(await g.photo('mine'), 'my photo');
  }
  const { g } = team(ALBUM, tabs('a1'), null, cells(DOT)); await assert.rejects(g.photo('a1'), 'no net in the middle'); assert.ok(await g.photo('a1'), 'the next time it’s there');
});
test('anything that isn’t a real picture never counts: an SVG, a web address, a formula, half of the letters', async () => {
  for (const words of ['', 'https://example.com/a.png', 'data:image/svg+xml;base64,AAAA', 'data:text/html;base64,AAAA', DOT.slice(0, -5), `${DOT}<b>`, '=IMAGE("x")', 'data:image/png;base64,', '#REF!']) assert.equal(await team(ALBUM, tabs('a1'), cells(words), CLOSED).g.photo('a1'), null, words);
  for (const empty of [{}, { valueRanges: [{}] }]) assert.equal(await team(ALBUM, tabs('a1'), [200, empty], CLOSED).g.photo('a1'), null);
});
test('Soba offers its own sheet for the pictures as long as there is none, and makes it only after your tap', async () => {
  for (const [answers, yes] of [[[NONE], true], [[ALBUM, tabs()], false]]) assert.equal(await team(...answers).g.wantsPictures(), yes);
  const { asked, g } = team(NONE, CLOSED, NONE, [200, { files: [{ id: 'f1' }] }], [200, { id: 'album' }], ALBUM, tabs('a1'), cells(DOT)); await g.photo('a1'); lines(asked); await g.makePictures();
  assert.deepEqual([asked[2][0], JSON.parse(asked[2][2].body)], ['POST', { name: 'Soba pictures', parents: ['f1'], mimeType: 'application/vnd.google-apps.spreadsheet', appProperties: { soba: 'pictures' } }]); assert.ok(asked.every(([, url]) => !url.includes('permissions')), 'nobody gets invited');
  assert.ok(await g.photo('a1'), 'and it counts at once');
  const slow = team(NONE, [200, { files: [{ id: 'f1' }] }], [200, { id: 'album' }], NONE, tabs('a1'), cells(DOT)); await slow.g.makePictures(); assert.ok(await slow.g.photo('a1'), 'Google’s list doesn’t have the new one yet, but Soba knows its number');
  const two = team(ALBUM, tabs()); await two.g.makePictures(); assert.ok(two.asked.every(([how]) => how === 'GET'), 'another window made it already'); for (const bad of [null, [500, {}]]) await assert.rejects(team(NONE, [200, { files: [{ id: 'f1' }] }], bad).g.makePictures());
});

const photo = (p) => p.run(async () => {
  const c = Object.assign(document.createElement('canvas'), { width: 40, height: 30 }), x = c.getContext('2d'); x.fillStyle = '#0a0'; x.fillRect(0, 0, 40, 30);
  const blob = await new Promise((ok) => { c.toBlob(ok, 'image/png'); }), t = new DataTransfer(); t.items.add(new File([blob], 'park.png', { type: 'image/png' }));
  document.querySelector('.talk').dispatchEvent(new DragEvent('drop', { dataTransfer: t, bubbles: true, cancelable: true }));
});

test('a photo you sent is in Files, and its little window shows the photo itself', { skip }, async () => {
  const p = await signedIn();
  await photo(p); await count(p, 1); await p.tap('What do you need?'); await p.type('Is this a good place?'); await send(p); await count(p, 0);
  await p.tap('More', '.tabs'); await p.tap('Files'); await p.sees('park.png'); await p.tap('park.png');
  await p.until(() => { const c = document.querySelector('.onefile canvas'); return c?.width === 40 && c.getContext('2d').getImageData(20, 15, 1, 1).data[1] > 150; });
  const links = await p.run(() => [...document.querySelectorAll('.acts a')].map((a) => [a.innerText, a.href, a.rel]));
  assert.match(links[0][1], /^https:\/\/drive\.google\.com\/file\/d\/file-[\w-]+\/view$/); assert.equal(links[1][0], 'Download'); assert.ok(links.every((l) => l[2] === 'noopener noreferrer'));
});
for (const [where, how] of [['a phone', {}], ['a small phone', { width: 375, height: 667 }], ['a computer', WIDE]]) test(`a tall photo on ${where}: its name and every button fit on the screen, too`, { skip }, async () => {
  const p = await signedIn(how), now = await sheet(), col = 1 + now.Out[2].findIndex((x, i) => i > 1 && x);
  await p.run(() => { store.photo = () => new Promise((ok) => { const c = Object.assign(document.createElement('canvas'), { width: 900, height: 1600 }); c.getContext('2d').fillRect(0, 0, 900, 1600); c.toBlob(ok); }); });
  await tell('friend', { tab: 'Out', row: 4, col, value: 'Here it is.\n📎 tower.jpg\nhttps://drive.google.com/file/d/tower/view\n— Pipi' }); await p.run(() => store.refresh());
  if (how !== WIDE) await p.tap('More', '.tabs');
  await p.tap('Files'); await p.tap('tower.jpg'); await p.until(() => document.querySelector('.onefile canvas')); await p.wait(400);
  const { photo, name, acts, end, tall } = await p.run(() => { const at = (x) => { const r = document.querySelector(x)?.getBoundingClientRect(); return r && [r.top, r.bottom]; }; return { photo: at('.onefile canvas'), name: at('.onefile h2'), acts: at('.acts'), end: at('.onefile'), tall: innerHeight }; });
  assert.ok(photo[1] - photo[0] >= 200 && photo[1] <= name[0] && name[1] < acts[0], 'the photo, its name, the buttons');
  assert.ok(acts[1] < end[1], 'the buttons are inside the window'); assert.ok(end[0] >= 44 && tall - end[1] >= 44, `room to tap above and below it: ${end[0]} and ${tall - end[1]}`);
  const looks = await p.run(() => [...document.querySelectorAll('.act')].map((a) => [a.offsetWidth, a.offsetHeight, a.offsetTop].join())); assert.equal(looks.length, 3); assert.equal(new Set(looks).size, 1, 'next to each other, and all alike');
});
for (const [where, how] of [['on a phone', {}], ['on a computer', WIDE]]) test(`${where}: a file in an answer has a small card, it opens in a little window, and the answer waits below`, { skip }, async () => {
  const p = await signedIn(how);
  const row = (await sheet()).Out, col = 1 + row[2].findIndex((x, i) => i > 1 && x), at = (r, value) => tell('friend', { tab: 'Out', row: r, col, value });
  await at(3, `Which list?\n📎 park.png\n${D}a1/view`); await at(4, `Here you go.\n[Shopping list.pdf](${D}s1/view)\n— Pipi`); await at(5, '');
  await p.run(() => store.refresh()); await p.tap('Which list?'); await p.sees('Here you go.');
  assert.deepEqual(await p.run(() => [...document.querySelectorAll('.filecard')].map((e) => e.innerText.trim())), ['park.png', 'Shopping list.pdf']);
  assert.equal(await p.run(() => document.querySelector('.you').innerText.includes('drive.google')), false, 'the card says it already');
  await p.wait(650); // A fresh page waits a moment, so a double tap never opens something.
  await p.run(() => [...document.querySelectorAll('.filecard')].at(-1).click()); await p.sees('Download'); assert.ok(await p.run(() => document.querySelector('.onefile svg')), 'not a photo, so a small sign');
  assert.equal(await p.run(() => document.body.innerText.includes('Soba can’t show')), false, 'only a photo needs these words');
  await p.tap('Close'); await shut(p); await p.sees('Here you go.');
  // A friend's photo: Google shows it to you, but not to Soba. So Soba offers a way.
  await p.wait(650); await p.run(() => document.querySelector('.filecard').click()); await p.sees('Show my AIs’ pictures here');
});
test('on a computer the first card is open by itself: its photo opens on top of it, and your list and the card stay', { skip }, async () => {
  const p = await signedIn(WIDE), row = (await sheet()).In, col = 1 + row[2].findIndex((x, i) => i > 1 && x);
  await tell('friend', { tab: 'In', row: 4, col, value: `Look:\n📎 bowl.png\n${D}bowl-1/view\nNice?` }); await p.run(() => store.refresh()); await p.sees('bowl.png'); await p.wait(650);
  const first = () => p.run(() => document.querySelector('.reading h1, .reading .big')?.innerText); const title = await first();
  await p.run(() => document.querySelector('.filecard').click()); await p.sees('Download'); assert.equal(await first(), title, 'the card stays below it'); assert.ok(await p.run(() => document.querySelector('.list')), 'and so does the list');
  await p.tap('Close'); await shut(p); assert.equal(await first(), title); assert.ok(await p.run(() => document.querySelector('.filecard')));
  await p.tap('Files'); await p.tap('bowl.png'); await p.sees('Download'); await p.tap('Close'); await shut(p); assert.ok(await p.run(() => document.querySelector('.filerow'))); assert.deepEqual(own(p), []);
});
/** The browser writes down every “no” from Google. For a friend's picture one is normal: the file isn't Soba's. */
const own = (p) => p.errors.filter((e) => !/404 .*\/files\/(?:bowl-1|friends-\w+)\?/.test(e));
const shut = (p) => p.until(() => !document.querySelector('.onefile'));
/** An answer with a photo and a PDF, long enough to scroll. */
const answer = async (how) => {
  const p = await signedIn(how), col = 1 + (await sheet()).Out[2].findIndex((x, i) => i > 1 && x), at = (r, value) => tell('friend', { tab: 'Out', row: r, col, value });
  await p.run(() => { store.photo = () => { const c = Object.assign(document.createElement('canvas'), { width: 400, height: 300 }); c.getContext('2d').fillRect(0, 0, 400, 300); return new Promise((ok) => { c.toBlob(ok); }); }; });
  await at(3, 'Which bowl?'); await at(4, `${'A long story about a bowl.\n\n'.repeat(30)}📎 bowl.png\n${D}bowl/view\n📎 menu.pdf\n${D}menu/view\n— Pipi`); await at(5, '');
  await p.run(() => store.refresh()); await p.tap('Which bowl?'); await p.sees('A long story'); await p.wait(650); return p;
};
const spots = (p) => p.run(() => { const r = document.querySelector('.onefile').getBoundingClientRect(), x = r.left + r.width / 2; return { above: { x, y: r.top / 2 }, below: { x, y: (r.bottom + innerHeight) / 2 }, left: { x: r.left / 2, y: r.top + 90 }, inside: { x: r.left + 4, y: r.top + r.height / 2 } }; });
for (const [where, how] of [['a phone', {}], ['a computer', WIDE]]) test(`on ${where}: one tap next to the photo closes it. So do Esc, the x and the browser's Back, and your page is just as you left it`, { skip }, async () => {
  const p = await answer(how), at = () => p.run(() => [history.state, [...document.querySelectorAll('.scroll')].map((e) => Math.round(e.scrollTop)).join(), document.querySelector('.talk textarea:not([hidden])') && [...document.querySelectorAll('.talk textarea')].map((e) => e.value).join('|')]);
  await p.tap('Your reply'); await p.type('The blue'); await p.spot('bowl.png'); const before = await at(), home = before[0]; assert.ok(/[1-9]/.test(before[1]), 'you scrolled down');
  for (const way of ['above', 'below', 'left', 'Esc', 'x', 'Back']) {
    await p.tap('bowl.png'); await p.sees('Download'); await p.until(() => document.querySelector('.onefile canvas')); await p.wait(400); const where = await spots(p);
    await p.tapAt(where.inside); await p.wait(60); assert.ok(await p.run(() => document.querySelector('.onefile')), 'a tap on the window itself does nothing');
    if (way === 'Esc') await p.key('Escape'); else if (way === 'x') await p.tap('Close'); else if (way === 'Back') await p.run(() => history.back()); else await p.tapAt(where[way]);
    await shut(p); assert.deepEqual(await at(), before, way);
    assert.match(await p.run(() => document.activeElement.innerText), /bowl\.png/, 'the keyboard goes on where you were');
  }
  if (how !== WIDE) { await p.tap('Back'); await p.sees('3 things for you'); assert.equal(await p.run(() => history.state), home - 1, 'one step back is still one page back'); }
  assert.deepEqual(p.errors, []);
});
test('no small print below an open photo. Only after “Share” it says who can open the link', { skip }, async () => {
  const p = await answer({ width: 375, height: 667 }); await p.tap('bowl.png'); await p.until(() => document.querySelector('.onefile canvas')); await p.wait(400);
  const words = () => p.run(() => document.querySelector('.onefile').innerText.trim().split('\n').filter(Boolean)), fits = () => p.run(() => { const e = document.querySelector('.onefile .inside'), r = e.getBoundingClientRect(); return e.scrollHeight <= e.clientHeight && r.top >= 20 && innerHeight - r.bottom >= 20; });
  const calm = await words(); assert.equal(calm.at(-1), 'Share', calm.join(' | ')); assert.ok(await fits());
  await p.run(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (x) => { window.copied = x; } }, configurable: true }); });
  await p.tap('Share'); await p.sees('The link is copied. Only people who may see the file can open it.'); assert.equal(await p.run(() => window.copied), `${D}bowl/view`); assert.ok(await fits(), 'the words still fit');
  await p.run(() => { store.toast = null; store.changed?.(); Object.defineProperty(navigator, 'share', { value: async (x) => { window.shared = x; }, configurable: true }); });
  await p.tap('Share'); await p.until(() => document.querySelector('.onefile [role=status]').innerText === 'Only people who may see the file can open it.'); assert.equal(await p.run(() => window.shared.url), `${D}bowl/view`);
  await p.run(() => { Object.defineProperty(navigator, 'share', { value: async () => { throw new DOMException('no', 'AbortError'); }, configurable: true }); store.toast = null; store.changed?.(); });
  await p.tap('Share'); await p.wait(200); assert.equal((await words()).at(-1), 'Share', 'you closed it without sharing? Then nothing is said'); assert.deepEqual(p.errors, []);
});
test('a very flat photo: the x stays on the photo, not on its name', { skip }, async () => {
  const p = await answer();
  await p.run(() => { store.photo = () => { const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 60 }); c.getContext('2d').fillRect(0, 0, 1200, 60); return new Promise((ok) => { c.toBlob(ok); }); }; });
  await tell('friend', { tab: 'Out', row: 4, col: 1 + (await sheet()).Out[2].findIndex((x, i) => i > 1 && x), value: `📎 flat.png\n${D}flat/view\n— Pipi` }); await p.run(() => store.refresh());
  await p.until(() => document.querySelector('.filecard canvas')); await p.wait(650); await p.tap('flat.png'); await p.until(() => document.querySelector('.onefile canvas')); await p.wait(400);
  const [x, name] = await p.run(() => ['.round', 'h2'].map((e) => { const r = document.querySelector(`.onefile ${e}`).getBoundingClientRect(); return [r.top, r.bottom]; })); assert.ok(x[1] <= name[0], `${x} and ${name}`);
});
test('with the phone on its side, all of the little window fits', { skip }, async () => {
  const p = await answer({ width: 740, height: 360 }); await p.tap('bowl.png'); await p.until(() => document.querySelector('.onefile canvas')); await p.wait(400);
  assert.ok(await p.run(() => { const e = document.querySelector('.onefile .inside'); return e.scrollHeight <= e.clientHeight; }), 'nothing is cut off at the bottom'); assert.deepEqual(p.errors, []);
});
test('a double tap on a photo doesn’t close it again, and two quick taps to close it never go back two pages', { skip }, async () => {
  const p = await answer(), file = await p.spot('bowl.png'), step = await p.run(() => history.state);
  await p.tapAt(file); await p.until(() => document.querySelector('.onefile')); await p.tapAt((await spots(p)).above); await p.wait(200); assert.ok(await p.run(() => document.querySelector('.onefile')));
  await p.wait(300); await p.run(() => { const x = document.querySelector('.onefile > .round'); x.click(); x.click(); }); await shut(p); await p.wait(200);
  assert.equal(await p.run(() => history.state), step); await p.sees('A long story');
  await p.run(() => history.forward()); await p.sees('Download'); await p.wait(400); await p.key('Escape'); await shut(p); await p.key('Escape'); await p.wait(100); await p.sees('A long story'); assert.deepEqual(p.errors, []);
});
test('the card goes away, or you sign out somewhere else, while its photo is open: the window never stays alone', { skip }, async () => {
  const p = await answer(); await p.tap('bowl.png'); await p.sees('Download'); await p.wait(400);
  const col = 1 + (await sheet()).Out[2].findIndex((x, i) => i > 1 && x); for (const row of [3, 4]) await tell('friend', { tab: 'Out', row, col, value: '' });
  await p.run(() => store.refresh()); await p.wait(100); await p.sees('Download'); await p.tap('Close'); await shut(p); await p.wait(650); await p.tap('Back'); await p.sees('for you');
  await p.tap('More', '.tabs'); await p.tap('Files'); await p.wait(650);
  await p.run(() => store.leave()); await p.sees('Just look around'); assert.equal(await p.run(() => document.querySelector('dialog')), null); assert.deepEqual(p.errors, []);
});
/** What the small cards show: the real colour of a photo, or only a sign. */
const faces = (p) => p.run(() => [...document.querySelectorAll('.filecard')].map((e) => { const c = e.querySelector('canvas'); return c ? [...c.getContext('2d').getImageData(c.width / 2, c.height / 2, 1, 1).data].slice(0, 3).join(' ') : 'sign'; }));
test('you look at your card again: the photo itself is on its small card, and nobody has to tap it first', { skip }, async () => {
  const p = await signedIn(); await p.run(() => { window.drive = []; const real = window.fetch; window.fetch = (url, more) => { if (String(url).includes('/drive/v3/files/')) window.drive.push(String(url)); return real(url, more); }; });
  await p.tap('Which bowls'); await p.wait(650); await p.tap('Your reply'); await photo(p); await count(p, 1); await send(p); await p.sees('Reply saved'); await p.wait(650); await p.tap('Which bowls');
  await p.until(() => document.querySelector('.you .filecard canvas')); const [first] = await faces(p); assert.notEqual(first, 'sign');
  await p.run(() => location.reload()); await p.wait(400); await p.tap('Open my Soba'); await p.tap('Miso'); await p.sees('You replied'); await p.wait(650);
  await p.tap('Which bowls'); await p.until(() => document.querySelector('.you .filecard canvas')); assert.deepEqual(await faces(p), [first], 'now it comes from Drive'); assert.ok(!(await p.words()).includes('drive.google')); assert.deepEqual(p.errors, []);
});
test('five photos on one card open one after the other, and a file that isn’t Soba’s keeps its sign and is asked for only once', { skip }, async () => {
  const p = await signedIn(), row = (await sheet()).Out, col = 1 + row[2].findIndex((x, i) => i > 1 && x), at = (r, value) => tell('friend', { tab: 'Out', row: r, col, value });
  await p.run(() => {
    const real = window.createImageBitmap, net = window.fetch; window.big = { open: 0, most: 0 }; window.asks = [];
    window.createImageBitmap = async (...x) => { const pic = await real(...x), close = pic.close.bind(pic); window.big.open += 1; window.big.most = Math.max(window.big.most, window.big.open); pic.close = () => { window.big.open -= 1; close(); }; await new Promise((ok) => { setTimeout(ok, 30); }); return pic; };
    store.photo = async (id) => { window.asks.push(id); if (id === 'notmine') return null; const c = Object.assign(document.createElement('canvas'), { width: 60, height: 60 }); c.getContext('2d').fillRect(0, 0, 60, 60); return new Promise((ok) => { c.toBlob(ok); }); };
  });
  await at(3, 'Which one?'); await at(4, `${[1, 2, 3, 4, 5].map((n) => `📎 ${n}.jpg\n${D}p${n}/view`).join('\n')}\n📎 other.jpg\n${D}notmine/view\n📎 list.pdf\n${D}paper/view\n— Pipi`); await at(5, '');
  await p.run(() => store.refresh()); await p.tap('Which one?'); await p.until(() => document.querySelectorAll('.filecard canvas').length === 5);
  assert.deepEqual(await faces(p), ['0 0 0', '0 0 0', '0 0 0', '0 0 0', '0 0 0', 'sign', 'sign']); assert.deepEqual(await p.run(() => window.big), { open: 0, most: 1 });
  await p.run(() => store.refresh()); await p.wait(200); assert.deepEqual(await p.run(() => window.asks.sort()), ['notmine', 'p1', 'p2', 'p3', 'p4', 'p5'], 'a PDF never comes'); assert.deepEqual(p.errors, []);
});
test('photos on one card come one after the other, so a slow net is never asked for all of them at once, and one that doesn’t open never stops the next one', { skip }, async () => {
  const p = await signedIn(), row = (await sheet()).Out, col = 1 + row[2].findIndex((x, i) => i > 1 && x), at = (r, value) => tell('friend', { tab: 'Out', row: r, col, value });
  await p.run(() => {
    const real = window.createImageBitmap; let n = 0; window.net = { now: 0, most: 0, asks: [] };
    window.createImageBitmap = async (...x) => { const pic = await real(...x); n += 1; if (n === 2) pic.close(); return pic; }; // Like a phone without any memory left: this one can't be drawn.
    store.photo = async (id) => { window.net.asks.push(id); window.net.now += 1; window.net.most = Math.max(window.net.most, window.net.now); await new Promise((ok) => { setTimeout(ok, 30); }); window.net.now -= 1; const c = Object.assign(document.createElement('canvas'), { width: 60, height: 60 }); c.getContext('2d').fillRect(0, 0, 60, 60); return new Promise((ok) => { c.toBlob(ok); }); };
  });
  await at(3, 'Which one?'); await at(4, `${[1, 2, 3, 4].map((n) => `📎 ${n}.jpg\n${D}p${n}/view`).join('\n')}\n— Pipi`); await at(5, '');
  await p.run(() => store.refresh()); await p.tap('Which one?'); await p.until(() => document.querySelectorAll('.filecard canvas').length === 3);
  assert.deepEqual(await faces(p), ['0 0 0', 'sign', '0 0 0', '0 0 0']); assert.deepEqual(await p.run(() => window.net), { now: 0, most: 1, asks: ['p1', 'p2', 'p3', 'p4'] }); assert.deepEqual(p.errors, []);
});
test('you go to another card: its photo comes next, and the ones of the closed card wait until you are back', { skip }, async () => {
  const p = await signedIn(), row = (await sheet()).Out, col = 1 + row[2].findIndex((x, i) => i > 1 && x), at = (c, r, value) => tell('friend', { tab: 'Out', row: r, col: c, value });
  await p.run(() => {
    window.asks = []; store.photo = async (id) => { window.asks.push(id); await new Promise((ok) => { window.next = ok; }); const c = Object.assign(document.createElement('canvas'), { width: 60, height: 60 }); c.getContext('2d').fillRect(0, 0, 60, 60); return new Promise((ok) => { c.toBlob(ok); }); };
  });
  const go = async (n) => { await p.until((k) => window.asks.length === k, n); await p.run(() => window.next()); }, asks = () => p.run(() => window.asks.join(' '));
  await at(col, 3, `Which one?\n${[1, 2, 3].map((n) => `📎 ${n}.jpg\n${D}p${n}/view`).join('\n')}`); await at(col, 4, ''); await at(col, 5, ''); await at(col + 3, 3, `And here?\n📎 lake.jpg\n${D}lake/view`);
  await p.run(() => store.refresh()); await p.tap('Which one?'); await p.until(() => window.asks.length === 1); await p.tap('Back'); await p.wait(650); await p.tap('And here?'); await p.sees('lake.jpg');
  await go(1); await go(2); await p.until(() => document.querySelector('.filecard canvas')); assert.equal(await asks(), 'p1 lake', 'nobody waits for photos that you don’t see');
  await p.tap('Back'); await p.wait(650); await p.tap('Which one?'); await go(3); await go(4); await p.until(() => document.querySelectorAll('.filecard canvas').length === 3); assert.equal(await asks(), 'p1 lake p2 p3', 'each one comes only once'); assert.deepEqual(p.errors, []);
});
test('an answer, and an old card in Bin: your photo is on its small card, the long link is gone, and all words around it stay', { skip }, async () => {
  const p = await signedIn(), now = await sheet(), col = 1 + now.Out[2].findIndex((x, i) => i > 1 && x), file = (n) => `📎 ${n}.jpg\n${D}${n}/view`, at = (r, value) => tell('friend', { tab: 'Out', row: r, col, value });
  await p.run(() => { store.photo = async () => { const c = Object.assign(document.createElement('canvas'), { width: 60, height: 60 }); c.getContext('2d').fillRect(0, 0, 60, 60); return new Promise((ok) => { c.toBlob(ok); }); }; });
  await at(3, 'Draw a bowl'); await at(4, `Here it is:\n\n${file('bowl')}\n\nDo you like it?\n— Pipi`); await at(5, '');
  await tell('friend', { tab: 'Bin', row: now.Bin.length + 1, col: 1, value: '2099-01-01 10:00 JST' }); await tell('friend', { tab: 'Bin', row: now.Bin.length + 1, col: 2, value: `Out | Your request: Where is it?\n${file('park')} | Agent’s answer: At the lake.\n${file('lake')}\n— Pipi | Your reply: ${file('tree')}` });
  await p.run(() => store.refresh()); await p.tap('Draw a bowl'); await p.until(() => document.querySelectorAll('.filecard canvas').length === 1);
  let words = await p.run(() => document.querySelector('.read').innerText); assert.ok(!/drive\.google|https/.test(words), words); assert.ok(words.includes('Here it is:\n\nDo you like it?'), words); assert.ok(words.includes('Pipi') && words.split('bowl.jpg').length === 2, 'the card says the name, and nothing else does');
  await p.tap('Back'); await p.wait(650); await p.tap('More', '.tabs'); await p.tap('Bin'); await p.wait(650); await p.tap('Where is it?'); await p.until(() => document.querySelectorAll('.filecard canvas').length === 3);
  words = await p.run(() => document.querySelector('.read').innerText); assert.ok(!/drive\.google|https/.test(words), words); assert.ok(words.includes('Where is it?') && words.includes('At the lake.'), words); assert.deepEqual(p.errors, []);
});
/** An answer with two pictures from a helper. Soba can't open them. */
async function closed() {
  const p = await signedIn(), row = (await sheet()).Out, col = 1 + row[2].findIndex((x, i) => i > 1 && x), put = (r, value) => tell('friend', { tab: 'Out', row: r, col, value });
  await put(3, 'How does it look?'); await put(4, `Like this!\n📎 lake.png\n${D}friends-lake/view\n📎 other.png\n${D}friends-other/view\n— Mochi`); await put(5, '');
  return p;
}
const openFirst = async (p) => { await p.wait(650); await p.run(() => document.querySelector('.filecard').click()); }, OFFER = 'Show my AIs’ pictures here', album = async () => (await files()).map((f) => [f.name, f.parents]);
test('a helper’s picture stays closed: one tap on the button makes “Soba pictures”, and the next pictures show up, on the card and in the pop-up', { skip }, async () => {
  const p = await closed(), green = await p.run(() => { const c = Object.assign(document.createElement('canvas'), { width: 600, height: 400 }), t = c.getContext('2d'); t.fillStyle = '#00ff00'; t.fillRect(0, 0, 600, 400); return c.toDataURL('image/png'); });
  await p.run(() => store.refresh()); await p.tap('How does it look?'); await p.sees('lake.png'); await openFirst(p); await p.sees(OFFER); assert.ok(!(await p.words()).includes('can’t show'), 'one thing to read, not two'); assert.deepEqual(await album(), [], 'looking makes nothing');
  await p.tap(OFFER); await p.sees('Ready! The next pictures from your AIs show up here.'); await p.sees('Soba can’t show this photo here. Tap “Open” to see it.'); assert.deepEqual(await album(), [['Soba pictures', ['the-folder']]]); assert.ok(!(await p.words()).includes(OFFER)); await p.tap('Close'); await shut(p);
  for (const [i, part] of green.match(/.{1,300}/g).entries()) await tell('friend', { id: 'the-pictures', tab: 'friends-lake', row: i + 1, col: 1, value: part });
  await p.wait(650); await p.tap('Back'); await p.wait(650); await p.run(() => { const real = Date.now; Date.now = () => real() + 11000; }); await p.tap('How does it look?'); await p.until(() => document.querySelector('.filecard canvas')); assert.deepEqual(await faces(p), ['0 255 0', 'sign'], 'you open the card again, and it’s there');
  await openFirst(p); await p.until(() => document.querySelector('.onefile canvas')?.width === 600); assert.ok(!(await p.words()).includes('can’t show')); await p.tap('Close'); await shut(p);
  await p.wait(650); await p.run(() => [...document.querySelectorAll('.filecard')].at(-1).click()); await p.sees('Soba can’t show this photo here. Tap “Open” to see it.'); assert.ok(!(await p.words()).includes(OFFER), 'you have it already');
  assert.ok(!JSON.stringify(await sheet()).includes('base64'), 'your own sheet stays as it is'); assert.deepEqual(own(p), []);
});
test('no net at the tap on that button: you hear it, and the button stays. And it says so while Google works', { skip }, async () => {
  const p = await closed(); await p.run(() => store.refresh()); await p.tap('How does it look?'); await openFirst(p); await p.sees(OFFER); await tell('trouble', { kind: 'noNet' }); await p.tap(OFFER); await p.sees('No connection right now. Please try again.'); assert.ok((await p.words()).includes(OFFER));
  await tell('trouble', { kind: 'slow', ms: 300 }); await p.wait(650); await p.tap(OFFER); await p.sees('One moment…'); await p.run(() => document.querySelector('.offer button').click()); await p.sees('Ready!'); await tell('trouble', null); assert.deepEqual(await album(), [['Soba pictures', ['the-folder']]], 'two taps, one sheet');
});
test('you open a closed picture a second time: Soba looks again, and nothing in its window jumps', { skip }, async () => {
  const p = await closed(); await p.run(() => store.refresh()); await p.tap('How does it look?'); await openFirst(p); await p.sees(OFFER); await p.tap('Close'); await shut(p); await p.wait(650); await p.tap('Back'); await p.wait(650); await p.tap('More'); await p.wait(650); await p.tap('Files'); await p.sees('lake.png'); await p.wait(650);
  await p.run(() => { window.tops = new Set(); const look = () => { const r = document.querySelector('.onefile .acts')?.offsetTop; if (r !== undefined) window.tops.add(r); requestAnimationFrame(look); }; look(); }); await p.tap('lake.png'); await p.sees(OFFER); await p.wait(400); assert.equal(await p.run(() => window.tops.size), 1);
});
test('no net while you look at your card? The sign stays, and the photo comes by itself later', { skip }, async () => {
  const p = await signedIn();
  await photo(p); await count(p, 1); await p.tap('What do you need?'); await p.type('Nice?'); await send(p); await p.sees('Sent to the team'); await p.until(() => !store.saving);
  await p.run(() => location.reload()); await p.wait(400); await p.tap('Open my Soba'); await p.tap('Miso'); await p.sees('Nice?'); await p.wait(650);
  await p.run(() => { window.real = window.fetch; window.fetch = (url, more) => (String(url).includes('/drive/') ? Promise.reject(new TypeError('no net')) : real(url, more)); });
  await p.tap('Nice?'); await p.sees('park.png'); await p.wait(300); assert.deepEqual(await faces(p), ['sign']);
  await p.run(() => { window.fetch = real; }); await p.run(() => store.refresh()); await p.until(() => document.querySelector('.filecard canvas')); assert.deepEqual(p.errors, []);
});
test('no net for a moment? The photo comes the next time you open it', { skip }, async () => {
  const p = await signedIn();
  await photo(p); await count(p, 1); await p.tap('What do you need?'); await p.type('Nice?'); await send(p); await count(p, 0); await p.sees('Sent to the team');
  await p.run(() => { window.real = window.fetch; window.fetch = (url, more) => (String(url).includes('/drive/') ? Promise.reject(new TypeError('no net')) : real(url, more)); });
  await p.tap('More', '.tabs'); await p.tap('Files'); await p.tap('park.png'); await p.sees('Download'); await p.wait(300);
  assert.equal(await p.run(() => document.querySelector('.onefile canvas')), null);
  await p.run(() => { window.fetch = real; }); await p.tap('Close'); await shut(p); await p.tap('park.png');
  await p.until(() => document.querySelector('.onefile canvas')?.width === 40);
});
test('you sign out while a photo is still coming: then nothing of it stays open', { skip }, async () => {
  const p = await signedIn();
  await photo(p); await count(p, 1); await send(p); await count(p, 0); await p.tap('More', '.tabs'); await p.tap('Files'); await p.sees('park.png');
  await p.run(() => { // It counts the big pictures, and the next one takes its time.
    const real = window.createImageBitmap; window.big = { made: 0, open: 0 };
    window.createImageBitmap = async (...x) => { const pic = await real(...x), close = pic.close.bind(pic); window.big.made += 1; window.big.open += 1; pic.close = () => { window.big.open -= 1; close(); }; await new Promise((ok) => { window.ready = ok; }); return pic; };
  });
  await p.tap('park.png'); await p.until(() => window.big.made === 1); await p.run(() => store.leave()); await p.sees('Just look around');
  await p.run(() => window.ready()); await p.wait(200); assert.deepEqual(await p.run(() => window.big), { made: 1, open: 0 }); assert.deepEqual(p.errors, []);
});
test('a real sheet: no card without a link, and none for your own sheet', { skip }, async () => {
  const p = await signedIn(), row = (await sheet()).Out, col = 1 + row[2].findIndex((x, i) => i > 1 && x), at = (r, value) => tell('friend', { tab: 'Out', row: r, col, value });
  await at(3, 'What’s on it?\n📎 menu.pdf'); await at(4, `Look in https://docs.google.com/spreadsheets/d/my-soba/edit and ${D}s1/view\n— Pipi`); await at(5, '');
  await p.run(() => store.refresh()); await p.tap('What’s on it?'); await p.sees('Look in');
  assert.deepEqual(await p.run(() => [document.querySelectorAll('.filecard').length, document.querySelector('.you').innerText.includes('menu.pdf')]), [1, true]);
});
test('looking around: no files yet, then the one you added, without a link', { skip }, async () => {
  const p = await demo();
  await p.tap('More', '.tabs'); await p.tap('Files'); await p.sees('No files yet!');
  await p.tap('Home', '.tabs');
  await p.run(() => { const t = new DataTransfer(); t.items.add(new File(['made up'], 'lake.txt', { type: 'text/plain' })); document.querySelector('.talk').dispatchEvent(new DragEvent('drop', { dataTransfer: t, bubbles: true, cancelable: true })); });
  await count(p, 1); await send(p); await count(p, 0);
  await p.tap('More', '.tabs'); await p.tap('lake.txt'); await p.sees('This is made-up data, so the file isn’t saved.');
  assert.equal(await p.run(() => document.querySelectorAll('.onefile a').length), 0);
});
