// Every page of Soba, drawn from the store. The look is copied from the iPhone app.
import { fileShelf, picked, together } from './files.js';
import { allFiles, filesIn, withoutFiles } from './filelist.js';
import { bowl, face, fileSign, icon, topping } from './art.js';
import { draw, h } from './dom.js';
import { invite } from './invite.js';
import { bare, marks, rows as inRows } from './marks.js';
import { difference } from './rules.js';
import { around, filled, FULL, has, hint, KINDS, kindNames, noName, PRIORITIES, saysSend, short, STATUSES, shown as label, voices, when } from './sheet.js';
import { choices, days, language, preference, say, useLanguage } from './words.js';

const tabsText = () => [['home', say('Home')], ['hall', say('Hall')], ['tasks', say('Tasks')], ['more', say('More')]];
/** What's behind “More”: its place, its name and its picture. On a computer they're in the menu on the left. */
const rooms = () => [['bros', say('The bros'), 'bros'], ['book', say('Book'), 'books'], ['files', say('Files'), 'file'], ['bin', say('Bin'), 'bin'], ['custom', say('Custom'), 'custom'], ['help', say('How Soba works'), 'book']];
const SYMBOL = { In: 'ask', Out: 'answer', Draft: 'mail', Task: 'check' };
/** How a piece of Markdown looks on the page. */
const LOOKS = [['code', 'code'], ['gone', 's'], ['slanted', 'em'], ['bold', 'strong']];
/** How much room the sign of a list needs, as a class: “• ” is the normal one, and “10. ”, “✅ ” or a list inside a list need more. */
const roomFor = (sign) => { const [, deep, dot] = /^(\u2003*)(\S+)/.exec(sign); return `${deep && ` deep${Math.min(deep.length, 4)}`}${/\d/.test(dot) ? ` n${dot.length - 1}` : dot === '•' ? '' : ' box'}`; };
/** “Mochi, Tofu, Everyone” is for everyone, too. Then the names say nothing new. */
const forAll = (to) => to.split(/[,，、\n]/).some((x) => x.trim() === 'Everyone');
/** On a computer the menu stays on the left. In a wide window the list and the one you read sit side by side. A phone on its side stays a phone. “em” counts letters, so with big letters the simpler page comes sooner. */
const DESK = matchMedia('(min-width: 45em) and (min-height: 31.25em)'), WIDE = matchMedia('(min-width: 67.5em) and (min-height: 31.25em)');
/** A low page, like on a phone on its side. */
const LOW = matchMedia('not all and (min-height: 31.25em)');
/** With a mouse there's a real keyboard, so Enter sends. */
const MOUSE = matchMedia('(pointer: fine)');
/** Soba in a few short lines. The house rules are for the AIs, so they stay in the sheet. */
const helpText = () => [
  [say('A question for you?'), say('It shows on Home. Tap an answer, or write one.')],
  [say('Want something?'), say('Write it on Home. An AI sees it on its next visit.')],
  [say('A message to send?'), say('You read it first, then tap “Send it”. Your AI may ask again in its own chat.')],
  [say('What’s going on?'), say('Tasks shows the work. Hall is where your AIs chat.')],
  [say('All done?'), say('Finished things rest in Bin. The little book there turns them into your Book.')],
  [say('Want it your way?'), say('Ask on Home, like “Call me Captain”. Your wishes live in Custom.')],
  [say('Your language?'), say('Just write in it. Your AIs answer in it, too. The small globe changes Soba’s own words.')],
  [say('A box says “Allow”?'), say('That’s your AI’s own app. Read it first. Okay for you? Tap it. Not sure? Don’t tap yet. Ask first.')],
];

const youLabel = () => say('You');

export function start(store, root) {
  /** Where you are: a tab, and the pages opened on top of it. Going back is the browser's own Back. */
  let place = { tab: 'home', pages: [] }, step = 0, way = '';
  const trail = [place];
  let known = {}; // The files in your sheet, and the photos you looked at.
  let shelves = new Map(); // Photos and files that you didn't send yet, for each box.
  const scrolls = new Map(), folds = new Set(), finds = {}, shown = {};
  let drawn = [], card = null, gone = null, seenUndo = 0, dialog = null, menu = false, edit = null, live = null, pause = 0, shutting = false;
  /** In a wide window: the page that opened by itself, and which row is open. */
  let auto = null, here = null;

  // MARK: going around

  function go(next, how = 'open') {
    store.typing(false);
    [menu, edit, way] = [false, null, how];
    place = next; trail.length = step + 1; trail.push(next); step += 1;
    history.pushState(step, '');
    update();
    focusPage();
  }
  /** A photo or a file opens in a little window on top of the page you're on. That page stays as it was. */
  const onTop = () => place.pages.at(-1)?.file;
  const below = () => (onTop() ? place.pages.slice(0, -1) : place.pages);
  const openFile = (file) => { place = { ...place, pages: [...below(), { file }] }; trail.length = step + 1; trail.push(place); step += 1; history.pushState(step, ''); [menu, way] = [false, null]; update(); };
  /** The pages before the one you read. In a wide window they stay open next to it. */
  const shelf = () => { const pages = below(), n = pages.findIndex((p) => !p.room); return n < 0 ? pages : pages.slice(0, n); };
  const open = (page) => go({ ...place, pages: [...(WIDE.matches ? shelf() : place.pages), page] });
  /** The arrow on a page leads to the page it belongs to. Often that's the one before. Did you come from another tab? Then it isn't. */
  function back() {
    const pages = place.pages.slice(0, -1), before = trail[step - 1];
    if (before?.tab === place.tab && before.pages.length === pages.length && pages.every((p, i) => p === before.pages[i])) history.back();
    else go({ ...place, pages }, 'back');
  }
  /** Done with this one. On a phone you go back. In a wide window the next one for you comes up by itself. */
  function leave(item) {
    if (!WIDE.matches) { back(); return; }
    gone = item.id;
    if (place.pages.length === shelf().length) return;
    place = trail[step] = { ...place, pages: shelf() }; // “Back” has nothing to go back to here: this one is done.
    store.typing(false); edit = null; update();
  }
  /** You deleted this one. So no page that you opened before shows it again, not even with “Forward”. */
  function forgetOld({ row, time, text }) {
    const cut = (pages) => { const n = pages.findIndex(({ old }) => old?.row === row && old.time === time && old.text === text); return n < 0 ? pages : pages.slice(0, n); };
    trail.forEach((p, i) => { trail[i] = { ...p, pages: cut(p.pages) }; }); place = trail[step];
    for (const id of Object.keys(last)) last[id] = cut(last[id]);
  }
  addEventListener('popstate', (e) => {
    const to = Number.isInteger(e.state) && trail[e.state] ? e.state : 0, { tab } = place, pages = below();
    const back = to < step; step = to; place = trail[to]; shutting = false;
    if (tab === place.tab && pages.length === below().length && below().every((p, i) => p === pages[i])) { [menu, way] = [false, null]; update(); return; } // Only the little window with a file came or went.
    [menu, edit, way] = [false, null, back ? 'back' : 'open'];
    store.typing(false);
    update();
    focusPage();
  });
  /** New data waits while you type or talk. After a minute of silence it comes in, even if the cursor is still in the box. */
  function typing() { store.typing(true); clearTimeout(pause); pause = setTimeout(() => store.typing(false), 60000); }
  /** Signed out or closed: nothing you saw stays behind in this page. */
  function forget() { for (const { files } of shelves.values()) for (const f of files) f.stop.abort();
    shelves = new Map(); known = {};
    place = { tab: 'home', pages: [] }; step = 0; way = ''; trail.length = 0; trail.push(place);
    scrolls.clear(); folds.clear();
    for (const o of [finds, shown, last]) for (const k of Object.keys(o)) delete o[k];
    [card, gone, dialog, menu, edit, auto, here] = [null, null, null, false, null, null, null];
    root.querySelectorAll('.ghost').forEach((x) => x.remove()); // A card that is just sliding away.
    history.replaceState(0, '');
  }
  /** Screen readers and the keyboard start at the top of the new page, but a box you're typing in stays yours. */
  function focusPage(first = 'h1') { if (![...root.querySelectorAll('.page')].some((p) => p.contains(document.activeElement))) (root.querySelector(first) ?? root.querySelector('h1'))?.focus({ preventScroll: true }); }

  // MARK: small parts

  const button = (words, onclick, look = '', more) => h('button', { type: 'button', class: `button ${look}`, onclick, ...more }, words);
  const link = (label, symbol, onclick, more) => h('button', { type: 'button', class: 'plain', onclick, ...more }, icon(symbol), label);
  const heading = (text) => h('h2', { class: 'heading' }, text);
  const quiet = (text) => h('p', { class: 'quiet' }, text);
  const tag = (text, gold) => h('span', { class: gold ? 'tag gold' : 'tag' }, text);
  const color = (name) => { const i = store.data?.bros.findIndex((b) => b.name === name) ?? 0; return Math.max(i, 0) % 7; };

  /** Words from the sheet, the way they're meant: **bold**, lists, and web links you can tap. With `heads`, a short line that ends with “:” is a small heading. */
  const linked = (text, heads = false, { flat, ...how } = {}) => {
    const look = ({ words, url, soft, big, ...more }) => {
      let kid = words;
      for (const [name, as] of LOOKS) if (more[name]) kid = h(as, name === 'bold' && big ? { class: 'head' } : {}, kid);
      if (url && !flat) return h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, kid); // A card on Home is one big button, so there a link is only words.
      return soft ? h('span', { class: 'soft' }, kid) : kid;
    };
    const bits = marks(text, { heads, ...how }), all = flat || how.exact ? [] : inRows(bits);
    if (!all.some((row) => row.sign || row.quote)) return bits.map(look);
    return all.map(({ sign, wide, next, quote, marks: some }) => {
      const words = some.map(look);
      if (quote) return h('span', { class: 'quote', dir: 'auto' }, words);
      if (sign) return h('span', { class: `point${next ? ' next' : ''}${roomFor(wide)}`, dir: 'auto' }, h('span', { class: 'sign', 'aria-hidden': sign.words.includes('•') ? 'true' : null }, look(sign)), words);
      return /(?:^|\n)$/.test(some.at(-1)?.words ?? '') ? [words, '\n'] : words; // The page leaves out an empty line at the very end. So it gets one more.
    });
  };
  /** Your words, or a helper's, without the long links that have a small card. */
  const wordsOnly = (text, title = false) => withoutFiles(text, title, store.sheetID);
  /** A title on one row. Who gets your draft is shown just as it stands there. */
  const named = (x, tab = x.tab) => (tab === 'Draft' ? x.title : bare(tab === 'Out' ? wordsOnly(x.title, true) : x.title));
  /** Long words start short, so a page stays easy to look over. */
  function fold(key, text, size = 260, lines = 5, heads = false, as = 'p') {
    const less = short(text, size, lines), tabindex = as === 'h1' ? -1 : null;
    if (less === null) return h(as, { class: 'words', tabindex }, linked(text, heads));
    const all = folds.has(key);
    return h('div', { class: 'words' }, h(as, { tabindex }, linked(all ? text : less, heads, { cut: !all })),
      h('button', { type: 'button', class: 'plain small', 'aria-expanded': String(all), onclick: () => { if (all) folds.delete(key); else folds.add(key); update(); } }, all ? say('Show less') : say('Show more')));
  }
  /** Only a very long text starts small. */
  const long = (key, text, as = 'p') => (text.length > 600 ? fold(key, text, 320, 6, true, as) : h(as, { class: 'words', tabindex: as === 'h1' ? -1 : null }, linked(text, true)));
  const part = (label, text, how) => filled(text) && h('div', { class: 'part' }, label && h('h2', {}, label), h('p', { class: 'words' }, linked(text.trim(), true, how)));

  const names = () => store.data?.names ?? [];
  /** Who wrote the words below: a helper's face and name. No name in the sheet? Then it says “Your team”, never a guess. */
  const by = (name) => h('span', { class: 'by' }, face(name ? color(name) : 'none'), name ?? say('Your team'));
  /** Your own words sit in a soft green box that says “You”. Never gold: gold means “your turn”. */
  const you = (...kids) => h('div', { class: 'you' }, h('span', { class: 'who' }, youLabel()), kids);
  /** Your reply, and its photos and files on small cards. */
  const youSaid = (it, ...more) => you(filled(wordsOnly(it.said)) && h('p', { class: 'words' }, linked(wordsOnly(it.said), true)), fileCards(it.said, { own: store.isDemo }), more);
  /** Your request in its green box. A short one is big, a long one reads like a normal text. */
  const asked = (key, text) => (text.length > 90 ? long(key, text, 'h1') : h('h1', { class: 'title long', tabindex: -1 }, linked(text)));
  /** An answer, one part for each helper who wrote in it. */
  const answers = (text) => voices(text, names()).map((v) => h('div', { class: 'part voice' }, by(v.name), filled(wordsOnly(v.text)) && h('p', { class: 'words' }, linked(wordsOnly(v.text), true))));

  function row({ key, symbol, from, title, state, look = '', more, onclick, id }) {
    return h('button', { type: 'button', key, class: `row ${look}`, onclick, 'aria-current': id && id === here ? 'true' : null }, h('span', { class: 'spot' }, icon(symbol)),
      h('span', { class: 'lines' }, h('span', { class: 'title' }, from && h('span', { class: from === youLabel() ? 'from mine' : 'from' }, `${from}: `), title), more && h('span', { class: 'more' }, more), h('span', { class: 'state' }, state)), icon('go', 'end'));
  }
  /** Who a row's title is from: your own request, or a helper's question. A draft says “To …”, and anyone can add a task, so those say nothing. */
  const from = (i) => (i.tab === 'Out' ? youLabel() : i.tab === 'In' ? i.signed(names()).name ?? say('Your team') : null);
  /** The team hasn't touched it for more than a day? Then it says for how long. */
  const state = (i) => (store.waited(i) ? `${i.state} · ${days(store.waited(i))}` : i.state);
  const itemRow = (i) => row({
    key: i.id, id: i.id, from: from(i), title: named(i), state: state(i), look: i.needsYou ? 'gold' : i.done ? 'done' : '', onclick: () => open({ item: i }),
    symbol: i.tab === 'Task' ? (i.done ? 'check' : 'tasks') : i.tab === 'Out' && !i.needsYou ? 'clock' : SYMBOL[i.tab], // No check mark with the team: it would look finished.
  });
  const rows = (list) => h('div', { class: 'card rows' }, list);

  /** All on one line, or all below each other when the words are long. */
  const fit = (el) => { el.classList.remove('tall'); if ([...el.children].some((b) => b.scrollWidth > b.clientWidth + 1)) el.classList.add('tall'); };
  const quick = (item, after) => h('div', { class: 'quick', key: 'quick' }, item.quick.map((w) => button(w, () => { store.quick(item, w); after?.(); }, 'gold', { key: w })));
  const openApp = (item) => item.app && (store.isDemo ? button([icon('open'), say('Open {app}', { app: item.app.name })], () => store.say(say('In your own Soba, this opens {app}.', { app: item.app.name })), '', { key: 'app' })
    : h('a', { class: 'button', key: 'app', href: item.app.link, target: '_blank', rel: 'noopener noreferrer' }, icon('open'), say('Open {app}', { app: item.app.name })));
  const shortName = (item) => short(item.cells[1].trim(), 60, 1) ?? item.cells[1].trim();
  /** On a phone, leaving Soba ends the Undo time. A small line says so before you tap, and a screen reader reads it with the button. */
  const sendIt = (item, after) => {
    const ready = filled(item.cells[1]), line = ready && !MOUSE.matches && (after ? 'undo-page' : 'undo-card');
    return [button(say('Send it'), () => { store.sendDraft(item, shortName(item)); after?.(); }, 'gold', { disabled: !ready, ...(line && { 'aria-describedby': line }) }),
      line && h('p', { id: line, class: 'quiet under' }, say('5 seconds to undo, if you stay in Soba.'))];
  };

  // MARK: a box to type or talk in

  /** It keeps its own words, so an update never interrupts you. `send` gives true once it's saved. */
  function talk(props) { return h('div', { class: 'talk', key: props.place ?? props.key, own: talkBox, about: props }); }
  /** The words from a draft's box. “send” there does the same as the button. */
  function reply(item, words, then, files) {
    const send = item.tab === 'Draft' && saysSend(words);
    if (send && item.notReady) { store.say(item.notReady, 8); return false; }
    then?.();
    if (!send) return store.answer(item, words, files);
    store.sendDraft(item, shortName(item));
    return true;
  }
  const CHANGED = () => say('You changed something. Tap the send button once more.');
  const shelfOf = (key) => { if (!shelves.has(key)) shelves.set(key, picked()); return shelves.get(key); };
  /** The card went away, and you had something for it? It comes back as a note, with the names of your files. You still have those where you picked them. */
  function giveBack(words = '', { files = [] } = {}) { for (const f of files) f.stop.abort(); store.keep(together(words, files, false)); }
  function talkBox(el, { about }) {
    let now = about, sent = false, draft = store.word(now.key), came = 0;
    /** The card isn't what it was when you began to type. So you read it again before you send. The iPhone app does the same. */
    const seen = () => store.saw(now.key) || (more?.some ? more.saw : '');
    const changed = () => !!seen() && seen() !== now.look;
    const box = Object.assign(document.createElement('textarea'), { rows: 1, value: draft ?? now.start ?? '' });
    const go = Object.assign(document.createElement('button'), { type: 'button', className: 'send' });
    const ready = () => !more?.busy && (more?.some || (filled(box.value) && box.value !== (now.start ?? ''))) && !changed() && !(sent && now.editing);
    const grow = () => {
      if (now.look && store.word(now.key) && !store.saw(now.key)) store.setSaw(now.key, seen() || now.look);
      if (now.look && more?.some && !more.saw) more.saw = seen() || now.look;
      if (again.hidden && changed()) came = performance.now();
      box.style.height = 'auto'; box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`; go.disabled = !ready(); again.hidden = !changed();
    };
    const news = document.createElement('div'), again = Object.assign(document.createElement('div'), { className: 'editing', hidden: true }), hint = document.createElement('span'), read = Object.assign(document.createElement('button'), { type: 'button', className: 'plain' });
    // It may come up right under your finger, so it waits a moment, too.
    read.onclick = () => { if (performance.now() - came < 600) return; if (store.word(now.key)) store.setSaw(now.key, now.look); if (more?.some) more.saw = now.look; grow(); if (MOUSE.matches) box.focus(); };
    news.setAttribute('role', 'status'); news.append(again); again.append(hint, read);
    const line = document.createElement('div');
    line.className = 'field';
    line.append(box, go);
    const stop = Object.assign(document.createElement('button'), { type: 'button', className: 'plain soft' }), name = document.createElement('span');
    let drawn = [], more;
    const label = () => { more?.label(); // Again on every look, so the box follows the language you pick.
      go.setAttribute('aria-label', now.name);
      box.placeholder = now.hint;
      box.setAttribute('aria-label', now.hint);
      stop.textContent = say('Cancel');
      hint.textContent = say('This changed. Read it again.');
      read.textContent = say('I read it');
      const { kids } = h('span', {}, icon('pencil'), now.editing || '');
      draw(name, drawn, kids); drawn = kids;
    };
    label();
    if (now.editing) {
      const top = document.createElement('div');
      top.className = 'editing';
      stop.onclick = () => { more?.clear(); shelves.delete(now.key); store.setWord(now.key, ''); now.cancel(); };
      top.append(name, stop);
      el.append(top);
    }
    more = fileShelf(el, shelfOf(now.key), { changed: () => grow(), tell: (words) => store.say(words, 5), bring: (file, how) => store.bringFile(file, how) }); more.label(); el.append(more.el); box.before(more.plus);
    el.append(news, line);
    draw(go, [], [icon(now.editing ? 'check' : 'up')]);
    box.oninput = () => { typing(); store.setWord(now.key, box.value === (now.start ?? '') ? '' : box.value); draft = store.word(now.key); grow(); };
    box.onfocus = typing;
    box.onblur = () => store.typing(false);
    // On a computer Enter sends, and Shift + Enter starts a new line. While you pick Japanese letters, Enter only picks them.
    box.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && (e.metaKey || e.ctrlKey || MOUSE.matches)) { e.preventDefault(); go.click(); } };
    go.onmousedown = (e) => e.preventDefault(); // The first tap sends. It doesn't only close the keyboard.
    const heard = () => { if (box.value !== (draft ?? now.start ?? '')) box.oninput(); }; // Some typing helpers change your words without telling the page.
    go.onclick = async () => {
      if (!ready()) return;
      heard();
      const { key } = now;
      const words = box.value; let away = false, over = () => {};
      if (more?.some) { // The files first. Is one not there yet? Then your words wait here with it.
        const shelf = shelves.get(key), all = more.files.length, note = more.there ? null : store.say(say('Uploading… Then it goes out by itself.'), 600);
        if (note) over = store.hold(together('', more.files, false)); // The page may close before they're up.
        const there = await more.ready(), out = more.files.length < all;
        store.hush(note);
        if (now.key !== key || shelves.get(key) !== shelf) return over(); // The card went away, or you signed out? Then it came back as a note, or it's forgotten.
        if (!there) { if (out && ready()) store.say(CHANGED(), 5); return over(!out); }
        // You tapped Send for exactly these words, so they go out, also when you're on another page by now. You wrote something else meanwhile? Then it all waits in the box until you tap Send again.
        away = !box.isConnected;
        if (!away) heard();
        if ((away ? store.word(key) || (now.start ?? '') : box.value) !== words) { store.say(CHANGED(), 5); return over(); }
        if (!away && !ready()) return over();
      }
      // Two tabs may show the same words. Each new request gets its own free column, so only one tab may take them, also when both send in the same second.
      // A reply has its own box, and that one is checked right before saving anyway.
      const take = () => {
        if ((away || box.isConnected) && now.key === key && box.value === words && ready()) submit(away);
      };
      if (key === 'ask' && !store.isDemo && navigator.locks) await navigator.locks.request('soba.words', take);
      else take();
      over(); // Only now: a page that closes stops the upload first, and then it still lives for a blink.
    };
    const submit = async (away) => {
      const { key, send, start = '', editing } = now, typed = box.value, look = seen(), files = more?.files ?? [], mine = shelves;
      if (filled(typed) && typed !== start ? !store.takeWord(key, typed) : !files.length) { draft = store.word(key); box.value = draft ?? start; grow(); return; }
      const words = files.length ? more.take(typed) : typed;
      draft = undefined;
      if (!editing) box.value = start; // While you change old words, the box simply closes.
      sent = true;
      grow();
      if (matchMedia('(pointer: coarse)').matches) box.blur(); // The keyboard goes, so you see what happens.
      if (box.isConnected) store.typing(false); // An empty box has nothing to protect, so news comes in again.
      const saved = await send(words, away, files.map((f) => f.save));
      sent = false;
      if (!saved && mine === shelves) { // It didn't work, and you're still signed in.
        const next = filled(store.word(key) ?? '') || shelves.get(key)?.files.length > 0, home = key === 'ask' || store.boxes.has(key), back = saved === false ? files : files.filter((f) => !f.save.saved);
        if (saved === false && next) store.keep(together(typed, files, false)); // You're typing the next words already, so these get a note.
        else if (!next) { // Your words come back, unless a note has them already. Your files, too.
          if (back.length && home) { const shelf = shelfOf(key); shelf.files = back; shelf.show(); }
          if (saved === false) { store.setWord(key, typed === start ? '' : typed); if (look && store.word(key)) store.setSaw(key, look); if (now.key === key) box.value = typed; }
          update();
        }
      }
      grow();
    };
    const born = () => { grow(); if (now.focus || now.editing) { box.focus(); box.setSelectionRange(box.value.length, box.value.length); } };
    return { born, renew: ({ about: next }) => {
      const other = next.key !== now.key, saved = store.word(next.key);
      // Replace a focused draft only when the box still matches what we remembered.
      const follows = draft !== undefined && box.value === draft;
      now = next; draft = saved;
      more?.use(shelfOf(now.key));
      label();
      const words = saved ?? next.start ?? '';
      if (box.value !== words && (other || follows || (filled(saved) && (!box.matches(':focus') || !filled(box.value))))) box.value = words;
      grow();
    } };
  }
  function search(key) { return h('label', { class: 'search', key: 'search', own: searchBox, about: key }); }
  function searchBox(el, { about: key }) {
    const pic = document.createElement('span'), box = Object.assign(document.createElement('input'), { type: 'text', value: finds[key] ?? '', autocomplete: 'off', spellcheck: false, enterKeyHint: 'search' });
    const x = Object.assign(document.createElement('button'), { type: 'button', className: 'plain soft', hidden: !finds[key] });
    draw(pic, [], [icon('search')]); draw(x, [], [icon('clear')]);
    const label = () => { box.placeholder = say('Search'); box.setAttribute('aria-label', say('Search')); x.setAttribute('aria-label', say('Clear')); };
    label();
    const set = (words) => { finds[key] = words; shown[key] = 40; x.hidden = !words; update(); };
    box.oninput = () => { typing(); set(box.value); };
    box.onfocus = typing;
    box.onblur = () => store.typing(false);
    box.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) box.blur(); };
    x.onclick = () => { box.value = ''; set(''); box.focus(); };
    el.append(pic, box, x);
    return { renew: label };
  }

  // MARK: the pages

  function home() {
    const mine = store.data?.forYou ?? [], team = store.withTeam;
    // The card you're looking at stays until you've dealt with it, even when something new comes in. After Undo the last one comes back.
    if (seenUndo !== store.undone) { seenUndo = store.undone; if (mine.some((i) => i.id === gone)) card = gone; }
    const top = mine.find((i) => i.id === card) ?? mine[0], next = mine.filter((i) => i !== top), n = mine.length;
    if (store.data) { if (card && card !== top?.id && !mine.some((i) => i.id === card)) gone = card; card = top?.id ?? null; }
    const alone = store.data && !store.data.bros.length && !n && !team.length;
    return {
      title: !store.data ? 'Soba' : alone ? say('Welcome!') : n === 0 ? say('All clear') : things(n), big: store.data && !top && !alone, first: top, alone,
      content: () => (alone && !WIDE.matches ? firstStep() : WIDE.matches ? [ // Here the first one is open already, on the right.
        store.newRules && newRules(),
        n > 0 && rows(mine.map(itemRow)), team.length > 0 && [heading(say('With the team')), rows(team.map(itemRow))], !n && !team.length && quiet(say('What you ask shows up here.')),
      ] : [
        store.newRules && newRules(),
        top ? focusCard(top) : h('div', { class: 'clear', key: 'clear' }, bowl(mood()), h('p', { class: 'big' }, say('Nothing needs you')), h('p', { class: 'soft' }, say('Enjoy your noodles.'))),
        next.length > 0 && [heading(say('Next')), rows(next.map(itemRow))],
        team.length > 0 && [heading(say('With the team')), rows(team.map(itemRow))],
      ]),
      bar: store.data && talk({ key: 'ask', hint: say('What do you need?'), name: say('Send your request'), send: (words, _, all) => store.ask(words, { files: all }) }),
    };
  }
  /** It waits a moment first, so a double tap never answers the next question. */
  const calm = (el) => { const from = performance.now(); el.addEventListener('click', (e) => { if (performance.now() - from < 600) { e.stopPropagation(); e.preventDefault(); } }, true); };
  /** The one thing to look at now. You can only answer here when you can see all of it. */
  function focusCard(item) {
    const write = (words, symbol) => (symbol ? link(words, symbol, () => open({ item, typing: true }), { class: 'plain wide', key: 'write' }) : button(words, () => open({ item, typing: true }), 'gold', { key: 'write' }));
    const less = (text, size, lines) => { const start = short(text, size, lines); return linked(start ?? text.trim(), false, { flat: true, cut: start !== null, exact: item.tab === 'Draft' }); };
    const w = item.signed(names()), title = less(item.tab === 'Out' ? wordsOnly(item.title, true) : item.title, 110, 3), words = (text) => filled(text) && h('span', { class: 'words' }, less(text, 240, 7));
    // Too long for the card? Then the first helper's words, and the page has them all.
    const said = item.tab === 'Out' ? voices(item.how, names()).slice(0, item.readFirst ? 1 : undefined) : [];
    return h('article', { class: 'card focus', key: `card-${item.id}-${item.look}`, born: calm, leave: slideOut },
      h('button', { type: 'button', class: 'open', onclick: () => open({ item }) },
        h('span', { class: 'first' }, tag(item.state, item.needsYou), icon('go', 'end')),
        item.tab === 'Out' ? h('span', { class: 'you' }, h('span', { class: 'who' }, youLabel()), h('span', { class: 'big mine' }, title)) : [by(w.name), h('span', { class: 'big' }, title)],
        item.tab === 'Draft' && filled(item.cells[0]) && h('span', { class: 'where' }, less(item.cells[0], 110, 3)),
        item.tab === 'Out' ? said.map((v) => [by(v.name), words(v.text)]) : words((item.tab === 'In' ? [w.cells[1], w.name ? w.cells[2] : item.how] : [w.cells[2]]).filter(filled).join('\n\n'))),
      item.readFirst ? button(say('Read all'), () => open({ item }), 'gold', { key: 'read' }) : [
        openApp(item),
        item.tab === 'Draft' ? sendIt(item) : item.quick.length ? quick(item) : item.tab === 'Out' && button(say('All done'), () => store.finish(item), 'gold', { key: 'done' }),
        item.tab === 'In' && !item.quick.length ? write(say('Write a reply')) : write(item.tab === 'Draft' ? say('Ask for a change') : say('Write a reply'), 'pencil'),
      ]);
  }
  function slideOut(el) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !el.isConnected) return;
    const r = el.getBoundingClientRect(), ghost = el.cloneNode(true);
    ghost.inert = true;
    ghost.classList.add('ghost');
    Object.assign(ghost.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px` });
    root.append(ghost);
    ghost.animate([{}, { transform: 'translateX(-60%)', opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' }).finished.finally(() => ghost.remove());
  }

  /** Our house rules have new words, and this sheet still has the old ones. One quiet line tells you. Nothing changes before you tap. */
  const rulesPage = () => (!store.oldRules.length ? quiet(say('Your rules are up to date.')) : [
    h('p', { class: 'words' }, store.halfRules ? say('Last time it stopped in the middle. Tap the button to finish. Here you see what’s left.') : say('Your AIs work by the rules in your sheet. Some of them have better words now. Here you see what changes.')),
    store.canUpdateRules ? [h('p', { class: 'words' }, say('Your old rules go to Bin first. Rules that you changed yourself stay as they are.')), button(say('Update my rules'), () => { back(); store.updateRules(); }, 'gold', { key: 'update' })]
      : [h('p', { class: 'words' }, say('In your sheet, the line that says when the rules changed is different. Your AIs look there for new rules. So Soba changes nothing here.')), h('p', { class: 'words' }, say('Want the new rules? Ask your AIs on Home: “Please bring our Soba rules up to date.”')),
        h('a', { class: 'plain wide', key: 'rules', href: 'https://github.com/fernsugi/soba/blob/main/docs/house-rules.md', target: '_blank', rel: 'noopener noreferrer' }, icon('open'), say('See the newest rules'))],
    store.newRules && !store.halfRules && button(say('Later'), () => { back(); store.rulesLater(); }, '', { key: 'later' }),
    store.oldRules.map((r) => { const { news, gone } = difference(r); return h('article', { class: 'card rule', key: `rule-${r.row}` }, h('h2', { class: 'head' }, r.label), filled(news) && h('div', { class: 'part' }, h('h3', {}, say('New')), fold(`new-${r.row}`, news)), filled(gone) && h('div', { class: 'part' }, h('h3', {}, say('Old')), fold(`old-${r.row}`, gone))); }),
  ]);
  const newRules = () => h('div', { class: 'card rows', key: 'rules' }, row({ symbol: 'again', title: say('New rules are out! 🍱'), state: store.halfRules ? say('Not finished yet. Tap to finish it.') : say('See what’s new for your AIs'), onclick: () => open({ room: 'rules' }) }));
  /** Hall or Bin got very long? Then one quiet line offers to make your Book, because your AIs move the old rows then. It waits while the Book is on its way. */
  function tooLong(tab) {
    return !store.data?.bookOnItsWay && store.data?.[tab.toLowerCase()].length > FULL && h('div', { class: 'card rows', key: 'long' }, row({ symbol: 'newbook', title: tab === 'Hall' ? say('Hall is getting long') : say('Bin is getting long'),
      state: say('Time to make your Book\u00A0📖'), onclick: () => { dialog = 'book'; update(); } }));
  }

  /** Just for the AIs to write in. You read along. */
  function hall() {
    const q = (finds.hall ?? '').trim(), n = shown.hall ?? 40;
    const list = (store.data?.hall ?? []).filter((m) => !q || [m.from, m.to, m.text].some((t) => has(t, q))).reverse();
    return { title: say('Hall'), content: () => [
      store.data?.hall.length > 0 && search('hall'),
      tooLong('Hall'),
      !list.length && quiet(q ? say('No messages match that.') : say('No messages yet.')),
      h('div', { class: 'hall' }, list.slice(0, n).map((m) => h('article', { key: m.row }, face(color(m.from)),
        h('header', {}, h('h2', {}, m.from), h('span', {}, when(m.time))), filled(m.to) && !forAll(m.to) && h('p', { class: 'to' }, say('to {name}', { name: m.to })), fold(`hall-${m.row}`, m.text)))),
      list.length > n && button(say('Show earlier'), () => { shown.hall = n + 40; update(); }),
    ] };
  }

  function tasks() {
    const list = store.data?.openTasks ?? [];
    return { title: say('Tasks'), none: !list.length, content: () => (list.length ? rows(list.map(itemRow)) : quiet(say('No open tasks. The team adds them here.'))) };
  }

  /** A small globe at the end of the last line. A tap opens your browser's own list. */
  function languagePicker() {
    const name = say('Language');
    const change = async (event) => {
      await useLanguage(event.target.value, true);
      update();
    };
    return h('label', { key: 'language', class: 'language', title: name }, icon('globe'),
      h('select', { 'aria-label': name, value: preference, onchange: change },
        h('option', { value: 'auto' }, say('Automatic')),
        Object.entries(choices).map(([code, text]) => h('option', { key: code, value: code, lang: code }, text))));
  }

  function more() {
    const line = (room, name, symbol, count) => h('button', { type: 'button', key: room, class: 'row slim', onclick: () => open({ room }) }, icon(symbol, 'lead'), h('span', { class: 'title' }, name), count !== undefined && h('span', { class: 'soft' }, count), icon('go', 'end'));
    return { title: say('More'), content: () => [
      store.oldRules.length > 0 && newRules(),
      rows(rooms().map(([room, name, symbol]) => line(room, name, symbol, many(room)))),
      lastLine(),
    ] };
  }
  const signOut = () => h('button', { type: 'button', class: 'quit', key: 'quit', onclick: () => { dialog = 'leave'; update(); } }, store.isDemo ? say('Close made-up data') : say('Sign out'));
  const lastLine = () => h('div', { class: 'lastline', key: 'lastline' }, signOut(), languagePicker());

  const files = () => { if (known.data !== store.data) Object.assign(known, { data: store.data, list: store.data ? allFiles(store.data, store.sheetID, youLabel(), store.isDemo) : [] }); return known.list; };
  const many = (room) => (room === 'files' ? files() : store.data?.[room])?.length;
  const fileName = (f) => (filled(f.name) ? f.name : { words: say('A Google Doc'), table: say('A Google Sheet'), slides: say('Google Slides') }[f.kind] ?? say('A file in Google Drive'));
  const aboutFile = (f) => [f.from ?? say('Your team'), f.when, f.site].filter(filled).join(' · ');
  /** The photo itself when Soba saved it. Before that, and for all other files, a small sign. */
  const look = (f) => { const paint = known.photos?.get(f.id); return paint ? h('canvas', { class: 'thumb', key: 'photo', role: 'img', 'aria-label': fileName(f), born: paint }) : fileSign(f.kind); };
  async function fetchPhoto(f) {
    const photos = (known.photos ??= new Map());
    wanted.add(f.id);
    if (!f.drive || photos.has(f.id) || !['photo', 'other'].includes(f.kind)) return;
    photos.set(f.id, null); // On its way.
    const small = await (oneByOne = oneByOne.then(() => smallCopy(f.id, photos)).catch(() => null)); // One that doesn't open never stops the next one.
    if (known.photos !== photos) return; // You signed out while it came: then nothing of it stays.
    if (small === undefined) photos.delete(f.id); // No net? Then the page asks again next time.
    if (small === null) { photos.set(f.id, false); update(); } // Google shows it to you, but not to Soba.
    if (!small) return;
    photos.set(f.id, (canvas) => { canvas.width = small.width; canvas.height = small.height; canvas.getContext('2d').drawImage(small, 0, 0); });
    update();
  }
  /** One after the other, so a slow net has only one thing to do, and five big photos never need 500 MB at once. You went to another card meanwhile? Then the ones that still wait are skipped, and they come when you're back. */
  let oneByOne = Promise.resolve(), wanted = new Set();
  /** Only what you see stays. A big photo needs about 100 MB while it opens. */
  async function smallCopy(id, photos) {
    if (!wanted.has(id)) return undefined;
    const blob = known.photos === photos ? await store.photo(id) : null;
    if (!blob || known.photos !== photos) return blob && null;
    const pic = await createImageBitmap(blob);
    try {
      const k = Math.min(1, 1200 / Math.max(pic.width, pic.height)), small = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(pic.width * k)), height: Math.max(1, Math.round(pic.height * k)) });
      small.getContext('2d').drawImage(pic, 0, 0, small.width, small.height);
      return small;
    } finally { pic.close(); }
  }
  async function shareFile(f) {
    if (navigator.share) { try { await navigator.share({ title: fileName(f), url: f.url }); store.say(say('Only people who may see the file can open it.'), 6); } catch { /* You closed the window. */ } return; }
    try { await navigator.clipboard.writeText(f.url); store.say(say('The link is copied. Only people who may see the file can open it.'), 6); } catch { store.say(say('Copying didn’t work.')); }
  }
  /** The files that a text talks about, each on a small card. A photo that Soba saved shows itself there. */
  const fileCards = (text, how) => { const all = filesIn(text, how).filter((f) => f.id !== store.sheetID); return all.length > 0 && h('div', { class: 'filecards', key: `cards-${all[0].id}` }, all.map(fileCard)); };
  const fileCard = (f) => { const all = files().find((x) => x.id === f.id) ?? f; fetchPhoto(all); return h('button', { type: 'button', key: `file-${f.id}`, class: 'card filecard', onclick: () => openFile(all) }, look(all), h('span', { class: 'title' }, fileName(all)), icon('go', 'end')); };
  let since = 0, aside = false;
  /** One photo or file in its little window: the photo first, then its name and what you can do with it. A tap next to it closes it, and so do Esc, the browser's Back and the x. */
  function fileWindow(old) {
    const f = files().find((x) => x.id === old.id) ?? old, note = store.toast && !store.toast.undo && store.toast.text;
    fetchPhoto(f);
    const shut = () => { if (!shutting) { shutting = true; back(); } }; // Two quick taps never go back two pages.
    const next = (e) => { // Is it next to the window? The dark around it belongs to the window, see `.onefile::before`.
      const r = e.currentTarget.getBoundingClientRect(); return e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
    };
    const door = (href, picture, words) => h('a', { class: 'act', href, target: '_blank', rel: 'noopener noreferrer' }, icon(picture), words);
    return h('dialog', { key: `file-${f.id}`, class: known.photos?.get(f.id) ? 'onefile photo' : 'onefile', 'aria-labelledby': 'file',
      onpointerdown: (e) => { aside = next(e) && e.timeStamp - since > 350; }, onclick: (e) => { if (aside && next(e)) shut(); }, // The second tap of a double tap, or a mouse that only ends up there, doesn't close it.
      oncancel: (e) => { e.preventDefault(); shut(); }, onclose: (e) => { if (e.target.isConnected) shut(); }, born: (el) => { since = performance.now(); aside = false; el.showModal(); }, leave: (el) => el.close() }, // Closed like this, the keyboard goes back to where it was.
      h('div', { class: 'inside' }, look(f), h('h2', { id: 'file', tabindex: -1, autofocus: true }, fileName(f)), h('p', { class: 'soft' }, aboutFile(f)),
        f.url && f.kind === 'photo' && known.photos?.get(f.id) === false && h('p', { class: 'soft', key: 'closed' }, say('Soba can’t show this photo here. Tap “Open” to see it.')),
        f.url && h('div', { class: 'acts' }, door(f.url, 'open', say('Open')), f.get && door(f.get, 'down', say('Download')), h('button', { type: 'button', class: 'act', onclick: () => shareFile(f) }, icon('share'), say('Share'))),
        h('p', { class: 'quiet', role: 'status' }, note || !f.url && say('This is made-up data, so the file isn’t saved.'))),
      h('button', { type: 'button', class: 'round', 'aria-label': say('Close'), onclick: shut }, icon('close')));
  }
  function room(name) {
    if (name === 'files') { const list = files(), n = shown.files ?? 40; return { name: say('Files'), content: () => (list.length ? [
      rows(list.slice(0, n).map((f) => h('button', { type: 'button', key: f.id, class: 'row filerow', onclick: () => openFile(f) }, look(f), h('span', { class: 'lines' }, h('span', { class: 'title' }, fileName(f)), h('span', { class: 'state' }, aboutFile(f))), icon('go', 'end')))),
      list.length > n && button(say('Show older'), () => { shown.files = n + 40; update(); }),
    ] : h('div', { class: 'clear plain-bowl' }, bowl(mood()), h('p', { class: 'big' }, say('No files yet!')), h('p', { class: 'soft' }, say('Add one with the + on Home. Files from your AIs show up here, too.')))) }; }
    if (name === 'invite') return { name: say('Invite an AI'), content: inviting };
    if (name === 'rules') return { name: say('New rules'), content: rulesPage };
    if (name === 'book') return book();
    if (name === 'bros') return { name: say('The bros'), content: () => (!store.data.bros.length ? firstBro() : [rows(store.data.bros.map((b) => h('article', { class: 'bro', key: b.name }, face(color(b.name), !filled(b.now)),
      h('h2', {}, b.name), h('p', { class: filled(b.now) ? 'busy' : 'soft' }, filled(b.now) ? linked(b.now) : say('Free right now')), filled(b.role) && fold(`bro-${b.name}`, b.role)))), store.isDemo && quiet(say('They’re only made up here. Soba works with the real ones, but it isn’t made by OpenAI, Anthropic or Google.')), link(say('Invite an AI'), 'open', () => open({ room: 'invite' }), { class: 'plain wide' })]) };
    if (name === 'help') return { name: say('How Soba works'), content: () => [rows(helpText().map(([title, text]) => h('article', { class: 'help', key: title }, h('h2', {}, title), h('p', {}, text)))),
      h('a', { class: 'plain wide', key: 'faq', href: 'https://github.com/fernsugi/soba/blob/main/docs/faq.md', target: '_blank', rel: 'noopener noreferrer' }, icon('open'), say('More questions?'))] };
    if (name === 'custom') return { name: say('Custom'), content: () => (store.data.custom.length ? [ // Your wishes on top of Soba, in the same order as in the sheet, each on a card of its own. You only look: a helper writes them down.
      store.data.custom.map((w) => h('article', { class: 'card wish', key: w.row }, topping(w.row), h('h2', {}, linked(w.text)))),
      quiet(say('Your team does it your way. Want to change something? Just ask on Home.')),
    ] : h('div', { class: 'clear plain-bowl' }, bowl(mood()), h('p', { class: 'big' }, say('Plain noodles so far!')), h('p', { class: 'soft' }, say('Want Soba your way? Just ask on Home, like “Call me Captain” or “Short answers, please”.')))) };
    const q = (finds.bin ?? '').trim(), n = shown.bin ?? 40, all = store.data?.bin ?? [], kinds = KINDS.filter((k) => all.some((b) => b.kind === k)), kind = kinds.includes(finds.kind) ? finds.kind : null;
    const list = all.filter((b) => (!kind || b.kind === kind) && (!q || b.matches(q))).reverse();
    const chip = (k) => h('button', { type: 'button', key: k ?? '', 'aria-pressed': String(k === kind), onclick: () => { finds.kind = k; shown.bin = 40; update(); } }, h('span', {}, k ? kindNames()[KINDS.indexOf(k)] : say('All')));
    return { name: say('Bin'), tool: bookmaker(), none: !all.length, some: list.length, content: () => [ // Everything that's finished, newest first. Only titles here: tap one to read it all.
      all.length ? search('bin') : quiet(say('Bin is empty.')),
      kinds.length > 1 && h('div', { class: 'chips', role: 'group', 'aria-label': say('What to show') }, [null, ...kinds].map(chip)),
      tooLong('Bin'),
      all.length > 0 && !list.length && quiet(say('Nothing in Bin matches that.')),
      list.length > 0 && rows(list.slice(0, n).map((b) => row({
        key: b.row, id: `bin-${b.row}`, symbol: b.item ? SYMBOL[b.item.tab] : 'bin', title: named(b, b.item?.tab), state: [b.label, when(b.time)].filter(filled).join(' · '),
        more: !q || has(b.title, q) ? null : around(bare(b.words), q) ?? around(b.words, q), onclick: () => open({ old: b }),
      }))),
      list.length > n && button(say('Show older'), () => { shown.bin = n + 40; update(); }),
    ] };
  }
  /** The little book at the top right of Bin, and of your Book. Small and out of the way: it only asks your AIs, and it says first what happens. An empty Bin has nothing for a Book yet. */
  const bookmaker = () => store.data?.bin.length > 0 && [store.data.bookOnItsWay ? say('Your Book is on its way') : say('Make my Book'), 'newbook', () => { dialog = 'book'; update(); }];
  /** Your little library: chapters, and short pages inside. You read, the helpers write. */
  function book() {
    const all = store.data?.book ?? [], list = store.data?.chapters(finds.book) ?? [], make = bookmaker();
    return { name: say('Book'), tool: make, none: !all.length, some: list.length, content: () => (all.length ? [
      all.length > 6 && search('book'),
      !list.length && quiet(say('Nothing in your Book matches that.')),
      list.map((c) => [heading(c.name), rows(c.pages.map((p) => h('button', { type: 'button', key: p.row, class: 'row slim', 'aria-current': here === `leaf-${p.row}` ? 'true' : null, onclick: () => open({ leaf: p }) },
        h('span', { class: 'lines' }, h('span', { class: 'title' }, bare(p.title)), filled(hint(p.text)) && h('span', { class: 'state one' }, hint(p.text))), icon('go', 'end'))))]),
    ] : h('div', { class: 'clear plain-bowl' }, bowl(mood()), h('p', { class: 'big' }, say('No pages yet!')), h('p', { class: 'soft' }, store.data.bookOnItsWay ? say('Your AIs are writing it. Look again a bit later.') : say('Your AIs keep the good parts here, short and tidy.')),
      make && !store.data.bookOnItsWay && h('p', { class: 'soft' }, say('Want one now? Tap the little book at the top.')))) };
  }
  /** One page of your Book. If a helper just made it better, you see the newest words. */
  function leaf({ leaf: old }) {
    const p = store.data?.book.find((x) => x.title === old.title && x.chapter === old.chapter) ?? old;
    return { content: () => h('article', { class: 'read' }, h('div', { class: 'top' }, tag(p.chapter), big(p.title), filled(p.from) && h('p', { class: 'time' }, p.from)), part(null, p.text)) };
  }

  /** A new sheet has no helpers yet. */
  const firstBro = () => h('div', { class: 'clear plain-bowl' }, bowl(mood()), h('p', { class: 'big' }, say('Nobody here yet!')), h('p', { class: 'soft' }, say('Your AIs show up here, one little face for each.')), button(say('Invite an AI'), () => open({ room: 'invite' }), 'gold'));
  const firstStep = () => h('article', { class: 'card focus', key: 'first' }, h('p', { class: 'big' }, say('Your sheet is ready! 🎉')), h('p', { class: 'words' }, say('Now invite your first AI. It joins with a few words from you.')), button(say('Copy the words'), () => { copyInvite(); open({ room: 'invite' }); }, 'gold')); // One tap copies the words and shows what to do with them.
  const sheetLink = () => (store.isDemo ? say('(the link to your own sheet)') : `https://docs.google.com/spreadsheets/d/${store.sheetID}/edit`);
  /** The words that bring a new AI to your sheet. */
  async function copyInvite() { try { await navigator.clipboard.writeText(invite(sheetLink())); store.say(say('Copied! Paste it in your AI’s chat.'), 6); } catch { store.say(say('Copying didn’t work. Mark the words below and copy them.'), 6); root.querySelector('.greeting')?.setAttribute('open', ''); } }
  function inviting() {
    const words = () => say('Tap “Copy the words” below. Paste them there.');
    const apps = [
      ['Claude Code', '', [say('Open Claude. Go to Connectors. Connect Google Sheets.'), say('Change nothing else there. Claude may ask you before it writes. Is it your Soba sheet? Then tap “Allow”.'), [say('Now click “Code”, at the top of the list on the left. Open a new chat there. Pick “Auto”. Use this chat only for Soba.'), [say('It asks where? Pick “Local”. It wants a folder? Make a new, empty one.'), say('No “Code”, or it wants a paid plan? Take “Another app” below.'), say('No “Auto”, or it’s gray? That’s okay, Claude just asks more.')].map((l) => h('p', { class: 'soft' }, l))], words(), say('Look in Hall. Does your helper say hi? It works! 🎉'), say('In the same chat, type /loop 30m and its name, like: /loop 30m Mochi')],
        say('Keep the chat open and your computer on. You’re away? Then it waits for you. After 30 days, the /loop ends. Then type it again.'), say('Too many questions? You can set “Always allow”, for Google Sheets only. But then Claude can change every sheet it can open, and even delete a tab, without asking you. “Auto” looks out for risky steps, but it can miss one. We tell your AI to ask you before it sends, shares, deletes or pays. That’s a house rule, not a lock.')],
      ['ChatGPT', '', [say('Connect Google Sheets, if your ChatGPT has it.'), say('Open your helper’s chat. No helper yet? Open a new chat.'), words(), say('Write: “Check my Soba sheet every 30 minutes, if you can.”')], say('Your computer can sleep. Not every account has the same timer.')],
      ['Muse', '', [say('Open Settings, then Connectors. Connect Google Sheets.'), say('Open a new chat.'), words(), say('Write: “Check my Soba sheet every 15 minutes.”')], say('Your computer can sleep.')],
      ['Antigravity (Gemini)', say('You don’t need Turbo: it can run everything and open every file, without asking.'), [say('Click Plugins, then Marketplace. Click + next to Google Sheets. Sign in with Google.'), say('Open a new chat.'), words(), say('Does it ask to write in your sheet? Read it. Is it your Soba sheet? Then you can say yes.'), say('Type: /schedule every 30 minutes, check my Soba sheet')], say('Keep Antigravity and your computer on.')],
      [say('Another app'), '', [say('Can your app open Google Sheets? Connect it.'), say('Open a new chat.'), words(), say('Ask it: “Can you check my Soba sheet every hour?”')], say('It can’t? Just write “Check my Soba sheet” when you want.')],
    ];
    const fold = (key, name, group, ...inside) => h('details', { key, class: group ? 'fold' : 'fold greeting', name: group }, h('summary', { class: 'row slim' }, h('span', { class: 'title' }, name), icon('go', 'end')), h('div', { class: 'inside' }, inside)); // The browser opens and closes these by itself, one app at a time.
    return [h('h2', { key: 'which', class: 'which' }, say('Which app do you have?')),
      h('div', { key: 'apps', class: 'card rows' }, apps.map(([name, first, steps, ...last], i) => fold(`app${i}`, name, 'app', first && h('p', {}, first), h('ol', { class: 'steps' }, steps.map((s) => h('li', {}, s))), last.map((l) => h('p', { class: 'soft' }, l))))),
      button(say('Copy the words'), copyInvite, 'gold'),
      h('div', { key: 'read', class: 'card rows' }, fold('words', say('See the words'), null, h('p', { class: 'words' }, invite(sheetLink()))))];
  }
  const big = (title, how) => h('h1', { class: title.length > 90 ? 'title long' : 'title', tabindex: -1 }, linked(title, false, how));

  /** One finished item, to read again. Nothing here can be changed. With `store.trash`, you can delete it. */
  function binned({ old }) {
    const it = old.item, tab = it?.tab, w = it?.signed(names()), c = w?.cells ?? [], how = { exact: tab === 'Draft' };
    const parts = { In: [[say('Why'), wordsOnly(c[1] ?? '')], [say('How'), wordsOnly(c[2] ?? '')]], Out: [], Draft: [[say('Where'), c[0], how], [say('Words'), c[2], how], [say('Why'), c[3]]], Task: [[say('Status'), label(c[2])], [say('Priority'), label(c[1])], [say('Until'), c[3]]] };
    return { tool: store.trash && [say('Delete'), 'trash', () => { dialog = { old }; update(); }], content: () => h('article', { class: 'read' },
      h('div', { class: 'top' }, old.label && tag(old.label), tab === 'Out' ? you(asked(`old-${old.row}`, wordsOnly(old.title, true)), fileCards(c[0], { own: store.isDemo })) : [it && tab !== 'Task' && by(w.name), big(tab === 'In' && w.name ? c[0].trim() : old.title, how)], h('p', { class: 'time' }, when(old.time))),
      it ? [parts[tab].map((p) => part(...p)), tab === 'Out' && [answers(c[1]), fileCards(c[1])], tab === 'In' && fileCards(c.slice(0, 3).join('\n')), tab === 'Task' && filled(c[4]) && h('div', { class: 'part voice' }, by(w.name), h('p', { class: 'words' }, linked(c[4], true))),
        tab !== 'Task' && filled(it.said) && youSaid(it)] : part(null, old.text.replaceAll(' | ', '\n\n'))) };
  }

  /** Everything about one item, with the typing bar at the bottom. */
  function itemPage(page) {
    const now = store.data?.items[page.item.tab].find((i) => i.id === page.item.id);
    // You were changing something, and a helper has read or answered it by now? Then a changed reply goes on as a new one. A changed request comes back as a note.
    // There's a newer reply, maybe from your phone? Then you see that one first, and your change comes back as a note. It never lands on top of words you haven't seen.
    const read = now && !filled(now.said), late = now?.answered, newer = now && !read && filled(page.item.said) && now.said !== page.item.said;
    if ((edit === 'reply' && (read || newer)) || (edit === 'request' && late)) edit = null;
    // Half words you typed: a helper made the draft better? They move along. It's gone, or a letter to someone else now? They come back as a note.
    const same = now && (now.tab !== 'Draft' || !filled(page.item.cells[1]) || now.cells[1] === page.item.cells[1]);
    if (store.data) for (const start of ['', 'edit-reply-', 'edit-request-']) {
      const old = page.item.box(start), words = store.word(old), seen = store.saw(old), shelf = shelves.get(old), files = shelf?.files.length > 0, next = same && !(late && start === 'edit-request-') && !(newer && start === 'edit-reply-') && now.box(read && start === 'edit-reply-' ? '' : start);
      if (!(words || files) || next === old) continue;
      store.setWord(old, ''); shelves.delete(old);
      if (next && !store.word(next) && !shelves.get(next)?.files.length) { if (words) store.setWord(next, words); if (seen) store.setSaw(next, seen); if (files) shelves.set(next, shelf); } else queueMicrotask(() => giveBack(words, shelf));
    }
    if (now) page.item = now; // The last version stays on the page, even if a helper tidies the item away while you read.
    const it = page.item, w = it.signed(names()), c = w.cells, how = { exact: it.tab === 'Draft' }; live = now ?? null; // What you send is shown just as it goes out.
    const bin = () => { store.finish(it); leave(it); }, next = () => leave(it);
    const small = (what) => link(say('Edit'), 'pencil', () => { edit = what; update(); });
    const pick = (name, value, list, change) => h('label', { class: 'pick' }, h('span', {}, name), h('span', { class: 'value' }, filled(value) ? label(value) : say('Not set'), icon('choose')),
      h('select', { value, onchange: (e) => { if (e.target.value !== value) store.setTask(it, { [change]: e.target.value }); } }, [...new Set([...list, value])].map((v) => h('option', { key: v, value: v }, filled(v) ? label(v) : say('Not set')))));
    const content = () => h('article', { class: 'read', key: it.look, born: calm },
      h('div', { class: 'top' }, (it.tab !== 'Task' || !live) && tag(it.state, it.needsYou),
        it.tab === 'Out' ? you(asked(`ask-${it.id}`, wordsOnly(it.title, true)), fileCards(c[0], { own: store.isDemo }), !it.answered && live && !edit && small('request')) : [it.tab !== 'Task' && by(w.name), big(it.tab === 'In' && w.name ? c[0].trim() : it.title, how)]),
      it.tab === 'In' && [part(say('Why'), wordsOnly(c[1])), part(say('How'), wordsOnly(!w.name && live ? it.how : c[2]))],
      it.tab === 'Out' && [answers(live ? it.how : c[1]), fileCards(c[1])],
      it.tab === 'In' && fileCards(c.slice(0, 3).join('\n')),
      it.tab === 'Draft' && [part(say('Where'), c[0], how), filled(c[2]) && h('p', { class: 'card letter words' }, linked(c[2], true, how)), part(say('Why'), c[3])],
      it.tab === 'Task' && [live && h('div', { class: 'card picks' }, pick(say('Status'), c[2], STATUSES, 'status'), pick(say('Priority'), c[1], [...PRIORITIES, ''], 'priority')), part(say('Until'), c[3]),
        filled(c[4]) && h('div', { class: 'part voice' }, by(w.name), long(`note-${it.id}`, c[4]))],
      it.tab !== 'Task' && filled(it.said) && youSaid(it, live && !it.sending && !edit && small('reply')),
      live && h('div', { class: 'buttons' }, openApp(it), it.quick.length > 0 && quick(it, next),
        // The answer asks you something? Then its answers are the buttons. “Move to Bin” stays in the menu.
        it.tab === 'Out' && it.needsYou && !it.quick.length && button(say('All done'), bin, 'gold'),
        it.tab === 'Draft' && it.needsYou && [sendIt(it, next), !filled(c[1]) && quiet(noName())],
        it.done && button(say('Move to Bin'), bin),
        // Maybe your AI's chat is closed, or it forgot to tidy up. A draft stays: it may not be sent yet.
        store.waited(it) > 0 && [quiet(say('Nothing has happened here for {days}. Is your AI’s chat still open?', { days: days(store.waited(it)) })), it.tab !== 'Draft' && button(say('Move to Bin'), bin)]));
    const stop = () => { edit = null; update(); };
    let bar = null;
    if (!store.data) bar = null; // The page says why.
    else if (!live) bar = h('p', { class: 'late' }, say('This one was changed or moved to Bin.'));
    else if (edit === 'reply') bar = talk({ key: it.box('edit-reply-'), place: it.box('edit-reply-', 1), look: it.look, hint: say('Your reply'), name: say('Save your reply'), start: it.said, editing: say('Change your reply'), cancel: stop, send: (words, away, all) => reply(it, words, away ? null : () => { edit = null; }, all) });
    else if (edit === 'request') bar = talk({ key: it.box('edit-request-'), hint: say('Your request'), name: say('Save your request'), start: c[0], editing: say('Change your request'), cancel: stop, send: async (words, away, all) => {
      if (!away) edit = null; // You're on another page by now? Then that one stays as it is.
      const saving = store.rewrite(it, words, all);
      page.item = Object.assign(Object.create(Object.getPrototypeOf(it)), { tab: it.tab, col: it.col, cells: [words.trim(), ...c.slice(1)] }); // Same page, new words.
      update();
      const ok = await saving;
      if (!ok) { page.item = it; update(); }
      return ok;
    } });
    else if (it.tab !== 'Task' && !filled(it.said) && (it.tab !== 'Out' || it.answered)) bar = talk({ key: it.box(), place: it.box('', 1), look: it.look, hint: it.tab === 'Draft' ? say('Ask for a change') : say('Your reply'), name: it.tab === 'Draft' ? say('Send your change') : say('Send your reply'), focus: page.typing, send: (words, away, all) => reply(it, words, away ? null : next, all) });
    return { content, bar, menu: live && [[say('Move to Bin'), 'bin', bin]] };
  }

  // MARK: the page around everything

  const mood = () => (store.problem ? 'asleep' : (store.data?.needs ?? 1) === 0 ? 'resting' : 'happy');
  /** Always exactly one line, whatever happens. */
  function status() {
    const time = store.updated?.toLocaleTimeString(language === 'en' ? [] : language, { hour: 'numeric', minute: '2-digit' }) ?? '', off = !!store.problem;
    const words = store.isDemo ? say('Made-up helpers and data') : !store.data ? (off ? say('Not open now') : say('Opening the sheet')) : store.paused ? say('Paused, from {time}', { time }) : store.saving ? say('Saving…') : off ? say('Offline, from {time}', { time }) : say('Up to date, {time}', { time });
    return h('p', { class: off || store.saving ? 'status gold' : 'status' }, words);
  }
  const loading = () => h('div', { class: 'loading', key: 'loading' }, bowl(store.problem ? 'asleep' : 'happy'), h('p', { class: 'soft' }, store.problem || say('Warming up the broth…')),
    store.problem && [store.paused ? button(say('Go on'), () => store.goOn(), 'gold') : button(say('Try again'), () => store.refresh()), signOut()]);

  /** Things to do with this page: one small button, or a menu. */
  const tools = (page) => (page.tool ? h('button', { type: 'button', class: 'round', 'aria-label': page.tool[0], title: page.tool[0], onclick: page.tool[2] }, icon(page.tool[1])) : page.menu && h('div', { class: 'menu', key: 'menu' }, h('button', { type: 'button', class: 'round', 'aria-label': say('More choices'), 'aria-expanded': String(menu), onclick: () => { menu = !menu; update(); } }, icon('dots')),
    menu && h('div', { class: 'choices' }, page.menu.map(([label, symbol, act, off]) => h('button', { type: 'button', disabled: off, onclick: () => { menu = false; act(); } }, label, icon(symbol))))));

  /** One part of the screen: what's on top, the part that scrolls, and a box at the bottom. */
  function pane(page, key, { as = 'main', look = way, top, free, note = true, named = !DESK.matches } = {}) {
    const keepScroll = (el) => { el.place = key; el.scrollTop = scrolls.get(key) ?? 0; };
    const along = free && LOW.matches; // On a low page the title moves along with the words, so there's room to read.
    return h(as, { class: `page ${look}`, key }, !along && top, note && toast(free && !along),
      h('div', { class: 'scroll', key: 'scroll', born: keepScroll, ...(DESK.matches && { tabindex: 0, role: 'region', 'aria-label': page.title ?? page.name ?? say('The one you read') }) }, along && top, // Without a mouse the arrow keys move it.
         h('div', { class: 'column' }, named && page.name && store.data && h('h1', { class: 'name', tabindex: -1 }, page.name), store.data ? page.content() : loading())),
      page.bar && h('div', { class: 'bar', key: 'bar' }, h('div', { class: 'column' }, page.bar)));
  }
  const over = (page) => h('header', { class: 'header over' }, h('button', { type: 'button', class: 'round', 'aria-label': say('Back'), onclick: back }, icon('back')), tools(page));

  function main() {
    live = null;
    const pages = below(), tops = shelf(), read = pages.length > tops.length ? pages.at(-1) : null, desk = DESK.matches;
    const at = tops.at(-1)?.room ?? (desk && place.tab === 'more' ? 'bin' : place.tab);
    const reading = (p) => (p.old ? binned(p) : p.leaf ? leaf(p) : itemPage(p)), name = (p) => (p.old ? `bin-${p.old.row}` : p.leaf ? `leaf-${p.leaf.row}` : p.item.id);
    const list = () => ({ home, hall, tasks, more }[at]?.() ?? room(at));
    here = null;
    if (!desk) {
      const key = [place.tab, ...pages.map((p) => p.room ?? (p.item ? `${p.item.tab}-${p.item.col}` : name(p)))].join('/'), page = read ? reading(read) : list();
      return [pane(page, key, { free: !!page.title, top: page.title ? h('header', { class: 'header' }, h('div', {}, h('h1', { tabindex: -1 }, page.title), status()),
        h('span', { class: page.big || !store.data ? 'mood off' : 'mood' }, bowl(mood()))) : over(page) }), tabs()];
    }
    const titled = (page) => h('header', { class: 'header' }, h('div', {}, h('h1', { tabindex: -1 }, page.title ?? page.name)), tools(page));
    const page = list();
    if (!WIDE.matches || !store.data || page.none || !['home', 'tasks', 'bin', 'book'].includes(at)) { // The menu and one page.
      const one = read ? reading(read) : page, inside = read || tops.length > 1;
      return [side(tops[0]?.room ?? at), pane(one, read ? `read-${name(read)}` : `one-${at}`, { free: !inside && !one.tool, top: inside ? over(one) : titled(one), named: inside })];
    }
    let open = read;
    if (!open && page.first) { // The first thing for you is open already.
      if (auto?.item.id !== page.first.id) { auto = { item: page.first }; edit = null; }
      open = auto;
    }
    here = open && name(open);
    const right = open ? reading(open) : { content: () => (page.alone ? firstStep() : h('div', { class: 'clear', key: 'clear' }, bowl(mood()), at === 'home' ? [h('p', { class: 'big' }, say('Nothing needs you')), h('p', { class: 'soft' }, say('Enjoy your noodles.'))]
      : page.some !== 0 && h('p', { class: 'soft' }, say('Pick one on the left.')))) };
    return [side(at), pane(page, `list-${at}`, { as: 'section', look: 'list', top: titled(page), note: false }),
      pane(right, open ? `read-${here}` : `none-${at}`, { look: 'reading', note: false, top: h('header', { class: 'header over' }, toast(), (right.menu || (right.tool ? [right.tool] : [])).map(([label, symbol, act]) => link(label, symbol, act))) })];
  }

  const things = (n) => (n === 1 ? say('1 thing for you') : say('{n} things for you', { n }));
  /** Home has a small number on it. Someone who hears the page gets the whole story: “Home, 3 things for you”. */
  const spoken = (id, name) => (id === 'home' && store.data?.needs > 0 ? `${name}, ${things(store.data.needs)}` : null);
  const tabs = () => h('nav', { class: 'tabs', key: 'tabs' }, tabsText().map(([id, name]) => h('button', { type: 'button', key: id, 'aria-label': spoken(id, name), 'aria-current': place.tab === id ? 'page' : null, onclick: () => tapTab(id) },
    h('span', { class: 'pic' }, icon(id), id === 'home' && store.data?.needs > 0 && h('span', { class: 'badge' }, store.data.needs)), h('span', { class: 'name-tag' }, name))));
  const last = {};
  function tapTab(id) {
    if (id === place.tab) { if (place.pages.length) go({ tab: id, pages: [] }, 'back'); else root.querySelector('.scroll').scrollTo({ top: 0, behavior: 'smooth' }); return; }
    last[place.tab] = place.pages;
    go({ tab: id, pages: last[id] ?? [] }, 'side');
  }
  /** The menu on a computer: every page is one click away. */
  function side(at) {
    const line = (id, name, symbol, count, look) => h('button', { type: 'button', key: id, class: look, 'aria-label': spoken(id, name), 'aria-current': at === id ? 'page' : null, onclick: () => walk(id, at) }, icon(symbol), h('span', { class: 'title' }, name), count);
    return h('nav', { class: 'side', key: 'side' }, h('p', { class: 'brand' }, bowl(mood()), 'Soba'),
      tabsText().slice(0, 3).map(([id, name]) => line(id, name, id, id === 'home' && store.data?.needs > 0 && h('span', { class: 'badge' }, store.data.needs))),
      rooms().map(([id, name, symbol], i) => line(id, name, symbol, many(id) > 0 && h('span', { class: 'soft' }, many(id)), i ? '' : 'apart')),
      h('div', { class: 'below' }, status(), lastLine()));
  }
  function walk(id, at) {
    if (id === at && place.pages.length <= shelf().length) { root.querySelector('.scroll').scrollTo({ top: 0, behavior: 'smooth' }); return; }
    go(rooms().some(([r]) => r === id) ? { tab: 'more', pages: [{ room: id }] } : { tab: id, pages: [] }, 'side');
  }
  const message = (text, label, onclick, off) => h('div', { class: label ? 'toast act' : 'toast', key: label ?? 'toast' }, h('span', {}, text), label && h('button', { type: 'button', class: 'pill', disabled: off, onclick }, label));
  /** A message comes from the top, where you look first, and away from the buttons, so nobody taps Undo by accident. It takes the title's place for a moment, or waits just under “Back”. While Google waits for you, its button stays there. Nothing on the page yet? Then the page says it in the middle. */
  function toast(free) {
    const t = store.toast, stays = store.paused && store.data && !t?.undo;
    return h('div', { class: `toasts${free ? ' high' : ''}${stays ? ' stay' : ''}`, key: 'toasts', role: 'status' }, stays ? message(t?.text ?? store.problem, say('Go on'), () => store.goOn(), store.signingIn) : t && message(t.text, t.undo && say('Undo'), () => store.undo()));
  }

  /** Three doors: your own sheet, a fresh one, or made-up words. */
  function welcome() {
    const again = store.sheetID, google = store.google.ready, off = store.signingIn || store.leaving;
    const inside = (picture, name, words) => [h('span', { class: 'pic', 'aria-hidden': 'true' }, picture), h('span', { class: 'lines' }, h('strong', {}, name), words && h('span', {}, words))];
    const door = (picture, name, onclick, { gold, disabled = false, words } = {}) => h('button', { type: 'button', key: name, class: gold ? 'door gold' : 'door', disabled, onclick }, inside(picture, name, words));
    const look = (more) => door('👀', say('Just look around'), () => store.openDemo(), { disabled: store.leaving, ...more });
    const privacy = () => h('a', { href: 'privacy.html' }, say('Your privacy'));
    const problem = store.problem && h('p', { class: 'problem', role: 'alert' }, store.problem);
    // Not set up yet? Then there is no shut door, but a way that works today.
    if (!google) return h('main', { class: 'welcome', key: 'welcome' }, h('div', { class: 'hello' }, bowl('happy', 'cream'), h('h1', { tabindex: -1 }, 'Soba'), h('p', {}, say('Your team, your sheet,\none warm bowl.'))),
      h('div', { class: 'start' }, problem, look({ gold: true, words: say('Made-up words. No sign-in, and nothing is saved.') }),
        h('a', { key: 'by hand', class: 'door', href: 'https://github.com/fernsugi/soba#like-it-make-it-yours-in-three-bites-' }, inside('🌱', say('Start by hand'), say('Put the blank sheet in your own Google Drive.'))),
        h('p', { class: 'soft' }, say('Signing in with Google isn’t open here yet.'), ' ', privacy())));
    const mine = door('🍜', off ? say('One moment…') : say('Open my Soba'), () => store.signIn(), { gold: again, disabled: off });
    // Few words: one made-up question with its answer shows what your helpers do. Google wants to read here what Soba is, and why it needs a sheet.
    return h('main', { class: 'welcome', key: 'welcome' }, h('div', { class: 'hello' }, bowl('happy', 'cream'), h('h1', { tabindex: -1 }, 'Soba'), h('p', { class: 'what' }, say('Your AI team, in your Google Sheet')),
      h('figure', { class: 'sample', 'aria-label': say('An example') }, h('p', { class: 'mine' }, say('What’s for dinner?')), h('p', { class: 'theirs' }, face(0), h('span', {}, say('Fried rice! 🍳 10 minutes.'))))),
    h('div', { class: 'start' }, problem, again ? mine : look({ gold: true }),
      again && door('📄', say('Pick another sheet'), () => store.signIn({ another: true }), { disabled: off }),
      door('🌱', say('Start new'), () => store.signIn({ fresh: true }), { disabled: off }), again ? look() : mine,
      h('p', { class: 'soft' }, h('strong', {}, say('Soba is free. Your AI app may cost money.')), h('br'), say('Soba opens only your own sheet, to show it and save your words.'), ' ', privacy())));
  }

  /** Little windows that ask or tell one thing. */
  function windows() {
    const shut = () => { dialog = null; update(); }, title = (words) => h('h2', { id: 'asks', tabindex: -1, autofocus: true }, words); // You start at the title, never on a button. It's the window's name, too.
    if (store.notice && !store.isTyping) return box('notice', () => store.seen(), title(say('One thing to check')), h('p', {}, store.notice), button(say('OK'), () => store.seen(), 'gold'));
    if (dialog === 'book') return store.data?.bookOnItsWay ? box('book', shut, title(say('Your Book is on its way 📖')), h('p', {}, say('Your AIs are writing it. Look again a bit later.')), button(say('OK'), shut, 'gold'))
      : box('book', shut, title(say('Make your Book? 📖')), h('p', {}, say('Your AIs write the good parts of Hall and Bin in your Book. Then the old rows move to the Freezer, a hidden tab in your sheet. Nothing gets deleted.')),
        button(say('Make my Book'), () => { dialog = null; store.makeBook(); }, 'gold'), button(say('Not now'), shut));
    if (dialog?.old) return box('wipe', shut, title(say('Delete this from Bin for good?')), filesIn(dialog.old.text).length > 0 && h('p', {}, say('Photos and files stay in your Drive.')), button(say('Delete'), () => wipe(dialog.old), 'red'), button(say('Keep it'), shut));
    if (dialog !== 'leave') return null;
    const files = [...shelves.values()].flatMap((k) => k.files), words = store.unsentWords.join('\n\n'), leave = () => { dialog = null; store.leave(); update(); };
    const copy = async (e) => { try { await navigator.clipboard.writeText(words); leave(); } catch { e.target.textContent = say('Copying didn’t work'); } };
    return box('leave', shut, title(store.isDemo ? say('Close the made-up data?') : say('Sign out of Google here?')),
      words && h('p', {}, say('You didn’t send this yet, and signing out forgets it:\n\n“{words}”', { words: short(words, 160, 4) ?? words })),
      !store.isDemo && files.length > 0 && h('p', {}, say('These files aren’t sent yet, and signing out forgets them: {names}', { names: files.map((f) => f.file.name).join(', ') })),
      words && button(say('Copy my words and sign out'), copy, 'gold'), button(store.isDemo ? say('Close') : say('Sign out'), leave, 'red'), button(say('Cancel'), shut));
  }
  /** The one thing in Soba that can't come back. So it asked once, and there's no Undo after it. */
  function wipe(old) { dialog = null; store.wipe(old); leave(old); forgetOld(old); update(); }
  const box = (key, shut, ...kids) => h('dialog', { key, 'aria-labelledby': 'asks', oncancel: (e) => { e.preventDefault(); shut(); }, born: (el) => el.showModal() }, kids);

  // MARK: drawing

  let was = store.phase, whose = store.who, drawing = false, again = false;
  /** Some browsers say “the cursor left” in the middle of a drawing, when its box goes away. Then the news waits until this one is done. */
  function update() {
    if (drawing) { again = true; return; }
    drawing = true;
    try { paint(); } finally { drawing = false; }
    if (again) { again = false; update(); }
  }
  function paint() {
    root.querySelectorAll('.scroll').forEach((el) => scrolls.set(el.place, el.scrollTop)); // So you come back to the same spot.
    if (was === 'open' && (store.phase !== 'open' || store.who !== whose)) forget(); // Someone else at this computer starts fresh, too.
    was = store.phase; whose = store.who; wanted = new Set();
    const parts = store.phase === 'open' ? main() : [welcome()], look = store.phase !== 'open' ? 'app start-page' : !DESK.matches ? 'app' : parts.length > 2 ? 'app desk three' : 'app desk';
    const next = [h('div', { class: look, key: 'app' }, parts), store.phase === 'open' && store.data && onTop() && fileWindow(onTop()), windows()].filter(Boolean);
    const busy = document.activeElement !== document.body;
    draw(root, drawn, next);
    drawn = next;
    if (busy && document.activeElement === document.body) focusPage('.reading h1'); // What you just used is gone. The keyboard goes on with the next one.
    root.querySelectorAll('.quick').forEach(fit);
    if (!document.activeElement?.matches('.app textarea, .app input')) store.typing(false); // A box that went away can't say so itself.
    const here = shelves.size > 0 && store.data && store.boxes;
    if (here) for (const [key, shelf] of shelves) if (key !== 'ask' && !here.has(key)) { shelves.delete(key); if (shelf.files.length) giveBack('', shelf); } // A card went away, and no page of it was open.
    document.title = store.phase === 'open' && store.data?.needs ? `(${store.data.needs}) Soba` : 'Soba';
  }
  store.changed = update;
  history.replaceState(0, '');
  document.addEventListener('click', (e) => { if (menu && !e.target.closest('.menu')) { menu = false; update(); } });
  // A tap next to the box closes the keyboard, and your words stay in the box. On an iPhone the browser doesn't do that by itself. Moving the page isn't a tap: then no `pointerup` comes.
  document.addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse' && document.activeElement?.matches('.app textarea, .app input') && !e.target.closest('.talk, .search, button, a, input')) document.activeElement.blur(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu) { menu = false; update(); } });
  addEventListener('resize', () => root.querySelectorAll('.quick').forEach(fit));
  for (const size of [DESK, WIDE, LOW]) size.addEventListener('change', update);

  // The page is as tall as what you can see, so the box to type in sits right above the keyboard.
  const view = window.visualViewport;
  const size = () => {
    const page = document.documentElement, tall = view.height * view.scale; // Zooming in changes nothing.
    page.style.setProperty('--tall', `${tall}px`);
    page.classList.toggle('typing', page.clientHeight - tall > 120);
    if (view.scale === 1) window.scrollTo(0, 0);
  };
  view?.addEventListener('resize', size); view?.addEventListener('scroll', size);

  // On a phone, going away may be the last thing this page hears, so it saves right away. On a computer you may only look at another tab, so the Undo time goes on.
  // Coming back reads the sheet again. In between it looks every 30 seconds.
  document.addEventListener('visibilitychange', () => (document.hidden ? store.wentAway({ closing: !MOUSE.matches }) : store.cameBack()));
  // You signed out in another tab? Then this one closes, too.
  addEventListener('storage', (e) => store.elsewhere(e.key === 'soba.sheet' || e.key === null));
  addEventListener('beforeunload', (e) => { if (store.unsaved) { store.wentAway(); e.preventDefault(); } });
  setInterval(() => { if (!document.hidden && store.phase === 'open') store.quietRefresh(); }, 30000);
  update();
}
