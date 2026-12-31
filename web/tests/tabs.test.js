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

/** Google is slow in this tab only, for every address with this word in it. */
const slow = (p, word, ms) => p.run((part, wait) => { const real = window.fetch; window.fetch = async (url, how) => { if (`${url} ${how?.method}`.includes(part)) await new Promise((ok) => { setTimeout(ok, wait); }); return real(url, how); }; }, word, ms);

test('one tab is still reading while you sign out there: the other one stops its “Send it” all the same', { skip }, async () => {
  const a = await signedIn(), b = await second(a);
  await a.run(() => { store.undoTime = 1500; }); await slow(b, 'Role', 4000);
  await b.run(() => { store.ask('Tea?'); }); await b.until(async () => !store.unsaved);
  assert.equal((await sheet()).Out[2][4], 'Tea?');
  await a.tap('To Demo Friend'); await a.wait(650); await a.tap('Send it');
  await signOut(b); await a.sees('one warm bowl'); await a.wait(1600);
  assert.equal((await sheet()).Draft[6][2] ?? '', '');
  assert.deepEqual([...a.errors, ...b.errors], []);
});

test('someone else is in already while a request is still on its way: nothing private stays on the first tab', { skip }, async () => {
  const a = await signedIn(), b = await second(a);
  await slow(a, 'PUT', 5000);
  await a.run(() => { store.ask('Miso’s own request'); }); await a.sees('Miso’s own request');
  await signOut(b); assert.doesNotMatch(await b.words(), /Miso’s own|things for you/, 'gone at once');
  const heard = Date.now(); await a.until(() => !/Miso’s own|things for you/.test(document.body.innerText)); assert.ok(Date.now() - heard < 2500, 'the other tab doesn’t wait for Google'); // On a busy computer the news needs a moment to get there.
  await b.wait(650); await b.tap('OK'); await b.tap('Open my Soba'); await b.tap('Taro'); await b.tap('My Soba'); await b.sees('3 things for you');
  assert.equal(await a.run(() => store.unsaved), true, 'Google still works on it');
  for (const late of [false, true]) {
    if (late) await a.until(() => !store.unsaved && !store.leaving);
    assert.match(await a.words(), /one warm bowl/); assert.doesNotMatch(await a.words(), /Miso’s own|things for you|may not be saved|You signed out/);
  }
  assert.equal((await sheet()).Out[2][4], 'Miso’s own request');
  assert.deepEqual([...a.errors, ...b.errors], []);
});

test('a card that is just sliding away is gone, too, when another tab signs out', { skip }, async () => {
  const p = await signedIn({ still: false }), slides = () => p.run(() => document.querySelectorAll('.ghost').length);
  await p.run(() => { store.quick(store.data.forYou[0], 'Blue bowl'); }); assert.equal(await slides(), 1);
  await p.run(() => { document.getAnimations().forEach((x) => x.pause()); localStorage.removeItem('soba.sheet'); store.elsewhere(true); }); // As if another tab did it.
  assert.equal(await slides(), 0); assert.doesNotMatch(await p.words(), /Which bowls/);
  assert.deepEqual(p.errors, []);
});

test('a tap that signing out stopped is told once, right where you signed out, and without a name', { skip }, async () => {
  const a = await signedIn(), b = await second(a);
  await a.tap('To Demo Friend'); await a.wait(650); await a.tap('Send it'); await a.sees('Undo');
  await signOut(b); await a.sees('one warm bowl');
  assert.match(await b.words(), /You signed out before everything was saved/);
  assert.doesNotMatch(await b.words(), /Demo Friend|draft/);
  assert.doesNotMatch(await a.words(), /You signed out|Demo Friend|Undo/);
  // Tapped and signed out in one and the same tab? Then its card is back next time.
  await b.wait(650); await b.tap('OK'); await b.tap('Open my Soba'); await b.tap('Miso'); await b.tap('My Soba'); await b.sees('3 things for you');
  await b.tap('To Demo Friend'); await b.wait(650); await b.tap('Send it'); await b.sees('Undo'); await b.wait(650); await signOut(b);
  assert.match(await b.words(), /your last tap stopped/); assert.doesNotMatch(await b.words(), /Demo Friend|draft/);
  await b.wait(650); await b.tap('OK'); await b.tap('Open my Soba'); await b.tap('Miso'); await b.tap('My Soba'); await b.sees('3 things for you'); await b.sees('To Demo Friend');
  assert.equal((await sheet()).Draft[6][2] ?? '', '');
  assert.deepEqual([...a.errors, ...b.errors], []);
});

for (const [where, options, line] of [['a phone', PHONE, true], ['a computer', HALF, false]]) {
  test(`before you tap “Send it” on ${where}, ${line ? 'a small line says how long you can undo' : 'there’s no extra line'}`, { skip }, async () => {
    const p = await signedIn(options), words = '5 seconds to undo, if you stay in Soba.';
    assert.equal(await p.run(() => store.undoTime), 5000);
    const said = () => p.run(() => [...document.querySelectorAll('.button')].filter((b) => b.innerText === 'Send it').map((b) => document.getElementById(b.getAttribute('aria-describedby'))?.innerText ?? ''));
    await p.tap('To Demo Friend'); assert.deepEqual(await said(), [line ? words : '']);
    if (line) await p.tap('Back');
    await p.run(() => { store.data.items.In.length = 0; store.data.items.Out.length = 0; store.changed(); });
    assert.ok((await said()).includes(line ? words : ''), 'on Home, too');
    assert.equal((await p.words()).includes(words), line);
    assert.deepEqual(p.errors, []);
  });
}

for (const [where, options, saved] of [['a phone', PHONE, 'send'], ['a computer', HALF, '']]) {
  test(`looking at something else on ${where} ${saved ? 'saves your tap right away' : 'leaves you the Undo time'}`, { skip }, async () => {
    const p = await signedIn(options);
    assert.equal(await p.run(() => matchMedia('(pointer: fine)').matches), !saved);
    await p.run(() => store.sendDraft(store.data.items.Draft[0], 'Demo Friend')); await p.sees('Undo');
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
