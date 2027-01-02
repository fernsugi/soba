// Everything the page knows and does. It shows each change at once, and saves in order behind the scenes.
import { fileLines, fileNote } from './filelist.js';
import { dayLine, mark, stopped } from './rules.js';
import { BOOK_WISH, filled, number, shown, Soba, SobaError, stamp } from './sheet.js';
import { say } from './words.js';

const SHEET = 'soba.sheet', WORDS = 'soba.words', UNSENT = 'soba.unsent', SINCE = 'soba.since', LATER = 'soba.later';
const paused = () => say('Google lets us in for one hour at a time.');

/** This browser's own small memory, or one that only lasts while the page is open. */
export function memory() {
  try { localStorage.setItem('soba.test', '1'); localStorage.removeItem('soba.test'); return localStorage; } catch { /* Switched off. */ }
  const box = new Map();
  return { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) };
}
export const kind = (e) => (e instanceof SobaError ? e.message : say('Something didn’t work. Please try again.'));
/** Two Soba tabs in this browser save one after the other, so they never write in the same box at the same moment. */
const oneByOne = (work) => globalThis.navigator?.locks?.request('soba', work) ?? work();
const lost = (text) => say('This may not be saved:\n\n“{words}”\n\nPlease check if it’s there. If not, do it again.', { words: text });
/** After you signed out, someone else may look at the screen. So these two never show your words or a name. */
const tapStopped = () => say('You signed out, so your last tap stopped. Its card is back on Home next time.');
const notSure = () => say('You signed out before everything was saved. Next time, please look if it’s all there.');
const kept = (typed) => (typed.length ? `\n\n${say('The words you typed are still here.')}` : '');
/** The words for a note, with the truth about each file. It's all still `going` out? Then the page may close at any moment, and nobody knows what got there. */
const noteOf = ({ note, files = [] }, going = false) => files.reduce((words, f) => words.replace(fileLines(f), () => fileNote({ ...f, maybe: going || f.maybe })), note);
const newID = () => Math.random().toString(36).slice(2);
/** A short code for the words of a card. Nobody can read the words in it. */
const code = (item) => {
  let a = 1, b = 2;
  for (const c of [item.tab, ...item.cells].join('\u0001')) { a = Math.imul(a ^ c.codePointAt(0), 2654435761); b = Math.imul(b ^ c.codePointAt(0), 1597334677); }
  return ((a ^ (b >>> 15)) >>> 0).toString(36) + ((b ^ (a >>> 13)) >>> 0).toString(36);
};

/** Words without line breaks and double spaces. A helper's copy may have other ones. */
const flat = (words) => words.replace(/\s+/g, ' ').trim();
/** All that a card says, without your own words. */
const theirs = (item) => flat(item.cells.slice(0, -1).join(' '));
/** The part of a card that stays, also when it gets a newer answer or a newer text. */
const title = (item) => item.cells.slice(0, item.tab === 'Draft' ? 2 : 1).map(flat);
/** Does a box have just these words? A helper's note in brackets behind them changes nothing. But “(Yes) or no” isn't an empty box. */
const says = (item, words) => { const said = flat(item.said), w = words || (said.startsWith('(blank)') ? '(blank)' : ''); return said === w || (w !== '' && said.startsWith(w) && /^ ?[(（[]/.test(said.slice(w.length))); };
const LETTER = '\\p{Script=Latin}\\p{N}';
/** Are your words in this text? “No” isn't in “Nobody”, and “2” isn't in “table 22”. And “Rice” is in “Rice and soup”, too, so the other words you know go out first, the longest ones at the very first. */
const has = (text, mine, others) => new RegExp(`(^|[^${LETTER}])${mine.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')}(?![${LETTER}])`, 'u')
  .test(others.filter((w) => w !== mine && w.includes(mine)).sort((a, b) => b.length - a.length).reduce((t, w) => t.replaceAll(w, ' '), flat(text)));

export class Store {
  phase = 'welcome';
  /** What you see: the sheet, plus your changes that are still on their way. */
  data = null;
  updated = null;
  saving = false;
  signingIn = false;
  /** Google's key is over. One tap goes on. */
  paused = false;
  problem = '';
  toast = null;
  notice = null;
  isDemo = false;
  /** You signed out, and the last save is still on its way. The screen is empty already. */
  leaving = false;
  /** The house rules in this sheet that still have our old words. Mostly there are none. */
  oldRules = [];
  /** Goes up with every Undo, so Home can bring the last card back. */
  undone = 0;
  undoTime = 5000;

  /** The sheet as we last read it. */
  #real = null;
  /** New data that waits while you type. */
  #held = null;
  #typing = false;
  /** Only the newest reading of the sheet counts. */
  #turn = 0;
  #refreshing = false;
  /** Google said “slow down”: how long the page waits before it looks again by itself, and until when. */
  #gap = 0;
  #quietUntil = 0;
  #soba = null;
  /** When this browser first saw the words of a card, by its code. */
  #times = {};
  /** The visit that looked at the house rules already. Once is enough. */
  #looked = 0;
  /** Goes up with every sheet you open or close, so an old save never touches a new visit. */
  #visit = 0;
  /** The files you just sent, until they're in your Drive. So you see your photo right away. */
  #fresh = new Map();
  /** What you sent, but its files still go up. So it isn't in `#changes` yet. */
  #queued = [];
  #changes = [];
  /** The change you can still undo. */
  #undoable = null;
  #waiting = 0;
  #line = Promise.resolve(true);
  /** Ends the wait for a reading that nobody needs any more. */
  #enough = () => {};
  /** The sheet said no, and the words are back in their box. If the sheet closes now, they get a note. */
  #refused = [];
  /** Requests and replies you just sent. Two people can write in the same box in the same second, so the next readings look if yours is still there. */
  #sent = [];
  /** What you deleted from Bin while your words of today are still looked after. */
  #wiped = [];
  /** Words that may not be in the sheet: whose they are, and a note with them. */
  #lostOnes = [];
  /** The notes this tab keeps in the browser. Another tab's notes are left alone. */
  #notes = new Set();
  /** The typed words the browser kept when we last looked. */
  #keptWords = {};
  /** The boxes you typed in here, in this very tab. In all others the words follow the browser, so another tab may change them. */
  #own = new Set();
  /** The sheet this tab shows. Another tab may have picked another one since. */
  #sheet = '';
  /** The mark of the sign-in this tab belongs to, and the one in the browser when we last looked. */
  #mark = '';
  #seenMark = '';
  #hiding = 0;
  #away = false;
  /** Words you typed but didn't send, for each person and sheet. They never show up in another one. */
  #words = {};
  #demoWords = {};

  /**
   * `google` signs in and picks a sheet, `open(id)` gives a sheet to read and write.
   * The last sheet ID and sign-in mark are shared. Drafts and notes belong to an account and a sheet.
   * The browser also keeps first-seen times by card code.
   */
  constructor({ google, demo, memory, changed = () => {} }) {
    Object.assign(this, { google, demo, memory, changed });
    this.#words = this.#stored(WORDS, {}); this.#keptWords = this.#stored(WORDS, {});
    this.#lostOnes = this.#stored(UNSENT, []); // A note from last time waits here for its person, also while someone looks at the made-up data.
    this.#notes = new Set(this.#lostOnes.map((x) => x.id)); this.#seenMark = this.#saved.mark;
  }
  get #me() { return number(this.google.who); }
  get who() { return this.google.who; }
  /** The sheet this browser remembers, and the mark of the sign-in. Signing out ends that mark for all tabs, and the next sign-in gets a new one. */
  get #saved() { const [id, mark = ''] = (this.memory.getItem(SHEET) ?? '').split(' '); return { id, mark }; }
  get sheetID() { return this.#sheet || this.#saved.id; }
  /** This tab's sign-in is over, here or in another tab. Maybe someone else is in by now, so it writes nothing in the browser's memory any more. */
  get #over() { return !this.isDemo && this.#mark !== '' && this.#saved.mark !== this.#mark; }
  /** What this browser keeps right now, also from another tab. Anything odd in there counts as nothing. */
  #stored(key, none) {
    let found;
    try { found = JSON.parse(this.memory.getItem(key)); } catch { /* Not ours. */ }
    if (Array.isArray(none)) return Array.isArray(found) ? found.filter((x) => x?.id && x.note) : none;
    return found && typeof found === 'object' && !Array.isArray(found) ? found : none;
  }
  /** A full memory is no reason to stop you. Then this one is only forgotten when you close the page. True when it's kept. */
  #store(key, words) { try { if (words) this.memory.setItem(key, words); else this.memory.removeItem(key); return true; } catch { return false; } }
  /** Another tab may have sent your words, closed a note or signed out by now. What's gone there is gone here, too. So an old tab never brings anything back. */
  sync() {
    const { mark } = this.#saved, words = this.#stored(WORDS, {}), list = this.#stored(UNSENT, []), notes = new Set(list.map((x) => x.id)), before = this.#lostOnes.length;
    const kept = this.#keptWords, signedOut = this.#seenMark !== '' && mark !== this.#seenMark;
    this.#keptWords = words; this.#seenMark = mark;
    if (signedOut) {
      this.#words = this.#stored(WORDS, {}); this.#own.clear(); this.#lostOnes = list; this.#notes = new Set([...this.#notes, ...notes]);
      // Google's window may still be open here. Its answer comes too late now.
      if (this.phase === 'welcome') { this.#visit += 1; if (this.google.who) this.google.signOut(); }
    }
    else {
      this.#lostOnes = this.#lostOnes.filter((x) => !this.#notes.has(x.id) || notes.has(x.id));
      for (const place of new Set([...Object.keys(this.#words), ...Object.keys(words)])) {
        const here = (this.#words[place] ??= {}), now = words[place] ?? {};
        for (const key of new Set([...Object.keys(here), ...Object.keys(now)])) {
          const spot = `${place} ${key}`, gone = kept[place]?.[key], mine = here[key];
          if (!this.#own.has(spot)) { if (now[key] === undefined) delete here[key]; else here[key] = now[key]; }
          else if (mine !== undefined && gone !== undefined && now[key] === undefined) {
            // Another tab sent or cleared them. Did you type something else here? Then that still waits for you, and the browser keeps it again.
            if (gone.includes(mine.trim())) { delete here[key]; this.#own.delete(spot); } else if (this.phase === 'open' && place === this.#place) this.setWord(key, mine);
          }
        }
      }
    }
    if (this.notice && (signedOut || this.#lostOnes.length < before)) { this.notice = null; this.#tell(); this.changed(); }
  }

  // MARK: words you're typing

  get #place() { return `${this.#me} ${this.sheetID}`; }
  get #box() { return this.isDemo ? this.#demoWords : (this.#words[this.#place] ??= {}); }
  word(key) { return this.#box[key]; }
  /** What the card said when you began to type, as a short code. It stays with your words as long as they're there, also when you close the page. */
  saw(key) { return this.#box[`saw-${key}`]; }
  setSaw(key, look) { this.setWord(`saw-${key}`, look); }
  /** Keeps your words in this browser, so a closed page loses nothing. */
  setWord(key, text) {
    if (this.phase !== 'open') return; // Signed out, so nothing is kept any more.
    if (!filled(text) && this.saw(key)) this.setSaw(key, '');
    const mine = this.#box, before = mine[key];
    if (filled(text)) mine[key] = text; else delete mine[key];
    if (this.isDemo || this.#over) return;
    const all = this.#stored(WORDS, {}), kept = (all[this.#place] ??= {}), spot = `${this.#place} ${key}`; // Another tab keeps its words here, too. So only your own change.
    if (filled(text)) kept[key] = text; else if (kept[key] === before) delete kept[key];
    if (!Object.keys(kept).length) delete all[this.#place];
    const saved = this.#store(WORDS, Object.keys(all).length ? JSON.stringify(all) : '');
    if (saved) this.#keptWords = all;
    if ((filled(text) && !key.startsWith('saw-')) || !saved) this.#own.add(spot); else this.#own.delete(spot);
  }
  /** Takes your words out of the box to send them. Another tab may have sent the same ones a moment ago, and this one didn't hear of it yet. So it looks right now, and false means “they're gone already”. */
  takeWord(key, words) {
    if (this.phase !== 'open' || this.#over) return false;
    this.sync();
    if (this.word(key) !== words) return false;
    this.setWord(key, '');
    return true;
  }
  /** Every box that you can type in right now, on all cards. */
  get boxes() { return new Set([this.#real, this.data].filter(Boolean).flatMap((s) => Object.values(s.items).flat()).flatMap((i) => i.boxes)); }
  /** Half-typed words whose item changed or went away, with no page open to take them along. They come back as a note. */
  #strays() {
    if (this.isDemo || !this.#real) return;
    const here = this.boxes;
    for (const [key, words] of Object.entries(this.#box)) if (/^(?:edit-\w+-)?(?:In|Out|Draft)-\d/.test(key) && !here.has(key)) { this.setWord(key, ''); this.keep(words); }
  }
  /** Words you typed but didn't send, for this sheet and for others. An old reply you only opened doesn't count. */
  get unsentWords() {
    if (this.isDemo) return [];
    const known = new Set(Object.values(this.data?.items ?? {}).flat().flatMap((i) => i.cells).map((c) => c.trim()));
    const mine = [this.#stored(WORDS, {}), this.#words].flatMap((all) => Object.entries(all)).filter(([place]) => place.startsWith(`${this.#me} `));
    return [...new Set(mine.flatMap(([, box]) => Object.entries(box)).map(([key, w]) => (key.startsWith('saw-') ? '' : w.trim())))].filter((w) => w && !known.has(w));
  }
  get isTyping() { return this.#typing; }
  /** Someone types or talks into a box. New data waits until they're done. */
  typing(on) {
    if (on === this.#typing) return;
    this.#typing = on;
    if (on) return;
    if (this.#held) { this.#real = this.#held; this.#held = null; this.#show(); this.#strays(); }
    else if (this.notice) this.changed(); // A note waits too.
  }

  // MARK: opening and closing

  /** Opens the sheet from last time. `another` picks a new one, and `fresh` makes one in your Drive. */
  async signIn({ another = false, fresh = false } = {}) {
    if (this.signingIn || this.leaving) return;
    this.sync();
    // Google's window can stay open for long. Did you sign out in another tab, or open something else by then? Then its answer is too old, and nothing opens.
    const visit = this.#visit, mark = this.#saved.mark, last = this.sheetID;
    const stale = () => visit !== this.#visit || mark !== this.#saved.mark;
    this.signingIn = true; this.problem = ''; this.changed();
    try {
      let id = last;
      if (!fresh && (another || !last)) id = await this.google.pick(); // It signs in, too.
      else await this.google.signIn();
      if (stale()) return this.google.signOut();
      if (fresh) { id = await this.google.create(); if (stale()) return this.google.signOut(); }
      if (another || fresh || !mark) this.#store(SHEET, `${id} ${mark || newID()}`);
      await this.#openReal(id);
    } catch (e) { if (stale()) this.google.signOut(); else if (!e.cancelled) this.problem = kind(e); }
    finally { this.signingIn = false; this.changed(); }
  }
  /** After an hour Google wants one tap. Same person and same sheet? Then you go on where you were. */
  async goOn() {
    if (this.signingIn) return;
    if (this.#over) return this.leave();
    this.signingIn = true; this.changed();
    const before = this.google.who, visit = this.#visit;
    try {
      await this.google.signIn({ again: true });
      if (visit !== this.#visit || this.leaving) return this.google.signOut();
      if (this.#over) return this.leave();
      this.paused = false; this.problem = '';
      if (this.google.who === before) await this.refresh();
      else { this.#hide(); await this.#openReal(); } // Someone else? They see nothing of yours.
    } catch (e) { if (!e.cancelled) this.say(kind(e), 8); }
    finally { this.signingIn = false; this.changed(); }
  }
  async openDemo() { if (this.leaving) return; this.isDemo = true; this.#demoWords = {}; await this.open(this.demo()); }
  async #openReal(id = this.sheetID) {
    this.isDemo = false; this.#sheet = id;
    this.#mark = this.#seenMark = this.#saved.mark;
    await this.open(this.google.sheet(this.#sheet));
  }
  async open(backend) {
    this.#soba = new Soba(backend);
    this.#visit += 1; this.#refreshing = false; // A slow reading from before must not keep this page empty.
    Object.assign(this, { phase: 'open', data: null, problem: '', notice: null, paused: false, saving: false }); // Not even an old note stays: someone else may be in now.
    this.#real = null; this.#held = null;
    this.changed();
    await this.refresh();
    if (!this.isDemo) this.#tell();
  }
  /** Signing out clears what's yours. What someone else in this browser didn't send yet waits for them. */
  #forgetMine() {
    const words = this.#stored(WORDS, {}), notes = this.#stored(UNSENT, []).filter((x) => x.who !== this.#me);
    for (const place of Object.keys(words)) if (place.startsWith(`${this.#me} `)) delete words[place];
    this.#store(WORDS, Object.keys(words).length ? JSON.stringify(words) : '');
    this.#store(UNSENT, notes.length ? JSON.stringify(notes) : '');
    this.#store(SINCE, ''); this.#store(LATER, ''); this.#store(SHEET, '');
  }
  /**
   * Signs out, here or because another tab did. Signing out means stop, in every tab: the sheet leaves the screen at once, and a tap you could still undo never goes out.
   * A note without your words tells you, and the card is still there next time.
   */
  async leave() {
    if (this.phase !== 'open' || this.leaving) return;
    const real = !this.isDemo, first = !this.#over; // Not the first tab? Then what's in the browser now belongs to the next sign-in, and it stays.
    this.leaving = true;
    this.sync(); this.#stop();
    if (!first) this.#visit += 1; // Nothing that still waits goes out from here.
    else if (real) {
      // Only the tab that signs out clears your words, and it does so before anything slow. So all the others stop right now. It also tells you about notes from other tabs and other sheets.
      const known = new Set([...this.#lostOnes, ...this.#changes].map((x) => x.id));
      this.#lostOnes.push(...this.#stored(UNSENT, []).filter((x) => !known.has(x.id)));
      this.#forgetMine(); this.#mark = this.#seenMark = '';
      this.#notes = new Set(this.#stored(UNSENT, []).map((x) => x.id));
    }
    this.#blank(); this.#soba = null; this.#sheet = '';
    if (real) { this.#words = {}; this.#own.clear(); }
    Object.assign(this, { phase: 'welcome', problem: '', notice: null });
    if (real) this.#tell();
    this.changed(); // From here on nothing of yours is on the screen, also when the rest takes long.
    this.#enough();
    await this.#line; // What you sent right here still gets there. In another tab, only what Google has already got still counts.
    if (real) { this.google.signOut(); this.#lostOnes = this.#stored(UNSENT, []); this.#notes = new Set(this.#lostOnes.map((x) => x.id)); }
    this.#visit += 1; this.#mark = ''; this.isDemo = false; this.leaving = false;
    this.changed();
  }
  /** Another tab changed what the browser remembers. Did it sign out? Then this one does it, too. `door` means it was about the sheet, so the first page may look different now. */
  async elsewhere(door = false) {
    this.sync();
    if (this.#over && this.phase === 'open') await this.leave();
    else if (door || this.phase === 'open') this.changed();
  }
  /** Words you were typing stay, so a new sign-in never loses them. */
  #close() { this.#hide(); this.#remember(); this.phase = 'welcome'; this.#soba = null; this.isDemo = false; this.#sheet = ''; }
  /** Nothing of the sheet is on the screen any more, and what still waits is never sent. You get a note instead. */
  #hide() { this.#stop(); this.#visit += 1; this.#blank(); }
  #blank() {
    this.#turn += 1; this.#refused = []; this.#fresh.clear(); this.#real = null; this.#held = null; this.#typing = false;
    Object.assign(this, { data: null, saving: false, toast: null, paused: false, oldRules: [] });
  }

  // MARK: reading

  async refresh() {
    if (!this.#soba || this.saving || this.#refreshing || this.paused) return;
    this.#refreshing = true;
    try { await this.#load(this.#soba); } finally { this.#refreshing = false; this.changed(); }
  }
  /** The page's own refresh. It stays away while you type or talk, and while Google takes a break. */
  async quietRefresh() { if (this.#over) await this.leave(); else if (!this.#typing && Date.now() >= this.#quietUntil) await this.refresh(); }
  /** Each “slow down” doubles the wait, up to 8 minutes. A bit of chance keeps many pages from coming back all at once. */
  #slower() { this.#gap = Math.min(Math.max(this.#gap * 2, 60000), 480000); this.#quietUntil = Date.now() + this.#gap * (1 + Math.random() / 4); }
  /** The sheet has no time for a card. So the browser remembers when it first saw these words, as codes only. */
  #noteTimes(fresh) {
    const old = this.isDemo ? this.#times : this.#stored(SINCE, {}), now = Date.now();
    this.#times = Object.fromEntries(['In', 'Out', 'Draft'].flatMap((t) => fresh.items[t]).map(code).map((c) => [c, old[c] ?? now]));
    const words = JSON.stringify(this.#times);
    if (!this.isDemo && !this.#over && words !== JSON.stringify(old)) this.#store(SINCE, words);
  }
  /** The newest change first. Words that are still on their way are the newest of all. Same time? Then they keep the order of the sheet. */
  get withTeam() {
    const time = (item) => this.#times[code(item)] ?? Infinity, list = (this.data?.withTeam ?? []).map((item) => [item, time(item)]);
    return list.sort(([, a], [, b]) => (a === b ? 0 : a < b ? 1 : -1)).map(([item]) => item);
  }
  /** For how many whole days nothing has changed on a card that waits for the team, as far as this browser knows. */
  waited(item) { const from = this.#times[code(item)]; return from && !item.needsYou ? Math.max(0, Math.floor((this.updated - from) / 864e5)) : 0; }
  #show() {
    if (!this.#real) return;
    const s = this.#real.copy();
    for (const c of this.#changes) if (c.visit === this.#visit) c.show(s);
    this.data = s;
    this.changed();
  }
  async #load(soba) {
    const mine = (this.#turn += 1);
    try {
      const fresh = await soba.load();
      if (mine !== this.#turn || this.phase !== 'open') return;
      if (this.#over) { this.leave(); return; } // It waits for the last save, and that save may be waiting for this reading. So nobody waits here.
      this.#refused = [];
      this.#lookFor(fresh); this.#noteTimes(fresh);
      if (this.#typing && this.data) this.#held = fresh; else { this.#held = null; this.#real = fresh; this.#show(); this.#strays(); }
      this.updated = new Date(Date.now()); this.problem = ''; this.#gap = 0; this.#quietUntil = 0;
      if (!this.isDemo && this.#looked !== this.#visit) this.#lookAtRules(soba);
    } catch (e) {
      if (mine !== this.#turn) return;
      if (e.keyEnded) return this.#pause();
      if (e.slowDown) this.#slower();
      const away = !this.isDemo && (e.signedOut || e.notShared || e.unclear || (e.wrongSheet && !this.data));
      if (!away) { this.problem = kind(e); return; }
      const sent = this.#refused, typed = this.unsentWords;
      // A clear no closes the sheet. Not sure? Then it only goes out of sight, and comes back when Google says yes.
      if (e.unclear && !(e.wrongSheet && !this.data)) this.#hide(); else this.#close();
      this.problem = kind(e) + kept(typed);
      sent.forEach((c) => this.#lose(c)); this.#remember();
    }
  }
  /** Nobody waits for this one, and no net is no trouble: then it looks again on your next visit. */
  async #lookAtRules(soba) {
    const visit = this.#looked = this.#visit, list = await soba.oldRules().catch(() => []);
    if (visit === this.#visit && this.phase === 'open' && list.length) { this.oldRules = list; this.changed(); }
  }
  /** Did it stop in the middle? Then Home keeps saying so until it's finished. */
  get halfRules() { return stopped(this.oldRules); }
  /** Can Soba put the new rules in? Not without the line that says the day. */
  get canUpdateRules() { return !!dayLine(this.oldRules); }
  /** Home tells you about new rules. You said “Later”? Then it comes back once, after three days, and again with the next new rules. */
  get newRules() {
    const { at = 0, times = 0, rules } = this.#stored(LATER, {})[number(this.#place)] ?? {};
    return this.halfRules || (this.oldRules.length > 0 && (rules !== mark() || (times < 2 && Date.now() - at > 3 * 864e5)));
  }
  rulesLater() {
    if (this.#over) return;
    const all = this.#stored(LATER, {}), place = number(this.#place), last = all[place], rules = mark();
    all[place] = { rules, at: Date.now(), times: last?.rules === rules ? last.times + 1 : 1 };
    this.#store(LATER, JSON.stringify(all)); this.changed();
  }
  async updateRules() {
    const list = this.oldRules, visit = this.#visit;
    if (!list.length) return;
    this.oldRules = []; // One tap is enough.
    const saved = await this.save(say('New rules for your AIs'), { done: say('Done! Your AIs read the new rules on their next visit.') }, (soba) => soba.updateRules(list));
    if (!saved && visit === this.#visit && this.#soba) await this.#lookAtRules(this.#soba); // What's still old? You see it fresh.
  }
  #pause() { this.paused = true; this.problem = paused(); }
  /** Is what you just sent still there? If someone wrote over it, or a helper tidied a moment too fast, you get a note with your words.
   *  A reply counts until a helper has taken it, also when your phone was asleep. Is the page closed? Then Soba forgets it. */
  #lookFor(fresh) {
    this.#sent = this.#sent.filter((x) => x.soba === this.#soba && (x.item || Date.now() < x.until));
    // You deleted it from Bin yourself? Then it did arrive there, so it isn't lost, and no note brings its words back.
    const seen = { items: fresh.items, bin: [...fresh.bin, ...this.#wiped.filter((w) => w.soba === this.#soba).map((w) => w.old)] };
    for (const x of this.#sent.splice(0)) {
      const fate = this.#fate(x, seen);
      if (fate === 'there') this.#sent.push(x);
      if (fate === 'lost') { this.#lose({ demo: this.isDemo, who: this.#me, note: x.item ? say('Reply: {words}', { words: x.words }) : say('Your request: {words}', { words: x.words }) }); this.#remember(); }
    }
    if (!this.#sent.length) this.#wiped = []; // Nobody needs it any more, so the page forgets it, too.
  }
  /** What happened to your words? They're still “there”, they're “settled” (a helper has them, or nobody can know), or they're “lost”. The iPhone app has the same rules. */
  #fate({ words, item, before, others, bin: known, until }, fresh) {
    const mine = flat(words), soon = Date.now() < until, list = fresh.items[item?.tab ?? 'Out'], bin = fresh.bin.filter((b) => !known.has(b.time + b.text)); // Only what came to Bin after your words can be about them.
    if (!item) return list.some((i) => flat(i.cells[0]) === mine) || bin.some((b) => (b.item ? b.item.tab === 'Out' && flat(b.item.cells[0]) === mine : flat(b.text).includes(mine))) ? 'there' : 'lost';
    const same = (i) => title(i).join(' ') === title(item).join(' '), now = list.find((i) => i.col === item.col && same(i));
    if (now && !filled(now.said)) return 'settled'; // A helper has read it. What someone writes there later is something new.
    if (list.some((i) => i.col === item.col && flat(i.said) === mine)) return 'there'; // Maybe the question has other words now.
    if (now) return soon && theirs(now) === theirs(item) ? 'lost' : 'settled'; // Much later, or under a newer answer, other words can be your own, from your computer.
    // The card is in Bin. Is there a copy with exactly what you replied to? Then look for your words only there. The other ones have a newer answer, or they're just another card with the same question.
    const copies = bin.filter((b) => b.item?.tab === item.tab && same(b.item) && !others.includes(theirs(b.item))).map((b) => b.item), very = copies.filter((i) => theirs(i) === theirs(item)), count = very.length ? very : copies;
    // Your words are in it, maybe with a helper's note behind them? All is well. Some helpers save a card in their own way, with the whole question. So its words don't count as yours.
    const question = item.cells.slice(0, -1).flatMap((c) => [c, ...c.split('\n')]).map(flat);
    if (count.some((i) => has(i.said, mine, before)) || bin.some((b) => !b.item && title(item).every((t) => flat(b.text).includes(t)) && has(b.text, mine, [...before, ...question]))) return 'settled';
    const old = (i) => before.some((w) => w !== mine && says(i, w)), empty = (i) => says(i, '');
    // A newer answer, and your old words aren't under it? Whoever wrote that one had read you.
    if (item.tab !== 'In' && copies.some((i) => !very.includes(i) && (empty(i) || !old(i)))) return 'settled';
    // Only what the box said before? Then nobody saw your new words. An empty box proves that only under the very same answer.
    if (count.length && count.every((i) => old(i) && (very.length || !empty(i)))) return 'lost';
    return soon ? 'lost' : 'settled'; // Much later you may have changed it somewhere else, or Bin was tidied. So nobody knows.
  }
  /** `before` is all that the box said until now, and at first it was empty. `others` are the other cards you saw. `bin` is what Bin had before your first words here: an older copy proves nothing.
   *  Is it this very card, just like it was before your words, and not older than ten minutes? Then a helper may be tidying it at this moment, so that copy isn't old. */
  #sentNow(soba, words, item, last) {
    const before = item ? [...(last?.before ?? ['']), flat(item.said)] : [], ago = stamp(new Date(Date.now() - 600_000));
    const tidying = (b) => item && /^\d{4}-/.test(b.time) && b.time >= ago && b.item?.tab === item.tab && theirs(b.item) === theirs(item) && before.some((w) => says(b.item, w));
    const bin = last?.bin ?? new Set((this.#real?.bin ?? []).filter((b) => !tidying(b)).map((b) => b.time + b.text)), next = (this.#real?.items[item?.tab] ?? []).filter((i) => i.col !== item.col).map(theirs);
    this.#sent.push({ soba, words, item, before, bin, others: [...(last?.others ?? []), ...next].filter((t) => t !== theirs(item)), until: Date.now() + 120000 });
  }
  async #reply(soba, item, words) {
    const last = this.#sent.find((x) => x.item?.id === item.id);
    this.#sent = this.#sent.filter((x) => x !== last); // Your new words take the place of your old ones.
    await soba.reply(item, words);
    this.#sentNow(soba, words, item, last);
  }

  // MARK: saving

  /** Shows the change at once and saves it. True when the sheet has it, false when your words should go back in their box, and null when a note has them. */
  /** `files` go first. So a link in your sheet always leads to a file that's there. */
  async save(text, { done, typed = false, show = () => {}, files = [] }, work) {
    const first = async (soba) => { const no = (await Promise.allSettled(files.map((f) => soba.backend.saveFile(f)))).find((x) => x.reason); if (no) throw no.reason; return work(soba); };
    const c = this.#make({ text, note: text, done, typed, show, files, work: files.length ? first : work });
    if (!c) return false;
    for (const f of files) if (f.mark) this.#fresh.set(f.mark, f);
    this.#commit();
    this.#changes.push(c); this.#remember(); this.#show();
    return this.#enqueue(c);
  }
  /** Shows the change at once, but writes nothing until the Undo time is over. */
  soon(text, { note = text, done, show = () => {} }, work) {
    const c = this.#make({ text, note, done, show, work });
    if (!c) return;
    this.#commit(); // The one before is decided now.
    this.#changes.push(c); this.#undoable = c; this.#remember();
    clearTimeout(this.#hiding);
    this.toast = { text, undo: true };
    this.#show();
    this.#waiting = setTimeout(() => this.#commit(), this.undoTime);
  }
  undo() {
    const c = this.#undoable;
    if (!c) return;
    clearTimeout(this.#waiting);
    this.#undoable = null; this.#drop(c); this.#remember();
    this.undone += 1;
    this.#show(); // The item is back first, so Home can put its card on top again.
    this.say(say('Stopped. Nothing changed.'));
  }
  #make(c) { return this.#soba && !this.#over && { ...c, id: newID(), soba: this.#soba, demo: this.isDemo, who: this.#me, sheet: this.sheetID, visit: this.#visit }; }
  #drop(c) { this.#changes = this.#changes.filter((x) => x !== c); }
  /** The tap you could still undo never goes to the sheet, and you get a note. */
  #stop() {
    clearTimeout(this.#waiting);
    for (const c of this.#queued.splice(0)) this.#lose(c);
    const c = this.#undoable;
    if (!c) return;
    this.#undoable = null; this.toast = null; c.stopped = true; this.#drop(c); this.#lose(c);
  }
  /** The Undo time is over: this one goes to the sheet. */
  #commit() {
    clearTimeout(this.#waiting);
    const c = this.#undoable;
    if (!c) return;
    this.#undoable = null;
    if (this.toast?.undo) this.toast = null;
    this.#enqueue(c);
  }
  #enqueue(c) {
    const before = this.#line;
    if (c.visit === this.#visit) this.saving = true;
    this.#line = before.then(() => this.#run(c));
    this.changed();
    return this.#line;
  }
  async #run(c) {
    let trouble = null;
    // Its sheet closed while it was waiting, or you signed out in another tab? Then it isn't sent any more, and you get a note. So it looks after the wait, and once more right before each write.
    const { soba } = c, check = () => { if (c.visit !== this.#visit || this.#over) throw new SobaError(say('This sheet is closed.')); };
    try {
      await oneByOne(() => {
        check();
        soba.beforeWrite = check;
        return c.work(soba);
      });
    } catch (e) { trouble = e; }
    this.#drop(c);
    for (const f of c.files ?? []) this.#fresh.delete(f.mark);
    if (!trouble && this.#over) { // Another tab signed out while this was on its way. The sheet has it now, so its note goes, too.
      const rest = this.#stored(UNSENT, []).filter((x) => x.id !== c.id);
      this.#store(UNSENT, rest.length ? JSON.stringify(rest) : ''); this.#lostOnes = this.#lostOnes.filter((x) => x.id !== c.id);
    }
    const here = c.visit === this.#visit && !this.leaving;
    if (!trouble && here) {
      // The sheet has it now, so it stays, even if the next reading fails.
      this.#turn += 1;
      for (const s of [this.#real, this.#held]) if (s) c.show(s);
      if (c.done && !this.#undoable) this.say(c.done);
    } else if (trouble) {
      if (this.#over) this.sync(); // You signed out in another tab, and this one only hears of it now. So first what the browser still keeps, then the note for this one.
      if (here) this.#show();
      // The Undo message of the next change stays, so this one asks for a look instead.
      // Someone changed it while you wrote? Then its box may be gone, so your words get a note, too.
      if (this.#away || this.#over || !here || (c.typed && trouble.changed && !c.demo) || (this.#undoable && !c.demo) || trouble.signedOut || (trouble.keyEnded && trouble.maybeSaved)) this.#lose(c);
      else { this.say(trouble.keyEnded ? say('Google lets us in for one hour at a time. Tap “Go on”, then do it again.') : kind(trouble), 8); this.#refused.push(c); }
    }
    this.#remember();
    if (here && this.#over) this.leave(); // Nobody waits here: it waits for this save itself.
    else if (here && trouble?.signedOut) { const typed = this.unsentWords; this.#close(); this.problem = kind(trouble) + kept(typed); }
    else if (here && trouble?.keyEnded) this.#pause();
    else if (here && !this.#busy) { // Once, after the last change in line.
      const reading = this.#load(c.soba).then(() => this.changed());
      // On a bad net this reading can take long. So your words come back first, unless the sheet said no and may close now.
      if (!trouble || trouble.notShared || trouble.wrongSheet || trouble.unclear) await new Promise((ok) => { this.#enough = ok; reading.then(ok, ok); });
    }
    if (c.visit === this.#visit && !this.leaving) this.saving = this.#busy;
    this.changed();
    return c.noted ? null : !trouble;
  }
  /** Something is in line to be saved, besides the one you can still undo. */
  get #busy() { return this.#changes.some((c) => c.visit === this.#visit && c !== this.#undoable); }
  /** Something isn't in the sheet yet, so the page shouldn't close now. */
  get unsaved() { return this.#queued.length > 0 || this.#changes.some((c) => !c.demo); }
  /** You tapped Send, and your files still go up. Does the page close before that? Then this note says so next time, and a computer asks first. It's over when you call what you get. `failed`: it didn't go out. You're in another app and can't see that? Then the note stays. */
  hold(note) {
    const c = { id: newID(), demo: this.isDemo, who: this.#me, sheet: this.sheetID, note };
    if (!c.demo) { this.#queued.push(c); this.#remember(); }
    return (failed) => { const i = this.#queued.indexOf(c); if (i < 0) return; this.#queued.splice(i, 1); if (failed && this.#away) this.#lose(c); this.#remember(); };
  }
  /** Leaving the page ends the Undo time and saves right away, so a tap never gets lost. A tab that only goes behind another one on a computer isn't `closing`: you can come back and still undo. */
  async wentAway({ closing = true } = {}) { this.#away = true; if (closing) this.#commit(); await this.#line; }
  async cameBack() { this.#away = false; await this.elsewhere(); if (this.phase === 'open') await this.quietRefresh(); }

  // MARK: notes and messages

  /** Writes down what isn't in the sheet yet, in your own words only, in case the page gets closed. */
  #remember() {
    if (this.#over || this.leaving) return; // Signed out means gone.
    this.sync();
    const mine = [...this.#lostOnes, ...this.#queued, ...this.#changes.filter((c) => !c.demo).map((c) => ({ ...c, note: noteOf(c, true) }))].map(({ id, who, sheet, note }) => ({ id, who, sheet, note })), now = new Set(mine.map((x) => x.id));
    const others = this.#stored(UNSENT, []).filter((x) => !this.#notes.has(x.id) && !now.has(x.id)); // From another tab.
    const list = [...others, ...mine];
    if (this.#store(UNSENT, list.length ? JSON.stringify(list) : '')) this.#notes = now;
  }
  /** Words that aren't in the sheet and have no box to go back to. */
  keep(words) { this.#lose({ demo: this.isDemo, who: this.#me, note: words }); this.#remember(); this.changed(); }
  #lose(c) {
    if (c.demo) return;
    c.note = noteOf(c); c.noted = true; c.id ??= newID(); c.sheet ??= this.sheetID;
    this.#lostOnes = [...this.#lostOnes.filter((x) => x.id !== c.id), c];
    this.#tell();
  }
  /** Yours, and about this sheet. A note from our very first tests has no sheet with it, so its words never show up in a wrong one. Signing out counts all of yours, because then they're gone. */
  #mine(x) { return x.who === this.#me && (this.leaving || x.sheet === this.sheetID); }
  /** Shows your own notes. Someone else's wait until that person is back, and the ones about another sheet until you open that one. You signed out in another tab? Then that one tells you about what the browser kept. What it couldn't keep, only this one knows, so nothing gets lost in silence. */
  #tell() {
    const mine = this.#lostOnes.filter((x) => this.#mine(x) && !(this.#over && this.#notes.has(x.id)));
    if (!mine.length) return;
    const out = this.leaving || this.#over;
    this.notice = !out ? lost(mine.map((x) => x.note).join('\n')) : mine.every((x) => x.stopped) ? tapStopped() : notSure();
    this.changed();
  }
  /** The note is only forgotten once you have seen it. */
  seen() { this.notice = null; this.#lostOnes = this.#lostOnes.filter((x) => !this.#mine(x)); this.#remember(); this.changed(); }
  say(text, seconds = 3) {
    this.toast = { text };
    clearTimeout(this.#hiding);
    this.#hiding = setTimeout(() => { this.toast = null; this.changed(); }, seconds * 1000);
    this.changed();
    return this.toast;
  }
  /** Takes this note away again, unless a newer one is there. */
  hush(note) { if (note && this.toast === note) { clearTimeout(this.#hiding); this.toast = null; this.changed(); } }

  // MARK: everything you can do with an item

  makeBook() { return this.ask(BOOK_WISH, { done: say('Sent to the team 📖') }); }
  ask(words, { done = say('Sent to the team 📮'), files } = {}) {
    return this.save(say('Your request: {words}', { words }), { done, files, typed: true, show: (s) => s.ask(words.trim()) }, async (soba) => this.#sentNow(soba, await soba.ask(words)));
  }
  /** Brings a file on its way, while you still write. True when it's ready to go out with your words. If not, a short note says why, and the file stays next to your words. */
  async bringFile(file, how = {}) {
    const soba = this.#soba, visit = this.#visit, gone = () => visit !== this.#visit || this.#over || this.leaving || how.stop?.aborted;
    if (!soba || gone()) return false;
    try { await soba.backend.bringFile(file, how); return !gone(); } catch (e) {
      if (gone()) return false;
      if (e.keyEnded) this.#pause();
      this.say(e.keyEnded ? say('Google lets us in for one hour at a time. Tap “Go on”, then do it again.') : kind(e), 8);
      return false;
    }
  }
  /** A picture from your AIs or a photo that Soba saved, or null when there's none for Soba. Undefined means: not now, like without a net. Then the page may ask again. */
  async photo(id) {
    const soba = this.#soba, visit = this.#visit;
    if (!soba || this.#over || this.leaving) return undefined;
    const mine = this.#fresh.get(id);
    if (mine) return /^image\/(?!svg)/.test(mine.type) ? mine.data : null;
    if (this.paused) return undefined;
    try { const blob = await soba.backend.photo(id); return visit === this.#visit && !this.#over && !this.leaving ? blob : null; } catch { return undefined; }
  }
  /** A picture stays closed. May Soba offer its own sheet for the pictures from your AIs? */
  async wantsPictures() { try { return await this.#soba.backend.wantsPictures(); } catch { return false; } }
  /** You tapped the button for it. Gives true when the new sheet is there. */
  async makePictures() {
    const soba = this.#soba, visit = this.#visit; let words = say('Ready! The next pictures from your AIs show up here.'), made = true;
    try { await soba.backend.makePictures(); } catch (e) { if (e.keyEnded && visit === this.#visit) this.#pause(); words = e.code ? say('Something didn’t work. Please try again.') : kind(e); made = false; }
    if (visit !== this.#visit || this.#over) return false;
    this.say(words, 8);
    return made;
  }
  finish(item) { this.soon(item.tab === 'Out' && item.needsYou ? say('Done! Moving to Bin…') : say('Moving to Bin…'), { show: (s) => s.remove(item) }, (soba) => soba.moveToBin(item)); }
  /** Deletes one finished item from Bin for good. The little window asked you already, so this doesn't wait for an Undo. */
  wipe(old) {
    if (this.#sent.length) this.#wiped.push({ soba: this.#soba, old });
    return this.save(say('Deleting…'), { done: say('Deleted from Bin'), show: (s) => s.wipe(old) }, (soba) => soba.wipe(old));
  }
  sendDraft(item, who) {
    this.soon(say('Telling the team to send it to {name}…', { name: who }).replace('……', '…'), { note: say('Telling the team to send a draft'), done: say('Your team knows 📨'), show: (s) => s.said(item, 'send') }, (soba) => this.#reply(soba, item, 'send'));
  }
  /** One tap, with time to undo. */
  quick(item, words) { this.soon(say('You said “{words}”', { words }), { show: (s) => s.said(item, words) }, (soba) => this.#reply(soba, item, words)); }
  answer(item, words, files) {
    const done = filled(item.said) ? say('Reply changed 💛') : item.tab === 'Draft' ? say('Changes requested ✍️') : say('Reply saved 💛');
    return this.save(say('Reply: {words}', { words }), { done, files, typed: true, show: (s) => s.said(item, words.trim()) }, (soba) => this.#reply(soba, item, words));
  }
  rewrite(item, words, files) {
    this.#sent = this.#sent.filter((x) => x.words !== item.cells[0]);
    return this.save(say('Your request: {words}', { words }), { done: say('Request changed 📮'), files, typed: true, show: (s) => s.change(item, (i) => { i.cells[0] = words.trim(); }) }, (soba) => soba.rewrite(item, words));
  }
  setTask(item, change) {
    const [row, label, value] = change.status !== undefined ? [2, say('Status'), change.status] : [1, say('Priority'), change.priority];
    return this.save(`${label}: ${value ? shown(value) : say('Not set')}`, { show: (s) => s.change(item, (i) => { i.cells[row] = value; }) }, (soba) => soba.setTask(item, change));
  }
}
