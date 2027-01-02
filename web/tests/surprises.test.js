// The pages with a pretend Google when something surprising happens: no net, a clear no, or a friend who writes at the same time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { address, browser, focused, google, HALF, PHONE, sheet, signedIn, skip, tell, typed, WIDE } from './kitchen.mjs';

test('new data never touches the box you type in', { skip }, async () => {
  const p = await signedIn();
  await p.tap('What do you need?'); await p.type('Half a tho');
  await p.run(() => { window.mine = document.querySelector('.talk textarea'); mine.setSelectionRange(4, 4); });
  await tell('friend', { ask: 'Soup or salad?' });
  await p.run(() => store.refresh());
  assert.ok(!(await p.words()).includes('4 things'), 'it waits while you type');
  assert.deepEqual(await p.run(() => [document.querySelector('.talk textarea') === mine, document.activeElement === mine, mine.value, mine.selectionStart]), [true, true, 'Half a tho', 4]);
  await p.run(() => mine.blur()); await p.sees('4 things for you');
  assert.equal(await p.run(() => mine.isConnected && mine.value), 'Half a tho');
});
test('a tap next to the box closes the keyboard, and your words stay in the box', { skip }, async () => {
  const p = await signedIn(), finger = (where, kind = 'touch') => p.run((q, pointerType) => { document.querySelector(q).dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType })); return document.activeElement.tagName; }, where, kind);
  await p.tap('What do you need?'); await p.type('Half a tho');
  assert.equal(await finger('.talk .field'), 'TEXTAREA', 'a tap in the box itself changes nothing'); assert.equal(await finger('h1', 'mouse'), 'TEXTAREA');
  assert.equal(await finger('h1'), 'BODY'); assert.equal(await typed(p), 'Half a tho');
  await p.tap('What do you need?'); await p.type('ught'); assert.equal(await typed(p), 'Half a thought');
  await p.tap('Hall', '.tabs'); await p.tap('Search'); assert.equal(await finger('h1'), 'BODY', 'the search box does the same');
});
test('once your words are sent, news comes in, even with the cursor still in the box', { skip }, async () => {
  const p = await signedIn({ phone: false, width: 1200 });
  await p.tap('What do you need?'); await p.type('Two tickets, please'); await p.tap('Send'); await p.sees('Sent to the team');
  assert.equal(await focused(p), 'TEXTAREA');
  await tell('friend', { ask: 'Soup or salad?' });
  await p.run(() => store.quietRefresh());
  await p.sees('4 things for you');
});
test('no net: your words come back to the box', { skip }, async () => {
  const p = await signedIn();
  await p.tap('What do you need?'); await p.type('Noodles?');
  await tell('trouble', { kind: 'noNet' });
  await p.tap('Send'); await p.sees('No connection right now'); await p.sees('Offline');
  assert.equal(await typed(p), 'Noodles?');
  await tell('trouble', null); await p.run(() => store.refresh()); await p.sees('Up to date');
  await p.tap('Send'); await p.sees('Sent to the team');
  assert.equal((await sheet()).Out[2][4], 'Noodles?');
});
test('saved, but the answer got lost: it says “look first”, and nothing is saved twice', { skip }, async () => {
  const p = await signedIn();
  await p.tap('What do you need?'); await p.type('Noodles?');
  await tell('trouble', { kind: 'lost' });
  await p.tap('Send'); await p.sees('Check if it’s there before you do it again');
  await tell('trouble', null); await p.run(() => store.refresh()); await p.sees('Noodles?');
  assert.deepEqual((await sheet()).Out[2].slice(4), ['Noodles?']);
});
test('Google’s hour is over: one tap goes on, right where you were', { skip }, async () => {
  const p = await signedIn();
  await p.tap('What do you need?'); await p.type('Noodles?');
  await p.run(() => { google.over = true; });
  await p.tap('Send'); await p.sees('one hour at a time'); await p.sees('Go on');
  assert.equal(await typed(p), 'Noodles?');
  await p.tap('Go on'); await p.tap('Miso'); await p.sees('Up to date');
  assert.equal(await typed(p), 'Noodles?');
  assert.equal((await sheet()).Out[2].length, 4, 'nothing was sent by itself');
  await p.tap('Send'); await p.sees('Sent to the team');
});
test('while Google waits for you, its button is on top, and nothing is under it', { skip }, async () => {
  for (const [look, letters] of [[{ width: 320, height: 568 }], [{ width: 320, height: 568 }, '53px'], [{ width: 667, height: 375 }], [HALF], [WIDE]]) {
    const p = await signedIn(look), what = JSON.stringify([look, letters]);
    const fits = async (where) => assert.deepEqual(await p.run(() => {
      const box = document.querySelector('.toast.act'), a = box.getBoundingClientRect(), b = box.closest('.page').querySelector('.scroll').getBoundingClientRect();
      return { top: a.top >= 0 && a.top < 80, free: a.bottom <= b.top, room: b.height > innerHeight * 0.3 };
    }), { top: true, free: true, room: true }, `${where} ${what}`);
    if (letters) await p.run((size) => { document.documentElement.style.fontSize = size; }, letters);
    await p.run(() => { google.over = true; return store.refresh(); }); await p.sees('one hour at a time'); await fits('a page with a title');
    await p.run(() => document.querySelector('.focus button, .row').click()); await p.until(() => document.querySelector('.header.over')); await fits('a card');
    await p.tap('Go on'); await p.tap('Miso'); await p.gone('one hour at a time'); await p.close();
  }
  // Nothing on the page yet? Then one message in the middle is enough.
  const p = await signedIn(); await p.run(() => { store.data = null; google.over = true; return store.refresh(); }); await p.sees('one hour at a time');
  assert.deepEqual(await p.run(() => [...document.querySelectorAll('button')].filter((b) => b.textContent === 'Go on').length), 1); await p.close();
});
test('the same on a small phone on its side with very big letters: you still see the card while you type', { skip }, async () => {
  const p = await signedIn({ width: 568, height: 320 }); await p.run(() => { document.documentElement.style.fontSize = '53px'; });
  await p.run(() => document.querySelector('.focus button, .row').click()); await p.until(() => document.querySelector('.header.over'));
  await p.run(() => { google.over = true; return store.refresh(); }); await p.sees('one hour at a time');
  await p.run(() => document.querySelector('.talk textarea').focus()); await p.type('Two lines'); await p.key('Enter', 8); await p.type('of words');
  for (const longer of ['', 'Google lets us in for one hour at a time. Tap “Go on”, then do it again.']) {
    if (longer) { await p.run((words) => store.say(words), longer); await p.sees('then do it again'); }
    assert.deepEqual(await p.run(() => {
      const [message, card, box, tabs] = ['.toast.act', '.scroll', '.talk textarea', '.tabs'].map((q) => document.querySelector(q).getBoundingClientRect());
      return { card: card.height > 32, free: message.bottom <= card.top && card.bottom <= box.top, box: box.bottom <= (tabs.height ? tabs.top : innerHeight) };
    }), { card: true, free: true, box: true }, longer || 'the short message');
  }
  assert.equal(await typed(p), 'Two lines\nof words'); await p.close();
});
test('three kinds of no: a clear one closes, an unclear no hides, “slow down” stays open', { skip }, async () => {
  const p = await signedIn();
  await tell('trouble', { kind: 'slowDown' }); await p.run(() => store.refresh()); await p.sees('Offline'); await p.sees('3 things for you');
  await tell('trouble', { kind: 'unclear' }); await p.run(() => store.refresh()); await p.sees('We’re not sure'); await p.gone('Which bowls');
  await tell('trouble', null); await p.tap('Try again'); await p.sees('3 things for you');
  await tell('trouble', { kind: 'notShared' }); await p.run(() => store.refresh()); await p.sees('can’t open this sheet'); await p.sees('Open my Soba');
  assert.ok(!(await p.run(() => document.documentElement.outerHTML)).includes('Which bowls'));
});
test('a sheet that isn’t a Soba, or the closed window', { skip }, async () => {
  const p = await browser.page();
  await tell('again', {});
  await p.go(`${address}/dev/pretend.html?test`);
  await p.tap('Open my Soba'); await p.tap('Close this window'); await p.sees('Just look around');
  await p.tap('Open my Soba'); await p.tap('Taro'); await p.tap('Shopping list'); await p.sees('We can’t find the In tab here');
  await p.tap('Pick another sheet'); await p.tap('Taro'); await p.tap('My Soba'); await p.sees('3 things for you');
});
test('words from the sheet are only words', { skip }, async () => {
  const p = await signedIn();
  const bad = '<img src=x onerror="window.oops=1"> <script>window.oops=1</script> javascript:alert(1) https://example.com/a?b=1&c=(2). “https://example.com/soba”';
  await tell('friend', { tab: 'In', row: 4, col: 3, value: bad }); await tell('friend', { tab: 'Hall', row: 80, col: 5, value: bad });
  await p.run(() => store.refresh()); await p.sees('<img src=x'); await p.wait(650); await p.tap('Which bowls'); await p.sees('Why');
  assert.deepEqual(await p.run(() => [...document.querySelectorAll('.read a')].filter((a) => !a.classList.contains('button')).map((a) => [a.href, a.rel, a.target])), [['https://example.com/a?b=1&c=(2)', 'noopener noreferrer', '_blank'], ['https://example.com/soba', 'noopener noreferrer', '_blank']]);
  assert.equal(await p.run(() => window.oops), undefined);
});
test('a new item doesn’t take the place of the card you’re looking at', { skip }, async () => {
  const p = await signedIn();
  await p.tap('Red bowl'); await p.sees('To Demo Friend'); await p.wait(650);
  await tell('friend', { ask: 'Soup or salad?' }); await p.run(() => store.wentAway()); await p.run(() => store.refresh());
  await p.sees('Soup or salad?');
  assert.match(await p.run(() => document.querySelector('.focus').innerText), /To Demo Friend/);
});
test('the item you read stays, even if a friend tidies it away', { skip }, async () => {
  const p = await signedIn();
  await p.tap('Which bowls'); await p.sees('Why');
  for (const row of [3, 4, 5]) await tell('friend', { tab: 'In', row, col: 3, value: '' });
  await p.run(() => store.refresh()); await p.sees('This one was changed or moved to Bin.'); await p.sees('Some friends come over on Friday.');
  assert.equal(await p.run(() => document.querySelector('.quick')), null);
});
test('“send” in a draft’s box is the same as the button: a name first, and time to undo', { skip }, async () => {
  const p = await signedIn(), said = async () => (await sheet()).Draft[6][2] ?? '';
  await tell('friend', { tab: 'Draft', row: 4, col: 3, value: '' }); await p.run(() => store.refresh());
  await p.tap('See you soon'); await p.sees('There’s no name on this draft yet');
  await p.tap('Ask for a change'); await p.type('Send it!'); await p.tap('Send', '.talk');
  await p.sees('so it can’t be sent'); await p.wait(50);
  assert.deepEqual([await typed(p), await said()], ['Send it!', ''], 'nothing is saved, and your words are still there');
  await tell('friend', { tab: 'Draft', row: 4, col: 3, value: 'Demo Friend' }); await p.run(() => { document.activeElement.blur(); return store.refresh(); });
  await p.sees('To Demo Friend'); assert.equal(await typed(p), 'Send it!'); await p.wait(650); await p.tap('I read it'); await p.tap('Send', '.talk'); // Now there's a name, so you look once more.
  await p.sees('Telling the team to send it to Demo Friend'); assert.equal(await said(), '', 'you can still undo');
  await p.tap('Undo'); await p.sees('Stopped. Nothing changed.'); assert.equal(await said(), '');
  await tell('friend', { tab: 'Draft', row: 5, col: 3, value: '' }); await p.run(() => store.refresh());
  await p.wait(650); await p.tap('To Demo Friend'); await p.tap('Ask for a change'); await p.type('send'); await p.tap('Send', '.talk'); await p.sees('There are no words in this draft yet'); assert.equal(await said(), '');
});
test('a draft that changes under your finger waits a moment, so you never send words you haven’t seen', { skip }, async () => {
  const p = await signedIn(), sent = async () => { await p.wait(100); return (await p.words()).includes('Telling the team'); };
  await p.tap('Red bowl'); await p.sees('To Demo Friend'); await p.run(() => store.wentAway()); await p.wait(650);
  const spot = await p.spot('Send it');
  await tell('friend', { tab: 'Draft', row: 5, col: 3, value: 'Hi! No noodles this week.' }); await p.run(() => store.refresh()); await p.sees('No noodles this week');
  await p.tapAt(spot); assert.equal(await sent(), false, 'a new text on the card');
  await p.wait(650); await p.tap('To Demo Friend'); await p.tapAt(await p.spot('Send it')); assert.equal(await sent(), false, 'a double tap on the card');
  await p.wait(650); await tell('friend', { tab: 'Draft', row: 5, col: 3, value: 'Hi! Noodles on Monday?' }); await p.run(() => store.refresh()); await p.sees('Noodles on Monday');
  await p.tapAt(await p.spot('Send it')); assert.equal(await sent(), false, 'a new text on its page');
  await p.wait(650); await p.tap('Send it'); assert.equal(await sent(), true, 'and then it’s yours to decide');
});
test('a draft changes in the very moment you send it: “send” comes out again, and a newer reply in its box stays', { skip }, async () => {
  const p = await signedIn(), s = google.sheets['my-soba'], reply = () => s.get('Draft', 7, 3);
  for (const [text, newer] of [['No noodles this week.', ''], ['Noodles on Monday?', 'Make it shorter']]) {
    await p.tap('To Demo Friend'); await p.wait(650);
    s.trouble = (what) => { if (what === 'write') s.set('Draft', 5, 3, text); if (what === 'takeOut' && newer) s.set('Draft', 7, 3, newer); };
    await p.tap('Send it'); await p.run(() => store.wentAway()); s.trouble = null;
    assert.deepEqual([s.get('Draft', 5, 3), reply()], [text, newer]);
    await p.run(() => store.cameBack()); await p.tap('OK', 'dialog');
  }
});
test('the net drops while you delete something from Bin: it comes back without a mark, and the second try takes it', { skip }, async () => {
  const p = await signedIn(), s = google.sheets['my-soba'], { row, text } = await p.run(() => ({ ...store.data.bin[0] })), wipe = () => p.run(() => store.wipe(store.data.bin[0])), box = () => s.get('Bin', row, 2);
  await tell('trouble', { kind: 'lost' }); assert.equal(await wipe(), false); await p.sees('No connection right now'); assert.match(box(), / 🗑️ [\da-f]{8}$/);
  await tell('trouble', null); await p.run(() => store.refresh()); assert.equal(await p.run(() => store.data.bin[0].text), text);
  assert.equal(await wipe(), true); await p.sees('Deleted from Bin'); assert.equal(box(), ''); assert.deepEqual(p.errors.filter((e) => !e.includes('ERR_EMPTY_RESPONSE')), []);
});
test('a helper is faster, and the sheet is slow: your reply comes back as a note', { skip }, async () => {
  const p = await signedIn();
  await p.tap('Write a reply'); await p.sees('Why'); await p.type('The blue one, please');
  await tell('friend', { tab: 'In', row: 3, col: 3, value: 'Which bowl do you like?' }); await tell('trouble', { kind: 'slow', ms: 250 });
  await p.tap('Send'); await p.sees('The blue one, please', 'dialog'); await tell('trouble', null);
  await p.tap('OK', 'dialog'); await p.sees('Which bowl do you like?');
  assert.equal((await sheet()).In[5][2] ?? '', '', 'nothing went to the new question by itself');
  assert.deepEqual(p.errors, []);
});
test('what you were changing is read or answered already: a reply goes on as a new one, a request comes back as a note', { skip }, async () => {
  const p = await signedIn(), news = () => p.run(() => { document.activeElement.blur(); return store.refresh(); });
  await tell('friend', { tab: 'In', row: 6, col: 3, value: 'Blue' }); await news();
  await p.tap('Which bowls'); await p.wait(650); await p.tap('Edit'); await p.type(' or red');
  await tell('friend', { tab: 'In', row: 6, col: 3, value: '' }); await news();
  await p.gone('Change your reply'); assert.equal(await typed(p), 'Blue or red');
  await p.tap('Back'); await p.tap('Find a quiet'); await p.wait(650); await p.tap('Edit'); await p.type(' With tea.');
  await tell('friend', { tab: 'Out', row: 4, col: 4, value: 'The little one behind the park. — Mochi' }); await news();
  await p.sees('With tea.', 'dialog'); await p.tap('OK', 'dialog'); await p.sees('behind the park');
  assert.equal(await typed(p), '');
});
for (const [name, size] of [['a phone', PHONE], ['a computer', WIDE]]) {
  test(`${name}: your old change never lands on top of a newer reply`, { skip }, async () => {
    const p = await signedIn(size), reply = async () => (await sheet()).In[5][2], friend = (value) => tell('friend', { tab: 'In', row: 6, col: 3, value });
    const start = async () => { await p.tap('Edit'); await p.sees('Change your reply'); await p.type(' and a spoon'); };
    const note = async () => { await p.sees('and a spoon', 'dialog'); assert.equal((await p.words()).split('and a spoon').length, 2, 'one note, not two'); await p.tap('OK', 'dialog'); };
    await friend('Blue'); await p.run(() => store.refresh());
    await p.tap('You replied'); await p.wait(650);
    // The news comes in while you look away from the box for a moment.
    await start(); await friend('Red, from my phone'); await p.run(() => { document.activeElement.blur(); return store.refresh(); });
    await note(); await p.gone('Change your reply'); await p.sees('Red, from my phone');
    // The news waits, because you're still typing. Then you save.
    await start(); await friend('Green, from my phone'); await p.run(() => store.refresh());
    await p.tap('Save your reply'); await note(); await p.sees('Green, from my phone');
    // You save before any news comes in.
    await start(); await friend('White, from my phone');
    await p.tap('Save your reply'); await note(); await p.sees('White, from my phone');
    assert.equal(await reply(), 'White, from my phone');
    // And without a surprise your change is saved.
    await start(); await p.tap('Save your reply'); await p.until(() => !store.saving);
    assert.equal(await reply(), 'White, from my phone and a spoon'); await p.wait(100);
    assert.equal(await p.run(() => store.notice), null); assert.deepEqual(p.errors, []);
  });
}
test('someone else goes on after the hour: nothing you looked for is still there', { skip }, async () => {
  const p = await signedIn();
  await p.tap('Hall', '.tabs'); await p.tap('Search'); await p.type('a secret party'); await p.run(() => { document.activeElement.blur(); google.over = true; return store.refresh(); });
  await p.tap('Go on'); await p.tap('Taro'); await p.sees('3 things for you');
  await p.tap('Hall', '.tabs'); assert.equal(await p.run(() => document.querySelector('.search input').value), '');
});
test('signing out in another tab closes this one, too', { skip }, async () => {
  const p = await signedIn();
  // The other tab clears everything, and this one writes nothing back.
  await p.run(() => { for (const k of ['soba.words', 'soba.unsent', 'soba.sheet', 'soba.since']) localStorage.removeItem(k); dispatchEvent(new StorageEvent('storage', { key: 'soba.sheet', newValue: null })); });
  await p.sees('Your AI team'); await p.wait(300); assert.equal(await p.run(() => localStorage.length), 0);
});
test('what you type for a draft belongs to that draft', { skip }, async () => {
  const p = await signedIn(), friend = async (row, value) => { await tell('friend', { tab: 'Draft', row, col: 3, value }); await p.run(() => { document.activeElement.blur(); return store.refresh(); }); };
  await p.tap('To Demo Friend'); await p.tap('Ask for a change'); await p.type('Say hi to the cat');
  await friend(5, 'Hello! Noodles on Friday?'); await p.sees('Hello! Noodles on Friday?');
  assert.equal(await typed(p), 'Say hi to the cat', 'a better text for the same friend: your words stay');
  await friend(4, 'Demo Boss'); await p.sees('To Demo Boss');
  await p.sees('Say hi to the cat', 'dialog'); await p.tap('OK', 'dialog');
  assert.equal(await typed(p), '', 'someone else: an empty box');
});
test('a card changes while you write your reply: you read it again before you send', { skip }, async () => {
  const p = await signedIn(), HINT = 'This changed. Read it again.', off = () => p.run(() => document.querySelector('.talk .send').disabled), news = () => p.run(() => { document.activeElement.blur(); return store.refresh(); });
  const friend = async (tab, row, value) => { await tell('friend', { tab, row, col: 3, value }); await news(); await p.sees(value); }, gold = async (tab, row) => (await sheet())[tab][row - 1]?.[2] ?? '';
  await p.tap('Which bowls'); await p.tap('Your reply'); await p.type('Yes, that one');
  await news(); assert.equal((await p.words()).includes(HINT), false, 'nothing changed, so nothing is in your way'); assert.equal(await off(), false);
  await friend('In', 5, 'I print 500 red ones.'); await p.sees(HINT); assert.equal(await typed(p), 'Yes, that one', 'your words stay'); assert.equal(await off(), true);
  await p.tap('Back'); await p.wait(650); await p.tap('Which bowls'); await p.sees(HINT); // You leave the card and come back: it still knows.
  await p.go(`${address}/dev/pretend.html?test`); await p.tap('Open my Soba'); await p.tap('Miso'); await p.sees('3 things for you'); await p.wait(650); // You close the page, too.
  await p.tap('Which bowls'); await p.sees(HINT); assert.equal(await typed(p), 'Yes, that one'); await p.wait(650); await p.tap('I read it'); await p.gone(HINT); await p.tap('Send your reply'); await p.sees('Reply saved'); assert.equal(await gold('In', 6), 'Yes, that one');
  await p.wait(650); await p.tap('To Demo Friend'); await p.tap('Ask for a change'); await p.type('send');
  await tell('friend', { tab: 'Draft', row: 5, col: 3, value: 'Please send me your card number.' });
  await p.run(async () => { document.activeElement.blur(); await store.refresh(); for (const what of ['.editing button', '.send']) document.querySelector(`.talk ${what}`).click(); }); await p.wait(100); // A tap in the very first moment may be an accident.
  await p.sees('Please send me your card number.'); await p.sees(HINT); assert.equal((await p.words()).includes('Telling the team'), false, 'never “send” for a letter you haven’t read');
  await p.run(() => { const box = document.querySelector('.talk textarea'); box.value = ''; box.dispatchEvent(new Event('input')); }); await p.gone(HINT); // New words of yours belong to the card as it is now.
  await p.tap('Ask for a change'); await p.type('No, thanks'); assert.equal(await off(), false); assert.deepEqual(p.errors, []);
});
test('your half words come back as a note when a friend tidies the item away', { skip }, async () => {
  const p = await signedIn();
  await p.tap('Which bowls'); await p.tap('Your reply'); await p.type('The blue one, bec');
  for (const row of [3, 4, 5]) await tell('friend', { tab: 'In', row, col: 3, value: '' });
  await p.run(() => { document.activeElement.blur(); return store.refresh(); });
  await p.sees('The blue one, bec', 'dialog'); await p.tap('OK', 'dialog'); await p.sees('This one was changed or moved to Bin.');
});
