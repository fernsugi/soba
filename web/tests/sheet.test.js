// The rules of a Soba sheet. The same checks as in the iPhone app, plus a few that try to break it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { blank, longLists } from '../js/blank.js';
import { DemoSheet, sample } from '../js/demo.js';
import { invite } from '../js/invite.js';
import { a1, area, around, Binned, BOOK_WISH, has, hint, Item, KINDS, saysSend, short, Soba, SobaError, stamp, voices, when } from '../js/sheet.js';

const same = assert.deepEqual;
const make = () => { const sheet = new DemoSheet(); return [sheet, new Soba(sheet, () => new Date('2026-12-26T11:00:00Z'))]; };
const changed = (work) => assert.rejects(work, (e) => e instanceof SobaError && e.changed === true);
const inbox = (how, { what = 'Help?', said = '' } = {}) => new Item('In', 3, [what, '', how, said]);

test('reads every tab', async () => {
  const s = await make()[1].load();
  same(s.items.In.map((i) => i.col), [3]);
  assert.equal(s.items.Out.length, 2);
  same(s.items.Task.map((i) => i.cells[2]), ['In progress', 'Done'], 'the headings are not items');
  assert.equal(s.hall.length, 63);
  assert.equal(s.hall[0].row, 4);
  same(s.bros.map((b) => b.name), ['Mochi', 'Tofu', 'Pipi', 'Udon', 'Ramen', 'Miso', 'Nori']);
  assert.equal(s.needs, 3);
  same(s.custom.map((w) => [w.row, w.text]), [[2, 'Call me Captain ⚓️'], [3, 'Short answers, please']]);
  same(s.book.map((p) => [p.row, p.chapter, p.title]), [[2, 'Party', 'The noodle party'], [3, 'Party', 'Who brings what'], [4, 'Good to know', 'Best soba near the station']]);
  same([s.copy().custom, s.copy().book], [s.custom, s.book], 'also while something is being saved');
});
test('an older sheet without the newest tabs opens too, and Soba looks for them again after ten minutes', async () => {
  for (const gone of [['Custom'], ['Book'], ['Custom', 'Book']]) {
    let now = Date.parse('2026-12-26T11:00:00Z');
    const sheet = new DemoSheet(), soba = new Soba(sheet, () => new Date(now)), asked = [], read = sheet.read.bind(sheet), taken = gone.map((t) => sheet.tabs[t]);
    gone.forEach((t) => delete sheet.tabs[t]);
    sheet.read = (areas) => { asked.push(gone.filter((t) => areas.some((a) => a.tab === t)).length); return read(areas); };
    const s = await soba.load();
    same([s.needs, s.custom.length, s.book.length], [3, gone.includes('Custom') ? 0 : 2, gone.includes('Book') ? 0 : 3], gone.join());
    assert.equal(asked.at(-1), 0); asked.length = 0;
    now += 60000; await soba.load(); same(asked, [0], 'it doesn’t ask again right away');
    gone.forEach((t, i) => { sheet.tabs[t] = taken[i]; });
    now += 600000; const later = await soba.load();
    same([later.custom.length, later.book.length], [2, 3], 'the tabs are there now');
  }
});
test('your Book: chapters in the order of the sheet, and the search looks everywhere in it', async () => {
  const [sheet, soba] = make();
  sheet.tabs.Book.push(['party', 'Music', 'Soft jazz'], ['', 'No chapter', 'Some words'], ['Lonely', '', ''], ['Food', '', '• Egg']);
  const s = await soba.load(), list = (find) => s.chapters(find).map((c) => [c.name, ...c.pages.map((p) => p.title)]);
  same(list(), [['Party', 'The noodle party', 'Who brings what', 'Music'], ['Good to know', 'Best soba near the station'], ['More', 'No chapter'], ['Food', 'Food']]);
  same(list('JAZZ'), [['party', 'Music']]); same(list('good to'), [['Good to know', 'Best soba near the station']]); same(list('zzz'), []);
  same(['• You picked Jan 9.\n• More', '\n\n1. First', '', '– **Bold**'].map(hint), ['You picked Jan 9.', '1. First', '', 'Bold']);
});
test('“Make my Book” is on its way until a helper is done', async () => {
  const [sheet, soba] = make(), way = async () => (await soba.load()).bookOnItsWay;
  assert.equal(await way(), false);
  sheet.set('Out', 3, 5, BOOK_WISH); assert.equal(await way(), true);
  sheet.set('Out', 4, 5, '⏳ On it! — Mochi'); assert.equal(await way(), true);
  sheet.set('Out', 4, 5, 'Your Book is ready 📖 — Mochi'); assert.equal(await way(), false);
  sheet.set('Out', 4, 5, '');
  for (const words of ['Please make my Book', ' please make my book!\n', 'Make my Book.', 'Please make my Book 📖 Write the good parts of Bin in it.']) { sheet.set('Out', 3, 5, words); assert.equal(await way(), true, words); }
  for (const words of ['Please make my booking for Friday', 'Please make my Book page about food shorter', 'Who can make my Book?']) { sheet.set('Out', 3, 5, words); assert.equal(await way(), false, words); }
});
test('⏳ in the newest words means: not done yet, so there’s no “All done”', () => {
  const going = (answer) => new Item('Out', 3, ['A demo wish', answer, '']).stillGoing;
  same([going('⏳ On it! — Mochi'), going('I like it!\n\n⏳ Nothing is changed yet.\n— Mochi'), going('⏳ On it!\n— Mochi\n\nHere it is! 🎉\n— Pipi')], [true, true, false]);
  same([going('Done! It took ⏳ a while.\n— Mochi'), going('Two ideas.\n⏳ I build it after your pick.\nPick one: A / B\n— Mochi'), going('')], [false, false, false], 'your pick comes first');
  assert.equal(going('⏳ Half is ready.\nPick one: A / B\n— Mochi'), true);
  const picked = 'Which one?\nPick one: A / B\n— Mochi\n\n';
  same([going(`${picked}⏳ Got it: A!\n— Tofu`), going(`${picked}Got it: A!\n⏳ I build it now.\n— Tofu`), going(`${picked}A small fix: B is blue.\n— Tofu`)], [true, true, false], 'an older “Pick one” is over once the team works on it');
  assert.equal(going('Which one?\nPick one: A / B\n⏳ Got it, I’m on it.\n— Mochi'), true, 'a ⏳ below the question means someone took your answer');
  const after = new Item('Out', 3, ['Q?', `${picked}✅ Here is A!\n— Tofu`, '']);
  same([after.needsYou, after.quick], [true, []], 'the old buttons don’t come back with the new answer');
});
test('a fresh sheet has every tab and label, and Soba can open it', async () => {
  const { properties, sheets } = blank('Asia/Tokyo'), words = Object.fromEntries(sheets.map((s) => [s.properties.title, s.data[0].rowData.map((r) => r.values.map((v) => v.userEnteredValue?.stringValue ?? ''))]));
  same([properties.timeZone, blank('UTC').properties.timeZone], ['Asia/Tokyo', undefined], 'Google doesn’t know “UTC”');
  same(Object.keys(words), ['In', 'Out', 'Draft', 'Task', 'Hall', 'Role', 'Bin', 'Book', 'Custom', 'Freezer', 'Soba']);
  same(sheets.filter((s) => s.properties.hidden).map((s) => s.properties.title), ['Freezer']);
  const demo = sample();
  for (const tab of ['In', 'Out', 'Draft', 'Task', 'Role']) same(words[tab].map((r) => r[1] ?? ''), demo[tab].map((r) => r[1] ?? ''), tab);
  for (const tab of ['Bin', 'Book', 'Custom']) same(words[tab][0], demo[tab][0], tab);
  assert.equal(words.Soba.findIndex((r) => r[1] === '🤖  For agents'), 21, 'the first line says: agents start at row 22');
  const sheet = new DemoSheet(words), soba = new Soba(sheet), s = await soba.load();
  same([s.needs, s.bros.length, s.hall.length, s.bin.length, s.custom.length, s.book.length, s.items.In.length, s.items.Task.length], [0, 0, 1, 1, 0, 1, 0, 0], 'one kind line in Hall, Bin and Book');
  await soba.ask('Hello?'); assert.equal((await soba.load()).items.Out[0].title, 'Hello?');
  const ids = sheets.map((s2) => s2.properties.sheetId); assert.equal(new Set(ids).size, 11);
  for (const { repeatCell: { range } } of longLists().requests) assert.ok(ids.includes(range.sheetId));
  assert.ok(sheets[3].conditionalFormats.every((r) => r.ranges[0].sheetId === sheets[3].properties.sheetId), 'the colors belong to Task');
});
test('the words that invite an AI carry your own link', () => {
  const words = invite('https://example.com/my-soba');
  assert.ok(words.includes('My Soba link: https://example.com/my-soba\n')); assert.ok(!/PASTE|\[link\]|undefined/.test(words));
});
test('an empty sheet is fine, and a missing tab says so', async () => {
  const empty = Object.fromEntries(Object.keys(sample()).map((k) => [k, []]));
  const s = await new Soba(new DemoSheet(empty)).load();
  same([s.needs, s.hall.length, s.bros.length, s.bin.length, s.withTeam.length, s.openTasks.length], [0, 0, 0, 0, 0, 0]);
  delete empty.Hall;
  await assert.rejects(new Soba(new DemoSheet(empty)).load(), /Hall/);
});
test('Tasks shows only what’s left', async () => {
  const [, soba] = make(), s = await soba.load();
  same(s.openTasks.map((i) => i.title), ['Build the demo app']);
  await soba.setTask(s.openTasks[0], { status: 'Done' });
  const after = await soba.load();
  same(after.openTasks, []);
  assert.equal(after.items.Task.length, 2, 'but nothing is lost in the sheet');
});
test('stuck tasks come first, unknown words last', async () => {
  const [sheet, soba] = make();
  ['Waiting', 'To do', 'Something else', 'Stuck', '', 'In progress'].forEach((status, i) => { sheet.set('Task', 3, 5 + i, `Task ${status}`); sheet.set('Task', 5, 5 + i, status); });
  same((await soba.load()).openTasks.map((i) => i.cells[2]), ['Stuck', 'In progress', 'In progress', 'To do', 'Waiting', 'Something else', '']);
});
test('a request goes in the first free column, and stays plain words', async () => {
  const [sheet, soba] = make();
  await soba.ask('  +1 for noodles  ');
  same([sheet.get('Out', 3, 5), sheet.get('Out', 3, 3)], ['+1 for noodles', 'Give me two easy lunch ideas.']);
  await assert.rejects(soba.ask('  '), /Write your request first/);
  await assert.rejects(soba.ask('a'.repeat(20001)), /too long/);
});
test('a half-empty column is never used for a new request', async () => {
  const [sheet, soba] = make();
  sheet.set('Out', 4, 5, 'Only an answer, no request');
  await soba.ask('Tea?');
  assert.equal(sheet.get('Out', 3, 6), 'Tea?');
});
test('a reply stops when the sheet changed', async () => {
  const [sheet, soba] = make(), item = (await soba.load()).items.In[0];
  sheet.set('In', 3, 3, 'A new question');
  await changed(soba.reply(item, 'A'));
  assert.equal(sheet.get('In', 6, 3), '');
});
/** Someone changes the sheet after Soba looked, right before it writes. */
const justBefore = (sheet, change) => { sheet.trouble = (what) => { if (what === 'write') { sheet.trouble = null; change(); } }; };
test('someone changes a card in the very moment you write: your words come out again', async () => {
  const [sheet, soba] = make(), first = async (tab) => (await soba.load()).items[tab][0], draft = await first('Draft');
  justBefore(sheet, () => sheet.set('Draft', 5, 3, 'Another text'));
  await changed(soba.reply(draft, 'send'));
  same([sheet.get('Draft', 5, 3), sheet.get('Draft', 7, 3)], ['Another text', ''], 'no “send” under a new text');
  await soba.reply(await first('In'), 'Blue bowl');
  const asked = await first('In');
  justBefore(sheet, () => sheet.set('In', 4, 3, 'Another why'));
  await changed(soba.reply(asked, 'Red bowl'));
  same([sheet.get('In', 4, 3), sheet.get('In', 6, 3)], ['Another why', ''], 'an old reply never goes under new words');
  const tidied = await first('In');
  justBefore(sheet, () => [3, 4, 5, 6].forEach((row) => sheet.set('In', row, 3, '')));
  await changed(soba.reply(tidied, 'Red bowl'));
  same((await soba.load()).items.In, [], 'nothing stays behind in an empty column');
});
test('your words come out again, and a newer reply in the same box stays', async () => {
  const [sheet, soba] = make(), draft = async () => (await soba.load()).items.Draft[0], box = () => sheet.get('Draft', 7, 3); let n = 0;
  const thenSo = (work) => { sheet.trouble = (what) => { if (what === 'write') sheet.set('Draft', 5, 3, `Text ${n += 1}`); if (what === 'takeOut') work(); }; };
  thenSo(() => sheet.set('Draft', 7, 3, 'Make it shorter'));
  await changed(soba.reply(await draft(), 'send'));
  same(box(), 'Make it shorter', 'your phone wrote this in the very moment the browser took out its “send”');
  // Google says no, or it says yes and the words are still there? Then nobody empties the box blindly, and you hear “Check if it’s there”.
  const look = (e) => e instanceof SobaError && e.maybeSaved && !e.changed;
  thenSo(() => { throw new SobaError('no'); });
  await assert.rejects(soba.reply(await draft(), 'send'), look); same(box(), 'send');
  sheet.set('Draft', 7, 3, ''); sheet.takeOut = async () => {};
  await assert.rejects(soba.reply(await draft(), 'send it'), look); same(box(), 'send it');
});
test('the same for a task and for your own request: they get their old words back', async () => {
  const [sheet, soba] = make(), task = (await soba.load()).items.Task[0];
  justBefore(sheet, () => sheet.set('Task', 3, 3, 'Another task'));
  await changed(soba.setTask(task, { status: 'Done' }));
  same([sheet.get('Task', 3, 3), sheet.get('Task', 5, 3)], ['Another task', task.cells[2]]);
  await soba.setTask((await soba.load()).items.Task[0], { status: 'Waiting', priority: 'Low' });
  same([sheet.get('Task', 5, 3), sheet.get('Task', 4, 3)], ['Waiting', 'Low'], 'two changes in one go still work');
  await soba.ask('Tea?');
  const wish = (await soba.load()).items.Out.at(-1);
  justBefore(sheet, () => sheet.set('Out', 4, wish.col, 'Green or black?\n— Miso'));
  await changed(soba.rewrite(wish, 'Coffee?'));
  same([sheet.get('Out', 3, wish.col), sheet.get('Out', 4, wish.col)], ['Tea?', 'Green or black?\n— Miso'], 'the answer still stands under its own question');
});
test('a new row above your reply: Soba stops, so your words never land in the wrong box', async () => {
  const [sheet, soba] = make(), s = await soba.load(), moved = (work) => assert.rejects(work, /^SobaError: The rows in “(In|Out)” are different now|^Error: The rows in “(In|Out)” are different now/);
  for (const tab of ['In', 'Out']) sheet.tabs[tab].splice(4, 0, ['', '🔗  Link']);
  await moved(soba.reply(s.items.In[0], 'A')); await moved(soba.ask('Tea?')); await moved(soba.moveToBin(s.items.Out[0])); await moved(soba.load());
  assert.equal(sheet.writes, 0);
});
test('a reply goes in the gold box', async () => {
  const [sheet, soba] = make(), s = await soba.load();
  await soba.reply(s.items.In[0], 'A'); await soba.reply(s.items.Out[0], 'thanks'); await soba.reply(s.items.Draft[0], 'send');
  same([sheet.get('In', 6, 3), sheet.get('Out', 5, 3), sheet.get('Draft', 7, 3)], ['A', 'thanks', 'send']);
  await assert.rejects(soba.reply(s.items.Task[0], 'x'));
});
test('Bin gets the whole item, then only that column is cleared', async () => {
  const [sheet, soba] = make(), done = (await soba.load()).items.Task[1], row = sheet.tabs.Bin.length + 1;
  await soba.moveToBin(done);
  assert.equal(sheet.get('Bin', row, 2), 'Task | What?: Water the plants | Priority: Low | Status: Done | Until: (blank) | Agent’s note: (blank)');
  assert.equal(sheet.get('Bin', row, 1), stamp(new Date('2026-12-26T11:00:00Z')));
  same([3, 4, 5, 6, 7].map((r) => sheet.get('Task', r, 4)), ['', '', '', '', '']);
  same([sheet.get('Task', 3, 3), sheet.get('Task', 3, 2)], ['Build the demo app', '💡  What?']);
});
test('nothing is cleared when the copy in Bin isn’t right', async () => {
  const [sheet, soba] = make(), done = (await soba.load()).items.Task[1], write = sheet.write.bind(sheet);
  sheet.write = async (spot, values) => write(spot, spot.tab === 'Bin' ? [[values[0][0], 'cut off']] : values);
  await changed(soba.moveToBin(done));
  assert.equal(sheet.get('Task', 3, 4), 'Water the plants');
});
test('nothing is written to Bin when the item changed', async () => {
  const [sheet, soba] = make(), done = (await soba.load()).items.Task[1];
  sheet.set('Task', 7, 4, 'Wait, one more thing');
  await changed(soba.moveToBin(done));
  assert.equal(sheet.writes, 0);
});
test('a wiped one in Bin: its words are gone, and every row keeps its place', async () => {
  const [sheet, soba] = make(), s = await soba.load(), [first, second] = s.bin, rows = sheet.tabs.Bin.length, rest = structuredClone(sheet.tabs.Bin);
  await soba.wipe(second);
  same([sheet.get('Bin', second.row, 1), sheet.get('Bin', second.row, 2)], [second.time, '']); rest[second.row - 1] = [second.time, '']; same(sheet.tabs.Bin, rest);
  const now = (await soba.load()).bin; assert.ok(!now.some((b) => b.row === second.row)); assert.equal(now.length, s.bin.length - 1);
  await soba.moveToBin(s.items.Task[1]); same([sheet.tabs.Bin.length, sheet.get('Bin', second.row, 2)], [rows + 1, '']); // The next one goes to the end, never into the gap.
  const last = (await soba.load()).bin.at(-1); await soba.wipe(last); await soba.moveToBin(s.items.Task[0]); assert.equal(sheet.tabs.Bin.length, rows + 2, 'also when the last one is wiped');
  sheet.set('Bin', first.row, 2, 'Something newer'); const before = structuredClone(sheet.tabs.Bin);
  await changed(soba.wipe(first)); same(sheet.tabs.Bin, before); // Somebody else's words are never wiped.
});
test('wiping looks at the very same words, also in that very moment', async () => {
  const [sheet, soba] = make(), old = (await soba.load()).bin[0];
  sheet.trouble = (what) => { if (what === 'takeOut') sheet.set('Bin', old.row, 2, 'A row that just moved here'); };
  await changed(soba.wipe(old)); assert.equal(sheet.get('Bin', old.row, 2), 'A row that just moved here', 'it stays, and nobody says “deleted”');
  sheet.trouble = null; sheet.set('Bin', old.row, 2, old.text);
  sheet.takeOut = async () => 0; sheet.clear = async () => assert.fail('it never clears a box without looking');
  await assert.rejects(soba.wipe(old), /still in Bin/); assert.equal(sheet.get('Bin', old.row, 2), old.text, 'Google didn’t find the words? Then they stay, and Soba says so');
  const done = []; sheet.takeOut = async () => { done.push(1); throw new SobaError('No connection right now. Please try again.', { maybeSaved: true }); };
  await assert.rejects(soba.wipe(old), (e) => !e.maybeSaved && /try again/.test(e.message)); same([sheet.get('Bin', old.row, 2), done.length], [old.text, 1]);
});
test('two finished things say the very same: only the one you chose goes, in every moment', async () => {
  const words = 'Task | What: Water the plants | Priority: Low | Status: Done | Until: (blank) | Note: Done', times = ['2026-12-26 09:00 JST', '2026-12-26 10:00 JST', '2026-12-26 11:00 JST'];
  const start = async () => { const [sheet, soba] = make(); sheet.tabs.Bin = [['When', 'What'], ['2026-12-26 08:30 JST', 'Hi'], ...times.map((t) => [t, words]), ['2026-12-26 12:00 JST', 'Out | Your request: Tea? | Agent’s answer: Yes | Your reply: Thanks']]; return { sheet, soba, mine: (await soba.load()).bin.find((b) => b.time === times[1]) }; };
  const moves = { up: (b) => b.splice(0, 1), down: (b) => b.unshift(['2026-12-26 08:00 JST', 'Something new']), swapped: (b) => b.splice(2, 3, b[4], b[2], b[3]), 'another time': (b) => { b[3] = ['2026-12-26 10:30 JST', words]; }, 'new words': (b) => { b[3] = [times[1], 'New words']; } };
  for (const [name, move] of Object.entries(moves)) {
    for (const when of ['before', 'mark', 'end', 'both']) { // The rows move before the first look, just before the mark, just before the end, or two times.
      const { sheet, soba, mine } = await start(), want = structuredClone(sheet.tabs.Bin); let asks = 0;
      const now = () => { move(sheet.tabs.Bin); move(want); };
      if (when === 'before') now(); else sheet.trouble = (what) => { if (what === 'takeOut') { asks += 1; if (when === 'both' ? asks === 2 || asks === 3 : asks === (when === 'mark' ? 1 : 2)) now(); } };
      const goes = ['end', 'both'].includes(when) && ['up', 'down', 'swapped'].includes(name), box = want[3]; // After the mark, it's still the right one, in its new row.
      if (goes) { await soba.wipe(mine); box[1] = ''; } else await changed(soba.wipe(mine));
      assert.deepEqual(sheet.tabs.Bin, want, `${name}, ${when}`);
    }
  }
});
test('the net drops in the middle of a delete: you still see the same words, without a mark, and a second try takes them. “Not sure” is only for the very last step', async () => {
  const mark = / 🗑️ [\da-f]{8}$/, drop = (sheet, nth, arrives) => { const real = sheet.takeOut.bind(sheet); let n = 0; sheet.takeOut = async (...x) => { n += 1; if (n === nth && !arrives) throw new SobaError('No connection right now. Please try again.', { maybeSaved: true }); const hit = await real(...x); if (n === nth) throw new SobaError('No connection right now. Please try again.', { maybeSaved: true }); return hit; }; };
  for (const [step, arrives, sure, left] of [[1, false, true, 'the words'], [1, true, true, 'a mark'], [2, false, false, 'a mark'], [2, true, false, 'nothing']]) {
    const [sheet, soba] = make(), old = (await soba.load()).bin[1], want = structuredClone(sheet.tabs.Bin), take = sheet.takeOut; drop(sheet, step, arrives);
    await assert.rejects(soba.wipe(old), (e) => !e.maybeSaved === sure); const box = sheet.get('Bin', old.row, 2), now = (await soba.load()).bin.find((b) => b.row === old.row);
    assert.equal(box === '' ? 'nothing' : mark.test(box) ? 'a mark' : 'the words', left); assert.deepEqual(now, left === 'nothing' ? undefined : old);
    const asked = []; sheet.takeOut = (...x) => { asked.push(x[2] ?? ''); return take.apply(sheet, x); };
    if (now) { await soba.wipe(now); assert.equal(asked[0].replace(mark, ''), old.text, 'never two marks'); } want[old.row - 1][1] = ''; same(sheet.tabs.Bin, want);
  }
  const [sheet, soba] = make(), words = (await soba.load()).bin[0].text; sheet.tabs.Bin = [['When', 'What'], ['2026-12-26 09:00 JST', words], ['2026-12-26 10:00 JST', words], ['2026-12-26 11:00 JST', words]]; // The twin has the mark, and the net drops before it goes away again.
  const before = (await soba.load()).bin, mine = before[1]; drop(sheet, 2, false); sheet.trouble = (what, x) => { if (what === 'takeOut' && x) { sheet.trouble = null; sheet.tabs.Bin.splice(1, 1); } };
  await assert.rejects(soba.wipe(mine), (e) => !e.maybeSaved); const after = (await soba.load()).bin; assert.deepEqual(after.map((b) => [b.time, b.text]), before.slice(1).map((b) => [b.time, b.text])); assert.match(sheet.get('Bin', 3, 2), mark);
  await soba.wipe(after[1]); assert.deepEqual(sheet.tabs.Bin, [['When', 'What'], ['2026-12-26 10:00 JST', words], ['2026-12-26 11:00 JST', '']]);
});
test('two with the same words and the same time: nobody can tell them apart, so both stay, and Soba says why', async () => {
  const words = 'Task | What: Water the plants | Priority: Low | Status: Done | Until: (blank) | Note: Done', time = '2026-12-26 10:00 JST', other = '2026-12-26 09:00 JST', alike = /tell them apart/;
  const start = async (first) => { const [sheet, soba] = make(); sheet.tabs.Bin = [['When', 'What'], [first, words], [time, words], ['2026-12-26 11:00 JST', 'Hi']]; const { bin } = await soba.load(); return { sheet, soba, bin, mine: bin[1] }; };
  const stays = async ({ sheet, soba, mine }, seen) => { await assert.rejects(soba.wipe(mine, seen), (e) => e.changed && !e.maybeSaved && alike.test(e.message)); };
  const one = await start(time), before = structuredClone(one.sheet.tabs.Bin); one.sheet.trouble = (what) => assert.ok(what !== 'takeOut', 'it doesn’t even try'); await stays(one); same(one.sheet.tabs.Bin, before);
  one.sheet.set('Bin', 2, 2, `${words} 🗑️ 1a2b3c4d`); await stays(one); assert.equal(one.sheet.get('Bin', 3, 2), words, 'you don’t see that mark, so they’re still the same for you');
  for (const nth of [1, 2]) { // The second one comes in that very moment, before the mark or before the last look: then the first one gets its own words back.
    const late = await start(other); let asks = 0; const read = late.sheet.read.bind(late.sheet); late.sheet.read = async (...x) => { asks += 1; if (nth === 2 && asks === 2) late.sheet.set('Bin', 2, 1, time); return read(...x); };
    if (nth === 1) late.sheet.trouble = (what) => { if (what === 'takeOut') late.sheet.set('Bin', 2, 1, time); };
    await stays(late); same(late.sheet.tabs.Bin, before);
  }
  const gone = await start(time); gone.sheet.tabs.Bin.splice(1, 1, ['2026-12-26 08:00 JST', 'Hi']); const left = structuredClone(gone.sheet.tabs.Bin); // You saw two, and a helper took one of them away a blink ago. Was it yours?
  await stays(gone, gone.bin); same(gone.sheet.tabs.Bin, left); await gone.soba.wipe((await gone.soba.load()).bin[1]); assert.equal(gone.sheet.get('Bin', 3, 2), '', 'you looked again, and there’s only one: it goes');
});
test('the twin with the mark moves once more: it still gets its own words back', async () => {
  const words = 'Hi there', [sheet, soba] = make(); sheet.tabs.Bin = [['When', 'What'], ['2026-12-26 08:00 JST', 'A'], ['2026-12-26 09:00 JST', words], ['2026-12-26 10:00 JST', words]]; const mine = (await soba.load()).bin[1]; let asks = 0;
  sheet.trouble = (what) => { if (what === 'takeOut' && (asks += 1) < 4) { if (asks === 1) sheet.tabs.Bin.splice(1, 1); else sheet.tabs.Bin.splice(1, 0, [`2026-12-26 07:0${asks} JST`, 'B']); } };
  await changed(soba.wipe(mine)); assert.equal(asks, 4); assert.deepEqual(sheet.tabs.Bin.slice(-2), [['2026-12-26 09:00 JST', words], ['2026-12-26 10:00 JST', words]]);
});
test('words in Bin that look like a formula stay, and Soba says so', async () => {
  const [sheet, soba] = make();
  for (const odd of ['=1+1', '+1 for tea', "'quoted'"]) { sheet.set('Bin', 2, 2, odd); await assert.rejects(soba.wipe((await soba.load()).bin.find((b) => b.row === 2)), /still in Bin/); assert.equal(sheet.get('Bin', 2, 2), odd); }
});
test('Bin reads everything back, word for word', async () => {
  const soba = new Soba(new DemoSheet()), s = await soba.load();
  for (const item of [s.items.Out[0], s.items.Draft[0], s.items.In[0], s.items.Task[1]]) {
    await soba.moveToBin(item);
    const back = (await soba.load()).bin.at(-1);
    same([back.item.tab, back.item.cells, back.title], [item.tab, item.cells.map((c) => c.trim()), item.title]);
  }
});
test('Bin understands small differences, and shows everything else as it is', () => {
  const old = (text) => new Binned(2, '2026-12-26 19:49 JST', text);
  same(old('Task | What: Vote on a name | Priority: (blank) | Status: Done | Until: (blank) | Note: All said yes. | Moved to Bin by Udon.').item.cells, ['Vote on a name', '', 'Done', '', 'All said yes. | Moved to Bin by Udon.']);
  same(old("In | What?: Tea?\n | Why?: It's cold. | How?: Write yes | no | Your reply: (blank; you said yes in the chat)").item.cells, ['Tea?', "It's cold.", 'Write yes | no', '(blank; you said yes in the chat)']);
  same(old("Out | Your request: Lunch? | Agent's answer: Soba. Why: it's good. | Your reply: ok").item.cells, ['Lunch?', "Soba. Why: it's good.", 'ok']);
  same(old("In | 💡  What?: Tea? | 🌱  Why?: It's cold. | 🛠️  How?: Write yes. | 💛  Your reply: yes").item.cells, ['Tea?', "It's cold.", 'Write yes.', 'yes']);
  const odd = old('Hall | Mochi to Everyone: good morning');
  same([odd.item, odd.title, odd.kind, odd.label], [null, 'Mochi to Everyone: good morning', 'Other', '']);
  const wish = old('Custom | Wish: No rhymes | You said: No more rhymes, please.');
  same([wish.kind, wish.label], ['Other', 'Wish']);
  same(['In', 'Out', 'Task', 'Draft'].map((t) => new Binned(2, '', { In: 'In | What?: a | Why?: b | How?: c | Your reply: d', Out: 'Out | Your request: a | Agent’s answer: b | Your reply: c', Task: 'Task | What?: a | Priority: b | Status: c | Until: d | Agent’s note: e', Draft: 'Draft | Where?: a | Who?: b | What?: c | Why?: d | Your reply: e' }[t]).kind), KINDS.slice(0, 4));
  assert.equal(old('Old note').title, 'Old note');
  assert.equal(old('Out | Your request: Half an item').item, null);
  assert.equal(old('').title, '');
  const lunch = old('Out | Your request: What should I eat? | Agent’s answer: Something warm.\nTry the Lunch set near the station. | Your reply: ok');
  same([has(lunch.words, 'lunch'), has(lunch.words, 'your reply')], [true, false], 'search doesn’t find our own labels');
  assert.equal(around(lunch.words, 'lunch'), '…warm. Try the Lunch set near the station. ok');
  assert.equal(around(lunch.words, 'pizza'), null);
  assert.equal(around(`Lunch first. ${'Then some more words. '.repeat(9)}`, 'lunch'), 'Lunch first. Then some more words. Then some more words. Then…');
});
test('in a fresh sheet a helper’s first row doesn’t look like a headline', () => {
  // Google gives a new row the look of the row above it. So that one has to look like all the others.
  const painted = longLists().requests.map((r) => r.repeatCell), fresh = Object.fromEntries(blank().sheets.map((s) => [s.properties.title, s]));
  for (const tab of ['Hall', 'Bin', 'Book']) {
    const { properties: { sheetId, gridProperties: { frozenRowCount } }, data: [{ rowData }] } = fresh[tab], last = rowData.at(-1).values;
    assert.equal(rowData.length, frozenRowCount + 1, `${tab}: one line under the headline`);
    last.forEach((v, x) => { if (v.userEnteredValue) same(v.userEnteredFormat, painted.find(({ range: r }) => r.sheetId === sheetId && x >= r.startColumnIndex && x < r.endColumnIndex).cell.userEnteredFormat, tab); });
  }
});
test('a fresh Hall has only the columns it needs, and every color fits inside its tab', () => {
  const size = new Map(blank().sheets.map((s) => [s.properties.sheetId, s.properties.gridProperties])), hall = blank().sheets.find((s) => s.properties.title === 'Hall').properties.sheetId;
  assert.equal(size.get(hall).columnCount, 5, 'empty columns count for Google’s limit, too');
  for (const { repeatCell: { range: r } } of longLists().requests) assert.ok(r.endRowIndex <= size.get(r.sheetId).rowCount && r.endColumnIndex <= size.get(r.sheetId).columnCount);
});
test('dates are short', () => {
  const short = (t) => when(t, '2026-12-27');
  same(['2026-12-27 00:26 JST', '2026-12-06 21:10 JST', '2025-12-26 21:10 JST', '2026-12-26', 'yesterday', '', '2026-13-26 10:00', '2026-12-27 09:05 GMT+1', '2026-12-26 09:05 UTC'].map(short),
    ['00:26', 'Dec 6, 21:10', 'Dec 26 2025, 21:10', 'Dec 26', 'yesterday', '', '2026-13-26 10:00', '09:05', 'Dec 26, 09:05']);
});
test('the time is your own time', () => {
  const moment = new Date('2026-12-26T11:00:00Z');
  assert.equal(stamp(moment, 'Asia/Tokyo'), '2026-12-26 20:00 JST');
  assert.equal(stamp(new Date('2026-12-26T15:00:00Z'), 'Asia/Tokyo'), '2026-12-27 00:00 JST', 'midnight is 00, not 24');
  for (const zone of ['Asia/Tokyo', 'Europe/Paris', 'America/New_York', 'Asia/Kolkata', 'UTC']) assert.equal(when(stamp(moment, zone), stamp(moment, zone).slice(0, 10)).length, 5, stamp(moment, zone));
});
test('today is the day on your own clock, and a long Hall gets it quickly', () => {
  const zone = process.env.TZ, real = Intl.DateTimeFormat; let made = 0;
  try {
    for (const tz of ['Asia/Tokyo', 'America/Los_Angeles', 'Pacific/Kiritimati', 'America/St_Johns', 'UTC']) { process.env.TZ = tz; assert.match(when(stamp()), /^\d\d:\d\d$/, `${tz}: a message from now shows only its time`); }
    Intl.DateTimeFormat = function (...x) { made += 1; return new real(...x); };
    for (let i = 0; i < 300; i++) when('2025-12-26 21:10 JST');
  } finally { Intl.DateTimeFormat = real; if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; }
  assert.equal(made, 0, 'asking Intl each time takes longer than drawing the message');
});
test('task choices', async () => {
  const [sheet, soba] = make();
  await soba.setTask((await soba.load()).items.Task[0], { status: 'Waiting' });
  await soba.setTask((await soba.load()).items.Task[0], { priority: '' });
  same([sheet.get('Task', 4, 3), sheet.get('Task', 5, 3)], ['', 'Waiting']);
});
test('you can change your reply, but not after “send”', async () => {
  const [sheet, soba] = make();
  await soba.reply((await soba.load()).items.In[0], 'A');
  const old = (await soba.load()).items.In[0];
  await soba.reply(old, 'B, please');
  await changed(soba.reply(old, 'C'));
  assert.equal(sheet.get('In', 6, 3), 'B, please');
  await soba.reply((await soba.load()).items.Draft[0], 'send');
  const sent = (await soba.load()).items.Draft[0];
  assert.equal(sent.sending, true);
  await assert.rejects(soba.reply(sent, 'wait'));
  assert.equal(sheet.get('Draft', 7, 3), 'send');
});
test('you can change a request until it’s answered', async () => {
  const [sheet, soba] = make(), out = (await soba.load()).items.Out;
  await soba.rewrite(out[1], 'Find a quiet tea place.');
  await assert.rejects(soba.rewrite(out[0], 'x'));
  const fresh = (await soba.load()).items.Out[1];
  sheet.set('Out', 4, 4, 'Try Kissa Blue!');
  await changed(soba.rewrite(fresh, 'x'));
  same([sheet.get('Out', 3, 3), sheet.get('Out', 3, 4)], ['Give me two easy lunch ideas.', 'Find a quiet tea place.']);
});
test('the “Open” button only comes when it’s asked clearly', () => {
  const app = (how, said) => inbox(how, { said }).app?.name;
  same([app('1. Open Claude Code, the Mochi chat, and tap Allow.'), app('Please open Codex and tap Allow'), app('open the ChatGPT app')], ['Claude', 'Codex', 'ChatGPT']);
  same([app('Write 1, 2 or 3.\n— Claude, with the bros'), app('Open Soba on your iPhone'), app('Open Claude', 'ok')], [undefined, undefined, undefined]);
  // The app to open and the answers stand next to each other, in In and in Out.
  const pick = '\n— Miso\n\nPick one: Done / Later / Need help', out = (answer) => new Item('Out', 3, ['Hm?', answer, '']);
  for (const [words, name] of [['Open Claude, then open our chat.', 'Claude'], ['2. Open our chat “Miso” in the Claude app. Your phone is fine.', 'Claude'], ['You can open the Claude app by yourself.', 'Claude'], ['Open our chat in ChatGPT, and type: hello', 'ChatGPT'], ['Open Codex', 'Codex']]) {
    for (const item of [new Item('In', 3, ['May it go online?', '', words + pick, '']), out(words + pick)]) same([item.app?.name, item.quick], [name, ['Done', 'Later', 'Need help']]);
  }
  same([out('Soba is open. Claude did it in one day.\n— Claude').app, out('All good now.\n— Claude\n\nPick one: yes / no').app], [null, null]);
  assert.equal(out('Open Claude, please.\n— Miso\n\nThank you, it works now!\n— Miso').app, null, 'an old step is over');
  assert.equal(out('All set.\n— Yuzu\n\nOpen Claude, please.\n— Miso').app?.name, 'Claude');
  for (const no of ["Don't open our chat in Claude.", 'Don’t open Claude yet.', 'Please do not open the Claude app.', 'Never open Claude for this.', "You don't have to open Claude.", 'No need to open Claude.'])
    same([app(no), out(no + pick).app], [undefined, null], no);
  same([app("Don't open Codex. Open Claude, then tap Allow."), app('Not sure? Open Claude and look.')], ['Claude', 'Claude']);
});
test('every item is on Home once', async () => {
  const s = await make()[1].load();
  same(s.forYou.map((i) => i.tab), ['In', 'Draft', 'Out']);
  assert.equal(s.forYou.length + s.withTeam.length, s.items.In.length + s.items.Draft.length + s.items.Out.length);
});
test('on Home you can only say “Send it” when you see all of it', () => {
  const draft = (where, who, words = 'Hi! See you at 10.') => new Item('Draft', 3, [where, who, words, '', '']).readFirst;
  const team = Array.from({ length: 14 }, (_, i) => `demo.friend${i}@example.com`).join(', ');
  same([draft('Email', 'Demo Friend'), draft('Email', team), draft('', 'Demo Friend'), draft('Email', ''), draft(`Email. ${'From the second account. '.repeat(8)}`, 'Demo Friend'), draft('Email', 'Demo Friend', 'A long story. '.repeat(40))], [false, true, true, true, true, true]);
  assert.equal(new Item('In', 3, ['Is this OK? '.repeat(20), '', 'Write “yes” or “no”.', '']).readFirst, true);
  assert.equal(new Item('Out', 3, ['Please help. '.repeat(20), 'Done!', '']).readFirst, false, 'that’s your own request');
});
test('one-tap replies', () => {
  const quick = (how) => inbox(how).quick;
  for (const [how, want] of [
    ['Write 1, 2 or 3 in the gold box. Something else? Write “more ideas”. Not now? Write “stop”.', ['1', '2', '3', 'more ideas']],
    ['Type "yes" and I\'ll start. Tap “Sign in with Google”.', ['yes']],
    ['Reply A or B', ['A', 'B']],
    ['Tell me what you think.', []],
    ["Please don't write “delete” yet. Look first.", []],
    ['Write “yes” to keep it, or “no” to stop. Never write “delete”.', ['yes', 'no']],
    ["I'll do the rest and show you.", ['Go for it', 'Not now']],
    ['I can start tonight. Never write “delete”.\n👉 Pick one: yes / no / later', ['yes', 'no', 'later']],
    ['Pick one: 1/9 / 1/16 / later', ['1/9', '1/16', 'later']],
    ['Pick one: yes/no', ['yes', 'no']],
    ['**Pick one:** “yes” / “no”', ['yes', 'no']],
    ['Pick one: 1/9/1/16', []],
    ['Pick one: send / wait', []],
    ['Write “delete” or “keep”.', []],
    ['Pick one: yes', []],
    ['Pick one: yes / no, and please also tell me the whole story', []],
    ['Pick one：はい / いいえ', ['はい', 'いいえ']],
    ['Pick one: はい／いいえ／あとで', ['はい', 'いいえ', 'あとで']],
    ['Pick one: 「1月9日」 / 「1月16日」', ['1月9日', '1月16日']],
    ['Pick one: 네 / 아니요 / 나중에', ['네', '아니요', '나중에']],
    ['First idea. Pick one: a / b', []],
    ['Pick one: old / words\n\nPick one: new / ones', ['new', 'ones']],
    ['Pick one: yes / no\r\n— Yuzu', ['yes', 'no']],
  ]) same(quick(how), want, how);
  same(inbox('', { what: 'Which color?' }).quick, []);
  // In Korean and Japanese the asking word may stand anywhere. “어때요?”, “いつもの” and “何か” still ask for a yes or a no.
  const own = ['저녁은 언제가 좋아요?', '이 색 중 어느 게 좋아요?', '받는 사람은 누구예요?', '夕食は何時がいいですか？', '色はどれにしますか？', '次はどうしますか？'], either = ['오늘 저녁에 소바 어때요?', '언제든 바꿀 수 있어요. 시작할까요?', 'いつもの店でいいですか？', '何か食べに行きますか？'];
  same([own.filter((what) => inbox('', { what }).quick.length), either.filter((what) => inbox('', { what }).quick.length !== 2)], [[], []]);
  same(['이름을 써 주세요.', '하나만 골라 주세요.', '名前を書いてください。', 'ひとつ選んでください。'].filter((how) => quick(how).length), []);
  const how = 'The room is free on both days.\n\nPick one: 1/9 / 1/16\n\n— Yuzu';
  assert.equal(inbox(how).how, 'The room is free on both days.\n\n— Yuzu', 'the buttons say it already');
  assert.equal(inbox(how, { said: '1/9' }).how, how, 'after your answer all of it is there again');
  assert.equal(inbox('Pick one: any day you like, or tell me more').how, 'Pick one: any day you like, or tell me more');
});
test('yes or no, or your own words: the same as on the iPhone', () => {
  const list = JSON.parse(readFileSync(new URL('quick.json', import.meta.url), 'utf8')), quick = ([what, how]) => inbox(how, { what }).quick;
  for (const ask of list['yes or no']) same(quick(ask), ['Go for it', 'Not now'], ask.join(' '));
  for (const ask of list['your own words']) same(quick(ask), [], ask.join(' '));
});
test('an answer in Out can have one-tap replies too', () => {
  const out = (answer, said = '') => new Item('Out', 3, ['Hi', answer, said]);
  const asks = out("I'd make it tiny.\n\nPick one: yes, make it tiny / take the page out / leave it\n— Yuzu");
  same([asks.quick, asks.how, asks.cardWords], [['yes, make it tiny', 'take the page out', 'leave it'], "I'd make it tiny.\n\n— Yuzu", "I'd make it tiny.\n\n— Yuzu"]);
  for (const words of ['Write “yes” or “no”.', 'Want me to go on?', 'Pick one: send / wait', '⏳ Working on it.\nPick one: yes / no']) same(out(words).quick, [], words);
  assert.equal(out('Pick one: send / wait').how, 'Pick one: send / wait');
  // A big step like “Post it on X” is never a button. The other answers still are, and you see the whole line.
  const film = 'Watch it here.\n— Tofu\n\nPick one: Love it / Post it on X / Change something';
  for (const item of [out(film), inbox(film)]) same([item.quick, item.how], [['Love it', 'Change something'], film]);
  same(inbox(film).signed(['Tofu']).cells[2], 'Watch it here.\n\nPick one: Love it / Post it on X / Change something');
  same(out('Pick one: Send it / Delete it / Later').quick, [], 'one answer alone is no choice');
  same([out('Pick one: yes / no', 'yes').quick, out('Pick one: yes / no', 'yes').how], [[], 'Pick one: yes / no']);
});
test('who wrote it: only a name from Role counts, and nobody is ever guessed', () => {
  const team = ['Mochi', ' Nyx ', 'C++ (x)', ''], who = (text, names = team) => voices(text, names).map((v) => [v.name, v.text]);
  same(who('Tea is ready.\n— Mochi'), [['Mochi', 'Tea is ready.']]);
  same(who('Tea is ready.\n\n— mochi 🍜\n'), [['Mochi', 'Tea is ready.']], 'big or small letters, and an emoji');
  same(who('First part.\n— Mochi\n\nNyx: me too — really.\n– Nyx'), [['Mochi', 'First part.'], ['Nyx', 'Nyx: me too — really.']]);
  same(who('First part.\n— Mochi\nMore words without a name.'), [['Mochi', 'First part.'], [null, 'More words without a name.']]);
  same(who('All good — Mochi'), [['Mochi', 'All good']], 'at the very end it may follow the last words');
  for (const text of ['ok\n— Somebody', '“Be water.”\n— Bruce Lee', 'I asked — Mochi\nand more', 'x\n— Mochi and Nyx', 'x\n- Mochi', 'No sign here']) same(who(text), [[null, text]], text);
  same(who('Which?\n— Nyx\nPick one: a / b'), [['Nyx', 'Which?\n\nPick one: a / b']]);
  same(who('x\n— C++ (x)'), [['C++ (x)', 'x']], 'odd letters in a name are only letters');
  same([who('x\n— Mochi', []), who('— Mochi'), who(' \n ')], [[[null, 'x\n— Mochi']], [], []]);
});
test('a sign at the end of one answer stays with it when another helper adds an answer', () => {
  const read = (text) => voices(text, ['Pip', 'Momo']);
  const first = { name: 'Pip', text: 'Sheet: yes. (Note: see you soon)' }, second = { name: 'Momo', text: 'Sheet: yes.' };
  same(read('Sheet: yes. (Note: see you soon — Pip)\n\nSheet: yes.\n— Momo'), [first, second]);
  same(read(first.text + '\n— Pip\n\nSheet: yes.\n— Momo'), [first, second]);
  const note = 'Sheet: yes. (Note:\n' + 'A long line. '.repeat(30) + 'See you soon';
  same(read(note + ' — Pip)\n\nSheet: yes.\n— Momo\n\nPick one: a / b'), [
    { name: 'Pip', text: note + ')' }, { name: 'Momo', text: 'Sheet: yes.\n\nPick one: a / b' },
  ]);
  same(read('Yes — Pip 🍜\r\n\r\nSheet: yes.\r\n— Momo'), [{ name: 'Pip', text: 'Yes' }, second]);
  same(read('One.\n\nTwo.\nThree. — **pip**\n  \nFour.\nFive. – Momo'), [
    { name: 'Pip', text: 'One.\n\nTwo.\nThree.' }, { name: 'Momo', text: 'Four.\nFive.' },
  ]);
});
test('a name in the middle of an answer is still part of the words', () => {
  const mention = 'I asked — Pip';
  same(voices(mention + '\n\n— Momo', ['Pip', 'Momo']), [{ name: 'Momo', text: mention }]);
  const unsigned = mention + '\n\nAnd then?';
  same(voices(unsigned, ['Pip', 'Momo']), [{ name: null, text: unsigned }]);
  for (const words of ['I asked — Pip said yes.', 'I asked — Pip\nsaid yes.', 'Who was it — Pip?', 'Thanks — Somebody']) {
    const text = words + '\n\nHere is the rest.';
    same(voices(text + '\n— Momo', ['Pip', 'Momo']), [{ name: 'Momo', text }], words);
  }
});
test('names on list items stay in the answer above a standalone sign', () => {
  const read = (text) => voices(text, ['Pip', 'Momo']);
  const menu = '• Soup — Pip\n\n• Tea — Momo';
  for (const gap of ['\n', '\n\n']) {
    const text = menu + gap + 'All good.';
    same(read(text + '\n— Momo'), [{ name: 'Momo', text }]);
  }
  for (const start of ['- ', '* ', '+ ', '– ', '— ', '1. ', '12) ', '  - [x] ', '> * ', '▪ ', '▪\uFE0F ', '1\uFE0F\u20E3 ', '2\u20E3', '🔟 ', '① ', '⑳', '・', '> ・ ']) {
    const text = 'Menu:\n' + start + 'Soup — **Pip**\n\nAll good.';
    same(read(text + '\n— Momo\n\nAnother idea.\n— Pip'), [
      { name: 'Momo', text }, { name: 'Pip', text: 'Another idea.' },
    ], start);
  }
});
test('names on emoji list items stay put, while other emoji can start a signed answer', () => {
  const read = (text) => voices(text, ['Pip', 'Momo']);
  for (const marker of ['✅', '⬜', '👉']) for (const variant of ['', '\uFE0F']) {
    const text = marker + variant + ' Soup — Pip\n\nOk';
    same(read(text + '\n— Momo'), [{ name: 'Momo', text }]);
  }
  same(read('🍜 Soup — Pip\n\nOk\n— Momo'), [{ name: 'Pip', text: '🍜 Soup' }, { name: 'Momo', text: 'Ok' }]);
});
test('a smiley before a signed note keeps its closing parenthesis', () => {
  for (const [line, text] of [
    ['Fine :) (see — Pip)', 'Fine :) (see)'],
    ['Fine (see (details) — Pip)', 'Fine (see (details))'],
    ['Fine :) (see (details — Pip))', 'Fine :) (see (details))'],
    ['Fine (done) — Pip)', 'Fine (done)'],
    ['はい（メモ — Pip）', 'はい（メモ）'],
    ['はい（メモ（一つ）と、 — Pip）🍜', 'はい（メモ（一つ）と、）'],
    ['はい（済み） — Pip）', 'はい（済み）'],
    ['はい（メモ (note — Pip)）', 'はい（メモ (note)）'],
    ['はい（メモ — Pip)', 'はい（メモ)'],
  ]) {
    const first = { name: 'Pip', text };
    same(voices(line, ['Pip']), [first], line);
    same(voices(line + '\n\nAll good.\n— Momo', ['Pip', 'Momo']), [first, { name: 'Momo', text: 'All good.' }], line);
  }
});
test('the sign goes away once the name shows, and a draft’s own words are never touched', () => {
  const team = ['Mochi', 'Nyx'], ask = inbox('Look at both.\n👉 Pick one: Blue / Red\n— Mochi');
  same(ask.signed(team), { name: 'Mochi', cells: ['Help?', '', 'Look at both.', ''] });
  same(ask.quick, ['Blue', 'Red'], 'the buttons stay');
  same(inbox('Look at both.', { what: 'Help? — Nyx' }).signed(team), { name: 'Nyx', cells: ['Help?', '', 'Look at both.', ''] });
  same(inbox('Look. — Mochi', { what: 'Help? — Nyx' }).signed(team).name, null, 'two names: then we don’t know');
  const draft = new Item('Draft', 3, ['Email', 'Miso', 'See you soon!\n— Mochi', 'You asked me. — Mochi', '']), one = draft.signed(team);
  same([one.name, one.cells[2], one.cells[3]], ['Mochi', 'See you soon!\n— Mochi', 'You asked me.']);
  same(new Item('Task', 3, ['Tea', '', 'To do', '', 'Bought it.\n— Nyx']).signed(team).cells[4], 'Bought it.');
  same(new Item('Out', 3, ['Hi — Nyx', 'x\n— Mochi', '']).signed(team).name, null, 'your own request is always yours');
});
test('a big step is never a button, also in other languages', () => {
  const quick = (first) => new Item('Out', 3, ['A?', `Hi!\nPick one: ${first} / no`, '']).quick;
  const never = ['Send it', 'Sent', 'Resend', 'Sharing', 'Delete all', 'Order now', 'Post it', 'Pay ¥500', 'ＳＥＮＤ',
    '送信する', '送って', '共有', '削除する', '支払う', '買う', '設定を変える', '发送', '删除', '付款', '购买', '보내기', '삭제', '결제하기',
    '送ります', '送金', '提出する', '消します', '払います', '振り込む', '買います', '注文する', '보낼게요', '발송', '제출', '올려 주세요', '지우기', '지워 주세요', '이체하기', '구입', '주문하기', '설정을 바꾸기',
    'Enviar', 'Envíalo', 'Compartir', 'Publicar', 'Borrar todo', 'Eliminar', 'Pagar', 'Compartilhar', 'Apagar', 'Excluir', 'Invia', 'Condividi', 'Cancella', 'Paga ora',
    'Envoyer', 'Partager', 'Supprimer', 'Payer', 'Acheter', 'Senden', 'Abschicken', 'Löschen', 'Bezahlen', 'Teilen', 'Versturen', 'Verwijder', 'Betaal',
    'Kirim', 'Hapus', 'Bayar', 'Gönder', 'Sil', 'Satın al', 'Gửi', 'Xóa', 'Ipadala', 'Отправить', 'Удалить', 'Оплатить', 'ส่ง', 'ลบ', 'भेजें', 'हटाएं', 'إرسال', 'حذف'];
  const fine = ['yes', 'later', 'Cold soba', 'I like it', 'はい', 'あとで', '買い物', '公園', '今回は見送る', '取り消し', 'お願いします', 'また今度', '네, 해 주세요', '나중에', '올리브', '지금은 괜찮아요', '好', '以后再说', 'Sí', 'Oui', 'Ja', 'Später', 'Pagoda', 'Mandarin', 'Exclusive', 'Compromise', 'Borrow it', 'Public garden',
    'Sender A', 'Poster', 'Post office', 'Paper', 'Payday', 'Teil 1', 'Silk', 'Envelope', 'Paglia', 'Order of days', 'One transfer', 'Компас', 'Border', 'Compote', 'Kopi', 'Machen wir'];
  same([never.filter((w) => quick(w).length), fine.filter((w) => !quick(w).length)], [[], []]);
});
test('long words get short', () => {
  assert.equal(short('Hello', 10, 2), null);
  assert.equal(short('word '.repeat(40), 22, 5), 'word word word word…');
  assert.notEqual(short('a long enough line here\n'.repeat(9), 500, 5), null);
  assert.equal(short('👩‍👩‍👧'.repeat(60), 10, 3), `${'👩‍👩‍👧'.repeat(10)}…`, 'a family stays together');
  assert.equal(short('', 10, 2), null);
});
test('a lost answer says “look first”', async () => {
  for (const work of [(s, i) => s.setTask(i, { status: 'Waiting' }), (s) => s.ask('Noodles?'), (s, i) => s.moveToBin(i)]) {
    const [sheet, soba] = make(), done = (await soba.load()).items.Task[1];
    sheet.dropNext = true;
    await assert.rejects(work(soba, done), (e) => e.maybeSaved && /Check if it’s there/.test(e.message));
  }
  const [sheet, soba] = make();
  sheet.trouble = () => { throw new SobaError('No connection right now. Please try again.'); };
  await assert.rejects(soba.ask('Noodles?'), (e) => !e.maybeSaved, 'nothing left the browser');
});
test('trying again after a lost answer never saves it twice', async () => {
  const [sheet, soba] = make(), done = (await soba.load()).items.Task[1], rows = sheet.tabs.Bin.length, lose = async (work) => { sheet.dropNext = true; await assert.rejects(work(), (e) => e.maybeSaved); sheet.trouble = null; };
  await lose(() => soba.moveToBin(done));
  assert.equal(sheet.get('Task', 3, 4), 'Water the plants', 'it’s still in Task');
  await soba.moveToBin(done);
  same([sheet.tabs.Bin.length - rows, sheet.get('Task', 3, 4)], [1, ''], 'one copy, and now it’s cleared');
  await lose(() => soba.ask('Noodles?'));
  await soba.ask('Noodles?');
  assert.equal(sheet.tabs.Out[2].filter((w) => w === 'Noodles?').length, 1);
  await soba.ask('Noodles?');
  assert.equal(sheet.tabs.Out[2].filter((w) => w === 'Noodles?').length, 2, 'asking for the same thing again on purpose still works');
});
test('two finished things with the same words both get their own row in Bin', async () => {
  const [sheet, soba] = make(), rows = sheet.tabs.Bin.length;
  for (const col of [5, 6]) { sheet.set('Task', 3, col, 'Buy milk'); sheet.set('Task', 5, col, 'Done'); }
  for (const item of (await soba.load()).items.Task.filter((i) => i.cells[0] === 'Buy milk')) await soba.moveToBin(item);
  assert.equal(sheet.tabs.Bin.length - rows, 2);
});
test('typing “send” in a draft’s box is the same as the button, so never without a name', async () => {
  const { yes, no } = JSON.parse(readFileSync(new URL('send.json', import.meta.url), 'utf8')); // The iPhone app's tests read the same list.
  for (const words of yes) assert.ok(saysSend(words), words);
  for (const words of no) assert.ok(!saysSend(words), words);
  const [sheet, soba] = make();
  sheet.set('Draft', 4, 3, '');
  const [d] = (await soba.load()).items.Draft;
  await assert.rejects(soba.reply(d, 'Send it!'), /no name on this draft/);
  same([sheet.get('Draft', 7, 3), sheet.writes], ['', 0]);
  await soba.reply(d, 'Send it to Mia');
  assert.equal(sheet.get('Draft', 7, 3), 'Send it to Mia', 'a change is fine');
  sheet.set('Draft', 4, 3, 'Ann'); sheet.set('Draft', 5, 3, ''); sheet.set('Draft', 7, 3, ''); // A helper is still writing it.
  await assert.rejects(soba.reply((await soba.load()).items.Draft[0], 'send'), /no words in this draft/);
  assert.equal(sheet.get('Draft', 7, 3), '');
});
test('the team’s ⏳ isn’t counted', async () => {
  const [sheet, soba] = make();
  sheet.set('Out', 4, 3, '⏳ I read your reply. Still cooking!');
  const s = await soba.load();
  same([s.needs, s.items.Out[0].stillGoing, s.items.Out[0].state], [2, true, 'The team is on it']);
});
test('places in the sheet, there and back', () => {
  assert.equal(a1({ tab: 'In', row: 3, col: 27, rows: 4, cols: 1 }), "'In'!AA3:AA6");
  same([702, 703].map((col) => a1({ tab: 'x', row: 1, col, rows: 1, cols: 1 })), ["'x'!ZZ1:ZZ1", "'x'!AAA1:AAA1"]);
  assert.equal(a1({ tab: "It's" }), "'It''s'");
  same(area('Hall!B48:E48'), { tab: 'Hall', row: 48, col: 2, rows: 1, cols: 4 });
  same(area("'In'!AA3"), { tab: 'In', row: 3, col: 27, rows: 1, cols: 1 });
  assert.equal(area('nonsense'), null);
});
test('a wish in Custom is one short line, also when an older sheet has your full words next to it', async () => {
  const sheet = new DemoSheet(), soba = new Soba(sheet), { custom } = await soba.load();
  same(custom.map((w) => w.text), ['Call me Captain ⚓️', 'Short answers, please']);
  sheet.set('Custom', 2, 3, 'Please call me Captain from now on.'); same((await soba.load()).custom, custom);
});

test('a row of Out with a name nobody knows, or with the name or picture of another row, stops everything and says how to put it back', async () => {
  for (const [row, label] of [[3, 'おねがい'], [3, 'Agent’s answer'], [3, '💛  부탁'], [4, '  '], [5, '🤖  agent’s ANSWER'], [5, '📝  Your reply']]) {
    const [sheet, soba] = make(); sheet.set('Out', row, 2, label);
    for (const work of [() => soba.load(), () => soba.ask('Tea?')]) await assert.rejects(work(), /from row 3 down: Your request, Agent’s answer, Your reply\./);
    assert.equal(sheet.writes, 0);
  }
});
test('Out must identify each row before a new request, change, reply or move to Bin', async () => {
  for (const [row, label] of [[3, 'Not your request'], [4, ''], [5, 'Your request']]) {
    const [sheet, soba] = make(), { items: { Out } } = await soba.load();
    sheet.set('Out', row, 2, label);
    for (const work of [() => soba.load(), () => soba.ask('Tea?'), () => soba.rewrite(Out[1], 'Tea?'), () => soba.reply(Out[0], 'Yes'), () => soba.moveToBin(Out[0])]) {
      await assert.rejects(work(), /The rows in “Out” are different/);
    }
    assert.equal(sheet.writes, 0);
  }
  const [sheet, soba] = make();
  sheet.tabs.Out = [];
  await assert.rejects(soba.ask('Tea?'), /The rows in “Out” are different/);
  assert.equal(sheet.writes, 0);
  sheet.set('Out', 3, 2, 'Your request'); sheet.set('Out', 4, 2, "Agent's answer"); sheet.set('Out', 5, 2, 'Your reply');
  await soba.ask('Tea?'); assert.equal(sheet.get('Out', 3, 3), 'Tea?');
});

test('your own names for the rows of Out are fine, also in your own language, as long as the little pictures stay', async () => {
  for (const names of [['Your request', "Agent's answer", 'Your reply'], ['📝  부탁', '🤖  답장', '💛  내 대답'], ['📝 おねがい', '🤖 こたえ', '💛 へんじ'], ['📝', '🤖', '💛']]) {
    const [sheet, soba] = make(), names4 = (rows) => rows.forEach((name, i) => sheet.set('Out', 3 + i, 2, name));
    names4(names); await soba.load(); await soba.ask('Tea?');
    assert.equal(sheet.get('Out', 3, 5), 'Tea?');
    const { writes } = sheet;
    for (const moved of [['', ...names], ['My notes', ...names], [names[0], 'My notes', ...names.slice(1)], names.slice(1)]) { // One row more or less, and Soba stops.
      names4([...moved, '', ''].slice(0, 5)); await assert.rejects(soba.ask('More tea?'), /The rows in “Out” are different/);
    }
    assert.equal(sheet.writes, writes);
  }
});
