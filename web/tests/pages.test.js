// The pages on a phone, with made-up data. A real Chrome taps and types like a person.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serve } from '../dev/server.mjs';
import { address, browser, demo, HALF, PHONE, skip, texts, typed, WIDE } from './kitchen.mjs';

test('Your own Google values stay out of the normal start', { skip }, async () => {
  const { CONFIG } = await import(`data:text/javascript,${encodeURIComponent(await (await fetch(`${address}/config.js`)).text())}`);
  assert.deepEqual(CONFIG, { clientID: '', trial: false });
  for (const way of ['config.local.js', 'js/%2e%2e/config.local.js', 'config%2Elocal.js']) assert.equal((await fetch(`${address}/${way}`)).status, 404, way);
});
test('during a trial only the address with #try shows the doors to Google, and nobody else meets Google', { skip }, async (t) => {
  const { address: here, server } = await serve(0, { own: "export const CONFIG = { clientID: 'made-up.apps.googleusercontent.com', trial: true };" });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const p = await browser.page(), doors = () => texts(p, '.door strong'), other = () => p.asked.filter((u) => !u.startsWith(here));
  await p.go(`${here}/`); assert.deepEqual(await doors(), ['Just look around', 'Start by hand']); await p.sees('Signing in with Google isn’t open here yet.'); assert.deepEqual([other(), p.errors, await texts(p, '.hello p')], [[], [], ['Your team, your sheet, one warm bowl.']]);
  await p.tell('Network.setBlockedURLs', { urls: ['*://*.google.com/*'] }); // The real Google stays out of the tests.
  await p.go(`${here}/?again#try`); assert.deepEqual(await doors(), ['Just look around', 'Start new', 'Open my Soba']);
  for (const words of ['Your AI team, in your Google Sheet', 'to show it and save your words', 'What’s for dinner?', 'Soba is free. Your AI app may cost money.', 'Your privacy']) await p.sees(words); // Google asks for this on the first page: what Soba does, and why it needs a sheet.
  await p.tap('Just look around'); await p.sees('With the team'); await p.tap('Hall', '.tabs'); assert.equal(await p.run(() => location.hash), '#try', 'the end of the address stays, so you can load the page again');
  await p.close();
});
test('nothing is asked from other places, and no mistakes show up', { skip }, async () => {
  const p = await demo({ real: true });
  for (const [tab, words] of [['Hall', 'The big pot is here'], ['Tasks', 'Plan the noodle party'], ['More', 'How Soba works'], ['Home', '3 things for you']]) { await p.tap(tab, '.tabs'); await p.sees(words); }
  assert.deepEqual(p.errors, []);
  assert.deepEqual(p.asked.filter((u) => !u.startsWith(address)), []);
  assert.equal(await p.run(() => localStorage.length), 0, 'made-up data is never kept');
});
test('while Google sign-in isn’t set up, nobody meets a shut door', { skip }, async () => {
  const p = await browser.page();
  await p.go(`${address}/`); await p.sees('isn’t open here yet');
  assert.deepEqual(await p.run(() => [...document.querySelectorAll('.start .door')].map((d) => [d.querySelector('strong').innerText, d.disabled ?? false, d.getAttribute('href')])), [['Just look around', false, null], ['Start by hand', false, 'https://github.com/fernsugi/soba#like-it-make-it-yours-in-three-bites-']]);
  assert.deepEqual(await p.run(() => { const s = getComputedStyle(document.querySelector('a.door')); return [s.color, s.textDecorationLine]; }), ['rgb(255, 255, 255)', 'none'], 'white words, like the other doors');
  await p.tap('Just look around'); await p.sees('3 things for you');
  await p.go(`${address}/`); await p.tap('Your privacy'); await p.until(() => document.title === 'Soba: your privacy');
  await p.close();
});
test('inside another page Soba stays closed, so nobody can lay a trick over its buttons', { skip }, async () => {
  const p = await browser.page();
  await p.tell('Page.navigate', { url: `${address}/nothing` });
  await p.until(() => location.pathname === '/nothing' && document.readyState === 'complete');
  const inside = await p.until(() => (document.querySelector('iframe') ?? document.body.appendChild(Object.assign(document.createElement('iframe'), { src: '/' }))).contentDocument?.querySelector('#soba')?.innerText);
  assert.equal(inside, 'Please open Soba in its own window.');
  await p.close();
});
test('tap an answer, undo it, tap it again', { skip }, async () => {
  const p = await demo();
  await p.tap('Red bowl'); await p.sees('2 things for you'); await p.sees('You said “Red bowl”');
  await p.tap('Undo'); await p.sees('3 things for you'); await p.sees('Which bowls for the noodle party?');
  await p.wait(650);
  await p.tap('Blue bowl'); await p.sees('To Demo Friend'); await p.wait(650);
  await p.tap('Send it'); await p.sees('1 thing for you'); await p.sees('Telling the team to send it to Demo Friend'); await p.wait(650);
  await p.tap('Cold soba'); await p.sees('All clear'); await p.sees('Nothing needs you'); await p.sees('You said “Cold soba”');
  assert.deepEqual(p.errors, []);
});
test('a double tap never answers the next question', { skip }, async () => {
  const p = await demo();
  const spot = await p.spot('Red bowl');
  await p.tapAt(spot); await p.tapAt(spot); await p.tapAt(spot);
  await p.wait(200);
  assert.match(await p.words(), /2 things for you/);
});
test('type a request: it shows at once, and the box is empty again', { skip }, async () => {
  const p = await demo();
  await p.tap('What do you need?'); await p.type('Two tickets for the noodle museum, please');
  await p.tap('Send'); await p.sees('With the team'); await p.sees('Two tickets for the noodle museum'); await p.sees('Sent to the team');
  assert.equal(await typed(p), '');
  assert.deepEqual(p.errors, []);
});
test('what waits for the team has a clock, never a check mark: that would look finished', { skip }, async () => {
  const p = await demo();
  await p.tap('Give me two easy lunch ideas.'); await p.wait(700); await p.tap('Cold soba', '.quick'); await p.sees('With the team'); await p.sees('You replied');
  const marks = await p.run(() => [...[...document.querySelectorAll('.app *')].find((e) => !e.children.length && e.textContent === 'With the team').nextElementSibling.children].map((row) => [...row.querySelectorAll('path')].map((x) => x.getAttribute('d'))));
  assert.equal(marks.length, 2); for (const lines of marks) assert.deepEqual([lines.includes('M12 6.8V12l3.4 2.2'), lines.includes('m5.5 12.8 4.3 5L18.5 6.3')], [true, false]);
});
test('on a phone Enter starts a new line, and ⌘ + Enter on a small keyboard sends', { skip }, async () => {
  const p = await demo();
  await p.tap('What do you need?'); await p.type('One'); await p.key('Enter'); await p.type('Two');
  assert.equal(await typed(p), 'One\nTwo');
  await p.key('Enter', 4); await p.key('Enter', 4);
  await p.sees('Sent to the team');
  assert.equal((await texts(p, '.row')).filter((r) => r.includes('One')).length, 1, 'both at once is never two');
});
test('the team is quiet for days: the row and the page say it, and one tap moves the card to Bin', { skip }, async () => {
  const p = await browser.page(); await p.go(`${address}/dev/pretend.html?test`); await p.tap('Just look around'); await p.sees('3 things for you'); await p.wait(650);
  const row = () => p.run(() => [...document.querySelectorAll('.row')].find((e) => e.innerText.includes('quiet café')).querySelector('.state').innerText), buttons = () => texts(p, '.read .buttons button');
  const later = (days) => p.run((d) => { const now = Date.now.bind(Date); Date.now = () => now() + d * 864e5; return store.refresh(); }, days);
  assert.equal(await row(), 'Waiting for the team');
  await later(1.2); assert.equal(await row(), 'Waiting for the team · 1 day');
  await later(2); assert.equal(await row(), 'Waiting for the team · 3 days');
  assert.ok(!(await texts(p, '.card.focus')).join(' ').includes('days'), 'what waits for you is never late');
  await p.tap('You: Find a quiet café'); await p.sees('Nothing has happened here for 3 days. Is your AI’s chat still open?'); assert.deepEqual(await buttons(), ['Move to Bin']);
  await p.wait(650); await p.tap('Move to Bin', '.read'); await p.gone('quiet café');
  // A draft may not be sent yet, so nobody puts it away by accident.
  await p.run(() => store.quick(store.data.items.Draft[0], 'send')); await p.sees('Undo'); await p.gone('Undo'); await p.until(() => !store.saving);
  await p.run(() => store.refresh()); await later(2); await p.sees('You said send · 2 days'); await p.tap('To Demo Friend'); await p.sees('Nothing has happened here for 2 days.'); assert.deepEqual(await buttons(), []);
  assert.deepEqual(p.errors, []); await p.close();
});
test('a finished one goes away for good: it asks once, and never comes back', { skip }, async () => {
  for (const look of [PHONE, HALF, WIDE]) {
    const p = await demo(look), phone = look === PHONE, top = look === WIDE ? '.reading .header' : '.header', bin = async () => { if (phone) { await p.tap('More', '.tabs'); await p.tap('Bin', '.page'); } else await p.tap('Bin', '.side'); await p.sees('Demo wish 20'); };
    await bin(); await p.tap('Demo wish 19'); await p.sees('I help with questions'); await p.until(() => document.querySelector('.read')?.innerText.includes('Demo wish 19'));
    assert.equal(await p.run(() => [...document.querySelectorAll('button')].filter((b) => b.getAttribute('aria-label') === 'Delete').length), 0, 'the trash can rests for now'); await p.run(() => { store.trash = true; store.changed(); });
    await p.tap('Delete', top); await p.sees('Delete this from Bin for good?'); assert.deepEqual(await texts(p, 'dialog button, dialog p'), ['Delete', 'Keep it'], 'few words');
    await p.tap('Keep it', 'dialog'); await p.until(() => !document.querySelector('dialog') && document.querySelector('.read')?.innerText.includes('Demo wish 19')); await p.tap('Delete', top); await p.tap('Delete', 'dialog'); await p.sees('Deleted from Bin');
    await p.until(() => !document.body.innerText.includes('Demo wish 19') && document.body.innerText.includes('Demo wish 20'));
    await p.run(() => history.forward()); await p.wait(150); assert.ok(!(await p.words()).includes('Demo wish 19'), 'not even with “Forward”');
    await p.run(() => history.back()); await p.wait(150); assert.ok(!(await p.words()).includes('Demo wish 19'));
    await p.run(() => store.refresh()); assert.ok(!(await p.words()).includes('Demo wish 19'));
    assert.deepEqual(p.errors, []); await p.close();
  }
});
test('your Book: chapters, pages, and a small wish in Bin that asks first', { skip }, async () => {
  const p = await demo();
  await p.tap('More', '.tabs'); await p.tap('Book'); await p.sees('Good to know'); assert.deepEqual(await texts(p, '.heading'), ['Party', 'Good to know']);
  assert.equal(await p.run(() => document.querySelector('.search')), null, 'a few pages need no search');
  await p.tap('Who brings what'); await p.sees('You bring the noodles.'); await p.sees('Dec 24, 2 things'); await p.tap('Back'); await p.sees('Good to know');
  // The same little book as in Bin. On a page inside it's away.
  await p.tap('Make my Book', '.header'); await p.sees('Make your Book?'); await p.tap('Not now'); await p.sees('Good to know');
  await p.tap('Who brings what'); await p.sees('You bring the noodles.'); await p.until(() => !document.querySelector('.header [aria-label="Make my Book"]')); await p.tap('Back'); await p.tap('Back');
  await p.tap('Bin'); await p.sees('Demo wish 20'); assert.ok(!(await p.words()).includes('Make my Book'), 'out of the way');
  await p.tap('Make my Book', '.header'); await p.sees('Nothing gets deleted.'); await p.tap('Not now');
  await p.tap('Make my Book', '.header'); await p.sees('Make your Book?'); await p.tap('Make my Book', 'dialog'); await p.sees('Sent to the team 📖');
  await p.tap('Your Book is on its way', '.header'); await p.sees('Look again a bit later.'); assert.deepEqual(await texts(p, 'dialog button'), ['OK'], 'one wish is enough'); await p.tap('OK');
  assert.deepEqual(p.errors, []);
});
test('on a phone all four tabs are equally wide, with no line at the edge', { skip }, async () => {
  const p = await demo(), look = () => p.run(() => { const page = document.querySelector('.page'), { left, width } = page.querySelector('.scroll > .column').getBoundingClientRect(); return [left, width, getComputedStyle(page).borderRightWidth, getComputedStyle(page).paddingTop]; });
  for (const tab of ['Home', 'Hall', 'Tasks', 'More']) { if (tab !== 'Home') await p.tap(tab, '.tabs'); await p.wait(300); assert.deepEqual(await look(), [0, 375, '0px', '0px'], tab); }
});
test('the arrow on a page leads to the page it belongs to, also after you were in another tab', { skip }, async () => {
  const p = await demo();
  await p.tap('More', '.tabs'); await p.tap('Custom'); await p.sees('Your team does it your way');
  await p.tap('Tasks', '.tabs'); await p.tap('Build the demo app'); await p.sees('First version is up.');
  await p.tap('More', '.tabs'); await p.sees('Your team does it your way'); await p.tap('Back'); await p.sees('How Soba works'); // Not the task.
  await p.tap('Tasks', '.tabs'); await p.sees('First version is up.'); await p.tap('Back'); await p.gone('First version is up.'); await p.sees('Build the demo app');
  await p.run(() => history.back()); await p.sees('First version is up.'); // The browser’s own button still goes through everything you saw.
  assert.deepEqual(p.errors, []);
  await p.close();
});
test('Back goes back, also with the browser’s own button, and keeps your place', { skip }, async () => {
  const p = await demo({ real: true });
  await p.tap('Hall', '.tabs'); await p.sees('The big pot is here');
  await p.run(() => { document.querySelector('.scroll').scrollTop = 100; });
  await p.tap('Tasks', '.tabs'); await p.tap('Plan the noodle party'); await p.sees('Priority');
  await p.run(() => history.back()); await p.gone('Priority'); await p.run(() => history.back()); await p.sees('The big pot is here');
  await p.until(() => document.querySelector('.scroll').scrollTop === 100);
  assert.equal(await p.run(() => location.search + location.hash), '', 'no words from the sheet in the address');
});
test('the title has room for “3 things for you”, also on the smallest phones', { skip }, async () => {
  for (const width of [320, 360, 375]) {
    const p = await demo({ real: true, width, height: 640, scale: 1 }), room = await p.run(() => { const e = document.querySelector('.header h1'); return e.clientWidth / parseFloat(getComputedStyle(e).fontSize); });
    assert.ok(room > 7.7, `${width}: only ${room.toFixed(2)}`); // In a wide font like Inter, the words are 7.65 times as wide as the letters are big. Every phone has its own font.
    await p.close();
  }
});
test('a phone on its side: the title moves along with the words, and Back stays on top of them', { skip }, async () => {
  const p = await browser.page({ width: 844, height: 390, scale: 1 }), box = (what) => p.run((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); }, what);
  const down = (y) => p.run((to) => { document.querySelector('.scroll').scrollTop = to; return document.querySelector('.scroll').scrollTop; }, y);
  await p.tell('Emulation.setSafeAreaInsetsOverride', { insets: { left: 59, right: 59, bottom: 21 } }); // The camera sits on the left now.
  await p.go(`${address}/dev/pretend.html?test`); await p.run(() => { document.documentElement.style.fontSize = '34px'; document.querySelector('#pretend').remove(); });
  await p.tap('Just look around'); await p.wait(700);
  const [left, top, right] = await box('.header h1'); assert.ok(left >= 59 && right <= 785 && top >= 0, `the title starts at ${left}, next to the camera`);
  for (const part of ['.focus', '.field']) { const [from, , to] = await box(part); assert.ok(from >= 59 && to <= 785, `${part} goes from ${from} to ${to}`); }
  await p.tap('What do you need?'); await p.type('Half a request');
  assert.equal(await down(200), 200); assert.ok((await box('.header h1'))[3] < 0, 'the title made room'); assert.equal((await box('.field'))[3] <= 390, true, 'the box to type in stays');
  await p.run(() => { document.activeElement.blur(); document.querySelector('.focus .open').click(); }); await p.wait(700);
  assert.ok((await box('.scroll .top'))[1] >= (await box('[aria-label=Back]'))[3], 'nothing starts under Back');
  await down(120); await p.tap('More choices'); await p.wait(50);
  for (const words of await texts(p, '.choices button')) assert.ok(await p.spot(words, '.choices'), words);
  await p.key('Escape'); await p.tap('Back'); await p.until(() => document.querySelector('.scroll').scrollTop === 200); // The same spot.
  await p.size(390, 844); await p.until(() => document.querySelector('.page > .header')); // Up again: the title stays on top, and your words are still there.
  assert.equal(await typed(p), 'Half a request'); assert.deepEqual(p.errors, []);
  await p.close();
});
test('“How Soba works” ends with the way to the page with more answers', { skip }, async () => {
  const p = await demo();
  await p.tap('More', '.tabs'); await p.tap('How Soba works'); await p.spot('More questions?');
  assert.deepEqual(await p.run(() => { const a = document.querySelector('.scroll a'); return [a.href, a.target, a.rel, getComputedStyle(a).textDecorationLine]; }), ['https://github.com/fernsugi/soba/blob/main/docs/faq.md', '_blank', 'noopener noreferrer', 'none']);
});
test('search finds words inside, and goes back to all', { skip }, async () => {
  const p = await demo();
  await p.tap('More', '.tabs'); await p.tap('Bin'); await p.tap('Search'); await p.type('tiny place');
  await p.gone('Demo wish 20'); await p.sees('I know a tiny place'); await p.tap('Clear'); await p.sees('Demo wish 20');
  await p.type('zzz'); await p.sees('Nothing in Bin matches that.');
});
test('you always see who wrote it', { skip }, async () => {
  const p = await demo(), text = (s) => p.run((q) => [...document.querySelectorAll(q)].map((e) => e.innerText.replace(/\s+/g, ' ')), s);
  assert.deepEqual(await text('.focus .by'), ['Your team'], 'no name in the sheet: no guess');
  assert.deepEqual((await text('.row .from')).map((t) => t.trim()), ['You:', 'You:']);
  await p.tap('lunch ideas'); await p.sees('Your answer is here');
  assert.deepEqual([await text('.you'), await text('.by')], [['You Give me two easy lunch ideas.'], ['Pipi']]);
  const words = (await text('.read')).join(' ');
  assert.ok(!words.includes('— Pipi') && !words.includes('Pick one'), 'the face says the name, and the buttons say the choices');
  assert.deepEqual(await text('.quick button'), ['Cold soba', 'Rice and tuna']);
});
test('the small buttons in Bin show one kind, also together with the search', { skip }, async () => {
  const p = await demo(), count = () => p.run(() => document.querySelectorAll('.rows .row').length);
  await p.tap('More', '.tabs'); await p.tap('Bin'); await p.sees('Demo wish 20');
  assert.deepEqual(await p.run(() => [...document.querySelectorAll('.chips button')].map((b) => b.innerText)), ['All', 'Questions', 'Requests', 'Tasks', 'Drafts', 'Other']);
  await p.tap('Drafts'); await p.gone('Demo wish 20'); await p.sees('To Demo Friend'); assert.equal(await count(), 1);
  await p.tap('Search'); await p.type('party'); await p.sees('Nothing in Bin matches that.');
  await p.tap('All', '.chips'); await p.sees('Which evening'); assert.equal(await count(), 1);
  await p.run(() => { document.documentElement.style.fontSize = '40px'; }); // Too wide for the page? Then only this line slides.
  assert.deepEqual(await p.run(() => { const c = document.querySelector('.chips'), s = document.querySelector('.scroll'); return [c.scrollWidth > c.clientWidth, s.scrollWidth <= s.clientWidth]; }), [true, true]);
});

test('someone who can’t see the page hears it all: every button has a name, every page one big title', { skip }, async () => {
  const p = await demo({ real: true }); await p.tell('Accessibility.enable');
  const NAMED = new Set(['button', 'link', 'textbox', 'dialog', 'region', 'group', 'image']);
  const hear = async () => (await p.tell('Accessibility.getFullAXTree')).nodes.filter((n) => !n.ignored).map((n) => ({ role: n.role?.value, name: (n.name?.value ?? '').replace(/\s+/g, ' ').trim(), level: n.properties?.find((x) => x.name === 'level')?.value.value }));
  const check = async (page) => {
    await p.wait(650); const all = await hear();
    assert.deepEqual(all.filter((n) => NAMED.has(n.role) && !n.name), [], page); assert.equal(all.filter((n) => n.level === 1).length, 1, page);
    return all.filter((n) => n.role === 'button').map((n) => n.name);
  };
  assert.ok((await check('Home')).includes('Home, 3 things for you'), 'not only “3 Home”');
  for (const card of ['Which bowls', 'To Emma', 'You: Give me two', 'You: Find a quiet']) { await p.tap(card); const names = await check(card); assert.deepEqual([names.filter((n) => n === 'More').length, names.includes('More choices')], [1, true], 'two buttons, two names'); await p.tap('Back'); await p.wait(650); }
  for (const tab of ['Hall', 'Tasks', 'More']) { await p.tap(tab, '.tabs'); await check(tab); }
  for (const room of ['The bros', 'Book', 'Bin', 'Custom', 'How Soba works']) { await p.tap(room); await check(room); await p.tap('Back'); await p.wait(650); }
  await p.tap('Close made-up data'); await p.wait(300);
  assert.deepEqual((await hear()).filter((n) => n.role === 'dialog').map((n) => n.name), ['Close the made-up data?'], 'a little window says its question first');
  assert.deepEqual(p.errors, []); await p.close();
});
