// Hall and Bin get longer every day. Soba only offers to make your Book: your AIs move the old rows then. The app itself never moves, cuts or deletes a row.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { grow } from '../dev/pretend-google.mjs';
import { longLists } from '../js/blank.js';
import { DemoSheet } from '../js/demo.js';
import { GoogleSheets } from '../js/google.js';
import { a1, BOOK_WISH, Soba } from '../js/sheet.js';
import { google, PHONE, sheet as saved, signedIn, skip, tell, WIDE } from './kitchen.mjs';

/** Google's own names for everything that adds, moves, sorts, cuts or deletes rows, boxes or tabs, or writes in many places at once. */
const MOVES = /\b(?:add|append|delete|duplicate|insert|move|sort|randomize|cut|copy|paste|update)(?:Dimension|Range|Cells|Sheet|Table|Duplicates|Paste)\w*|\b(?:pasteData|findReplace|textToColumns|trimWhitespace|autoFill|mergeCells)\b|INSERT_ROWS|copyTo/;
test('nothing in the app can ask Google to move, cut or delete a row', () => {
  const home = new URL('../js/', import.meta.url), files = readdirSync(home).map((f) => [f, readFileSync(new URL(f, home), 'utf8')]);
  assert.ok(files.length >= 12); for (const words of ['deleteDimension', 'cutPaste', 'insertDimension', 'moveDimension', 'deleteRange', 'deleteSheet', 'sortRange', 'updateCells', 'copyPaste', 'pasteData', 'insertDataOption=INSERT_ROWS']) assert.match(words, MOVES);
  assert.deepEqual(files.filter(([, code]) => MOVES.test(code)).map(([f, code]) => `${f}: ${MOVES.exec(code)[0]}`), []);
  // Google's door for many things in one step is used at one place only: to paint a sheet that Soba has just made. It changes the look, never a word.
  assert.deepEqual(files.flatMap(([f, code]) => code.split('\n').filter((l) => /batch(?:Update|Clear)/i.test(l)).map((l) => `${f}: ${l.trim().split(' // ')[0]}`)), ["google.js: await send(net, 'POST', `${all}/${id}:batchUpdate`, key, longLists()).catch(() => {});"]);
  for (const r of longLists().requests) assert.deepEqual([Object.keys(r), r.repeatCell.fields, Object.keys(r.repeatCell.cell)], [['repeatCell'], 'userEnteredFormat', ['userEnteredFormat']]);
  // And this is all it can do with your sheet. “clear” only empties boxes.
  assert.deepEqual(Object.getOwnPropertyNames(GoogleSheets.prototype).sort(), ['append', 'clear', 'constructor', 'read', 'write']);
});

test('“All done” while a helper moves the old rows for your Book, at every possible moment: one copy in Bin, the box is empty, and no old row is lost', async () => {
  let moments = 0;
  for (let at = 1, met = true; met; at += 1) {
    const s = new DemoSheet(), soba = new Soba(s, () => new Date('2026-12-27T07:30:00Z')); met = false;
    grow(s, { Bin: 1300 }); s.tabs.Freezer = [];
    [['Special wish'], ['Here you are.'], ['ok']].forEach(([v], i) => { s.set('Out', 3 + i, 3, v); });
    const item = (await soba.load()).items.Out.find((i) => i.cells[0] === 'Special wish'), old = s.tabs.Bin.slice(1);
    // The helper takes every row it has read, in one single step. What comes in after that stays, and moves up.
    let n = 0; const now = async () => { n += 1; if (n === at) { met = true; s.tabs.Freezer.push(...s.tabs.Bin.splice(1, old.length)); } };
    for (const name of ['read', 'append', 'clear']) { const work = s[name].bind(s); s[name] = async (...x) => { await now(); return work(...x); }; }
    await soba.moveToBin(item);
    if (!met) break;
    moments += 1; const all = [...s.tabs.Freezer, ...s.tabs.Bin.slice(1)].filter((r) => r.some(Boolean)), mine = (r) => r[1].includes('Special wish');
    assert.equal(all.filter(mine).length, 1, `moment ${at}`); assert.ok(s.tabs.Bin.some((r) => r[1] && mine(r)), `moment ${at}`); assert.deepEqual(all.filter((r) => !mine(r)), old, `moment ${at}`); assert.equal(s.get('Out', 3, 3), '');
  }
  assert.ok(moments >= 6, `${moments} moments`);
});

/** A sheet with a long Hall and Bin. `asked` gets every place that Soba reads there, and `all` reads the whole sheet like a page that has just opened. */
async function longOne(rows) {
  const s = new DemoSheet(), read = s.read.bind(s), asked = [], one = { now: Date.parse('2026-12-27T07:30:00Z') }, clock = () => new Date(one.now), soba = new Soba({ read: (areas) => { asked.push(areas.filter((a) => ['Hall', 'Bin'].includes(a.tab)).map(a1).join(' ')); return read(areas); } }, clock);
  grow(s, rows); await soba.load(); assert.deepEqual(asked.splice(0), [`'Hall' 'Bin'`], 'the first time it reads everything');
  return Object.assign(one, { s, soba, asked, all: () => new Soba({ read }, clock).load(), later: (minutes) => { one.now += minutes * 60000; } });
}
const rows = ({ hall, bin }) => ({ hall, bin: bin.map(({ row, time, text, title }) => ({ row, time, text, title })) });
const line = (tab, n) => (tab === 'Hall' ? ['', '2026-12-27 16:30 JST', 'Nyx', 'Everyone', `New ${n}`] : ['2026-12-27 16:30 JST', `Out | Your request: New ${n} | Agent’s answer: Yes | Your reply: ok`]);

test('a refresh asks only for the last ten rows of a long Hall and Bin, and for the new ones under them', async () => {
  const { s, soba, asked, all, later } = await longOne({ Hall: 300, Bin: 200 });
  s.tabs.Hall.push(line('Hall', 1), line('Hall', 2)); s.tabs.Bin.push(line('Bin', 1));
  let got = await soba.load(); assert.deepEqual(asked.splice(0), [`'Hall'!A294:E 'Bin'!A192:B`]);
  assert.equal(got.hall.at(-1).text, 'New 2'); assert.equal(got.bin.at(-1).title, 'New 1'); assert.deepEqual(rows(got), rows(await all()));
  await soba.load(); assert.deepEqual(asked.splice(0), [`'Hall'!A296:E 'Bin'!A193:B`]);
  // Someone corrects one of the last messages: that's seen at once. Further up, it's there after five minutes.
  s.set('Hall', 300, 5, 'A better word'); got = await soba.load(); assert.deepEqual(asked.splice(0), [`'Hall'!A296:E 'Bin'!A193:B`, `'Hall' 'Bin'`]); assert.deepEqual(rows(got), rows(await all()));
  s.set('Hall', 20, 5, 'An old word'); later(4); await soba.load(); assert.deepEqual(asked.splice(0), [`'Hall'!A296:E 'Bin'!A193:B`]);
  later(2); got = await soba.load(); assert.deepEqual(asked.splice(0), [`'Hall' 'Bin'`]); assert.equal(got.hall.find((m) => m.row === 20).text, 'An old word');
  // The old rows went to the Freezer. Then nothing fits any more.
  s.tabs.Hall.splice(3, 200); s.tabs.Bin.splice(1, 201); got = await soba.load(); assert.deepEqual(asked.splice(0), [`'Hall'!A296:E 'Bin'!A193:B`, `'Hall' 'Bin'`]); assert.equal(got.bin.length, 0); assert.deepEqual(rows(got), rows(await all()));
});

test('an empty row right at the top of Hall or Bin: a new line that lands there comes at once', async () => {
  for (const [tab, row] of [['Bin', 2], ['Bin', 3], ['Hall', 4]]) {
    const { s, soba, all } = await longOne({ Hall: 60, Bin: 60 });
    s.tabs[tab][row - 1] = []; await soba.load(true); s.tabs[tab][row - 1] = line(tab, 'at the top');
    assert.deepEqual(rows(await soba.load()), rows(await all()), `${tab}, row ${row}`);
  }
});

test('a slow old reading never brings back a message that was taken out', async () => {
  const s = new DemoSheet(), read = s.read.bind(s); let now = Date.parse('2026-12-27T07:30:00Z'), wait = null;
  const soba = new Soba({ read: async (areas) => { const got = await read(areas), slow = wait; wait = null; await slow; return got; } }, () => new Date(now)), text = (x) => x.hall.find((m) => m.row === 20).text;
  grow(s, { Hall: 100, Bin: 100 }); await soba.load(); now += 60000;
  let free; wait = new Promise((done) => { free = done; }); const old = soba.load(); await new Promise((done) => { setTimeout(done, 5); });
  s.set('Hall', 20, 5, '(taken out)'); now += 1000; assert.equal(text(await soba.load(true)), '(taken out)');
  free(); await old; assert.equal(text(await soba.load()), '(taken out)');
});

test('whatever the helpers do with Hall and Bin, a refresh shows the same as reading everything', async () => {
  let seed = 7, checked = 0; const dice = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  for (let round = 0; round < 40; round += 1) {
    const { s, soba, all, later } = await longOne({ Hall: dice(60), Bin: dice(60) });
    for (let step = 0; step < 25; step += 1) {
      const tab = dice(2) ? 'Hall' : 'Bin', grid = s.tabs[tab], top = tab === 'Hall' ? 3 : 1, any = top + dice(Math.max(1, grid.length - top)), says = tab === 'Hall' ? 5 : 2, n = `${round}-${step}`;
      const empty = () => { const i = grid.findIndex((r, y) => y >= top && !r.some(Boolean)); return i < 0 ? grid.length : i; };
      const old = [
        () => { grid.push(line(tab, n)); },
        () => { grid.push(line(tab, `${n}a`), line(tab, `${n}b`), line(tab, `${n}c`)); },
        () => { grid[empty()] = line(tab, n); }, // Google puts a new row in the first empty one.
        () => { grid.splice(top, dice(grid.length)); }, // The old rows go to the Freezer.
        () => { grid.splice(any, 1); },
        () => { grid.splice(any, 0, line(tab, n)); },
        () => { grid.push([], [], line(tab, n)); }, // Someone left empty rows.
        () => { s.set(tab, grid.length + 30, 9, 'a stray word far away'); },
        () => { s.set(tab, any + 1, says, `Changed ${n}`); return true; },
        () => { if (grid[any]) grid[any] = []; return true; },
      ][dice(10)]();
      if (old) { await soba.load(); later(11); } // Only a change in an old row may come later.
      assert.deepEqual(rows(await soba.load()), rows(await all()), `round ${round}, step ${step}`); checked += 1;
    }
  }
  assert.equal(checked, 1000);
});

for (const [name, size] of [['a phone', PHONE], ['a computer', WIDE]]) {
  test(`${name}: with more than 1,000 rows Soba offers to make your Book, and no row moves`, { skip }, async () => {
    const p = await signedIn(size), news = () => p.run(() => store.refresh()), asks = async (go = () => store.refresh()) => { p.asked.length = 0; await p.run(go); return p.asked.map((x) => new URL(x).searchParams.getAll('ranges').filter((r) => /^'(Hall|Bin)'/.test(r)).join(' ')); }, long = () => p.run(() => document.body.innerText.includes('getting long'));
    const go = async (room) => { if (size === PHONE) { await p.tap(room === 'Hall' ? 'Hall' : 'More', '.tabs'); if (room !== 'Hall') await p.tap(room); } else await p.tap(room, '.side'); };
    await tell('long', { Hall: 1000, Bin: 1000 }); await news();
    await go('Hall'); await p.sees('Chat 1000'); assert.equal(await long(), false, 'not before there are more than 1,000');
    await tell('long', { Hall: 2240, Bin: 1600 }); await news(); await p.sees('Time to make your Book\u00A0📖');
    // Half a minute later, only the newest rows come. A new message is there, and nothing else changes.
    assert.deepEqual(await asks(), [`'Hall'!A2234:E 'Bin'!A1592:B`]); await tell('friend', { tab: 'Hall', row: 2244, col: 3, value: 'Nyx' }); await tell('friend', { tab: 'Hall', row: 2244, col: 5, value: 'Hello from the last row' });
    assert.deepEqual(await asks(), [`'Hall'!A2234:E 'Bin'!A1592:B`]); await p.sees('Hello from the last row'); await p.sees('Chat 2240');
    assert.deepEqual(await asks(() => store.cameBack()), [`'Hall' 'Bin'`], 'you came back to the page, so it reads everything'); assert.deepEqual(await asks(), [`'Hall'!A2235:E 'Bin'!A1592:B`]);
    await tell('long', { Hall: 2240 }); await news();
    const before = await saved(); google.calls = [];
    await p.tap('Hall is getting long'); await p.sees('Make your Book? 📖'); await p.sees('Then the old rows move to the Freezer, a hidden tab in your sheet. Nothing gets deleted.');
    await p.tap('Not now'); assert.deepEqual(await saved(), before);
    // A tap only writes one wish in Out, the same one as from the little book in Bin. Then the line waits.
    await p.tap('Hall is getting long'); await p.tap('Make my Book'); await p.sees('Sent to the team 📖');
    await p.until(() => store.data.bookOnItsWay && !store.saving && !document.body.innerText.includes('getting long'));
    const col = await p.run(() => store.data.items.Out.at(-1).col), after = await saved();
    assert.deepEqual(await asks(), [`'Hall' 'Bin'`], 'you sent something, so it looks everywhere for it'); assert.equal(after.Out[2][col - 1], BOOK_WISH); after.Out[2].length = before.Out[2].length; assert.deepEqual(after, before, 'everything else is as it was');
    await go('Bin'); await p.sees('Wish 1600'); assert.equal(await long(), false, 'in Bin, too');
    // The Book is ready, but nobody could move the rows? Then the line is back.
    await tell('friend', { tab: 'Out', row: 4, col, value: 'Your Book is ready 📖\n— Mochi' }); await news();
    await p.tap('Bin is getting long'); await p.sees('Make your Book? 📖'); await p.tap('Not now');
    // The old rows are gone, so the last ones aren't where they were. Google says no to that place, and the page reads everything.
    await p.run(() => { const go = Date.now; Date.now = () => go() + 121000; }); await news(); assert.deepEqual(await asks(), [`'Hall'!A2234:E 'Bin'!A1592:B`]);
    await tell('long', { Hall: 100, Bin: 0 }); assert.deepEqual(await asks(), [`'Hall'!A2234:E 'Bin'!A1592:B`, `'Hall' 'Bin'`]); await p.gone('getting long'); assert.equal(await p.run(() => store.problem), ''); assert.equal(await p.run(() => store.data.hall.length), 100);
    assert.deepEqual(google.calls.filter((c) => !c.startsWith('GET :batchGet')), [`PUT /'Out'!E3:E3`], 'one box was written, and nothing else');
    assert.deepEqual(p.errors.filter((e) => !/status of 400 .*A2234/.test(e)), [], 'Chrome writes down Google’s no, and that’s all');
  });
}
