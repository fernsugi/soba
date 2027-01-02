// Hall and Bin get longer every day. Soba only offers to make your Book: your AIs move the old rows then. The app itself never moves, cuts or deletes a row.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { grow } from '../dev/pretend-google.mjs';
import { longLists } from '../js/blank.js';
import { DemoSheet } from '../js/demo.js';
import { GoogleSheets } from '../js/google.js';
import { BOOK_WISH, Soba } from '../js/sheet.js';
import { google, PHONE, sheet as saved, signedIn, skip, tell, WIDE } from './kitchen.mjs';

/** Google's own names for everything that adds, moves, sorts, cuts or deletes rows, boxes or tabs, or writes in many places at once. */
const ONE_BOX = "{ findReplace: { range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: col - 1, endColumnIndex: col }, find: words, replacement: instead, matchCase: true, matchEntireCell: true } }";
const MOVES = /\b(?:add|append|delete|duplicate|insert|move|sort|randomize|cut|copy|paste|update)(?:Dimension|Range|Cells|Sheet|Table|Duplicates|Paste)\w*|\b(?:pasteData|findReplace|textToColumns|trimWhitespace|autoFill|mergeCells)\b|INSERT_ROWS|copyTo/;
test('nothing in the app can ask Google to move, cut or delete a row', () => {
  const home = new URL('../js/', import.meta.url), all = readdirSync(home).map((f) => [f, readFileSync(new URL(f, home), 'utf8')]);
  // One “find and replace” is fine, in exactly this shape: it empties one box, and only if the box still says exactly our words. Any other one is a no.
  // Other words go in there only for a delete in Bin: first a mark behind the same words, and if it's the wrong box, its own words again.
  assert.equal(all.map(([, code]) => code).join('').split(ONE_BOX).length, 2); const files = all.map(([f, code]) => [f, code.replace(ONE_BOX, 'ONE_BOX')]);
  assert.deepEqual(files.flatMap(([, code]) => [...code.matchAll(/\.takeOut\(([^)]*)\)/g)].map((m) => m[1])), ["spot, text, marked", "{ ...spot, row: n + 1 }, marked, right ? '' : text", 'spot, text']);
  assert.ok(files.length >= 12); for (const words of ['deleteDimension', 'cutPaste', 'insertDimension', 'moveDimension', 'deleteRange', 'deleteSheet', 'sortRange', 'updateCells', 'copyPaste', 'pasteData', 'insertDataOption=INSERT_ROWS']) assert.match(words, MOVES);
  assert.deepEqual(files.filter(([, code]) => MOVES.test(code)).map(([f, code]) => `${f}: ${MOVES.exec(code)[0]}`), []);
  // Google's door for many things in one step is used at two places only: for this one box, and to paint a sheet that Soba has just made. That changes the look, never a word.
  assert.deepEqual(files.flatMap(([f, code]) => code.split('\n').filter((l) => /batch(?:Update|Clear)/i.test(l)).map((l) => `${f}: ${l.trim().split(' // ')[0]}`)), ["google.js: const { replies } = await this.#send('POST', ':batchUpdate', { requests: [ONE_BOX] });", "google.js: await send(net, 'POST', `${all}/${id}:batchUpdate`, key, longLists()).catch(() => {});"]);
  for (const r of longLists().requests) assert.deepEqual([Object.keys(r), r.repeatCell.fields, Object.keys(r.repeatCell.cell)], [['repeatCell'], 'userEnteredFormat', ['userEnteredFormat']]);
  // And this is all it can do. “clear” only empties boxes in your sheet, “bringFile” and “saveFile” only put a new file in your Drive, and “photo” only reads one. Nothing here can change or delete a file in your Drive.
  assert.deepEqual(files.filter(([, code]) => /['"`](?:PATCH|DELETE)\b|trashed["']?:\s*true/.test(code)).map(([f]) => f), []);
  assert.deepEqual(Object.getOwnPropertyNames(GoogleSheets.prototype).sort(), ['append', 'bringFile', 'clear', 'constructor', 'photo', 'read', 'saveFile', 'takeOut', 'write']);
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

for (const [name, size] of [['a phone', PHONE], ['a computer', WIDE]]) {
  test(`${name}: with more than 1,000 rows Soba offers to make your Book, and no row moves`, { skip }, async () => {
    const p = await signedIn(size), news = () => p.run(() => store.refresh()), long = () => p.run(() => document.body.innerText.includes('getting long'));
    const go = async (room) => { if (size === PHONE) { await p.tap(room === 'Hall' ? 'Hall' : 'More', '.tabs'); if (room !== 'Hall') await p.tap(room); } else await p.tap(room, '.side'); };
    await tell('long', { Hall: 1000, Bin: 1000 }); await news();
    await go('Hall'); await p.sees('Chat 1000'); assert.equal(await long(), false, 'not before there are more than 1,000');
    await tell('long', { Hall: 2240, Bin: 1600 }); await news(); await p.sees('Time to make your Book\u00A0📖');
    const before = await saved(); google.calls = [];
    await p.tap('Hall is getting long'); await p.sees('Make your Book? 📖'); await p.sees('Then the old rows move to the Freezer, a hidden tab in your sheet. Nothing gets deleted.');
    await p.tap('Not now'); assert.deepEqual(await saved(), before);
    // A tap only writes one wish in Out, the same one as from the little book in Bin. Then the line waits.
    await p.tap('Hall is getting long'); await p.tap('Make my Book'); await p.sees('Sent to the team 📖');
    await p.until(() => store.data.bookOnItsWay && !store.saving && !document.body.innerText.includes('getting long'));
    const col = await p.run(() => store.data.items.Out.at(-1).col), after = await saved();
    assert.equal(after.Out[2][col - 1], BOOK_WISH); after.Out[2].length = before.Out[2].length; assert.deepEqual(after, before, 'everything else is as it was');
    await go('Bin'); await p.sees('Wish 1600'); assert.equal(await long(), false, 'in Bin, too');
    // The Book is ready, but nobody could move the rows? Then the line is back.
    await tell('friend', { tab: 'Out', row: 4, col, value: 'Your Book is ready 📖\n— Mochi' }); await news();
    await p.tap('Bin is getting long'); await p.sees('Make your Book? 📖'); await p.tap('Not now');
    await tell('long', { Hall: 100, Bin: 0 }); await news(); await p.gone('getting long');
    assert.deepEqual(google.calls.filter((c) => !c.startsWith('GET :batchGet')), [`PUT /'Out'!E3:E3`], 'one box was written, and nothing else');
    assert.deepEqual(p.errors, []);
  });
}
