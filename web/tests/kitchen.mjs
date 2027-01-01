// One small server and one Chrome for a file of page tests, and the steps they all need. All words are made up.
import { after, before } from 'node:test';
import { serve } from '../dev/server.mjs';
import { chrome, open } from './browser.mjs';

export const skip = chrome ? false : 'Chrome isn’t here';
export let browser, address, google;
let server;
before(async () => { if (chrome) [{ server, address, google }, browser] = await Promise.all([serve(), open()]); });
after(async () => { await browser?.close(); server?.close(); server?.closeAllConnections(); });

export const PHONE = {}, HALF = { phone: false, scale: 1, width: 860, height: 760 }, WIDE = { phone: false, scale: 1, width: 1440, height: 860 };
/** “Just look around”, open and ready: with the long made-up sheet, or as the real page with its small story. `end` comes at the end of the address, like #files. */
export async function demo({ real, end = '', ...options } = {}) {
  const p = await browser.page(options);
  await p.go(`${address}/${real ? '' : 'dev/pretend.html?test'}${end}`);
  await p.tap('Just look around');
  await p.sees('3 things for you');
  await p.wait(650); // The card waits a moment, so a double tap never answers the next one.
  return p;
}
/** The page with a pretend Google, signed in. Only one of these at a time: they share one pretend sheet. */
export async function signedIn({ end = '', ...options } = {}) {
  const p = await browser.page(options);
  await tell('again', {});
  await p.go(`${address}/dev/pretend.html?test${end}`);
  await p.tap('Open my Soba'); await p.tap('Miso'); await p.tap('My Soba');
  await p.sees('3 things for you');
  await p.wait(650);
  return p;
}
export const tell = (to, words) => fetch(`${address}/pretend/${to}`, { method: 'POST', body: JSON.stringify(words) });
export const sheet = async (id = 'my-soba') => (await fetch(`${address}/pretend/sheet?id=${id}`)).json();
/** What's in the box you type in, in one part of the page. */
export const typed = (p, part = '.app') => p.run((q) => document.querySelector(`${q} .talk textarea`)?.value, part);
export const focused = (p) => p.run(() => document.activeElement?.tagName);
/** The words of everything that fits, in one line each. */
export const texts = (p, what) => p.run((q) => [...document.querySelectorAll(q)].map((e) => e.innerText.replace(/\s+/g, ' ').trim()), what);
/** Photos and files. It's a try-out for now, so only this address shows the +. */
export const FILES = { end: '#files' };
/** Drops made-up files on the box where you type. One that starts with “big” goes up in pieces. */
export const drop = (p, ...names) => p.run((list) => { const t = new DataTransfer(); for (const n of list) t.items.add(new File([`made up: ${n}`, n.startsWith('big') ? 'x'.repeat(600000) : ''], n, { type: 'text/plain' })); document.querySelector('.talk').dispatchEvent(new DragEvent('drop', { dataTransfer: t, bubbles: true, cancelable: true })); }, names);
export const count = (p, n) => p.until((k) => document.querySelectorAll('.file').length === k, n);
/** What's in the pretend folder “Soba files”. */
export const files = async () => (await (await fetch(`${address}/pretend/files`)).json()).filter((f) => f.parents);
export const send = (p) => p.run(() => document.querySelector('.talk .send').click());
