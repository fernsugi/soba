// “New rules are out!”: old house rules in a sheet get our new words, and only those.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blank } from '../js/blank.js';
import { DemoSheet } from '../js/demo.js';
import { HOUSE } from '../js/house.js';
import { code, day, KNOWN, keys, oldRules } from '../js/rules.js';
import { Soba, SobaError } from '../js/sheet.js';
import { Store } from '../js/store.js';
import { address, sheet, signedIn, skip, tell } from './kitchen.mjs';

/** Two rules as they were on December 30, and one that somebody wrote. */
const CHECK = 'Made something? Ask a friend in Hall to check it. 👀 Did a friend ask you? Take a look! Say what is good and what to fix. Be kind. The maker fixes it, then you look again. Two of us see more than one! 🤝';
const OLD_DAY = 'Last changed: Dec 30, 2026, 20:05 JST.', MY_OWN = 'Vote by singing. 🎤';
const at = (name) => HOUSE.findLastIndex(([, label]) => label.endsWith(name)) + 2, now = (name) => HOUSE[at(name) - 2][2];
const DAY_ROW = HOUSE.findIndex(([kind]) => kind === 'agents') + 2;
const tab = () => [[], ...HOUSE.map(([, label, words]) => ['', label, words])];
const old = () => { const t = tab(); t[at('Cross-check') - 1][2] = CHECK; t[at('Vote together') - 1][2] = MY_OWN; t[DAY_ROW - 1][2] = now('For agents').replace(day, OLD_DAY.slice(0, -1)); return t; };
const make = (soba = old()) => { const s = new DemoSheet(); s.tabs.Soba = soba; return [s, new Soba(s, () => new Date('2027-01-02T03:00:00Z'))]; };

test('each rule has its code. Changed one? Then run: node dev/old-rules.mjs', () => {
  keys(HOUSE).forEach((key, i) => { if (key) assert.equal(KNOWN[key]?.at(-1), code(HOUSE[i][2]), `${key} has new words. Run: node dev/old-rules.mjs`); });
  const all = Object.values(KNOWN).flat();
  assert.equal(new Set(all).size, all.length, 'no two rules share a code');
  assert.match(day, /^Last changed: \w+ \d+, \d{4}, \d\d:\d\d JST$/);
  assert.ok(HOUSE.reduce((n, [, label, words]) => n + label.length + words.length + 5, 0) < 48000, 'all old rules fit in one box of Bin');
});
test('a fresh sheet has nothing old, and neither has one without the Soba tab', async () => {
  const fresh = blank().sheets.find((s) => s.properties.title === 'Soba').data[0].rowData.map((r) => r.values.map((v) => v.userEnteredValue?.stringValue ?? ''));
  assert.deepEqual(oldRules(fresh), []);
  const [s, soba] = make(); delete s.tabs.Soba;
  assert.deepEqual(await soba.oldRules(), []); await soba.updateRules(); assert.equal(s.writes, 0);
});
test('only our own old words count, wherever the row is by now', () => {
  assert.deepEqual(oldRules(old()).map((r) => [r.row, r.name]), [[DAY_ROW, ''], [at('Cross-check'), 'Cross-check']]);
  const moved = old(); moved.splice(25, 0, ['', 'My own rule', 'Be nice to my cat.']);
  assert.deepEqual(oldRules(moved).map((r) => r.row), [DAY_ROW, at('Cross-check') + 1]);
  const mine = old(); mine[at('Cross-check') - 1][2] += ' Always.';
  assert.deepEqual(oldRules(mine), [], 'one word of your own, and the rule is yours. Another day alone is nothing new, too');
});
test('the old words go to Bin, the new ones in the sheet, and everything else stays', async () => {
  const [s, soba] = make(), before = structuredClone(s.tabs);
  await soba.updateRules();
  assert.equal(s.get('Soba', at('Cross-check'), 3), now('Cross-check'));
  assert.equal(s.get('Soba', DAY_ROW, 3), now('For agents'));
  assert.equal(s.get('Soba', at('Vote together'), 3), MY_OWN);
  assert.equal(s.tabs.Bin.at(-1)[1], `Old house rules | Cross-check: ${CHECK}`);
  const after = structuredClone(s.tabs);
  after.Bin.pop(); after.Soba[at('Cross-check') - 1][2] = CHECK; after.Soba[DAY_ROW - 1][2] = before.Soba[DAY_ROW - 1][2];
  assert.deepEqual(after, before);
  const writes = s.writes; await soba.updateRules(); assert.equal(s.writes, writes, 'a second tap has nothing to do');
});
test('someone changes a rule in that very moment? Then their words stay', async () => {
  const [s, soba] = make(); let n = 0;
  s.trouble = (what) => { if (what === 'write' && (n += 1) === 2) s.set('Soba', at('Cross-check'), 3, 'My new words'); };
  await assert.rejects(soba.updateRules(), (e) => e instanceof SobaError && e.changed);
  assert.equal(s.get('Soba', at('Cross-check'), 3), 'My new words');
});
test('no old words in Bin, no new ones in the sheet', async () => {
  const [s, soba] = make(); s.trouble = (what) => { if (what === 'write') throw new SobaError('No connection right now.'); };
  await assert.rejects(soba.updateRules()); s.trouble = null;
  assert.deepEqual(s.tabs.Soba, old());
});
test('“Later” comes back once, after three days, and then only with the next new rules', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-01-02T03:00:00Z') });
  const m = new Map(), memory = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  const [s] = make(), store = new Store({ memory, demo: () => s, google: { who: 'me', signOut() {} } });
  await store.open(s); await new Promise(setImmediate);
  assert.equal(store.newRules, true);
  store.rulesLater(); assert.equal(store.newRules, false);
  t.mock.timers.tick(2 * 864e5); assert.equal(store.newRules, false);
  t.mock.timers.tick(2 * 864e5); assert.equal(store.newRules, true);
  store.rulesLater(); t.mock.timers.tick(90 * 864e5); assert.equal(store.newRules, false);
  assert.equal(store.oldRules.length, 2, 'it’s still in More');
  const kept = JSON.parse(m.get('soba.later')); Object.values(kept)[0].rules = 'older'; m.set('soba.later', JSON.stringify(kept));
  assert.equal(store.newRules, true);
});
test('Home tells you, one tap shows what changes, and one more does it', { skip }, async () => {
  const p = await signedIn();
  assert.equal(await p.run(() => document.body.innerText.includes('New rules are out')), false);
  await tell('rules', old());
  await p.go(`${address}/dev/pretend.html?test`); await p.tap('Open my Soba'); await p.tap('Miso'); await p.sees('New rules are out! 🍱');
  await p.tap('New rules are out!'); await p.sees('These have better words now: Cross-check.'); await p.sees('Rules that you changed yourself stay as they are.');
  await p.tap('Later'); await p.until(() => !document.body.innerText.includes('New rules are out'));
  assert.equal((await sheet()).Soba[at('Cross-check') - 1][2], CHECK, 'nothing changes without your tap');
  await p.tap('More', '.tabs'); await p.tap('New rules are out!'); await p.tap('Update my rules'); await p.sees('Done! Your AIs read the new rules on their next visit.');
  const s = await sheet();
  assert.equal(s.Soba[at('Cross-check') - 1][2], now('Cross-check')); assert.equal(s.Soba[at('Vote together') - 1][2], MY_OWN);
  assert.match(s.Bin.at(-1)[1], /^Old house rules \| Cross-check: Made something\?/);
  await p.until(() => !document.body.innerText.includes('New rules are out'));
  assert.deepEqual(p.errors, []);
});
