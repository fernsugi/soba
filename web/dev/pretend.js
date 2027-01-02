// Soba with a pretend Google, for testing. Everything here is made up, and none of it is part of the real page.
import { language, speak } from '../js/words.js';
import { madeUp } from './pretend-words.js';

/** ?story opens the small story in “Just look around”, like the real page. ?lang=ko shows your new list lang/ko.json. ?words=long shows a made-up language with very long words, for the tests. */
const [kind, lang] = ['words', 'lang'].map((name) => new URLSearchParams(location.search).get(name));
if (lang) await speak([lang], [lang]);
if (kind) { const list = await (await fetch('../lang/en.json')).json(), code = kind === 'signs' ? 'ja' : 'de'; await speak([code], [code], async () => Object.fromEntries(Object.keys(list).map((s) => [s, madeUp[kind](s)]))); }
document.documentElement.lang = language;
const [{ start }, { DemoSheet }, { LookAround }, { GoogleSheets, makeSheet, net: send }, { SobaError }, { memory, Store }] = await Promise.all([import('../js/app.js'), import('../js/demo.js'), import('../js/friends.js'), import('../js/google.js'), import('../js/sheet.js'), import('../js/store.js')]);

/** A plain little window: [words on the button, answer]. */
function ask(title, choices) {
  return new Promise((ok) => {
    const w = Object.assign(document.createElement('dialog'), { className: 'pretend-window' });
    w.append(Object.assign(document.createElement('h2'), { textContent: title }));
    for (const [words, answer] of [...choices, ['Close this window', null]]) {
      w.append(Object.assign(document.createElement('button'), { type: 'button', className: 'button', textContent: words, onclick: () => { w.remove(); ok(answer); } }));
    }
    w.oncancel = () => { w.remove(); ok(null); };
    document.body.append(w);
    w.showModal();
  });
}
const net = (url, more) => send(url.replace(/^https:\/\/(sheets|www)\.googleapis\.com/, '/pretend'), more);
const stopped = () => Object.assign(new SobaError('You closed Google’s window.'), { cancelled: true });

class PretendGoogle {
  ready = true;
  who = '';
  #round = 0;
  over = false;
  async signIn({ pick = false } = {}) {
    const who = await ask('Pretend Google: who are you?', [['Miso', 'miso'], ['Taro', 'taro']]);
    const sheet = who && pick && await ask('Pretend Google: which sheet may Soba open?', [['My Soba', 'my-soba'], ['Shopping list', 'shopping-list']]);
    if (!who || (pick && !sheet)) throw stopped(); // With the real Google it's one window. Closed halfway means nothing happened.
    this.who = who; this.over = false;
    return sheet;
  }
  pick() { return this.signIn({ pick: true }); }
  /** Like the real window: it shows only these photos, and Soba may open the ones you pick. */
  async pickPhotos(ids) {
    const got = await ask('Pretend Google: which photos may Soba open?', [['All of these', ids], ['Only the first', ids.slice(0, 1)], ['None of them', []]]);
    if (!got) throw stopped();
    await fetch('/pretend/picked', { method: 'POST', body: JSON.stringify(got) }); this.over = false;
    return got;
  }
  create() { return makeSheet(`pretend-${this.who}`, net); }
  sheet(id) {
    const mine = this.#round;
    return new GoogleSheets(id, () => {
      if (mine !== this.#round) throw new SobaError('Please sign in again.', { signedOut: true });
      if (this.over) throw new SobaError('Google wants to know it’s you.', { keyEnded: true });
      return `pretend-${this.who}`;
    }, net);
  }
  signOut() { this.#round += 1; this.who = ''; }
}

const google = new PretendGoogle(), store = new Store({ google, demo: () => (new URLSearchParams(location.search).has('story') ? new LookAround(() => store.isDemo && store.quietRefresh()) : new DemoSheet()), memory: memory() });
start(store, document.getElementById('soba'));
if (new URLSearchParams(location.search).has('test')) Object.assign(window, { store, google });

const post = (to, words) => fetch(`/pretend/${to}`, { method: 'POST', body: JSON.stringify(words) });
const panel = document.querySelector('#pretend div');
const trouble = [['All fine', null], ['No internet', { kind: 'noNet' }], ['Very slow', { kind: 'slow' }], ['Saves, then the answer gets lost', { kind: 'lost' }], ['Google’s key is over', 'over'],
  ['You may not open it any more', { kind: 'notShared' }], ['You may only read', { kind: 'notShared', saving: true }], ['Unclear no', { kind: 'unclear' }], ['Sheet not found', { kind: 'gone' }], ['Slow down', { kind: 'slowDown' }], ['Google is sick', { kind: 'sick' }]];
for (const [words, what] of trouble) {
  const b = Object.assign(document.createElement('button'), { type: 'button', textContent: words });
  b.onclick = async () => {
    panel.querySelectorAll('[aria-pressed]').forEach((x) => x.removeAttribute('aria-pressed'));
    b.setAttribute('aria-pressed', true);
    google.over = what === 'over';
    await post('trouble', what === 'over' ? null : what);
    store.refresh();
  };
  panel.append(b);
}
let n = 0;
panel.append(Object.assign(document.createElement('button'), { type: 'button', textContent: 'A friend asks something new', onclick: () => post('friend', { ask: `New question ${(n += 1)}: soup or salad?` }) }),
  Object.assign(document.createElement('button'), { type: 'button', textContent: 'Start again', onclick: async () => { await post('again', {}); store.refresh(); } }));
