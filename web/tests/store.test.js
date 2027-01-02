// Saving, Undo, lost connections and closing. The same checks as in the iPhone app, and more that try to break it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { DemoSheet } from '../js/demo.js';
import { fileLines } from '../js/filelist.js';
import { SobaError, stamp } from '../js/sheet.js';
import { Store } from '../js/store.js';
import { speak } from '../js/words.js';

// Node 24 has locks of its own, and here every pretend browser would share them. So they're off, until a test brings its own. The real ones, in Chrome, are in tabs.test.js.
Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });

const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const box = (start = {}) => { const m = new Map(Object.entries(start)); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const offline = () => { throw new SobaError('No connection right now. Please try again.'); };
const no = (words, marks) => () => { throw new SobaError(words, marks); };

/** A store on a pretend sheet, opened through a pretend sign-in. */
async function make({ sheet = new DemoSheet(), memory = box(), undo = 60000, who = ['miso'], pick = 'one' } = {}) {
  const google = { who: '', ready: true, signedOut: 0, async signIn() { const next = who.length > 1 ? who.shift() : who[0]; if (next instanceof Error) throw next; this.who = next; }, picks: pick, async pick() { if (this.picks instanceof Error) throw this.picks; await this.signIn(); return this.picks; }, sheet: () => sheet, async signOut() { this.signedOut += 1; this.who = ''; } };
  const store = new Store({ google, demo: () => new DemoSheet(), memory });
  store.undoTime = undo;
  await store.signIn();
  return { store, sheet, memory, google };
}
const draft = (s) => s.data.items.Draft[0];
/** All that a signed-out page may say. No words of yours and no names, because someone else may look at it by then. */
const STOPPED = 'You signed out, so your last tap stopped. Its card is back on Home next time.', UNSURE = 'You signed out before everything was saved. Next time, please look if it’s all there.';

test('new data waits while you type or talk', async () => {
  const { store, sheet } = await make();
  sheet.trouble = () => wait(60);
  const refresh = store.refresh();
  await wait(20);
  store.typing(true);
  const before = store.data;
  sheet.set('Out', 4, 4, 'Try Kissa Blue!');
  await refresh;
  assert.equal(store.data, before, 'nothing changes under your voice');
  await store.quietRefresh(); await store.cameBack();
  assert.equal(store.data, before);
  store.typing(false);
  assert.equal(store.data.items.Out[1].cells[1], 'Try Kissa Blue!');
});
test('two quick ones are both saved, in order', async () => {
  const { store, sheet } = await make();
  sheet.trouble = () => wait(5);
  const [question, , answer] = store.data.forYou, bin = sheet.tabs.Bin.length;
  store.quick(question, 'Ok');
  store.finish(answer); // no waiting in between
  assert.deepEqual(store.data.forYou.map((i) => i.tab), ['Draft']);
  assert.equal(await store.ask('Tea?'), true);
  assert.deepEqual([sheet.get('In', 6, 3), sheet.get('Out', 3, 3), sheet.tabs.Bin.length], ['Ok', 'Tea?', bin + 1], 'the free spot is used after the move to Bin');
  assert.equal(store.saving, false);
});
test('your files go first, all at the same time. One didn’t get there? Then your words wait, and the next try brings only what’s missing', async () => {
  const { store, sheet, memory } = await make(), went = []; let now = 0, most = 0;
  sheet.bringFile = async (f) => { f.mark = f.name; f.link = `https://example.com/${f.name}`; };
  sheet.saveFile = async (f) => { if (f.saved) return; now += 1; most = Math.max(most, now); await wait(5); now -= 1; if (f.bad) { f.bad = false; offline(); } f.saved = true; went.push(f.name); };
  const files = Array.from({ length: 5 }, (_, i) => ({ name: `${i}.jpg`, type: 'image/jpeg', data: new Blob([`photo ${i}`]), bad: i === 2 })), asks = () => sheet.tabs.Out[2].filter((x) => x.startsWith('Look')).length, words = () => ['Look', ...files.map(fileLines)].join('\n');
  for (const f of files) assert.equal(await store.bringFile(f), true);
  assert.equal(await store.ask(words(), { files }), false); assert.deepEqual([went.sort().join(' '), asks()], ['0.jpg 1.jpg 3.jpg 4.jpg', 0]);
  const sending = store.ask(words(), { files }); assert.equal(await store.photo('2.jpg'), files[2].data, 'you see your photo right away'); assert.equal(asks(), 0);
  const note = JSON.parse(memory.getItem('soba.unsent'))[0].note; assert.ok(note.includes('📎 0.jpg\nhttps://example.com/0.jpg\n') && note.includes('\n📎 2.jpg\n(It may be in “Soba files” in your Drive already.)\n📎 3.jpg\nhttps'), 'the page may close now, and nobody knows what gets there');
  assert.equal(await sending, true); assert.equal(memory.getItem('soba.unsent'), null); assert.deepEqual([went.sort().join(' '), asks(), most, store.saving], ['0.jpg 1.jpg 2.jpg 3.jpg 4.jpg', 1, 5, false]);
});
test('one that fails comes back with all its words', async () => {
  const { store, sheet, memory } = await make({ undo: 20 });
  sheet.trouble = offline;
  const answer = store.data.forYou[2];
  store.finish(answer);
  assert.ok(!store.data.forYou.some((i) => i.id === answer.id));
  await wait(60);
  assert.ok(store.data.forYou.some((i) => i.id === answer.id));
  assert.ok(store.toast); assert.equal(store.saving, false);
  assert.equal(memory.getItem('soba.unsent'), null);
});
test('a saved one stays, even if the next reading fails', async () => {
  const { store, sheet } = await make(), q = store.data.forYou[0];
  const ok = await store.save('Reply', { show: (s) => s.said(q, 'A') }, async (soba) => { await soba.reply(q, 'A'); sheet.trouble = offline; });
  assert.ok(ok);
  assert.equal(store.data.items.In[0].said, 'A');
});
test('saving works during a refresh, and an older reading never wins', async () => {
  const { store, sheet } = await make();
  sheet.trouble = () => wait(30);
  const refresh = store.refresh();
  await wait(10);
  assert.ok(await store.ask('Noodles?'));
  await refresh;
  assert.equal(store.data.items.Out.at(-1).cells[0], 'Noodles?');
});
test('a slow reading doesn’t block the next page', async () => {
  const { store, sheet } = await make();
  sheet.trouble = () => wait(100);
  const old = store.refresh();
  await store.leave();
  await store.openDemo();
  assert.ok(store.data && store.isDemo);
  await old;
  assert.ok(store.data && store.isDemo, 'the late answer changes nothing');
});
test('Undo writes nothing, waiting it out saves', async () => {
  const { store, sheet } = await make({ undo: 40 }), done = store.data.items.Task[1];
  store.finish(done);
  assert.equal(store.data.items.Task.length, 1, 'it goes away at once');
  store.undo();
  assert.equal(store.data.items.Task.length, 2, 'and comes back');
  await wait(90);
  assert.deepEqual([sheet.writes, store.saving, store.undone], [0, false, 1]);
  store.finish(done);
  assert.equal(store.toast.undo, true);
  await wait(90);
  assert.deepEqual([sheet.writes, store.data.items.Task.length], [1, 1]);
  store.undo(); // too late: nothing happens
  await wait(10);
  assert.equal(store.data.items.Task.length, 1);
});
test('a delete that didn’t work hides nothing: are your words really gone? Then you still hear about it', async () => {
  for (const drops of [false, true]) {
    const { store, sheet } = await make(); await store.ask('Tea?'); const { col } = store.data.items.Out.find((i) => i.cells[0] === 'Tea?');
    sheet.tabs.Bin.push([stamp(new Date()), 'Out | Your request: Tea? | Agent’s answer: (blank) | Your reply: (blank)']); [3, 4, 5].forEach((row) => sheet.set('Out', row, col, '')); await store.refresh(); assert.equal(store.notice, null);
    const old = store.data.bin.find((b) => b.item?.cells[0] === 'Tea?'), over = () => sheet.set('Bin', old.row, 2, 'Someone else’s words'); // Written over, so your words are nowhere now.
    if (drops) sheet.trouble = (what) => { if (what === 'takeOut') { over(); no('No connection right now. Please try again.', { maybeSaved: true })(); } }; else over(); // Or just when the net drops, before anything can be gone.
    assert.equal(await store.wipe(old), false); sheet.trouble = null; await store.refresh(); assert.match(store.notice ?? 'nothing', /Your request: Tea\?/);
  }
});
test('you see two that are just the same, and a helper takes one away while you tap: the other one stays', async () => {
  const { store, sheet } = await make(), line = ['2026-12-26 10:00 JST', 'Hi there']; sheet.tabs.Bin = [['When', 'What'], [...line], [...line]]; await store.refresh();
  sheet.tabs.Bin = [['When', 'What'], ['2026-12-26 09:00 JST', 'A'], [...line]]; assert.equal(await store.wipe(store.data.bin[1]), false); assert.match(store.toast.text, /tell them apart/); assert.equal(sheet.get('Bin', 3, 2), 'Hi there');
  await store.refresh(); assert.equal(await store.wipe(store.data.bin[1]), true); assert.equal(sheet.get('Bin', 3, 2), '');
});
test('a wiped one leaves Bin at once, comes back when it didn’t work, and its words are in no note', async () => {
  const { store, sheet } = await make(), old = store.data.bin[0], has = () => store.data.bin.some((b) => b.text === old.text), { trouble } = sheet;
  sheet.trouble = offline; const no = store.wipe(old); assert.equal(has(), false); assert.ok(!JSON.stringify(store.unsentWords).includes(old.title));
  assert.equal(await no, false); sheet.trouble = trouble; await store.refresh(); assert.equal(has(), true); assert.ok(!JSON.stringify([store.toast, store.notice]).includes(old.title));
  assert.equal(await store.wipe(old), true); assert.deepEqual([has(), store.toast.text, store.toast.undo], [false, 'Deleted from Bin', undefined]);
  await store.refresh(); assert.equal(has(), false); assert.equal(sheet.get('Bin', old.row, 2), '');
});
test('words you sent a moment ago and then deleted from Bin don’t come back in a note. Another one that gets lost still does', async () => {
  const LONG = 'Tea? With milk, please', find = (store, words) => store.data.items.Out.find((i) => i.cells[0] === words), old = (store, words) => store.data.bin.find((b) => b.item?.cells[0] === words);
  const helper = (sheet, store, words, said = '') => { const { col, cells } = find(store, words); sheet.tabs.Bin.push([stamp(new Date()), `Out | Your request: ${words} | Agent’s answer: ${cells[1] || '(blank)'} | Your reply: ${said || '(blank)'}`]); [3, 4, 5].forEach((row) => sheet.set('Out', row, col, '')); };
  const quiet = ({ store, memory }, why) => assert.deepEqual([store.notice, store.unsaved, memory.getItem('soba.unsent')], [null, false, null], why);
  // You move it to Bin yourself, or a helper does.
  for (const way of ['you', 'a helper']) {
    const all = await make({ undo: 5 }), { store, sheet } = all; await store.ask('Tea?');
    if (way === 'you') { store.finish(find(store, 'Tea?')); await wait(40); } else helper(sheet, store, 'Tea?');
    await store.refresh(); assert.equal(await store.wipe(old(store, 'Tea?')), true); await store.refresh(); await store.refresh(); quiet(all, way); assert.equal(old(store, 'Tea?'), undefined);
  }
  // A reply that a helper tidied away with its card.
  const all = await make(), { store, sheet } = all, card = store.data.items.Out.find((i) => i.cells[1]), [question] = card.cells;
  await store.answer(card, 'Thank you, lovely!'); helper(sheet, store, question, 'Thank you, lovely!'); await store.refresh(); assert.equal(await store.wipe(old(store, question)), true); await store.refresh(); quiet(all, 'a reply');
  // Two that look alike. One is deleted, and someone writes over the other one: only that one gets its note, whichever it is.
  for (const [gone, lost] of [['Tea?', LONG], [LONG, 'Tea?']]) {
    const { store, sheet } = await make(); await store.ask('Tea?'); await store.ask(LONG); helper(sheet, store, gone); await store.refresh();
    await store.wipe(old(store, gone)); sheet.set('Out', 3, find(store, lost).col, 'Someone else’s words'); await store.refresh();
    assert.ok(store.notice.includes(`Your request: ${lost}”`), store.notice); await store.seen(); assert.equal(store.notice, null, 'and only that one');
  }
});
test('you delete a copy from Bin, ask for the same thing again, and that one gets lost: you still hear about it', async () => {
  const { store, sheet } = await make(), find = (words) => store.data.items.Out.find((i) => i.cells[0] === words), tidy = (words) => { const { col } = find(words); sheet.tabs.Bin.push([stamp(new Date()), `Out | Your request: ${words} | Agent’s answer: (blank) | Your reply: (blank)`]); [3, 4, 5].forEach((row) => sheet.set('Out', row, col, '')); };
  await store.ask('Tea?'); tidy('Tea?'); await store.refresh(); assert.equal(await store.wipe(store.data.bin.find((b) => b.item?.cells[0] === 'Tea?')), true); await store.refresh(); assert.equal(store.notice, null);
  await store.ask('Tea?'); sheet.set('Out', 3, find('Tea?').col, 'Someone else’s words'); await store.refresh();
  assert.match(store.notice ?? 'nothing', /Your request: Tea\?/);
});
test('the dots of a note stand at its end, in every language, and never twice', async () => {
  for (const code of ['en', 'ja', 'ko']) for (const [who, dots] of [['Emma', 1], ['Our friends from the very friendly little…', code === 'en' ? 1 : 2]]) { // A long name brings its own dots.
    await speak([code], ['ja', 'ko'], async () => JSON.parse(readFileSync(new URL(`../lang/${code}.json`, import.meta.url), 'utf8')));
    const { store } = await make(); store.sendDraft(draft(store), who);
    assert.match(store.toast.text, /[^…]…$/); assert.equal(store.toast.text.split('…').length - 1, dots, store.toast.text); await store.wentAway();
  }
  await speak([], []);
});
test('leaving the page saves right away', async () => {
  const { store, sheet, memory } = await make();
  store.sendDraft(draft(store), 'Demo Friend');
  await store.wentAway();
  assert.deepEqual([sheet.get('Draft', 7, 3), store.saving, store.notice, store.unsaved, memory.getItem('soba.unsent')], ['send', false, null, false, null]);
});
test('a closed page tells you next time, and only until you’ve seen it', async () => {
  const { store, sheet, memory } = await make();
  store.sendDraft(draft(store), 'Demo Friend');
  assert.equal(store.unsaved, true);
  const next = (await make({ sheet, memory })).store;
  assert.match(next.notice, /Telling the team to send a draft/);
  assert.ok(!next.notice.includes('Demo Friend'), 'no words from the sheet are kept in the browser');
  next.seen();
  assert.equal((await make({ sheet, memory })).store.notice, null);
  store.undo();
});
test('a save that fails while you’re away isn’t forgotten', async () => {
  const { store, sheet, memory } = await make();
  sheet.trouble = offline;
  store.sendDraft(draft(store), 'Demo Friend');
  await store.wentAway();
  assert.match(store.notice, /send a draft/);
  assert.match((await make({ memory })).store.notice, /send a draft/);
});
test('your typed words stay with their own sheet, and never show in another one', async () => {
  const { store, memory } = await make();
  store.setWord('ask', 'Noodles?');
  await store.openDemo();
  assert.equal(store.word('ask'), undefined);
  store.setWord('ask', 'only for the demo');
  assert.ok(!memory.getItem('soba.words').includes('demo'));
  await store.leave();
  await store.signIn();
  assert.equal(store.word('ask'), 'Noodles?');
  assert.deepEqual(store.unsentWords, ['Noodles?']);
  store.google.picks = 'two';
  await store.signIn({ another: true });
  assert.equal(store.word('ask'), undefined);
  assert.deepEqual(store.unsentWords, ['Noodles?'], 'signing out still warns you about them');
});
test('looking at the made-up data never eats a note that still waits for you', async () => {
  const { sheet, memory, store } = await make();
  sheet.trouble = offline;
  store.quick(store.data.forYou[0], 'Blue bowl');
  await store.wentAway();
  const next = new Store({ google: { who: '', signOut() {}, ready: true, async signIn() { this.who = 'miso'; }, async pick() { await this.signIn(); return 'one'; }, sheet: () => new DemoSheet() }, demo: () => new DemoSheet(), memory });
  await next.openDemo(); next.undoTime = 5;
  assert.equal(next.notice, null);
  await next.ask('Only a try'); next.finish(next.data.forYou[0]); await wait(20); next.seen();
  await next.leave();
  await next.signIn();
  assert.match(next.notice, /You said “Blue bowl”/);
});
test('a helper was faster than you: your reply comes back as a note, not in a box that may be gone', async () => {
  for (const change of [(s) => s.set('In', 3, 3, 'Which bowl?'), (s) => { for (const row of [3, 4, 5]) s.set('In', row, 3, ''); }]) {
    const { store, sheet, memory } = await make();
    change(sheet);
    assert.equal(await store.answer(store.data.items.In[0], 'The blue one'), null);
    assert.match(store.notice, /Reply: The blue one/);
    assert.ok(memory.getItem('soba.unsent').includes('The blue one'), 'also when you close the page now');
    assert.equal(sheet.get('In', 6, 3), '');
  }
});
test('half a reply comes back as a note when its question is gone, also with no page open', async () => {
  const { store, sheet } = await make(), item = store.data.items.In[0];
  store.setWord(item.box(), 'The blue');
  sheet.set('In', 4, 3, 'The upload needs a picture soon.');
  await store.refresh();
  assert.deepEqual([store.notice, store.word(item.box())], [null, 'The blue'], 'still the same question, so it waits in its box');
  sheet.set('In', 3, 3, 'Which bowl?');
  await store.refresh();
  assert.match(store.notice, /“The blue”/);
  assert.deepEqual([store.word(item.box()), store.unsentWords], [undefined, []]);
});
test('after a failed save your words are back at once, also when the next reading takes long', async () => {
  const { store, sheet } = await make();
  let reads = 0, go;
  const long = new Promise((ok) => { go = ok; });
  sheet.trouble = (what) => { if (what === 'write') offline(); reads += 1; return reads > 1 ? long : null; };
  assert.equal(await Promise.race([store.ask('Tea?'), wait(1000).then(() => 'too late')]), false);
  assert.match(store.toast.text, /No connection/);
  go(); await wait(5);
  assert.ok(store.data);
});
test('two tabs of one person never eat each other’s words, notes or sheet', async () => {
  const memory = box(), a = (await make({ memory })).store, b = (await make({ memory })).store, inside = (key) => memory.getItem(key) ?? '';
  a.setWord('ask', 'half a thought'); a.keep('a note from the first tab');
  b.setWord('In-3-x', 'something else'); b.setWord('In-3-x', ''); b.setWord('ask', '');
  await b.ask('Tea?'); b.keep('one from the second'); b.seen();
  assert.ok(inside('soba.words').includes('half a thought') && inside('soba.unsent').includes('a note from the first tab'));
  assert.ok(!inside('soba.unsent').includes('one from the second'));
  b.google.picks = 'two'; await b.signIn({ another: true });
  assert.deepEqual([a.sheetID, b.sheetID], ['one', 'two'], 'each tab stays with its own sheet');
  a.setWord('ask', 'a longer thought');
  assert.equal(Object.keys(JSON.parse(inside('soba.words'))).find((k) => k.endsWith(' two')), undefined);
  await b.leave(); await a.elsewhere(true);
  assert.deepEqual([memory.m.size, a.phase, a.google.signedOut], [0, 'welcome', 1], 'signing out counts for both');
});
for (const where of ['the welcome page', 'the made-up data', 'your sheet']) {
  test(`an old tab on ${where} never brings back a closed note or words from before you signed out`, async () => {
    for (const hears of [true, false]) { // A sleeping tab may never hear what the other one did.
      const memory = box(), google = (pick = 'one') => ({ who: '', ready: true, async signIn() { this.who = 'miso'; }, async pick() { await this.signIn(); return pick; }, sheet: () => new DemoSheet(), signOut() { this.who = ''; } });
      const a = (await make({ memory })).store;
      a.setWord('ask', 'half a thought'); a.keep('a lost note');
      const old = new Store({ google: google(), demo: () => new DemoSheet(), memory });
      if (where === 'the made-up data') await old.openDemo();
      if (where === 'your sheet') { await old.signIn(); assert.match(old.notice, /a lost note/); }
      a.seen(); if (hears) old.sync();
      if (hears) assert.equal(old.notice, null, 'closed there, closed here');
      await a.leave(); if (hears) await old.elsewhere(true);
      if (where === 'the made-up data') { old.soon('Moving to Bin…', {}, () => {}); await old.leave(); }
      await old.cameBack(); await old.wentAway();
      assert.equal(memory.m.size, 0, `nothing is written again: ${[...memory.m]}`);
      await old.signIn();
      assert.deepEqual([old.word('ask'), old.notice, old.unsentWords], [undefined, null, []]);
      assert.ok(![...memory.m.values()].join().match(/half a thought|a lost note/));
    }
  });
}
test('a sleeping tab closes, also when someone else signed in since, and leaves their things alone', async () => {
  for (const wakes of ['a late message', 'coming back', 'its next look']) {
    const memory = box(), old = (await make({ memory })).store, next = (await make({ memory, who: ['yuzu'] })).store;
    old.setWord('ask', 'half a thought'); old.keep('a lost note');
    await next.leave(); // Taro signs out in the second tab, and Yuzu signs in there. The first tab sleeps and hears nothing.
    next.google.signIn = async () => { next.google.who = 'yuzu'; }; await next.signIn();
    next.setWord('ask', 'Yuzu’s own words'); next.keep('Yuzu’s own note');
    const before = JSON.stringify([...memory.m]);
    old.setWord('ask', 'late words'); old.keep('a late note');
    assert.equal(JSON.stringify([...memory.m]), before, 'an old tab writes nothing any more');
    if (wakes === 'a late message') await old.elsewhere(true);
    if (wakes === 'coming back') await old.cameBack();
    if (wakes === 'its next look') await old.quietRefresh();
    assert.deepEqual([old.phase, old.data, old.word('ask'), old.google.signedOut], ['welcome', null, undefined, 1], wakes);
    old.setWord('ask', 'later words'); old.seen(); await old.wentAway();
    assert.equal(JSON.stringify([...memory.m]), before, 'Yuzu’s things stay as they are');
    assert.deepEqual([next.phase, next.word('ask')], ['open', 'Yuzu’s own words']);
    await next.elsewhere(true); assert.equal(next.phase, 'open', 'news from before Yuzu’s sign-in doesn’t close anything');
  }
});
test('two tabs, other words in the same box: sending the ones never loses the others', async () => {
  const memory = box(), a = (await make({ memory })).store, b = (await make({ memory })).store, inside = () => memory.getItem('soba.words') ?? '';
  a.setWord('ask', 'Plan my Sunday'); await b.elsewhere();
  b.setWord('ask', 'Buy eggs'); await a.elsewhere(); assert.equal(a.word('ask'), 'Plan my Sunday');
  b.setWord('ask', ''); await a.elsewhere();
  assert.equal(a.word('ask'), 'Plan my Sunday', 'the second tab sent only its own words');
  assert.ok(inside().includes('Plan my Sunday'), 'and a closed page doesn’t lose them either');
  // The same words, or the first half of them? Then they are sent, in both tabs.
  const c = (await make({ memory })).store; c.setWord('ask', 'Plan my Sunday, with cake'); await a.elsewhere();
  c.setWord('ask', ''); await a.elsewhere();
  assert.deepEqual([a.word('ask'), inside()], [undefined, '']);
});
test('what a card said when you began to type stays with your words, also in a closed page, and goes with them', async () => {
  const memory = box(), a = (await make({ memory })).store, b = (await make({ memory })).store, item = a.data.items.In[0], key = item.box();
  const all = () => [a.word(key), a.saw(key), b.word(key), b.saw(key), memory.getItem('soba.words')], none = [undefined, undefined, undefined, undefined, null];
  a.setWord(key, 'Yes, that one'); a.setSaw(key, item.look); await b.elsewhere(); assert.equal(b.saw(key), item.look);
  const later = (await make({ memory })).store; assert.deepEqual([later.word(key), later.saw(key), later.unsentWords], ['Yes, that one', item.look, ['Yes, that one']], 'the code is never shown as your words');
  assert.ok(b.takeWord(key, 'Yes, that one')); await a.elsewhere(); assert.deepEqual(all(), none, 'sent in one tab: gone in both');
  a.setWord(key, 'Yes'); a.setSaw(key, 'before'); await b.elsewhere(); b.setWord(key, 'Yes, that one'); b.setSaw(key, 'after'); await a.elsewhere();
  b.setWord(key, ''); await a.elsewhere(); assert.deepEqual(all(), none, 'nothing stays behind, so new words never get an old code');
  a.setWord(key, 'No'); a.setSaw(key, item.look); await a.leave(); assert.equal(memory.m.size, 0);
});
test('signing out tells you about notes from your other tab, too, without the words, and then they’re gone in both', async () => {
  const memory = box(), a = (await make({ memory })).store, b = (await make({ memory })).store;
  b.keep('only the other tab knew'); assert.match(b.notice, /only the other tab knew/); assert.equal(a.notice, null);
  await a.leave(); await b.elsewhere(true); b.sync();
  assert.deepEqual([a.notice, b.notice, memory.m.size], [UNSURE, null, 0]);
  a.seen(); assert.deepEqual([a.notice, memory.m.size], [null, 0]);
});
test('a full memory never makes a note go away', async () => {
  const memory = { ...box(), setItem() { throw new Error('full'); } }, { store } = await make({ memory });
  store.keep('only in this tab'); store.sync(); await store.refresh(); store.keep('and one more'); await store.cameBack();
  assert.match(store.notice, /only in this tab\nand one more/);
  store.setWord('ask', 'half a thought'); store.sync(); assert.equal(store.word('ask'), 'half a thought');
});
test('two people in one browser never see each other’s words, also in the same sheet', async () => {
  const { store, sheet, memory, google } = await make({ who: ['miso', 'yuzu', 'miso'] });
  store.setWord('ask', 'A secret party');
  sheet.trouble = offline;
  store.quick(store.data.forYou[0], 'Blue bowl');
  await store.wentAway(); sheet.trouble = null; await store.cameBack();
  assert.match(store.notice, /Blue bowl/);
  await store.goOn();
  assert.deepEqual([google.who, store.notice, store.word('ask'), store.unsentWords], ['yuzu', null, undefined, []]);
  store.seen();
  assert.ok(!memory.getItem('soba.words').includes('miso'), 'only a number, never who it is');
  await store.goOn();
  assert.deepEqual([google.who, store.word('ask')], ['miso', 'A secret party']);
  assert.match(store.notice, /Blue bowl/);
});
test('you tapped Send, and your photo still goes up: a note has its name until then, also when someone else signs in meanwhile', async () => {
  const { store, memory, google } = await make({ who: ['miso', 'yuzu', 'miso'] }), inside = () => memory.getItem('soba.unsent') ?? '';
  const over = store.hold('📎 park.jpg'); assert.ok(store.unsaved && inside().includes('park.jpg')); over(); over(); assert.deepEqual([store.unsaved, inside(), store.notice], [false, '', null]);
  const here = store.hold('📎 bowl.jpg'); here(true); assert.deepEqual([store.notice, inside()], [null, ''], 'you’re here, so you see it yourself');
  const gone = store.hold('📎 bowl.jpg'); await store.wentAway(); gone(true); assert.match(store.notice, /📎 bowl\.jpg/); await store.cameBack(); store.seen(); assert.equal(inside(), '');
  const late = store.hold('📎 lake.jpg'); await store.goOn(); late(); assert.deepEqual([google.who, store.notice, store.unsaved], ['yuzu', null, false], 'yuzu sees nothing of it'); assert.ok(inside().includes('lake.jpg'));
  await store.goOn(); assert.match(store.notice, /📎 lake\.jpg/); store.seen(); assert.equal(inside(), ''); // Miso is back, and so is the note.
  store.hold('📎 cup.jpg'); await store.leave(); assert.deepEqual([store.notice, inside()], [UNSURE, '']);
});
test('an old reply you only opened isn’t “unsent”', async () => {
  const { store } = await make();
  store.setWord('edit', ' Water the plants ');
  assert.deepEqual(store.unsentWords, []);
});
test('signing out leaves nothing behind', async () => {
  const { store, memory, google, sheet } = await make();
  store.setWord('ask', 'half a thought');
  sheet.trouble = offline;
  store.sendDraft(draft(store), 'Demo Friend');
  await store.leave();
  assert.equal(store.notice, STOPPED, 'you hear about it now');
  assert.deepEqual([[...memory.m.keys()], store.phase, store.data, google.signedOut, store.sheetID, store.unsentWords], [[], 'welcome', null, 1, '', []], 'but the next person never does');
});
test('signed out means gone, also when the last save goes wrong or something comes back late', async () => {
  const { store, sheet, memory, google } = await make();
  store.setWord('ask', 'half a thought');
  sheet.trouble = no('Not shared', { wrongSheet: true, notShared: true });
  store.ask('Blue bowl');
  await Promise.all([store.leave(), store.leave()]);
  assert.equal(store.notice, UNSURE, 'you hear about it now');
  store.setWord('ask', 'late words');
  assert.deepEqual([[...memory.m.keys()], store.phase, store.problem, google.signedOut, store.word('ask')], [[], 'welcome', '', 1, undefined]);
});
test('signing out empties the screen at once, and what you sent still gets there', async () => {
  const { store, sheet, google, memory } = await make();
  sheet.trouble = () => wait(10);
  store.ask('Blue bowl');
  const leaving = store.leave();
  assert.deepEqual([store.phase, store.data, store.leaving, store.unsaved, memory.m.size], ['welcome', null, true, true, 0]);
  await store.signIn(); await store.openDemo(); assert.equal(store.phase, 'welcome', 'the next one waits for a moment');
  await leaving;
  assert.deepEqual([sheet.get('Out', 3, 5), store.notice, store.toast, store.phase, store.leaving, google.signedOut], ['Blue bowl', null, null, 'welcome', false, 1]);
  await store.signIn(); assert.equal(store.phase, 'open');
});
test('signing out doesn’t wait for a slow reading, and the other tabs stop before it', async () => {
  const sheet = new DemoSheet(), { store: a, memory } = await make({ sheet, undo: 30 }), slow = Promise.withResolvers(), reads = Promise.withResolvers();
  let late = false; // Only this tab's reading after its save is slow.
  const behind = { ...Object.fromEntries(['write', 'append', 'clear', 'about', 'change'].map((k) => [k, (...x) => sheet[k](...x)])), read: async (x) => { if (late && x.length > 5) { reads.resolve(); await slow.promise; } return sheet.read(x); } };
  const { store: b } = await make({ sheet: behind, memory });
  late = true; b.ask('Tea?'); await reads.promise;
  assert.equal(sheet.get('Out', 3, 5), 'Tea?', 'saved, and now it reads the sheet again');
  a.sendDraft(draft(a), 'Demo Friend');
  const leaving = b.leave(); assert.equal(memory.m.size, 0, 'the others know it right away');
  await leaving; assert.deepEqual([b.phase, b.leaving], ['welcome', false]);
  await wait(60); await a.elsewhere(true);
  assert.deepEqual([sheet.get('Draft', 7, 3), a.phase, a.data], ['', 'welcome', null], 'the Undo time is over, and nothing went out');
  slow.resolve(); await wait(5); assert.deepEqual([b.phase, b.data], ['welcome', null]);
  assert.equal(b.notice, UNSURE);
});
test('a late answer brings nothing back after a sign-out, also when someone else is in already', async () => {
  const sheet = new DemoSheet(), { store: a, memory } = await make({ sheet }), { store: b } = await make({ memory, who: ['miso', 'taro'] });
  const left = Promise.withResolvers(), answer = Promise.withResolvers(), seen = [];
  sheet.trouble = (what) => { if (what === 'write') { left.resolve(); return answer.promise; } };
  a.ask('Miso’s own request'); await left.promise;
  assert.ok(JSON.stringify(a.data.items.Out).includes('Miso’s own request'));
  await b.leave(); await b.signIn(); assert.equal(b.who, 'taro');
  a.changed = () => seen.push([a.phase, a.data, a.notice, a.toast, a.saving]);
  const closing = a.elsewhere(true);
  assert.deepEqual(seen.at(-1), ['welcome', null, null, null, false], 'drawn empty before anything slow');
  answer.resolve(); await closing; await wait(5);
  assert.ok(seen.every(([phase, data, notice]) => phase === 'welcome' && data === null && notice === null));
  assert.deepEqual([sheet.get('Out', 3, 5), a.leaving, b.phase, b.notice], ['Miso’s own request', false, 'open', null]);
});
test('a note belongs to its own sheet', async () => {
  const { store, memory } = await make(), open = async (id) => { store.google.picks = id; await store.signIn({ another: true }); };
  store.keep('For the first sheet');
  await open('two'); assert.equal(store.notice, null, 'never in another one, or you may send it again there');
  store.keep('For the second one'); assert.doesNotMatch(store.notice, /first/);
  store.seen(); await open('one'); assert.match(store.notice, /For the first sheet/);
  const old = JSON.parse(memory.m.get('soba.unsent')); assert.deepEqual(old.map((x) => x.sheet), ['one']);
  // Our very first tests didn't write the sheet down. Such a note never shows its words, because it could be the wrong sheet. Signing out says so, without them.
  delete old[0].sheet; memory.m.set('soba.unsent', JSON.stringify(old));
  const { store: next } = await make({ memory, pick: 'two' }); assert.equal(next.notice, null);
  next.keep('For the second one'); assert.doesNotMatch(next.notice, /first/); next.seen();
  assert.deepEqual(JSON.parse(memory.m.get('soba.unsent')).map((x) => x.note), ['For the first sheet'], 'it stays until you sign out');
  await next.leave(); assert.deepEqual([next.notice, memory.m.size], [UNSURE, 0]);
});
test('signing out tells you about notes from all your sheets, because then they’re gone', async () => {
  const { store, memory } = await make();
  store.keep('For the first sheet'); store.google.picks = 'two'; await store.signIn({ another: true });
  store.keep('For the second one'); await store.leave();
  assert.deepEqual([store.notice, memory.m.size], [UNSURE, 0]);
});
test('signing out stops a tap you could still undo, tells you, and its card is still there next time', async () => {
  for (const tap of [(s) => s.quick(s.data.forYou[0], 'Blue bowl'), (s) => s.sendDraft(draft(s), 'Demo Friend'), (s) => s.finish(s.data.forYou[0])]) {
    const { store, sheet, memory } = await make({ undo: 20 }), before = store.data.forYou.map((i) => i.id);
    tap(store); assert.equal(store.toast.undo, true);
    await store.leave(); await wait(store.undoTime + 5);
    assert.deepEqual([sheet.writes, store.phase, store.toast, store.unsaved, memory.m.size], [0, 'welcome', null, false, 0]);
    assert.equal(store.notice, STOPPED);
    store.seen(); await store.signIn();
    assert.deepEqual([store.data.forYou.map((i) => i.id), store.notice], [before, null]);
  }
});
test('when sharing stops, the sheet goes away and your own words stay', async () => {
  const { store, sheet, memory } = await make();
  store.setWord('new', 'half a thought');
  sheet.trouble = no('Not shared', { wrongSheet: true, notShared: true });
  assert.equal(await store.ask('Tea?'), null, 'a note has them');
  assert.deepEqual([store.phase, store.data, store.problem], ['welcome', null, 'Not shared\n\nThe words you typed are still here.']);
  assert.match(store.notice, /Your request: Tea\?/, 'what you sent never gets lost silently');
  assert.ok(memory.getItem('soba.words').includes('half a thought'));
});
test('an unclear no only hides the sheet, and nothing is sent later', async () => {
  const { store, sheet } = await make({ undo: 40 });
  store.quick(store.data.forYou[0], 'Blue bowl');
  sheet.trouble = no('Not sure', { unclear: true });
  await store.refresh();
  assert.deepEqual([store.phase, store.data, store.toast, store.problem], ['open', null, null, 'Not sure']);
  assert.match(store.notice, /Blue bowl/, 'what waited gets a note');
  sheet.trouble = null;
  await wait(90);
  await store.refresh();
  assert.ok(store.data, 'it comes back when Google says yes');
  assert.equal(sheet.get('In', 6, 3), '', 'and nothing was sent');
  assert.equal(await store.ask('A new request'), true, 'the next visit can still save');
});
test('a wrong sheet brings you back, a bad net doesn’t', async () => {
  const sheet = new DemoSheet(), broken = no('Not found', { wrongSheet: true, unclear: true });
  sheet.trouble = broken;
  const { store } = await make({ sheet });
  assert.deepEqual([store.phase, store.problem], ['welcome', 'Not found']);
  sheet.trouble = offline;
  await store.signIn();
  assert.deepEqual([store.phase, store.data], ['open', null]);
  sheet.trouble = null;
  await store.refresh();
  assert.ok(store.data);
  sheet.trouble = no('A tab is missing', { wrongSheet: true });
  await store.refresh();
  assert.ok(store.data, 'you keep reading what you have');
});
test('“slow down” and a bad net keep everything open', async () => {
  const { store, sheet } = await make();
  for (const trouble of [offline, no('Google needs a short break. Try again in a minute.')]) {
    sheet.trouble = trouble;
    await store.refresh();
    assert.ok(store.data && store.problem && store.phase === 'open');
    sheet.trouble = null;
    await store.refresh();
    assert.equal(store.problem, '');
  }
});
test('each “slow down” makes the page wait longer, and one good reading ends that', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const { store, sheet } = await make();
  let looks = 0;
  /** Looks every 30 seconds for `minutes`, the way the page does, and counts what really goes to Google. */
  const watch = async (minutes) => { looks = 0; for (let s = 0; s < minutes * 60; s += 30) { t.mock.timers.tick(30_000); await store.quietRefresh(); } return looks; };
  const calm = () => { looks += 1; };
  sheet.trouble = calm;
  assert.equal(await watch(10), 20, 'every 30 seconds');
  sheet.trouble = () => { calm(); no('Google needs a short break. Try again in a minute.', { slowDown: true })(); };
  const first = await watch(10), later = await watch(60);
  assert.ok(first <= 5, `${first} times in the first 10 minutes`);
  assert.ok(later >= 5 && later <= 8, `${later} times in the next hour`);
  assert.ok(store.data && store.problem, 'everything stays open');
  sheet.trouble = calm;
  looks = 0; await store.refresh();
  assert.equal(looks, 1, '“Try again” always looks right away');
  assert.equal(await watch(10), 20, 'and then all is normal again');
});
test('when Google’s hour is over, one tap goes on. Nothing is sent by itself', async () => {
  const { store, sheet } = await make({ undo: 10 });
  sheet.trouble = no('Google wants to know it’s you.', { keyEnded: true });
  assert.equal(await store.ask('Tea?'), false, 'the words go back to their box');
  assert.deepEqual([store.paused, store.phase, !!store.data, store.saving, store.notice], [true, 'open', true, false, null]);
  const reads = sheet.writes;
  sheet.trouble = null;
  await store.refresh();
  assert.equal(store.paused, true, 'it waits for your tap');
  await store.goOn();
  assert.deepEqual([store.paused, store.problem, sheet.writes], [false, '', reads]);
  assert.ok(!store.data.items.Out.some((i) => i.cells[0] === 'Tea?'), 'you send it again yourself');
});
test('if someone else signs in after the hour, nothing of the first person is shown or sent', async () => {
  const { store, sheet } = await make({ who: ['miso', 'taro'] });
  store.quick(store.data.forYou[0], 'Blue bowl');
  sheet.trouble = no('over', { keyEnded: true });
  await store.refresh();
  assert.equal(store.paused, true);
  sheet.trouble = null;
  await store.goOn();
  assert.equal(store.google.who, 'taro');
  assert.deepEqual([sheet.get('In', 6, 3), store.notice], ['', null], 'the note waits for the first person');
});
test('closing Google’s window changes nothing', async () => {
  const stop = Object.assign(new SobaError('You closed Google’s window.'), { cancelled: true });
  const { store } = await make({ who: [stop] });
  assert.deepEqual([store.phase, store.problem, store.signingIn, store.sheetID], ['welcome', '', false, '']);
  const { store: next } = await make({ pick: stop }); // Closed at the list of sheets.
  assert.deepEqual([next.phase, next.sheetID, next.signingIn], ['welcome', '', false]);
});
test('words that failed while you type the next ones get a note', async () => {
  const { store } = await make();
  store.keep('Noodles?');
  assert.match(store.notice, /Noodles\?/);
  store.seen();
  assert.equal(store.notice, null);
});
test('Undo of the second one doesn’t touch the first', async () => {
  const { store, sheet } = await make();
  sheet.trouble = () => wait(10);
  const [q, d] = store.data.forYou;
  store.quick(q, 'Blue bowl');
  store.sendDraft(d, 'Demo Friend');
  store.undo();
  await wait(120);
  for (let i = 0; i < 100 && store.saving; i++) await wait(20); // A busy computer needs longer.
  assert.deepEqual([sheet.get('In', 6, 3), sheet.get('Draft', 7, 3), store.saving], ['Blue bowl', '', false]);
});
test('a full memory or a broken one never stops you', async () => {
  const memory = box({ 'soba.words': '{broken', 'soba.sheet': 'one' });
  const { store } = await make({ memory });
  assert.ok(store.data);
  memory.setItem = () => { throw new Error('QuotaExceededError'); };
  store.setWord('ask', 'Tea?');
  assert.equal(store.word('ask'), 'Tea?');
  assert.equal(await store.ask('Tea?'), true);
});

// MARK: two pages at once

/** Browsers have this built in: what asks for the same name waits in line. */
function locks() { let line = Promise.resolve(); return { request: (_, work) => (line = line.then(work, work)) }; }
/** Two stores on one sheet, with an answer that takes a moment. Two devices don't know what the other one is doing. */
async function two(devices) {
  const sheet = new DemoSheet(), { store: a } = await make({ sheet }), { store: b } = await make({ sheet });
  sheet.trouble = () => wait(Math.random() * 8);
  Object.defineProperty(navigator, 'locks', { value: devices === 1 ? locks() : undefined, configurable: true });
  return { sheet, a, b };
}
const column = (sheet, tab, row) => (sheet.tabs[tab][row - 1] ?? []).slice(2).filter(Boolean);
for (const devices of [1, 2]) {
  const where = devices === 1 ? 'one browser' : 'two devices', words = ['Tea?', 'Cake?'];
  test(`two pages ask in the same second (${where})`, async () => {
    let clashes = 0;
    for (let i = 0; i < 25; i += 1) {
      const { sheet, a, b } = await two(devices), before = column(sheet, 'Out', 3).length;
      const said = await Promise.all([a.ask(words[0]), b.ask(words[1])]);
      await a.refresh(); await b.refresh();
      const now = column(sheet, 'Out', 3);
      if (now.length < before + 2) clashes += 1;
      // Never lost without a word: it's in the sheet, or its page says so.
      [a, b].forEach((s, n) => assert.ok(now.includes(words[n]) ? said[n] && !s.notice : !said[n] || s.notice.includes(words[n]), `${words[n]}: ${said[n]}, ${s.notice}, ${now}`));
    }
    if (devices === 1) assert.equal(clashes, 0, 'both are always saved'); else assert.ok(clashes > 0, 'this check really made them clash');
  });
  test(`two pages finish the same item in the same second (${where})`, async () => {
    for (let i = 0; i < 25; i += 1) {
      const { sheet, a, b } = await two(devices), bin = sheet.tabs.Bin.length;
      const find = (s) => s.data.forYou.find((x) => x.tab === 'Out'), title = find(a).cells[0];
      a.finish(find(a)); b.finish(find(b));
      await Promise.all([a.wentAway(), b.wentAway()]);
      const copies = sheet.tabs.Bin.slice(bin).filter((x) => x[1].includes(title)).length;
      assert.ok(devices === 1 ? copies === 1 : copies >= 1, `${copies} copies in Bin`);
      assert.ok(!column(sheet, 'Out', 3).includes(title), 'and it’s cleared');
    }
  });
}
test('someone else answers in the same second: your words come back as a note', async () => {
  const { store, sheet } = await make(), item = store.data.items.In[0];
  assert.ok(await store.answer(item, 'The blue one'));
  await store.refresh();
  assert.equal(store.notice, null, 'yours is there');
  sheet.set('In', 6, 3, 'The red one');
  await store.refresh();
  assert.match(store.notice, /Reply: The blue one/);
  store.seen(); await store.refresh();
  assert.equal(store.notice, null, 'one note is enough');
});
test('a reply that a helper has read, or that you changed yourself, is not “lost”', async () => {
  const { store, sheet } = await make(), reply = () => store.data.items.In[0];
  await store.answer(reply(), 'The blue one');
  await store.answer(reply(), 'No, the red one\r\nplease');
  await store.refresh();
  assert.equal(store.notice, null, 'you changed it yourself');
  sheet.set('In', 6, 3, '');
  await store.refresh();
  assert.equal(store.notice, null, 'a helper read it and cleared it');
  sheet.set('In', 6, 3, 'One more thing, from my phone');
  await store.refresh();
  assert.equal(store.notice, null, 'and what comes into the empty box later is something new');
});
test('a helper tidies faster than you answer: a reply that nobody has read comes back as a note', async () => {
  const { store, sheet } = await make(), card = () => store.data.items.In[0], old = card().cells;
  const back = async () => { old.forEach((c, i) => sheet.set('In', 3 + i, 3, c)); await store.refresh(); };
  const tidy = async (said) => {
    const row = sheet.tabs.Bin.length + 1;
    sheet.set('Bin', row, 1, '2026-12-27 15:00 JST'); sheet.set('Bin', row, 2, `In | What?: ${old[0]} | Why?: ${old[1]} | How?: ${old[2]} | Your reply: ${said}`);
    old.forEach((_, i) => sheet.set('In', 3 + i, 3, '')); await store.refresh();
  };
  assert.ok(await store.answer(card(), 'Red bowl')); await tidy('(blank)');
  assert.match(store.notice, /Reply: Red bowl/, 'the copy was made before your words got there'); store.seen();
  await back(); await store.answer(card(), 'Green bowl'); await tidy('Green bowl');
  assert.equal(store.notice, null, 'your words are in the copy');
  await back(); await store.answer(card(), 'Gold bowl'); sheet.set('In', 6, 3, ''); await store.refresh(); await tidy('(blank)');
  assert.equal(store.notice, null, 'a helper read it, cleared the box, and tidied later');
  await back(); await store.answer(card(), 'Green bowl'); await tidy('(blank)');
  assert.match(store.notice, /Reply: Green bowl/, 'an older copy with the same words proves nothing');
});
test('your phone was asleep while a helper tidied too fast: you still hear about it when you come back', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const { store, sheet } = await make(), card = () => store.data.items.In.find((i) => i.col === 3), old = card().cells, later = (minutes) => t.mock.timers.tick(minutes * 60_000);
  const back = async () => { old.forEach((c, i) => sheet.set('In', 3 + i, 3, c)); await store.refresh(); }, clear = () => old.forEach((_, i) => sheet.set('In', 3 + i, 3, ''));
  let n = 0; const save = (said) => { const row = sheet.tabs.Bin.length + 1; sheet.set('Bin', row, 1, `Day ${(n += 1)}`); sheet.set('Bin', row, 2, `In | What?: ${old[0]} | Why?: ${old[1]} | How?: ${old[2]} | Your reply: ${said}`); };
  const look = async () => { await store.cameBack(); const note = store.notice; store.seen(); return note; };

  await store.answer(card(), 'No bowl'); clear(); later(10);
  assert.equal(await look(), null, 'no copy at all: maybe Bin was tidied, too, so nobody knows');

  await back(); await store.answer(card(), 'Red bowl'); await store.answer(card(), 'Blue bowl');
  await store.wentAway(); save('Red bowl'); clear(); later(10);
  assert.match(await look(), /Reply: Blue bowl/, 'the copy has your old words');
  assert.equal(await look(), null, 'one note is enough');

  await back(); await store.answer(card(), 'Green bowl'); save('Green bowl'); clear(); later(10);
  assert.equal(await look(), null, 'your words are in the copy');
  await back(); save('(blank)'); clear(); later(1);
  assert.equal(await look(), null, 'the same question once more, and nobody answers: your reply from before has nothing to do with it');

  await back(); await store.answer(card(), 'Gold bowl');
  for (let hour = 0; hour < 3; hour += 1) { later(60); assert.equal(await look(), null, 'it waits for a helper'); }
  save('(blank)'); clear(); assert.match(await look(), /Reply: Gold bowl/, 'and only then it goes wrong');

  await back(); await store.answer(card(), 'Pink bowl'); save('(blank)'); await store.refresh(); await store.answer(card(), 'Black bowl'); clear(); later(10);
  assert.match(await look(), /Reply: Black bowl/, 'the copy was there before your last words');

  await back(); await store.answer(card(), 'Big bowl'); save('(blank)'); save('Small bowl, from my computer'); clear(); later(10);
  assert.equal(await look(), null, 'you changed it somewhere else, and that one is safe');
  await back(); await store.answer(card(), 'Old bowl'); later(10); sheet.set('In', 6, 3, 'New bowl, from my computer');
  assert.equal(await look(), null, 'the same, and the card is still there'); save('(blank)'); clear(); assert.equal(await look(), null, 'not yours any more');
});
test('a helper read your reply and made a better answer, then you finished it on your computer: your phone stays quiet when it wakes up', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 31, 12) });
  const { store, sheet } = await make(), ROSES = 'Roses are red.\n— Yuzu \n', VIOLETS = 'Violets are blue.\n— Pipi', put = (col, cells = ['', '', '']) => cells.forEach((c, i) => sheet.set('Out', 3 + i, col, c));
  const bin = (answer, said = '(blank)') => { const row = sheet.tabs.Bin.length + 1; sheet.set('Bin', row, 1, stamp(new Date(Date.now()))); sheet.set('Bin', row, 2, `Out | Your request: A poem? | Agent’s answer: ${answer} | Your reply: ${said}`); };
  /** You say these words, and put the phone away. A helper does something, and in the end the card is in Bin. What do you hear when you come back? */
  const day = async (words, helper, minutes, twin) => {
    t.mock.timers.tick(3_600_000); put(9, ['A poem?', ROSES, '']); put(10, twin); await store.refresh();
    for (const w of words) await store.answer(store.data.items.Out.find((i) => i.col === 9), w);
    await store.wentAway(); helper(); if (sheet.get('Out', 4, 9) === ROSES) put(9); put(10); t.mock.timers.tick(minutes * 60_000); await store.cameBack();
    const note = store.notice; store.seen(); return note;
  };
  for (const minutes of [1, 60]) { // Mochi, Astra and Pipi found these.
    assert.equal(await day(['Shorter, please'], () => bin('Roses. — Yuzu'), minutes), null, 'the newer answer shows that a helper had read you');
    assert.match(await day(['Shorter, please'], () => bin('Roses are red. — Yuzu'), minutes), /Reply: Shorter, please/, 'still the old answer, so nobody did. Other line breaks in the copy change nothing');
    assert.equal(await day(['Nice!', 'Nice, but shorter please'], () => { bin(ROSES, 'Nice!'); bin('Roses. — Yuzu'); }, minutes), null, 'a careful helper saved a copy, saw your new words, stopped, and made a better answer');
    assert.match(await day(['Nice!', 'Nice, but shorter please'], () => bin('Roses are red. Here you are! — Yuzu', 'Nice!'), minutes), /Reply: Nice, but shorter please/, 'a newer answer, but with your old words under it');
    assert.match(await day(['(Nice) one!', 'Nice, but shorter please'], () => bin('Roses are red. Here you are! — Yuzu', '(Nice) one!'), minutes), /Reply: Nice, but shorter please/, 'the same, and your old words begin with a bracket');
    assert.equal(await day(['Nice!', 'Hm, no', 'Nice!'], () => { bin(ROSES, 'Hm, no'); bin('Roses are red. Here you are! — Yuzu', 'Nice!'); }, minutes), null, 'your last words are the same as your first ones, and they’re there');
    assert.match(await day(['Nice!', 'Shorter, please'], () => { bin(ROSES, 'Nice!'); bin(VIOLETS); }, minutes, ['A poem?', VIOLETS, '']), /Reply: Shorter, please/, 'you asked for two poems, and that one is your other card');
  }
  assert.equal(await day(['Shorter, please'], () => put(9, ['A poem?', 'Roses.\n— Yuzu', 'Thanks!']), 1), null, 'you went on with the newer answer on your computer');
});
test('is it really your card in Bin, with really your words? Only then Soba is sure', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 31, 12) });
  const { store, sheet } = await make(), card = () => store.data.items.In.find((i) => i.col === 3), old = card().cells, all = old.slice(0, 3).join(' ');
  let days = 0; const bin = (text) => { const row = sheet.tabs.Bin.length + 1; sheet.set('Bin', row, 1, stamp(new Date(Date.now() - days * 864e5))); sheet.set('Bin', row, 2, text); }, copy = (said, why = old[1]) => bin(`In | What?: ${old[0]} | Why?: ${why} | How?: ${old[2]} | Your reply: ${said}`);
  /** You say these words one after the other, and put the phone away. Then a helper does something, and the card is gone. What do you hear when you come back?
   *  `there` stood in the box before, from your computer, and `already` is what a helper did a moment before your words. */
  const day = async (words, helper, minutes, { there = '', already } = {}) => {
    t.mock.timers.tick(3_600_000); [...old.slice(0, 3), there].forEach((c, i) => sheet.set('In', 3 + i, 3, c)); already?.(); await store.refresh();
    for (const w of words) await store.answer(card(), w);
    await store.wentAway(); helper?.(); old.forEach((_, i) => sheet.set('In', 3 + i, 3, '')); t.mock.timers.tick(minutes * 60_000);
    await store.cameBack(); const note = store.notice; store.seen(); return note;
  };
  for (const minutes of [1, 10]) {
    assert.match(await day(['Rice and soup', 'Rice'], () => copy('Rice and soup'), minutes), /“Reply: Rice”/, 'your shorter words are in your longer ones, but nobody read them');
    assert.match(await day(['Rice with egg', 'Rice with egg, or just Rice', 'Rice'], () => copy('Rice with egg, or just Rice'), minutes), /“Reply: Rice”/, 'the same, and you changed it a few times');
    assert.equal(await day(['Rice and soup', 'Rice'], () => copy('Rice'), minutes), null);
    assert.equal(await day(['Rice and soup', 'Rice'], () => copy('Rice (and tea, they said in our chat)'), minutes), null, 'helpers sometimes add a note');
    assert.match(await day(['Tea', 'No'], () => copy('Tea (Nobody else wants one)'), minutes), /“Reply: No”/, 'a note behind your old words. And “No” isn’t in “Nobody”');
    assert.match(await day(['1', '2'], () => copy('1 (for table 22)'), minutes), /“Reply: 2”/, 'and “2” isn’t in “22”');
    assert.equal(await day(['1', '2'], () => copy('2 (for table 22)'), minutes), null, 'but here it is');
    assert.match(await day(['Tea', 'Milk'], () => { copy('Tea'); bin('Custom | What?: Milk in every tea'); }, minutes), /“Reply: Milk”/, 'a wish from Custom has nothing to do with it');
    assert.match(await day(['Tea', 'Milk'], () => { copy('Tea'); copy('Milk', 'Another card with the same question.'); }, minutes), /“Reply: Milk”/, 'and another card has nothing to do with it, too');
    assert.equal(await day(['Tea', 'Milk'], () => bin(`${old[0]} → Milk`), minutes), null, 'a helper saved it in another way');
    assert.equal(await day(['Blue bowl'], () => bin(`${all} → Blue bowl`), minutes), null);
    assert.match(await day(['Pie'], () => copy('(blank) (nobody answered)'), minutes), /“Reply: Pie”/, 'an empty box with a helper’s note');
  }
  assert.equal(await day(['Pie'], () => copy('(Cake) or tea, both are fine'), 10), null, 'you changed it on your computer. A reply can begin with a bracket, too, so that’s no empty box');
  assert.match(await day(['Blue bowl'], () => bin(`${all} → nobody answered`), 1), /“Reply: Blue bowl”/, 'these words are from the question, not from you');
  days = 7; copy('(blank)'); copy('Cake'); days = 0; // The same question was there last week.
  assert.equal(await day(['Pie'], null, 10), null, 'Bin was tidied, and last week’s copy says nothing about today');
  assert.equal(await day(['Cake', 'Pie'], null, 10), null);
  assert.equal(await day(['Pie'], null, 10, { there: 'Cake' }), null, 'the same, and “Cake” is from your computer');
  assert.match(await day(['Cake', 'Pie'], () => copy('Cake'), 10), /“Reply: Pie”/, 'but a new one does');
  assert.equal(await day(['Pie'], () => copy('(blank)', 'Another card with the same question.'), 10), null, 'not your card');
  assert.match(await day(['Pie'], null, 10, { already: () => copy('(blank)') }), /“Reply: Pie”/, 'a helper was tidying already when you wrote your first words');
  for (const said of ['Cake', 'Cake (they said it in our chat)', '(blank)']) assert.match(await day(['Pie'], null, 10, { there: 'Cake', already: () => copy(said) }), /“Reply: Pie”/, said);
});
test('you ask for the same thing again, and it gets lost: an old copy in Bin doesn’t hide that', async () => {
  const { store, sheet } = await make();
  sheet.set('Bin', sheet.tabs.Bin.length + 1, 2, 'Out | Your request: Buy milk | Agent’s answer: Done! | Your reply: (blank)'); sheet.set('Bin', sheet.tabs.Bin.length + 1, 2, 'Custom | What?: Buy milk every week');
  await store.refresh(); assert.equal(await store.ask('Buy milk'), true);
  const mine = store.data.items.Out.find((i) => i.cells[0] === 'Buy milk'); sheet.set('Out', 3, mine.col, 'Someone wrote over it'); await store.refresh();
  assert.match(store.notice, /Your request: Buy milk/);
});
test('a draft changes while “send” is on its way: “send” comes out again, and you hear about it', async () => {
  const { store, sheet } = await make({ undo: 20 });
  sheet.trouble = (what) => { if (what === 'write') { sheet.trouble = null; sheet.set('Draft', 5, 3, 'Another text'); } };
  store.sendDraft(draft(store), 'Demo Friend'); await wait(90);
  assert.deepEqual([sheet.get('Draft', 7, 3), draft(store).said, draft(store).cells[2]], ['', '', 'Another text']);
  assert.match(store.toast.text, /Someone just updated this/);
  store.sendDraft(draft(store), 'Demo Friend'); await wait(90);
  assert.equal(sheet.get('Draft', 7, 3), 'send', 'you read the new one and send it: that one stays');
});
test('only your own request in Bin counts, not the same word somewhere else', async () => {
  const { store, sheet } = await make();
  await store.ask('Hi');
  const mine = store.data.items.Out.find((i) => i.cells[0] === 'Hi');
  sheet.set('Out', 3, mine.col, 'Something else');
  sheet.set('Bin', sheet.tabs.Bin.length + 1, 2, 'Out | Your request: Say Hi to Mia | Agent’s answer: Done! | Your reply: (blank)');
  await store.refresh();
  assert.match(store.notice, /Your request: Hi/);
});
test('a request that a helper moved to Bin right away, or that you changed yourself, is not “lost”', async () => {
  const { store, sheet } = await make();
  await store.ask('Two lines,\nplease');
  const mine = store.data.items.Out.find((i) => i.cells[0].startsWith('Two lines'));
  sheet.set('Out', 3, mine.col, '');
  sheet.set('Bin', sheet.tabs.Bin.length + 1, 2, 'Out | Your request: Two lines, please | Agent’s answer: Done! | Your reply: (blank)');
  await store.refresh();
  assert.equal(store.notice, null);
  await store.ask('Tea?');
  await store.rewrite(store.data.items.Out.find((i) => i.cells[0] === 'Tea?'), 'Green tea?');
  await store.refresh();
  assert.equal(store.notice, null);
});
test('the team hasn’t touched a card for days: the browser knows for how long, and every change starts the count again', async () => {
  const { store, sheet } = await make({ memory: box() }), now = Date.now, wish = () => store.waited(store.data.items.Out.find((i) => i.cells[0] === 'My wish'));
  sheet.set('Out', 3, 9, 'My wish'); await store.refresh(); assert.equal(wish(), 0);
  try {
    Date.now = () => now() + 0.9 * 864e5; await store.refresh(); assert.equal(wish(), 0, 'less than a day');
    Date.now = () => now() + 3.5 * 864e5; assert.equal(wish(), 0, 'no news from the sheet yet: it may say too little, but never too much'); await store.refresh(); assert.equal(wish(), 3);
    sheet.set('Out', 4, 9, '⏳ I’m on it!\n— Miso'); await store.refresh(); assert.equal(wish(), 0, 'a helper wrote something');
    Date.now = () => now() + 5 * 864e5; await store.refresh(); assert.equal(wish(), 1);
    sheet.set('Out', 4, 9, 'Here you are!\n— Miso'); await store.refresh(); Date.now = () => now() + 9 * 864e5; assert.equal(wish(), 0, 'it’s your turn now, so nobody else is late');
    Date.now = () => now() - 864e5; await store.refresh(); assert.equal(wish(), 0, 'a wrong clock');
  } finally { Date.now = now; }
});
test('“With the team”: the newest change comes first, also when you come back, and the browser keeps only codes', async () => {
  const memory = box(), { store, sheet } = await make({ memory }), list = (s) => s.withTeam.map((i) => i.cells[0]).filter((w) => w.includes('wish'));
  sheet.set('Out', 3, 9, 'My old wish'); await store.refresh(); await wait(5);
  sheet.set('Out', 3, 8, 'My new wish'); await store.refresh();
  assert.deepEqual(list(store), ['My new wish', 'My old wish']);
  const again = (await make({ memory, sheet })).store;
  assert.deepEqual(list(again), ['My new wish', 'My old wish'], 'also in a new page');
  await wait(5); sheet.set('Out', 4, 9, '⏳ I’m on it!\n— Miso'); await again.refresh();
  assert.deepEqual(list(again), ['My old wish', 'My new wish'], 'a helper wrote something: that is the newest change');
  assert.ok(memory.m.has('soba.since') && !/wish|on it/.test(memory.m.get('soba.since')));
  await again.leave(); assert.ok(!memory.m.has('soba.since'), 'signed out means gone');
});

test('sign-out leaves another account’s notes and drafts across sheets for that account', async () => {
  const { memory, store: a } = await make(), { store: b } = await make({ memory, who: ['taro'] });
  a.keep('Miso note'); b.keep('Taro note');
  b.setWord('ask', 'Taro first');
  b.google.picks = 'two'; await b.signIn({ another: true });
  b.setWord('ask', 'Taro second');
  await a.leave(); await b.elsewhere(true);
  assert.doesNotMatch(a.notice, /Taro/);
  assert.equal(b.notice, null);
  await b.signIn();
  assert.deepEqual(b.unsentWords.sort(), ['Taro first', 'Taro second']);
  assert.equal(b.notice, null, 'the note is about the first sheet');
  b.google.picks = 'one'; await b.signIn({ another: true });
  assert.match(b.notice, /Taro note/);
  assert.doesNotMatch(b.notice, /Miso/);
  await b.leave(); assert.equal(memory.m.size, 0);
});

test('a delayed storage event cannot let a second tab claim a submitted draft', async () => {
  const { memory, store: a } = await make();
  a.setWord('ask', 'One lunch');
  const { store: b } = await make({ memory });
  assert.equal(a.takeWord('ask', 'One lunch'), true);
  assert.equal(b.takeWord('ask', 'One lunch'), false);
  b.setWord('ask', 'One lunch');
  assert.equal(b.takeWord('ask', 'One lunch'), true, 'typing the same words again is a new request');
});

test('a hidden tab keeps Undo and a sign-out cancels the timer', async () => {
  const { store: a, memory, sheet } = await make(), { store: b } = await make({ memory });
  a.sendDraft(draft(a), 'Demo Friend');
  await a.wentAway({ closing: false });
  assert.equal(a.toast?.undo, true);
  await b.leave(); await a.cameBack();
  assert.deepEqual([sheet.writes, a.unsaved, a.notice, a.phase], [0, false, null, 'welcome']);
});

for (const where of ['for the lock', 'for the read before a write']) {
  test(`sign-out while waiting ${where} stops the old visit even before the storage event`, async (t) => {
    const { store: a, memory, sheet } = await make(), { store: b } = await make({ memory });
    const entered = Promise.withResolvers(), release = Promise.withResolvers();
    const pause = () => { entered.resolve(); return release.promise; };
    if (where === 'for the lock') {
      const old = Object.getOwnPropertyDescriptor(navigator, 'locks');
      Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (_, work) => pause().then(work) } });
      t.after(() => { if (old) Object.defineProperty(navigator, 'locks', old); else delete navigator.locks; });
    } else sheet.trouble = (what) => { if (what === 'read') return pause(); };
    const saving = a.ask('Old request');
    await entered.promise; await b.leave(); release.resolve(); await saving;
    assert.deepEqual([sheet.writes, a.phase, a.notice, a.unsaved, memory.m.size], [0, 'welcome', null, false, 0]);
  });
}

test('a tab behind another one keeps Undo, and signing out over there stops your tap and tells you', async () => {
  const { store: a, memory, sheet } = await make(), { store: b } = await make({ memory });
  a.sendDraft(draft(a), 'Demo Friend');
  await a.wentAway({ closing: false });
  assert.deepEqual([a.toast?.undo, sheet.writes], [true, 0]);
  await b.leave(); await a.cameBack();
  assert.equal(b.notice, UNSURE, 'you hear it once, where you signed out');
  assert.deepEqual([sheet.writes, a.data, a.toast, a.unsaved, a.phase, a.notice, memory.m.size], [0, null, null, false, 'welcome', null, 0]);
  b.seen(); assert.deepEqual([b.notice, memory.m.size], [null, 0]);
});
test('the browser’s memory is full, so the tab where you sign out can’t know of your tap: the other one tells you itself', async () => {
  for (const hears of [(a) => a.elsewhere(true), (a) => a.quietRefresh()]) { // The browser tells it, or it looks at the sheet first.
    const { store: a, memory, sheet } = await make(), { store: b } = await make({ memory }), { setItem } = memory;
    memory.setItem = () => { throw new Error('full'); };
    a.sendDraft(draft(a), 'Demo Friend');
    await b.leave(); await hears(a); await a.elsewhere(true);
    assert.deepEqual([sheet.writes, a.phase, a.data, b.notice], [0, 'welcome', null, null]);
    assert.equal(a.notice, STOPPED);
    memory.setItem = setItem;
  }
});
test('someone else signs out in another tab: your stopped tap waits for you, and nobody else sees it', async () => {
  const { store: a, memory, sheet } = await make(), { store: b } = await make({ memory, who: ['taro'] });
  a.sendDraft(draft(a), 'Demo Friend');
  await b.leave(); await a.elsewhere(true);
  assert.deepEqual([sheet.writes, a.phase, a.notice, b.notice], [0, 'welcome', null, null]);
  await b.signIn(); assert.equal(b.notice, null);
  const { store: later } = await make({ memory });
  assert.match(later.notice, /Telling the team to send a draft/);
});
for (const who of ['miso', 'taro']) for (const lands of [true, false]) {
  test(`a request is already on its way when ${who} signs out in another tab: ${lands ? 'it lands, and there’s no false note' : 'it gets lost, and the words come back'}`, async () => {
    const { store: a, memory, sheet } = await make(), { store: b } = await make({ memory, who: [who] });
    const left = Promise.withResolvers(), answer = Promise.withResolvers();
    sheet.trouble = (what) => { if (what === 'write') { left.resolve(); return answer.promise; } };
    const saving = a.ask('My last request'); await left.promise;
    await b.leave();
    assert.equal(b.notice, who === 'miso' ? UNSURE : null, 'nobody knows yet if it lands');
    const closing = a.elsewhere(true);
    assert.deepEqual([a.data, a.notice], [null, null], 'the sheet leaves the screen right away, and no note flashes up here');
    if (lands) answer.resolve(); else answer.reject(new SobaError('No connection right now. Please try again.', { maybeSaved: true }));
    await saving; await closing;
    assert.deepEqual([sheet.get('Out', 3, 5), a.phase, a.unsaved], [lands ? 'My last request' : '', 'welcome', false]);
    assert.equal(a.notice, null, 'one note is enough');
    sheet.trouble = null;
    const { store: later } = await make({ memory });
    if (!lands && who === 'taro') assert.match(later.notice, /My last request/); else assert.equal(later.notice, null);
  });
}

for (const where of ['for the lock', 'for the read before a write']) {
  for (const who of ['miso', 'taro']) test(`a request that still waits ${where} stops when ${who} signs out in another tab, and the words come back`, async (t) => {
    const { store: a, memory, sheet } = await make(), { store: b } = await make({ memory, who: [who] });
    const entered = Promise.withResolvers(), release = Promise.withResolvers();
    const pause = () => { entered.resolve(); return release.promise; };
    if (where === 'for the lock') {
      const old = Object.getOwnPropertyDescriptor(navigator, 'locks');
      Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (_, work) => pause().then(work) } });
      t.after(() => { if (old) Object.defineProperty(navigator, 'locks', old); else delete navigator.locks; });
    } else sheet.trouble = (what) => { if (what === 'read') return pause(); };
    const saving = a.ask('My last request');
    await entered.promise; await b.leave(); release.resolve(); await saving; await wait(0);
    assert.deepEqual([sheet.writes, a.phase, a.data, a.unsaved], [0, 'welcome', null, false], 'it closes by itself, before the browser tells it');
    await a.elsewhere(true);
    assert.equal(a.notice, null);
    if (who === 'miso') { assert.deepEqual([b.notice, memory.m.size], [UNSURE, 0]); return; }
    assert.equal(b.notice, null);
    const { store: later } = await make({ memory });
    assert.match(later.notice, /My last request/);
  });
}
