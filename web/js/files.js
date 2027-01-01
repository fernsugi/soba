// Photos and files next to your words. They wait here until you tap Send. Then they go to your own Google Drive.
import { draw, h } from './dom.js';
import { icon } from './art.js';
import { say } from './words.js';

const MOST = 5, BIGGEST = 10 * 1024 * 1024;
const size = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** What you picked and didn't send yet. It lives longer than the box, so it's still there when you come back from Hall. Only in the open page, never in the browser's storage. */
export const picked = () => ({ files: [], count: 0, busy: false, show: () => {} });
/** The small pictures above the box, and the + right next to Send. `changed` runs after every change, `tell` shows a short note. */
export function fileShelf(area, kept, { changed, tell }) {
  let drawn = [];
  const el = document.createElement('div'), plus = document.createElement('label'), pick = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
  el.className = 'shelf'; plus.className = 'plus';
  draw(plus, [], [icon('plus')]); plus.append(pick);
  const show = () => {
    const now = kept.files.map(({ id, file, paint }) => h('div', { key: id, class: paint ? 'file photo' : 'file' },
      paint ? h('canvas', { role: 'img', 'aria-label': file.name, born: paint }) : h('span', { class: 'lines' }, h('span', { class: 'filename' }, file.name), h('span', { class: 'soft' }, size(file.size))),
      h('button', { type: 'button', class: 'off', disabled: kept.busy, 'aria-label': say('Remove {name}', { name: file.name }), onclick: () => { const i = kept.files.findIndex((f) => f.id === id); if (i >= 0 && !kept.busy) { kept.files.splice(i, 1); show(); } } }, icon('close'))));
    draw(el, drawn, now); drawn = now; el.hidden = !kept.files.length; pick.disabled = kept.busy; changed();
  };
  /** A small copy on a canvas, so the page never has to open a picture by its address. */
  async function painter(file) {
    if (!file.type.startsWith('image/') || file.type.includes('svg')) return undefined;
    try {
      const pic = await createImageBitmap(file), k = 144 / Math.min(pic.width, pic.height), small = Object.assign(document.createElement('canvas'), { width: 144, height: 144 });
      small.getContext('2d').drawImage(pic, (144 - pic.width * k) / 2, (144 - pic.height * k) / 2, pic.width * k, pic.height * k);
      pic.close(); // Only the small one stays. A big photo needs about 100 MB, and a phone may close the page for five of them.
      return (canvas) => { canvas.width = canvas.height = 144; canvas.getContext('2d').drawImage(small, 0, 0); };
    } catch { return undefined; } // Not a picture that this browser knows: then you see its name.
  }
  async function add(list) {
    for (const file of list) {
      if (kept.busy) break;
      if (kept.files.length >= MOST) { tell(say('Five at a time, please.')); break; }
      if (!(file.size >= 0 && file.size <= BIGGEST)) { tell(say('{name} is too big. 10 MB is the most.', { name: file.name })); continue; } // No size at all? Then it doesn't come in, either.
      const { files } = kept, paint = await painter(file);
      if (kept.files !== files) break; // Sent, or signed out, while the picture was drawn.
      if (files.length < MOST && !kept.busy) files.push({ id: kept.count += 1, file, paint, save: { name: file.name, type: file.type, data: file } });
    }
    kept.show();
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
  kept.show = show; show(); // Files that are still being saved tell the newest box when they're done.
  return { el, plus, label: () => pick.setAttribute('aria-label', say('Add photos or files')), get some() { return kept.files.length > 0; }, get busy() { return kept.busy; },
    /** Saves them with `work`. While that takes, nothing comes in and nothing goes out. False when one isn't saved: then they all stay here. */
    async save(work) {
      kept.busy = true; kept.show();
      try { return await work(kept.files.map((f) => f.save)); } finally { kept.busy = false; kept.show(); }
    },
    /** Your words with the name and the link of each file, and the shelf is empty again. */
    take(words) {
      const all = [words.trim(), ...kept.files.map((f) => `📎 ${f.file.name.replace(/\s+/g, ' ')}${f.save.link ? `\n${f.save.link}` : ''}`)].filter(Boolean).join('\n');
      kept.files = []; kept.show();
      return all;
    } };
}
