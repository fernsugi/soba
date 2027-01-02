// “New rules are out!”: old house rules in a sheet get our new words, and only those.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blank } from '../js/blank.js';
import { DemoSheet } from '../js/demo.js';
import { HOUSE } from '../js/house.js';
import { MADE_FOR, OLD } from '../js/old-rules.js';
import { dayLine, difference, half as halfDay, keys, mark, oldRules } from '../js/rules.js';
import { Soba, SobaError } from '../js/sheet.js';
import { Store } from '../js/store.js';
import { address, sheet, signedIn, skip, tell } from './kitchen.mjs';

const NOW = '2027-01-02 12:00 JST', names = keys(HOUSE), at = (name) => HOUSE.findLastIndex(([, label]) => label.endsWith(name)) + 2, now = (name) => HOUSE[at(name) - 2][2];
const DAY_ROW = HOUSE.findIndex(([kind]) => kind === 'agents') + 2, CHECK = OLD['agents ✅  Cross-check'][0], MY_OWN = 'Vote by singing. 🎤';
const day = (words, time) => words.replace(/^Last changed: .*?(?=\. Is it)/, `Last changed: ${time}`);
const tab = () => [[], ...HOUSE.map(([, label, words]) => ['', label, words])];
/** An older sheet: one old rule, one that somebody wrote, and a day from Berlin. */
const old = () => { const t = tab(); t[at('Cross-check') - 1][2] = CHECK; t[at('Vote together') - 1][2] = MY_OWN; t[DAY_ROW - 1][2] = day(now('For agents'), '30.12.2026, 14.05 Uhr CET'); return t; };
const make = (soba = old()) => { const s = new DemoSheet(); s.tabs.Soba = soba; return [s, new Soba(s, () => new Date('2027-01-02T03:00:00Z'))]; };
const changed = (work) => assert.rejects(work, (e) => e instanceof SobaError && e.changed === true);

test('the list of old rules belongs to today’s rules', () => {
  assert.equal(MADE_FOR, mark(), 'A rule has new words. Run: node dev/old-rules.mjs');
  for (const [key, words] of Object.entries(OLD)) { assert.ok(names.includes(key), `${key} is a rule of today`); assert.ok(!words.includes(HOUSE[names.indexOf(key)][2])); }
  assert.equal(new Set(names).size, names.length, 'each rule has its own name');
  const most = HOUSE.reduce((n, [, label, words], i) => n + label.length + 5 + Math.max(words.length, ...(OLD[names[i]] ?? []).map((w) => w.length)), 0);
  assert.ok(most < 48000, 'all old rules fit in one box of Bin');
});
test('a rule in a new row can’t reach an older sheet: Soba never adds a row there', () => assert.equal(HOUSE.length, 47, 'Better put the new words at the end of a rule that’s there already.'));
test('a fresh sheet has nothing old, and neither has one without the Soba tab', async () => {
  const fresh = blank().sheets.find((s) => s.properties.title === 'Soba').data[0].rowData.map((r) => r.values.map((v) => v.userEnteredValue?.stringValue ?? ''));
  assert.deepEqual(await oldRules(fresh, NOW), []);
  const [s, soba] = make(); delete s.tabs.Soba;
  assert.deepEqual(await soba.oldRules(), []); assert.equal(s.writes, 0);
});
test('every old wording is found, and it gets today’s words', async () => {
  for (const [key, all] of Object.entries(OLD)) for (const words of all) {
    const t = tab(), i = names.indexOf(key); t[i + 1][2] = words;
    const list = await oldRules(t, NOW);
    assert.deepEqual(list.map((r) => r.row), [...new Set([DAY_ROW, i + 2])].sort((a, b) => a - b), key);
    assert.equal(list.find((r) => r.row === i + 2).words, key.endsWith('For agents') ? day(HOUSE[i][2], NOW) : HOUSE[i][2]);
  }
});
test('only our own old words count, under their own label, wherever the row is by now', async () => {
  const rows = async (t) => (await oldRules(t, NOW)).map((r) => r.row);
  assert.deepEqual(await rows(old()), [DAY_ROW, at('Cross-check')]);
  const moved = old(); moved.splice(25, 0, ['', 'My own rule', 'Be nice to my cat.']);
  assert.deepEqual(await rows(moved), [DAY_ROW, at('Cross-check') + 1]);
  for (const mine of [`${CHECK} Always.`, CHECK.toLowerCase(), `${CHECK} `, CHECK.slice(1)]) { const t = old(); t[at('Cross-check') - 1][2] = mine; assert.deepEqual(await rows(t), [], 'one letter of your own, and the rule is yours'); }
  const other = old(); other[at('Cross-check') - 1][1] = '✅  How we check'; assert.deepEqual(await rows(other), [], 'another label, so it’s no rule of ours');
  const swapped = tab(); swapped[at('Task') - 1][2] = CHECK; assert.deepEqual(await rows(swapped), [], 'the old words of another rule');
});
test('the day changes in every way to write it, and your own words on that line stay', async () => {
  for (const time of ['Jan 1, 2027, 13:20 JST', 'Jan 1, 2027, 9:20 AM EST', '1. Januar, 15.20 Uhr', 'yesterday']) {
    const t = old(); t[DAY_ROW - 1][2] = `${day(now('For agents'), time)} And be kind.`;
    assert.equal((await oldRules(t, NOW))[0].words, `${day(now('For agents'), NOW)} And be kind.`);
  }
  const t = tab(); t[DAY_ROW - 1][2] = day(now('For agents'), 'yesterday'); assert.deepEqual(await oldRules(t, NOW), [], 'another day alone is nothing new');
});
test('you see what changes: only the sentences that are new, and the ones that go away', async () => {
  assert.deepEqual(difference({ old: 'Eat soba. Be kind! 🍜 Sleep well.', words: 'Eat soba. Be kind! 🍜 Dance. Sleep well.' }), { news: 'Dance.', gone: '' });
  assert.deepEqual(difference({ old: 'A b', words: 'A  b' }), { news: 'A  b', gone: 'A b' });
  const { news, gone } = difference((await oldRules(old(), NOW))[1]);
  assert.match(news, /How many checks does a task need\?/); assert.ok(!news.includes('Be kind.')); assert.equal(gone, 'The maker fixes it, then you look again.');
});
test('all old words go to Bin, also the old day. Then the new ones come, and everything else stays', async () => {
  const [s, soba] = make(), before = structuredClone(s.tabs), list = await soba.oldRules();
  await soba.updateRules(list);
  assert.equal(s.get('Soba', at('Cross-check'), 3), now('Cross-check'));
  assert.match(s.get('Soba', DAY_ROW, 3), /^Last changed: 2027-01-02 \d\d:00 \S+\. Is it the same/);
  assert.deepEqual(s.tabs.Bin.at(-1)[1], `Old house rules | 🤖  For agents: ${old()[DAY_ROW - 1][2]} | ✅  Cross-check: ${CHECK}`);
  const after = structuredClone(s.tabs); after.Bin.pop(); for (const { row, old: words } of list) after.Soba[row - 1][2] = words;
  assert.deepEqual(after, before);
  assert.deepEqual(await soba.oldRules(), []);
});
test('something in the list is different by now? Then no rule changes at all', async () => {
  for (const when of ['before', 'while the copy goes to Bin']) for (const [row, col] of [[at('Cross-check'), 3], [at('Cross-check'), 2], [DAY_ROW, 3]]) {
    const [s, soba] = make(), list = await soba.oldRules(), touch = () => s.set('Soba', row, col, 'My new words');
    const want = old(); want[row - 1][col - 1] = 'My new words';
    if (when === 'before') touch(); else s.trouble = (what) => { if (what === 'write') { s.trouble = null; touch(); } };
    await changed(soba.updateRules(list)); assert.deepEqual(s.tabs.Soba, want);
  }
});
test('someone adds a row in the middle of it? Then it stops, and no wrong row gets new words', async () => {
  const [s, soba] = make(), list = await soba.oldRules(); let n = 0;
  s.trouble = (what) => { if (what === 'write' && (n += 1) === 2) { s.trouble = (w) => { if (w === 'read') { s.trouble = null; s.tabs.Soba.splice(24, 0, ['', 'My own rule', 'Be nice to my cat.']); } }; } };
  await changed(soba.updateRules(list));
  assert.equal(s.get('Soba', at('Cross-check') + 1, 3), CHECK); assert.equal(s.get('Soba', 25, 3), 'Be nice to my cat.');
  assert.ok(s.tabs.Bin.at(-1)[1].includes(CHECK), 'the old words are safe');
  const rest = await soba.oldRules(); await soba.updateRules(rest); assert.equal(s.get('Soba', at('Cross-check') + 1, 3), now('Cross-check'), 'and the next tap brings the rest');
});
test('the connection drops at any step? Then nobody takes half of the rules for all of them, and the next tap finishes it', async () => {
  const many = () => { const t = old(); for (const [key, [words]] of Object.entries(OLD)) if (!key.endsWith('For agents')) t[names.indexOf(key) + 1][2] = words; return t; };
  const start = many(), goal = async () => { const [s, soba] = make(many()); await soba.updateRules(await soba.oldRules()); return s.tabs.Soba; }, end = await goal();
  let steps = 0, half = 0;
  for (const lost of [false, true]) for (let stop = 1; ; stop += 1) { // Before the step, or right after it: then it's done, and only the answer is lost.
    const [s, soba] = make(many()), list = await soba.oldRules(); let n = 0;
    for (const what of ['read', 'write', 'append']) if (s[what]) { const real = s[what].bind(s); s[what] = async (...a) => { n += 1; if (n === stop && !lost) throw new SobaError('No connection right now.'); const out = await real(...a); if (n === stop) throw new SobaError('No connection right now.'); return out; }; }
    const error = await soba.updateRules(list).then(() => null, (e) => e);
    if (n < stop) { assert.equal(error, null); break; }
    steps += 1;
    if (!error) { assert.deepEqual(s.tabs.Soba, end); continue; } // Soba looked again by itself, and it was all there.
    const t = s.tabs.Soba, day = t[DAY_ROW - 1][2], others = list.filter((r) => r.row !== DAY_ROW), fresh = others.filter((r) => t[r.row - 1][2] === r.words).length;
    if (day === start[DAY_ROW - 1][2]) { assert.equal(fresh, 0, 'the plain old day is there, so all rules are old'); assert.deepEqual(t, start); }
    else if (/^Last changed: 30\.12\.2026, 14\.05 Uhr CET \(new rules are going in, not finished yet\)\. Is it the same/.test(day)) { half += 1; assert.match(error.message, /^It stopped in the middle/); }
    else { assert.equal(fresh, others.length, 'the new day is there, so all rules are new'); assert.match(day, /^Last changed: 2027-01-02 /); }
    n = -1e9; // Next visit.
    const rest = await soba.oldRules(); if (fresh < others.length || / not finished yet\)/.test(day)) assert.ok(rest.length); else assert.deepEqual(rest, []);
    await soba.updateRules(rest); assert.deepEqual(s.tabs.Soba, end); assert.deepEqual(await soba.oldRules(), []);
    const bin = s.tabs.Bin.map((r) => r[1]).join('\n'); for (const r of list) assert.ok(bin.includes(r.old), `${r.label} is safe in Bin`);
  }
  assert.ok(half > 40 && steps > half);
});
test('the line with the day is your own, or it’s gone? Then Soba changes nothing at all, and says why', async () => {
  for (const mine of ['Be kind, and read everything.', '', 'last changed: today. Is it the same as on your last visit?', `Last changed: today. ${now('For agents').split('. ').slice(2).join('. ')}`]) {
    const t = old(); t[DAY_ROW - 1][2] = mine; const [s, soba] = make(t), list = await soba.oldRules(), before = structuredClone(s.tabs);
    assert.deepEqual(list.map((r) => r.row), [at('Cross-check')]); assert.equal(dayLine(list), undefined);
    await assert.rejects(soba.updateRules(list), /the line that says when the rules changed is different/); assert.deepEqual(s.tabs, before); assert.equal(s.writes, 0);
  }
  const t = old(); t.splice(DAY_ROW - 1, 1); const [s, soba] = make(t), before = structuredClone(s.tabs); await assert.rejects(soba.updateRules(await soba.oldRules()), /when the rules changed/); assert.deepEqual(s.tabs, before, 'also without that whole row');
});
test('a friend changes a rule while the new ones go in? It stays, and the next tap brings the rest and the day', async () => {
  const t = old(); t[at('Take one job') - 1][2] = OLD['agents 🤝  Take one job'][0];
  const [s, soba] = make(t), list = await soba.oldRules(); let n = 0; assert.equal(list.length, 3);
  s.trouble = (what) => { if (what === 'write' && (n += 1) === 3) { s.trouble = null; s.set('Soba', at('Cross-check'), 3, 'Ask my cat.'); } };
  await assert.rejects(soba.updateRules(list), /^SobaError: It stopped in the middle|It stopped in the middle/);
  assert.match(s.get('Soba', DAY_ROW, 3), /not finished yet/); assert.equal(s.get('Soba', at('Take one job'), 3), now('Take one job'));
  const rest = await soba.oldRules(); assert.deepEqual(rest.map((r) => r.row), [DAY_ROW]);
  await soba.updateRules(rest); assert.equal(s.get('Soba', at('Cross-check'), 3), 'Ask my cat.'); assert.match(s.get('Soba', DAY_ROW, 3), /^Last changed: 2027-01-02 \d\d:00 \S+\. Is it the same/);
});
test('no old words in Bin, no new ones in the sheet', async () => {
  const [s, soba] = make(), list = await soba.oldRules(); s.trouble = (what) => { if (what === 'write') throw new SobaError('No connection right now.'); };
  await assert.rejects(soba.updateRules(list)); s.trouble = null;
  assert.deepEqual(s.tabs.Soba, old());
});
test('“Later” comes back once, after three days, and then only with the next new rules', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-02T03:00:00Z') });
  const m = new Map(), memory = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  const [s] = make(), store = new Store({ memory, demo: () => s, google: { who: 'me', signOut() {} } });
  await store.open(s); while (!store.oldRules.length) await new Promise(setImmediate);
  assert.equal(store.newRules, true);
  store.rulesLater(); assert.equal(store.newRules, false);
  t.mock.timers.tick(2 * 864e5); assert.equal(store.newRules, false);
  t.mock.timers.tick(2 * 864e5); assert.equal(store.newRules, true);
  store.rulesLater(); t.mock.timers.tick(90 * 864e5); assert.equal(store.newRules, false);
  assert.equal(store.oldRules.length, 2, 'it’s still in More');
  const kept = JSON.parse(m.get('soba.later')); Object.values(kept)[0].rules = 'older'; m.set('soba.later', JSON.stringify(kept));
  assert.equal(store.newRules, true);
  store.rulesLater(); assert.equal(store.newRules, false);
  store.oldRules = store.oldRules.map((r) => ({ ...r, old: halfDay(r.old) })); assert.equal(store.newRules, true, 'not finished? Then it stays on Home');
});
test('Home tells you, its page shows each change, and only your tap does it', { skip }, async () => {
  const p = await signedIn(), gone = () => p.until(() => !document.body.innerText.includes('New rules are out')), start = async () => { await p.go(`${address}/dev/pretend.html?test`); await p.tap('Open my Soba'); await p.tap('Miso'); await p.sees('New rules are out! 🍱'); await p.wait(650); await p.tap('New rules are out!'); await p.sees('Here you see what changes.'); };
  assert.equal(await p.run(() => document.body.innerText.includes('New rules are out')), false);
  await tell('rules', old()); await start();
  await p.sees('✅ Cross-check'); await p.sees('How many checks does a task need?'); await p.sees('The maker fixes it, then you look again.'); await p.sees('Last changed: 30.12.2026, 14.05 Uhr CET.');
  assert.ok(!(await p.words()).includes('singing'), 'your own rule isn’t in the list');
  await p.tap('Later'); await p.sees('3 things for you'); await gone(); assert.deepEqual((await sheet()).Soba, old(), 'nothing changes without your tap');
  await p.tap('More', '.tabs'); await p.tap('New rules are out!'); await p.tap('Update my rules'); await p.sees('Done! Your AIs read the new rules on their next visit.'); await gone();
  const s = await sheet();
  assert.equal(s.Soba[at('Cross-check') - 1][2], now('Cross-check')); assert.equal(s.Soba[at('Vote together') - 1][2], MY_OWN); assert.match(s.Bin.at(-1)[1], /^Old house rules \| 🤖 {2}For agents: Last changed: 30\.12\./);
  // A friend changes that very rule while you look at it? Then nothing happens, and you hear it.
  await tell('again', {}); await tell('rules', old()); await p.run(() => localStorage.removeItem('soba.later')); await start();
  await tell('friend', { tab: 'Soba', row: at('Cross-check'), col: 3, value: 'Ask my cat.' }); await p.tap('Update my rules'); await p.sees('Someone just updated this.');
  assert.equal((await sheet()).Soba[at('Cross-check') - 1][2], 'Ask my cat.'); assert.equal((await sheet()).Soba[DAY_ROW - 1][2], old()[DAY_ROW - 1][2]);
  // The line with the day is your own? Then there's no button, only the reason.
  const own = old(); own[DAY_ROW - 1][2] = 'Be kind, and read everything.'; await tell('again', {}); await tell('rules', own); await p.run(() => localStorage.removeItem('soba.later')); await start();
  await p.sees('So Soba changes nothing here.'); await p.sees('See the newest rules'); assert.ok(!(await p.words()).includes('Update my rules')); await p.tap('Later'); await gone(); assert.deepEqual((await sheet()).Soba, own);
  // It stopped in the middle last time? Then Home says so, and one tap finishes it.
  const left = tab(); left[DAY_ROW - 1][2] = halfDay(old()[DAY_ROW - 1][2]); await tell('again', {}); await tell('rules', left);
  await p.go(`${address}/dev/pretend.html?test`); await p.tap('Open my Soba'); await p.tap('Miso'); await p.sees('Not finished yet. Tap to finish it.'); await p.wait(650); await p.tap('New rules are out!'); await p.sees('Last time it stopped in the middle.');
  await p.tap('Update my rules'); await p.sees('Done! Your AIs read the new rules on their next visit.'); await gone(); assert.match((await sheet()).Soba[DAY_ROW - 1][2], /^Last changed: 20\d\d-\d\d-\d\d \d\d:\d\d \S+\. Is it the same/);
  assert.deepEqual(p.errors, []);
});
