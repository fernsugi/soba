// The Freezer: old rows of Hall and Bin move to a hidden tab. These checks make sure that no row is ever lost, there twice, or in the wrong place.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FREEZER, PretendSheet } from '../dev/pretend-sheet.mjs';
import { grow, TROUBLES } from '../dev/pretend-google.mjs';
import { DemoSheet } from '../js/demo.js';
import { GoogleSheets, oops } from '../js/google.js';
import { filled, Soba, SobaError } from '../js/sheet.js';
import { PHONE, sheet as saved, signedIn, skip, tell, WIDE } from './kitchen.mjs';

const clock = () => new Date('2026-12-27T07:30:00Z'), FIRST = { Hall: 4, Bin: 2 };
function long(counts, old = []) {
  const s = new PretendSheet();
  grow(s, counts); s.tabs.Freezer.push(...old);
  return s;
}
/** Every message in Hall and Freezer, or every old thing in Bin and Freezer, with all its words. */
const rows = (s, tab) => s.tabs[tab].slice(FIRST[tab] - 1).filter((r) => r.some((v) => filled(v))).map((r) => (tab === 'Hall' ? [r[1], r[4], r[2], r[3]] : [r[0], r[1], '', '']).map((v) => v ?? ''));
const frozen = (s, tab) => s.tabs.Freezer.slice(1).filter((r) => String(r[3] ?? '').startsWith(tab)).map((r) => [r[0], r[1], r[4], r[5]].map((v) => v ?? ''));
const all = (s, tab) => [...frozen(s, tab), ...rows(s, tab)].map((r) => JSON.stringify(r)).sort();
/** Nothing may change at all: a refused move leaves the whole file as it was. */
async function refused(s, work, words) {
  const before = structuredClone(s.tabs), marks = [...s.marks];
  await assert.rejects(work, words);
  assert.deepEqual([s.tabs, s.marks], [before, marks]);
}

test('Hall: the newest 500 stay, all older ones are in the Freezer, word for word', async () => {
  const s = long({ Hall: 1240 }), odd = [['', '2026-12-03 08:01 JST', 'Miso', 'Everyone', '007'], ['', '46359.334', 'Yuzu', '', '=1+1 is only text\nand a second line 🍜'], ['', '', 'Miso', 'Yuzu', 'No time on this one']];
  s.tabs.Hall.splice(3, 3, ...odd);
  const before = all(s, 'Hall'), kept = rows(s, 'Hall').slice(-500);
  assert.equal(await new Soba(s, clock).freeze('Hall'), 740);
  assert.deepEqual(all(s, 'Hall'), before); assert.deepEqual(rows(s, 'Hall'), kept); assert.equal(s.tabs.Hall.length, 503);
  assert.deepEqual(s.tabs.Freezer.slice(0, 4), [FREEZER, ['2026-12-03 08:01 JST', '007', '2026-12-27 16:30 JST', 'Hall 4', 'Miso', 'Everyone'],
    ['46359.334', '=1+1 is only text\nand a second line 🍜', '2026-12-27 16:30 JST', 'Hall 5', 'Yuzu', ''], ['', 'No time on this one', '2026-12-27 16:30 JST', 'Hall 6', 'Miso', 'Yuzu']]);
  assert.equal(s.tabs.Freezer.length, 741);
  assert.equal(await new Soba(s, clock).freeze('Hall'), 0, 'nothing left to do');
});
test('Bin: the same, and the newest move is on top of the older ones', async () => {
  const s = long({ Bin: 1100 }, [['2026-12-01 09:00 JST', 'In | What?: Old', '2026-12-02 09:00 JST', 'Bin 7']]), before = all(s, 'Bin'), soba = new Soba(s, clock);
  assert.equal(await soba.freeze('Bin'), 600);
  assert.deepEqual(all(s, 'Bin'), before); assert.equal(rows(s, 'Bin').length, 500);
  assert.equal(s.tabs.Freezer[1][3], 'Bin 2'); assert.equal(s.tabs.Freezer.at(-1)[3], 'Bin 7');
  assert.equal((await soba.load()).bin.at(-1).title, 'Wish 1100');
});
test('up to 1,000 rows nothing moves', async () => {
  const s = long({ Hall: 1000, Bin: 1000 }), before = structuredClone(s.tabs), soba = new Soba(s, clock);
  assert.deepEqual([await soba.freeze('Hall'), await soba.freeze('Bin')], [0, 0]); assert.deepEqual([s.tabs, s.marks], [before, []]);
});
test('empty rows in between don’t count, so 500 messages with words stay', async () => {
  const s = long({ Hall: 1400 });
  for (let row = 700; row < 950; row += 1) s.tabs.Hall[row] = ['', '', '', '', ''];
  const before = all(s, 'Hall');
  assert.equal(await new Soba(s, clock).freeze('Hall'), 650);
  assert.deepEqual(all(s, 'Hall').filter((r) => r !== '["","","",""]'), before); assert.equal(rows(s, 'Hall').length, 500);
});

test('an older Freezer with four columns gets two more, and its old rows stay as they are', async () => {
  const old = [['2026-12-01 09:00 JST', 'Out | Your request: Old', '2026-12-02 09:00 JST', 'Bin 7'], ['2026-11-30 09:00 JST', 'Task | What?: Older', '2026-12-02 09:00 JST', 'Bin 3']];
  const s = long({ Hall: 1001 }, old);
  s.tabs.Freezer[0].length = 4; s.cols.Freezer = 4;
  assert.equal(await new Soba(s, clock).freeze('Hall'), 501);
  assert.deepEqual(s.tabs.Freezer[0], FREEZER); assert.deepEqual(s.tabs.Freezer.slice(-2), old); assert.equal(s.width('Freezer'), 6);
  // Things from Bin need only the first four, so nothing is added.
  const b = long({ Bin: 1001 }); b.tabs.Freezer[0].length = 4; b.cols.Freezer = 4;
  assert.equal(await new Soba(b, clock).freeze('Bin'), 501); assert.equal(b.width('Freezer'), 4);
});
test('the Freezer is gone, has a new name, or looks different: nothing moves', async () => {
  const gone = long({ Hall: 1200 }); delete gone.tabs.Freezer;
  await refused(gone, new Soba(gone).freeze('Hall'), /no Freezer tab, so nothing moved/);
  const named = long({ Hall: 1200 }); named.tabs = { ...named.tabs, 'Old things': named.tabs.Freezer }; delete named.tabs.Freezer;
  await refused(named, new Soba(named).freeze('Hall'), /no Freezer tab, so nothing moved/);
  for (const head of [[], ['Food', 'Price'], ['🕒  When', '📦  What', '🧊  Frozen'], [...FREEZER.slice(0, 4), 'My own notes'], [...FREEZER.slice(0, 5), 'My own notes']]) {
    const s = long({ Hall: 1200 }); s.tabs.Freezer[0] = head;
    await refused(s, new Soba(s).freeze('Hall'), /looks different than Soba knows it, so nothing moved/);
  }
});
test('words next to an old row would get lost, so nothing moves', async () => {
  const s = long({ Hall: 1200, Bin: 1200 });
  s.set('Hall', 60, 7, 'My own note'); await refused(s, new Soba(s).freeze('Hall'), /next to row 60 in Hall/);
  s.set('Bin', 9, 3, 'My own note'); await refused(s, new Soba(s).freeze('Bin'), /next to row 9 in Bin/);
  // Next to a row that stays it's fine.
  s.set('Hall', 60, 7, ''); s.set('Hall', 1100, 7, 'My own note');
  assert.equal(await new Soba(s).freeze('Hall'), 700); assert.equal(s.get('Hall', 400, 7), 'My own note');
});

test('house rules from before the Freezer, or a row above the headline: nothing moves', async () => {
  // The old rules let a helper clear rows by their number. A move in between would make it clear the wrong ones.
  const none = long({ Bin: 1200 }); delete none.tabs.Soba; await refused(none, new Soba(none).freeze('Bin'), /don’t know the Freezer yet, so nothing moved/);
  const old = long({ Bin: 1200 }); old.tabs.Soba = [[], ['', '📖  Make my Book', 'Copy your rows to the Freezer, then clear them.']]; await refused(old, new Soba(old).freeze('Bin'), /don’t know the Freezer yet, so nothing moved/);
  for (const tab of ['Hall', 'Bin']) { const s = long({ [tab]: 1200 }); s.tabs[tab].unshift(['', 'My own line']); await refused(s, new Soba(s).freeze(tab), new RegExp(`top of ${tab} looks different than Soba knows it, so nothing moved`)); }
});
test('a new message between old ones: nothing moves, so nobody misses it. It moves later, when it’s old too', async () => {
  for (const [tab, x, news] of [['Hall', 1, ['', '2026-12-27 16:29 JST', 'Udon', 'Miso', 'Today, please!']], ['Bin', 0, ['2026-12-27 16:29 JST', 'Out | Your request: Just now']]]) {
    const s = long({ [tab]: 1300 }), dated = (from, day) => s.tabs[tab].slice(from).forEach((r) => { r[x] = `${day} 09:00 JST`; });
    s.tabs[tab][99] = news;
    await refused(s, new Soba(s, clock).freeze(tab), new RegExp(`Row 100 in ${tab} is still new`));
    // Most of the rows that stay are from the same day or later: now it can go.
    dated(1000, '2026-12-28'); const before = all(s, tab);
    assert.equal(await new Soba(s, clock).freeze(tab), 800); assert.deepEqual(all(s, tab), before);
  }
  // A wrong year is only a slip of the pen, and rows without a date go by their place.
  const s = long({ Hall: 1300 }); s.tabs.Hall[99][1] = '2027-12-26 09:00 JST'; s.tabs.Hall[100][1] = 'yesterday';
  assert.equal(await new Soba(s, clock).freeze('Hall'), 800);
});

test('two phones at the same moment: one moves, the other finds it done', async () => {
  const s = long({ Hall: 1300, Bin: 1300 }), before = [all(s, 'Hall'), all(s, 'Bin')], change = s.change.bind(s);
  // Both have read the sheet before the first one moves anything.
  let ready; const both = new Promise((ok) => { ready = ok; }); let n = 0;
  s.change = async (r) => { n += 1; if (n === 2) ready(); if (n <= 2) await both; return change(r); };
  assert.deepEqual((await Promise.all([new Soba(s, clock).freeze('Hall'), new Soba(s, clock).freeze('Hall')])).sort(), [0, 800]);
  assert.deepEqual(all(s, 'Hall'), before[0]); assert.equal(rows(s, 'Hall').length, 500); assert.equal(s.marks.length, 1);
  // One moves Hall and the other one Bin: both get done, one after the other.
  grow(s, { Hall: 1100 }); s.tabs.Freezer.length = 1; const again = all(s, 'Hall'); n = 0;
  let go; const two = new Promise((ok) => { go = ok; });
  s.change = async (r) => { n += 1; if (n === 2) go(); if (n <= 2) await two; return change(r); };
  assert.deepEqual(await Promise.all([new Soba(s, clock).freeze('Hall'), new Soba(s, clock).freeze('Bin')]), [600, 800]);
  assert.deepEqual([all(s, 'Hall'), all(s, 'Bin')], [again, before[1]]);
});
test('a helper writes in the same second: the new message stays in Hall, once', async () => {
  const s = long({ Hall: 1300 }), change = s.change.bind(s), hello = ['2026-12-27 16:30 JST', 'Pipi', 'Everyone', 'Just now'];
  s.change = async (r) => { await s.append({ tab: 'Hall', row: 3, col: 2 }, hello); return change(r); };
  assert.equal(await new Soba(s, clock).freeze('Hall'), 800);
  assert.equal(rows(s, 'Hall').length, 501); assert.deepEqual(s.tabs.Hall.at(-1).slice(1), hello);
});
test('the answer gets lost: the mark says if Google did it, and a second try never moves twice', async () => {
  // Google did it, and only its answer never came.
  const lost = (x, more = () => {}) => { const change = x.change.bind(x); x.change = async (r) => { await change(r); more(); throw new SobaError('No connection.', { maybeSaved: true }); }; };
  const s = long({ Hall: 1300 }), before = all(s, 'Hall'); lost(s);
  assert.equal(await new Soba(s, clock).freeze('Hall'), 800); assert.deepEqual(all(s, 'Hall'), before);
  // No connection at all afterwards: it says it isn't sure. The next try finds it done.
  const t = long({ Hall: 1300 }), all1 = all(t, 'Hall'), soba = new Soba(t, clock); lost(t, () => { t.trouble = () => { throw new SobaError('No connection.'); }; });
  await assert.rejects(soba.freeze('Hall'), (e) => e.maybeSaved && /Check if it’s there/.test(e.message));
  t.trouble = null; assert.equal(await soba.freeze('Hall'), 0); assert.deepEqual(all(t, 'Hall'), all1); assert.equal(rows(t, 'Hall').length, 500);
  // It never reached Google: then it isn't done, and the next try does it.
  const u = long({ Hall: 1300 }), real = u.change.bind(u); u.change = async () => { throw new SobaError('No connection.', { maybeSaved: true }); };
  await assert.rejects(new Soba(u).freeze('Hall'), (e) => e.maybeSaved); assert.equal(rows(u, 'Hall').length, 1300);
  u.change = real; assert.equal(await new Soba(u).freeze('Hall'), 800);
  // It arrives late, after the second try has read everything: its number is taken by then, so only one of them counts.
  const v = long({ Hall: 1300 }), all2 = all(v, 'Hall'), go = v.change.bind(v); let late = null;
  v.change = async (r) => { if (!late) { late = r; throw new SobaError('No connection.', { maybeSaved: true }); } if (late !== true) { const first = late; late = true; await go(first); } return go(r); };
  await assert.rejects(new Soba(v).freeze('Hall')); assert.equal(await new Soba(v).freeze('Hall'), 0);
  assert.deepEqual(all(v, 'Hall'), all2); assert.equal(rows(v, 'Hall').length, 500);
});
test('Google says no: nothing changes, and the words say why', async () => {
  const say = [[TROUBLES.notShared, /You can look at this sheet, but not write in it/], [TROUBLES.keyEnded, /know it’s you/], [TROUBLES.slowDown, /short break/], [TROUBLES.sick, /Check if it’s there/],
    [() => ({ code: 400, body: { error: { message: 'You are trying to edit a protected cell or object.' } } }), /locked in the sheet/],
    [() => ({ code: 400, body: { error: { message: 'This action would increase the number of cells in the workbook above the limit of 10000000 cells.' } } }), /completely full/],
    [() => ({ code: 400, body: { error: { message: 'Invalid requests[4].cutPaste: No idea.' } } }), /Everything is still where it was/]];
  for (const [trouble, words] of say) {
    const s = long({ Bin: 1200 }), { code, body } = trouble();
    s.trouble = (what) => { if (what === 'change') throw oops(code, body, true); };
    await refused(s, new Soba(s).freeze('Bin'), words);
  }
});
test('the number of a mark never comes back, and marks from others don’t matter', async () => {
  const s = long({}), soba = new Soba(s, clock), foreign = [{ id: 7, key: 'other' }, { id: 2000000000, key: 'other' }];
  s.marks.push(...foreign);
  for (let i = 0; i < 12; i += 1) { grow(s, { [['Hall', 'Bin'][i % 2]]: 1001 }); await soba.freeze(['Hall', 'Bin'][i % 2]); }
  const own = s.marks.filter((m) => m.key === 'soba.freezer').map((m) => m.id);
  assert.deepEqual(own, Array.from({ length: 12 }, (_, i) => 527100001 + i)); assert.deepEqual(s.marks.slice(0, 2), foreign);
});
test('a very long Hall goes in steps of 5,000', async () => {
  const s = long({ Hall: 12000 }), before = all(s, 'Hall');
  assert.equal(await new Soba(s, clock).freeze('Hall'), 11500);
  assert.deepEqual(all(s, 'Hall'), before); assert.equal(rows(s, 'Hall').length, 500); assert.equal(s.marks.length, 3);
});
test('Google stops after the first step: the words say what moved, and the next try goes on from there', async () => {
  const s = long({ Hall: 12000 }), before = all(s, 'Hall'), change = s.change.bind(s); let n = 0;
  s.change = async (r) => { n += 1; if (n === 2) throw oops(400, { error: { message: 'Invalid requests[4].cutPaste: No idea.' } }, true); return change(r); };
  await assert.rejects(new Soba(s, clock).freeze('Hall'), /5,000 old ones are in the Freezer, and the others are still here. Nothing got lost/);
  assert.deepEqual(all(s, 'Hall'), before); assert.equal(rows(s, 'Hall').length, 7000);
  assert.equal(await new Soba(s, clock).freeze('Hall'), 6500); assert.deepEqual(all(s, 'Hall'), before); assert.equal(rows(s, 'Hall').length, 500);
});
test('“All done” while another phone moves Bin, at every possible moment: one copy, and the box is empty', async () => {
  let moments = 0;
  for (let at = 1, met = true; met; at += 1) {
    const s = long({ Bin: 1300 }), other = new Soba(s, clock), mine = new Soba(s, clock); met = false;
    [['Special wish'], ['Here you are.'], ['ok']].forEach(([v], i) => { s.set('Out', 3 + i, 3, v); });
    const item = (await mine.load()).items.Out.find((i) => i.cells[0] === 'Special wish'), before = all(s, 'Bin');
    let n = 0; const now = async () => { n += 1; if (n === at) { met = true; await other.freeze('Bin'); } };
    for (const name of ['read', 'append', 'clear']) { const work = s[name].bind(s); s[name] = async (...x) => { await now(); return work(...x); }; }
    await mine.moveToBin(item);
    if (!met) break;
    moments += 1; const after = all(s, 'Bin');
    assert.equal(after.filter((r) => r.includes('Special wish')).length, 1, `moment ${at}`); assert.deepEqual(after.filter((r) => !r.includes('Special wish')), before, `moment ${at}`); assert.equal(s.get('Out', 3, 3), '');
  }
  assert.ok(moments >= 6, `${moments} moments`);
});

test('by chance, thousands of times: two phones, busy helpers and a bad connection never lose or double a row', async () => {
  let seed = 20261227; const chance = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return Math.floor((seed / 2 ** 32) * n); };
  for (let round = 0; round < 150; round += 1) {
    const s = long({ Hall: 900 + chance(500), Bin: 900 + chance(300) }), change = s.change.bind(s), read = s.read.bind(s), soba = [new Soba(s, clock), new Soba(s, clock)], late = [];
    const written = { Hall: all(s, 'Hall'), Bin: all(s, 'Bin') };
    const friend = () => { // Google adds a row in one go, so nothing comes in between here.
      const tab = ['Hall', 'Bin'][chance(2)], words = `new ${chance(1e9)}`, row = tab === 'Hall' ? ['', `${round}`, 'Pipi', '', words] : [`${round}`, words];
      s.tabs[tab].push(row); written[tab].push(JSON.stringify(tab === 'Hall' ? [`${round}`, words, 'Pipi', ''] : [...row, '', '']));
    };
    const moment = async () => { for (let i = chance(4); i > 0; i -= 1) await null; if (!chance(6)) friend(); if (late.length && !chance(4)) await change(late.pop()).catch(() => {}); };
    s.read = async (a) => { await moment(); return read(a); };
    s.change = async (r) => {
      await moment();
      const luck = chance(8);
      if (luck === 0) throw new SobaError('No connection.', { maybeSaved: true });
      if (luck === 1) { late.push(r); throw new SobaError('No connection.', { maybeSaved: true }); } // It still arrives later.
      await change(r); await moment();
      if (luck === 2) throw new SobaError('No connection.', { maybeSaved: true });
    };
    for (let go = 0; go < 4; go += 1) await Promise.all(soba.map((x) => x.freeze(['Hall', 'Bin'][chance(2)]).catch((e) => { if (!e.maybeSaved && !e.taken) throw e; })));
    while (late.length) await change(late.pop()).catch(() => {});
    for (const tab of ['Hall', 'Bin']) {
      assert.deepEqual(all(s, tab), written[tab].sort(), `round ${round}: ${tab}`);
      const n = rows(s, tab).length; assert.ok(n >= 500, `round ${round}: ${n} stay in ${tab}`);
    }
    assert.equal(new Set(s.marks.map((m) => m.id)).size, s.marks.length);
  }
});

test('the real Google gets exactly these words', async () => {
  const s = new PretendSheet(), asked = [], net = async (url, { method, body }) => { asked.push([method, decodeURIComponent(url).replace('https://sheets.googleapis.com/v4/spreadsheets', ''), body && JSON.parse(body)]);
    const answer = url.includes('fields=') ? { sheets: [{ properties: { title: 'Hall', gridProperties: { rowCount: 1003, columnCount: 5 } } }, { properties: { sheetId: 9, title: 'Freezer', gridProperties: { rowCount: 300, columnCount: 4 } } }, { properties: { sheetId: 7, title: 'Soba', gridProperties: { rowCount: 60, columnCount: 3 } } }], developerMetadata: [{ metadataId: 527100004, metadataKey: 'soba.freezer', metadataValue: 'x' }] }
      : url.includes('batchGet') ? { valueRanges: [{ values: s.tabs.Hall }, { values: [FREEZER.slice(0, 4)] }, { values: s.tabs.Soba }] } : {};
    return { status: 200, text: async () => JSON.stringify(answer) }; };
  grow(s, { Hall: 1001 });
  // The second look finds only 500 rows, so it stops there.
  const google = new GoogleSheets('one', () => 'key', net), soba = new Soba(google, clock), change = google.change.bind(google); google.change = async (r) => { await change(r); s.tabs.Hall.splice(3, 501); };
  assert.equal(await soba.freeze('Hall'), 501);
  assert.deepEqual(asked.slice(0, 3).map((a) => a.slice(0, 2)), [['GET', '/one?fields=sheets.properties,developerMetadata'], ['GET', "/one/values:batchGet?ranges='Hall'&ranges='Freezer'!A1:D1&ranges='Soba'&majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE"], ['POST', '/one:batchUpdate']]);
  const { requests } = asked[2][2];
  assert.deepEqual(requests.map((r) => Object.keys(r)[0]), ['createDeveloperMetadata', 'appendDimension', 'copyPaste', 'updateCells', 'insertDimension', 'cutPaste', 'cutPaste', 'cutPaste', 'repeatCell', 'updateCells', 'deleteDimension', 'appendDimension']);
  assert.equal(requests[0].createDeveloperMetadata.developerMetadata.metadataId, 527100005);
  assert.deepEqual(requests.slice(4, 9), [{ insertDimension: { range: { sheetId: 9, dimension: 'ROWS', startIndex: 1, endIndex: 502 }, inheritFromBefore: false } },
    { cutPaste: { source: { sheetId: 0, startRowIndex: 3, endRowIndex: 504, startColumnIndex: 1, endColumnIndex: 2 }, destination: { sheetId: 9, rowIndex: 1, columnIndex: 0 }, pasteType: 'PASTE_NORMAL' } },
    { cutPaste: { source: { sheetId: 0, startRowIndex: 3, endRowIndex: 504, startColumnIndex: 4, endColumnIndex: 5 }, destination: { sheetId: 9, rowIndex: 1, columnIndex: 1 }, pasteType: 'PASTE_NORMAL' } },
    { cutPaste: { source: { sheetId: 0, startRowIndex: 3, endRowIndex: 504, startColumnIndex: 2, endColumnIndex: 4 }, destination: { sheetId: 9, rowIndex: 1, columnIndex: 4 }, pasteType: 'PASTE_NORMAL' } },
    { repeatCell: { range: { sheetId: 9, startRowIndex: 1, endRowIndex: 502, startColumnIndex: 2, endColumnIndex: 3 }, cell: { userEnteredValue: { stringValue: '2026-12-27 16:30 JST' } }, fields: 'userEnteredValue' } }]);
  assert.deepEqual(requests.slice(-2), [{ deleteDimension: { range: { sheetId: 0, dimension: 'ROWS', startIndex: 3, endIndex: 504 } } }, { appendDimension: { sheetId: 0, dimension: 'ROWS', length: 501 } }]);
});

for (const [name, size] of [['a phone', PHONE], ['a computer', WIDE]]) {
  test(`${name}: with more than 1,000 rows one tap puts the older ones in the Freezer`, { skip }, async () => {
    const p = await signedIn(size), first = size === PHONE ? '.tabs' : '.side', news = () => p.run(() => store.refresh());
    await tell('long', { Hall: 1000, Bin: 1000 }); await news();
    await p.tap('Hall', first); await p.sees('Chat 1000'); assert.equal(await p.run(() => document.body.innerText.includes('getting long')), false, 'not before there are more than 1,000');
    await tell('long', { Hall: 2240, Bin: 1600 }); await news();
    await p.tap('Hall is getting long'); await p.sees('The newest 500 stay here. The other 1,740 move to the Freezer, a hidden tab in your sheet. Nothing gets deleted.');
    await p.tap('Not now'); assert.equal((await saved()).Hall.length, 2243);
    await p.tap('Hall is getting long'); await p.tap('Move them'); await p.sees('Done! 1,740 old ones are in the Freezer 🧊');
    await p.until(() => !document.body.innerText.includes('getting long') && store.data.hall.length === 500); await p.sees('Chat 2240');
    let now = await saved(); assert.deepEqual([now.Hall.length, now.Freezer.length, now.Freezer[1][1], now.Freezer[1][3], now.Bin.length], [503, 1741, 'Chat 1 from a busy team', 'Hall 4', 1601]);
    // Google says no to this one: nothing moves, and the line stays.
    if (size === PHONE) { await p.tap('More', '.tabs'); await p.tap('Bin'); } else await p.tap('Bin', '.side');
    await tell('trouble', { kind: 'notShared', saving: true }); await p.tap('Bin is getting long'); await p.sees('Put old things in the Freezer?\u00A0🧊'); await p.tap('Move them'); await p.sees('You can look at this sheet, but not write in it.');
    await tell('trouble', null); assert.equal((await saved()).Bin.length, 1601); await p.sees('Bin is getting long');
    // While the AIs read old rows for the Book, the line waits.
    await p.run(() => store.makeBook()); await p.until(() => store.data.bookOnItsWay && !document.body.innerText.includes('getting long'));
    await tell('friend', { tab: 'Out', row: 4, col: await p.run(() => store.data.items.Out.at(-1).col), value: 'Your Book is ready 📖\n— Mochi' }); await news(); await p.sees('Bin is getting long');
    // A slow Google: the line says that they're on their way, and a second tap does nothing.
    await tell('trouble', { kind: 'slow', ms: 900, saving: true }); await p.tap('Bin is getting long'); await p.tap('Move them'); await p.sees('The older ones are moving…'); await p.tap('Bin is getting long');
    await p.sees('Done! 1,100 old ones are in the Freezer 🧊'); await tell('trouble', null);
    now = await saved(); assert.deepEqual([now.Bin.length, now.Freezer.length, now.Freezer[1][3]], [501, 2841, 'Bin 2']); assert.deepEqual(p.errors.filter((e) => !e.includes('403')), []);
  });
}
