// A new tab comes in with the key of an open one. First the rules without a browser, then real tabs in one Chrome. All made up.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DemoSheet } from '../js/demo.js';
import { Google } from '../js/google.js';
import { Store } from '../js/store.js';
import { Tabs } from '../js/tabs.js';
import { address, browser, sheet, skip, tell } from './kitchen.mjs';

Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined }); // Every pretend browser here is its own.
const box = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
/** One browser: its memory, and a channel that reaches all other tabs. It writes down what was said. */
function house() {
  const tabs = [], heard = [], memory = box();
  const channel = () => { const c = { postMessage: (x) => { heard.push(x); for (const other of tabs) if (other !== c) queueMicrotask(() => other.onmessage?.({ data: structuredClone(x) })); } }; tabs.push(c); return c; };
  return { memory, heard, tab: (who, { ends = Date.now() + 60000, wait: ms = 20 } = {}) => {
    const sheets = new DemoSheet(), google = new Google({ clientID: 'made-up.apps.googleusercontent.com' });
    google.signIn = async () => { google.borrow({ key: `key-of-${who}`, until: ends, who, email: '' }); };
    google.pick = async () => { await google.signIn(); return 'one'; };
    google.sheet = () => sheets;
    const store = new Store({ google, demo: () => new DemoSheet(), memory });
    return { store, google, tabs: new Tabs({ store, channel: channel(), wait: ms }) };
  } };
}

test('a new tab opens the same sheet for the same person, without a sign-in', async () => {
  const h = house(), a = h.tab('miso'), b = h.tab('nobody');
  await a.store.signIn(); await b.tabs.join();
  assert.deepEqual([b.store.phase, b.google.who, b.store.sheetID, b.store.signingIn], ['open', 'miso', 'one', false]);
  assert.doesNotMatch(JSON.stringify([...h.memory.m]), /key-of-miso/, 'the browser never keeps the key');
});
test('nobody signed in here? Then the new tab doesn’t even ask', async () => {
  const h = house(), b = h.tab('nobody');
  h.tab('miso'); await b.tabs.join();
  assert.deepEqual([b.store.phase, h.heard], ['welcome', []]);
});
test('after you sign out, no tab gives the key away', async () => {
  const h = house(), a = h.tab('miso'), b = h.tab('nobody');
  await a.store.signIn(); await a.store.leave(); await b.tabs.join();
  assert.equal(b.store.phase, 'welcome'); assert.equal(a.store.pass(), null);
  assert.ok(!h.heard.some((x) => x.pass));
});
test('you sign out while the new tab is still asking: it stays shut, and keeps no key', async () => {
  const h = house(), a = h.tab('miso'), b = h.tab('nobody', { wait: 60 });
  await a.store.signIn();
  const coming = b.tabs.join(); await wait(20); await a.store.leave(); await coming;
  assert.deepEqual([b.store.phase, b.google.who, b.google.lend()], ['welcome', '', null]);
});
test('you sign out and in again while the new tab is asking: the old pass is worth nothing', async () => {
  const h = house(), a = h.tab('miso'), b = h.tab('nobody', { wait: 60 });
  await a.store.signIn();
  const coming = b.tabs.join(); await wait(20); await a.store.leave(); await a.store.signIn(); await coming;
  assert.deepEqual([b.store.phase, b.google.who], ['welcome', '']);
});
test('two people in two tabs: the new tab doesn’t guess', async () => {
  const h = house(), a = h.tab('miso'), b = h.tab('taro'), c = h.tab('nobody');
  await a.store.signIn(); await b.store.signIn(); await c.tabs.join();
  assert.deepEqual([c.store.phase, c.google.who], ['welcome', '']);
});
test('a key that is over is no use, and neither is a tab with another sheet or with made-up words', async () => {
  const old = house(), a = old.tab('miso', { ends: Date.now() + 40 }), b = old.tab('nobody');
  await a.store.signIn(); await wait(60); await b.tabs.join();
  assert.equal(b.store.phase, 'welcome');
  const h = house(), c = h.tab('miso'), d = h.tab('nobody');
  await c.store.signIn(); h.memory.setItem('soba.sheet', h.memory.getItem('soba.sheet').replace('one', 'two')); await d.tabs.join();
  assert.deepEqual([d.store.phase, c.store.pass()], ['welcome', null]);
  await c.store.openDemo(); assert.equal(c.store.pass(), null);
});
test('you tap “Just look around” while it asks: your tap wins', async () => {
  const h = house(), a = h.tab('miso'), b = h.tab('nobody', { wait: 40 });
  await a.store.signIn(); const coming = b.tabs.join(); await b.store.openDemo(); await coming;
  assert.deepEqual([b.store.phase, b.store.isDemo, b.google.who, b.store.signingIn], ['open', true, '', false]);
});
test('odd passes are refused', () => {
  const g = new Google({ clientID: 'made-up.apps.googleusercontent.com' }), good = { key: 'k', until: Date.now() + 9999, who: '7' };
  for (const bad of [undefined, {}, { ...good, key: '' }, { ...good, key: 5 }, { ...good, who: '' }, { ...good, until: 'soon' }, { ...good, until: 1 }]) assert.equal(g.borrow(bad), false);
  assert.equal(g.lend(), null); assert.equal(g.borrow(good), true); assert.equal(g.lend().key, 'k');
  g.signOut(); assert.equal(g.lend(), null);
});

const go = async (p) => { await p.go(`${address}/dev/pretend.html?test&share`); return p; };
async function first() {
  await tell('again', {});
  const p = await go(await browser.page());
  await p.tap('Open my Soba'); await p.tap('Miso'); await p.tap('My Soba'); await p.sees('3 things for you');
  return p;
}
test('real tabs: a second one opens by itself, both can write, and one sign-out closes both', { skip }, async () => {
  const a = await first(), b = await go(await browser.page({ share: a }));
  await b.sees('3 things for you');
  assert.equal(await b.run(() => google.who), 'miso');
  await b.run(() => { store.ask('Tea from tab two?'); }); await b.until(() => !store.unsaved);
  assert.ok(JSON.stringify((await sheet()).Out).includes('Tea from tab two?'));
  assert.doesNotMatch(await b.run(() => JSON.stringify({ ...localStorage, ...sessionStorage })), /pretend/);
  await a.tap('More', '.tabs'); await a.tap('Sign out'); await a.tap('Sign out');
  await b.sees('one warm bowl'); await go(b); await b.wait(600);
  assert.deepEqual(await b.run(() => [store.phase, google.who]), ['welcome', '']);
  assert.deepEqual([...a.errors, ...b.errors], []);
});
test('real tabs: loading a tab again works while another one is open, and another browser hears nothing', { skip }, async () => {
  const a = await first(), b = await go(await browser.page({ share: a }));
  await b.sees('3 things for you'); await go(a); await a.sees('3 things for you');
  const c = await go(await browser.page()); await c.sees('one warm bowl'); await c.wait(600);
  assert.deepEqual(await c.run(() => [store.phase, google.who]), ['welcome', ''], 'another browser hears nothing');
  assert.deepEqual([...a.errors, ...b.errors, ...c.errors], []);
});
