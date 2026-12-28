// Two real tabs in one empty Chrome, with the same pretend Google Sheet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HALF, PHONE, address, browser, sheet, signedIn, skip, tell, typed } from './kitchen.mjs';

async function second(first, person = 'Miso') {
  const p = await browser.page({ share: first });
  await p.go(`${address}/dev/pretend.html?test`);
  await p.sees('Pick another sheet');
  if (person) { await p.tap('Open my Soba'); await p.tap(person); await p.sees('3 things for you'); }
  return p;
}
async function signOut(p) {
  await p.tap('More', '.tabs'); await p.tap('Sign out'); await p.tap('Sign out');
  await p.sees('one warm bowl');
}

test('a picker opened before sign-out cannot reopen the sheet', { skip }, async () => {
  const a = await signedIn(), b = await second(a, null);
  await b.tap('Pick another sheet'); await b.tap('Miso'); await b.sees('which sheet');
  await signOut(a);
  await b.tap('My Soba'); await b.until(() => !store.signingIn);
  assert.deepEqual(await b.run(() => [store.phase, google.who, localStorage.getItem('soba.sheet')]), ['welcome', '', null]);
  assert.deepEqual(b.errors, []);
});

test('sign-out forgets only the person who confirmed it', { skip }, async () => {
  const a = await signedIn(), b = await second(a, 'Taro');
  await a.tap('What do you need?'); await a.type('Miso’s own words');
  await b.tap('What do you need?'); await b.type('Taro’s own words');
  await a.tap('More', '.tabs'); await a.tap('Sign out');
  assert.match(await a.words(), /Miso’s own words/);
  assert.doesNotMatch(await a.words(), /Taro’s own words/);
  await a.tap('Sign out'); await b.sees('one warm bowl');
  await b.tap('Open my Soba'); await b.tap('Taro'); await b.tap('My Soba'); await b.sees('3 things for you');
  assert.equal(await typed(b), 'Taro’s own words');
  assert.doesNotMatch(await b.run(() => localStorage.getItem('soba.words')), /Miso’s own words/);
  assert.deepEqual([...a.errors, ...b.errors], []);
});

test('another tab signing out during Undo cancels Send it', { skip }, async () => {
  const a = await signedIn(), b = await second(a);
  await a.tap('To Demo Friend'); await a.wait(650); await a.tap('Send it'); await a.sees('Undo');
  await signOut(b); await a.sees('one warm bowl');
  assert.equal((await sheet()).Draft[6][2] ?? '', '');
  await a.wait(5100);
  assert.equal((await sheet()).Draft[6][2] ?? '', '');
  assert.deepEqual([...a.errors, ...b.errors], []);
});

test('a tap that signing out stopped comes back as one note, right where you signed out', { skip }, async () => {
  const a = await signedIn(), b = await second(a);
  await a.tap('To Demo Friend'); await a.wait(650); await a.tap('Send it'); await a.sees('Undo');
  await signOut(b); await a.sees('one warm bowl');
  assert.match(await b.words(), /This may not be saved[^]*Telling the team to send a draft/);
  assert.doesNotMatch(await a.words(), /may not be saved|Undo/);
});

for (const [where, options, saved] of [['a phone', PHONE, 'send'], ['a computer', HALF, '']]) {
  test(`looking at something else on ${where} ${saved ? 'saves your tap right away' : 'leaves you the Undo time'}`, { skip }, async () => {
    const p = await signedIn(options);
    assert.equal(await p.run(() => matchMedia('(pointer: fine)').matches), !saved);
    await p.run(() => store.sendDraft(store.data.items.Draft[0], 'Demo Friend')); await p.sees('Undo');
    assert.equal((await p.words()).includes('Leave now, and your team knows right away.'), !!saved, 'a phone says it before you leave');
    const look = (away) => p.run((x) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => x }); document.dispatchEvent(new Event('visibilitychange')); }, away);
    await look(true); await p.until(() => !store.saving);
    assert.equal((await sheet()).Draft[6][2] ?? '', saved);
    await look(false);
    if (!saved) { await p.tap('Undo'); await p.sees('Stopped. Nothing changed.'); assert.equal((await sheet()).Draft[6][2] ?? '', ''); }
    assert.deepEqual(p.errors, []);
  });
}

test('a second tab cannot submit the same saved draft again', { skip }, async () => {
  const a = await signedIn(), words = 'One bowl of noodles';
  await a.tap('What do you need?'); await a.type(words);
  const b = await second(a);
  assert.equal(await typed(b), words);
  await b.tap('What do you need?');
  await a.tap('Send your request'); await a.sees('Sent to the team');
  await b.run(() => document.querySelector('.talk .send').click());
  await b.until(() => !store.saving);
  assert.deepEqual((await sheet()).Out[2].slice(4), [words]);
  assert.equal(await typed(b), '');
  assert.equal(await b.run(() => document.querySelector('.talk .send').disabled), true);
  assert.deepEqual([...a.errors, ...b.errors], []);
});

test('words that a typing helper changed without telling the page are the ones that go out', { skip }, async () => {
  const p = await signedIn();
  await p.tap('What do you need?'); await p.type('Tea');
  await p.run(() => { document.querySelector('.talk textarea').value = 'Tea for two, please'; });
  await p.tap('Send your request'); await p.sees('Sent to the team');
  assert.equal((await sheet()).Out[2][4], 'Tea for two, please');
  assert.equal(await typed(p), '');
  assert.deepEqual(p.errors, []);
});

test('broken Out labels after opening stop the write to E3 and keep the request', { skip }, async () => {
  const p = await signedIn(), words = 'Keep this request';
  await p.tap('What do you need?'); await p.type(words);
  await tell('friend', { tab: 'Out', row: 3, col: 2, value: 'Wrong box' });
  await p.tap('Send your request'); await p.until(() => !store.saving);
  assert.equal((await sheet()).Out[2][4] ?? '', '');
  await p.sees('The rows in “Out” are different');
  assert.equal(await typed(p), words);
  assert.deepEqual(p.errors, []);
});

test('simultaneous taps share one draft, and a new draft can repeat the words', { skip }, async () => {
  const a = await signedIn(), words = 'Tea for two';
  await a.tap('What do you need?'); await a.type(words);
  const b = await second(a);
  // Hold the draft lock so both buttons are tapped while the same draft is still visible.
  await a.run(() => new Promise((ready) => {
    navigator.locks.request('soba.words', () => new Promise((done) => { window.release = done; ready(); }));
  }));
  await Promise.all([a.tap('Send your request'), b.tap('Send your request')]);
  await a.run(() => { window.release(); return navigator.locks.request('soba.words', () => {}); });
  for (const p of [a, b]) await p.until(() => !store.saving && !document.querySelector('.talk textarea').value);
  assert.deepEqual((await sheet()).Out[2].slice(4), [words]);
  await b.tap('What do you need?'); await b.type(words); await b.tap('Send your request');
  await b.until(() => !store.saving && !document.querySelector('.talk textarea').value);
  assert.deepEqual((await sheet()).Out[2].slice(4), [words, words]);
  assert.deepEqual([...a.errors, ...b.errors], []);
});
