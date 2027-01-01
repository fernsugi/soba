// Photos and files next to your words. They're on their way to Google the moment you pick them, so Send is fast. But they become files in your own Drive only when you tap it.
import { draw, h } from './dom.js';
import { filling, icon } from './art.js';
import { fileLines, fileNote } from './filelist.js';
import { say } from './words.js';

const MOST = 5, BIGGEST = 10 * 1024 * 1024;
const size = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** What you picked for one box and didn't send yet. It lives longer than the box, so it's still there when you come back from Hall. Only in the open page, never in the browser's storage.
 * `line`: one file goes up after the other. `saw`: what the card said when you picked the first one. `halt`: you took one out, so nobody waits for it any more. */
export const picked = () => ({ files: [], count: 0, busy: false, saw: '', line: Promise.resolve(), show: () => {}, halt: () => {} });
/** Your words with the name and the link of each file. You don't send them after all? Then they're words for a note. */
export const together = (words, files, sent = true) => [words.trim(), ...files.map(({ save }) => (sent ? fileLines(save) : fileNote(save)))].filter(Boolean).join('\n');

/** The small pictures above the box, and the + inside it. `changed` runs after every change, `tell` shows a short note, and `bring` brings a file on its way. */
export function fileShelf(area, kept, { changed, tell, bring }) {
  let drawn = [];
  const el = document.createElement('div'), plus = document.createElement('label'), pick = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
  el.className = 'shelf'; plus.className = 'plus';
  draw(plus, [], [icon('plus')]); plus.append(pick);
  const show = () => {
    if (!kept.files.length) kept.saw = '';
    const now = kept.files.map((f) => { const { name } = f.file, photo = f.paint !== undefined; return h('div', { key: f.id, class: `file${photo ? ' photo' : ''} ${f.state}` },
      f.state === 'going' && h('span', { class: 'veil' }, filling(f.part)),
      f.state === 'not' && h('button', { type: 'button', class: 'veil', 'aria-label': say('Try {name} again', { name }), onclick: () => { if (f.state === 'not') up(f); } }, icon('again')),
      !photo ? h('span', { class: 'lines' }, h('span', { class: 'filename' }, name), h('span', { class: 'soft' }, size(f.file.size))) : f.paint && h('canvas', { role: 'img', 'aria-label': name, born: f.paint }),
      h('button', { type: 'button', class: 'off', 'aria-label': say('Remove {name}', { name }), onclick: () => out(f) }, icon('close'))); });
    draw(el, drawn, now); drawn = now; el.hidden = !kept.files.length; pick.disabled = kept.busy; changed();
  };
  /** One after the other, so a slow net has only one thing to do. */
  function up(f) {
    const mine = kept; let seen = 0;
    Object.assign(f, { state: 'going', part: 0, stop: new AbortController() });
    f.up = mine.line = mine.line.then(async () => {
      const there = !f.off && await bring(f.save, { stop: f.stop.signal, moved: (part) => { f.part = part; if (part - seen > .04) { seen = part; mine.show(); } } });
      f.state = there ? 'there' : 'not';
      mine.show();
    });
    mine.show();
  }
  function out(f) {
    const i = kept.files.indexOf(f);
    if (i < 0) return;
    kept.files.splice(i, 1); f.off = true;
    f.stop.abort(); kept.halt(); show();
    const { name, saved, maybe } = f.save; // You tapped Send for it, and something didn't get through. Without that it never became a file there.
    if (saved || maybe) tell(saved ? say('{name} is still in “Soba files” in your Drive.', { name }) : say('{name} may be in “Soba files” in your Drive already.', { name }));
  }
  /** A small copy on a canvas, so the page never has to open a picture by its address. */
  async function painter(file) {
    try {
      const pic = await createImageBitmap(file), k = 144 / Math.min(pic.width, pic.height), small = Object.assign(document.createElement('canvas'), { width: 144, height: 144 });
      small.getContext('2d').drawImage(pic, (144 - pic.width * k) / 2, (144 - pic.height * k) / 2, pic.width * k, pic.height * k);
      pic.close(); // Only the small one stays. A big photo needs about 100 MB, and a phone may close the page for five of them.
      return (canvas) => { canvas.width = canvas.height = 144; canvas.getContext('2d').drawImage(small, 0, 0); };
    } catch { return undefined; } // Not a picture that this browser knows: then you see its name.
  }
  async function add(list) {
    const mine = kept, fresh = [];
    for (const file of list) {
      if (mine.busy) break;
      if (mine.files.length >= MOST) { tell(say('Five at a time, please.')); break; }
      if (!(file.size >= 0 && file.size <= BIGGEST)) { tell(say('{name} is too big. 10 MB is the most.', { name: file.name })); continue; } // No size at all? Then it doesn't come in, either.
      const f = { id: mine.count += 1, file, paint: file.type.startsWith('image/') && !file.type.includes('svg') ? null : undefined, save: { name: file.name, type: file.type, data: file } }; // null: its small picture comes in a moment.
      mine.files.push(f); fresh.push(f); up(f);
    }
    for (const f of fresh) if (f.paint === null) { f.paint = f.off ? undefined : await painter(f.file); mine.show(); } // One big picture at a time.
  }
  pick.onchange = () => { const list = [...pick.files]; pick.value = ''; add(list); };
  area.addEventListener('paste', (e) => {
    const { files = [], types = [] } = e.clipboardData ?? {}, list = [...files];
    // Excel and others put a picture of your words next to the words. Then you want the words, and they're pasted like always.
    if (!list.length || (types.includes('text/html') && e.clipboardData.getData('text/plain').trim())) return;
    e.preventDefault(); add(list);
  });
  const holds = (e) => e.dataTransfer?.types.includes('Files');
  area.addEventListener('dragover', (e) => { if (holds(e)) { e.preventDefault(); area.classList.add('drop'); } });
  area.addEventListener('dragleave', (e) => { if (!area.contains(e.relatedTarget)) area.classList.remove('drop'); });
  area.addEventListener('drop', (e) => { if (holds(e)) { e.preventDefault(); area.classList.remove('drop'); add([...e.dataTransfer.files]); } });
  kept.show = show; show(); // Files that are still on their way tell the newest box when they're there.
  return { el, plus, label: () => { pick.setAttribute('aria-label', say('Add photos or files')); show(); }, get files() { return kept.files; }, get some() { return kept.files.length > 0; }, get busy() { return kept.busy; }, get saw() { return kept.saw; }, set saw(look) { kept.saw = look; },
    /** The card has other words now, so its files may lie on another shelf. */
    use(other) { if (other !== kept) { kept.show = () => {}; kept = other; kept.show = show; show(); } },
    get there() { return kept.files.every((f) => f.state === 'there'); },
    /** Waits until all files are there. The ones that didn't work try again. While that takes, nothing new comes in and nothing goes out. False when one isn't there, or when you took one out meanwhile: then it all stays here. */
    async ready() {
      const mine = kept, all = mine.files.length, same = () => mine.files.length === all;
      if (this.there) return true;
      mine.files.filter((f) => f.state === 'not').forEach(up);
      mine.busy = true; mine.show();
      for (let f; same() && (f = mine.files.find((x) => x.state === 'going'));) await new Promise((ok) => { mine.halt = ok; f.up.then(ok); });
      mine.busy = false; mine.show();
      return same() && mine.files.every((f) => f.state === 'there');
    },
    clear() { for (const f of [...kept.files]) out(f); },
    /** Your words with all files, and the shelf is empty again. */
    take(words) { const all = together(words, kept.files); kept.files = []; kept.show(); return all; } };
}
