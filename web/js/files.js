// Photos and files next to your words. They wait here until you tap Send. Then they go to your own Google Drive.
import { draw, h } from './dom.js';
import { icon } from './art.js';
import { say } from './words.js';

const MOST = 5, BIGGEST = 10 * 1024 * 1024;
const size = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** The small pictures above the box, and the + right next to Send. `changed` runs after every change, `tell` shows a short note. */
export function fileShelf(area, { changed, tell }) {
  let files = [], count = 0, drawn = [], busy = false;
  const el = document.createElement('div'), plus = document.createElement('label'), pick = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
  el.className = 'shelf'; plus.className = 'plus';
  draw(plus, [], [icon('plus')]); plus.append(pick);
  const show = () => {
    const now = files.map(({ id, file, paint }) => h('div', { key: id, class: paint ? 'file photo' : 'file' },
      paint ? h('canvas', { role: 'img', 'aria-label': file.name, born: paint }) : h('span', { class: 'lines' }, h('span', { class: 'filename' }, file.name), h('span', { class: 'soft' }, size(file.size))),
      h('button', { type: 'button', class: 'off', disabled: busy, 'aria-label': say('Remove {name}', { name: file.name }), onclick: () => { files = files.filter((f) => f.id !== id); show(); } }, icon('close'))));
    draw(el, drawn, now); drawn = now; el.hidden = !files.length; changed();
  };
  /** A small copy on a canvas, so the page never has to open a picture by its address. */
  async function painter(file) {
    if (!file.type.startsWith('image/') || file.type.includes('svg')) return undefined;
    try {
      const pic = await createImageBitmap(file), k = 144 / Math.min(pic.width, pic.height);
      return (canvas) => { canvas.width = canvas.height = 144; canvas.getContext('2d').drawImage(pic, (144 - pic.width * k) / 2, (144 - pic.height * k) / 2, pic.width * k, pic.height * k); };
    } catch { return undefined; } // Not a picture that this browser knows: then you see its name.
  }
  async function add(list) {
    for (const file of list) {
      if (busy) break;
      if (files.length >= MOST) { tell(say('Five at a time, please.')); break; }
      if (file.size > BIGGEST) { tell(say('{name} is too big. 10 MB is the most.', { name: file.name })); continue; }
      const paint = await painter(file);
      if (files.length < MOST && !busy) files.push({ id: count += 1, file, paint, save: { name: file.name, type: file.type, data: file } });
    }
    show();
  }
  pick.onchange = () => { const list = [...pick.files]; pick.value = ''; add(list); };
  area.addEventListener('paste', (e) => { const list = [...(e.clipboardData?.files ?? [])]; if (list.length) { e.preventDefault(); add(list); } }); // Words are pasted like always.
  const holds = (e) => e.dataTransfer?.types.includes('Files');
  area.addEventListener('dragover', (e) => { if (holds(e)) { e.preventDefault(); area.classList.add('drop'); } });
  area.addEventListener('dragleave', (e) => { if (!area.contains(e.relatedTarget)) area.classList.remove('drop'); });
  area.addEventListener('drop', (e) => { if (holds(e)) { e.preventDefault(); area.classList.remove('drop'); add([...e.dataTransfer.files]); } });
  show();
  return { el, plus, label: () => pick.setAttribute('aria-label', say('Add photos or files')), get some() { return files.length > 0; }, get busy() { return busy; },
    /** Saves them with `work`. While that takes, nothing comes in and nothing goes out. False when one isn't saved: then they all stay here. */
    async save(work) {
      busy = true; pick.disabled = true; show();
      try { return await work(files.map((f) => f.save)); } finally { busy = false; pick.disabled = false; show(); }
    },
    /** Your words with the name and the link of each file, and the shelf is empty again. */
    take(words) {
      const all = [words.trim(), ...files.map((f) => `📎 ${f.file.name.replace(/\s+/g, ' ')}${f.save.link ? `\n${f.save.link}` : ''}`)].filter(Boolean).join('\n');
      files = []; show();
      return all;
    } };
}
