// Every file that somebody mentions in your sheet: yours, and the ones from your helpers. Soba reads only the links that are there already, so Google never has to ask you anything new.
// No page code in here, so it can be tested on its own.
import { filled, voices, when } from './sheet.js';
import { bare, marks } from './marks.js';
import { say } from './words.js';

const KINDS = { photo: 'jpg jpeg png gif webp heic heif avif bmp svg', paper: 'pdf', words: 'doc docx odt rtf txt pages', table: 'xls xlsx ods csv tsv numbers', slides: 'ppt pptx odp key', sound: 'mp3 m4a wav aac ogg flac', film: 'mp4 mov webm m4v', box: 'zip' };
const ENDS = new Map(Object.entries(KINDS).flatMap(([kind, list]) => list.split(' ').map((end) => [end, kind])));
const GOOGLE = { document: 'words', spreadsheets: 'table', presentation: 'slides' };
const ending = (name) => /\.([a-z0-9]{2,7})$/i.exec(name.trim())?.[1].toLowerCase();
const kindOf = (name) => ENDS.get(ending(name));
const CLIP = /^\s*📎\s*(.+?)\s*$/u;

/** A link to a file, or null. Folders and normal web pages are no files. */
export function fileAt(url) {
  if (!URL.canParse(url)) return null;
  const { hostname, pathname, searchParams, protocol } = new URL(url);
  if (protocol !== 'https:') return null;
  if (hostname === 'drive.google.com') {
    const id = /^\/file\/(?:u\/\d+\/)?d\/([\w-]+)/.exec(pathname)?.[1] ?? (/^\/(?:open|uc)$/.test(pathname) && /^[\w-]+$/.exec(searchParams.get('id') ?? '')?.[0]);
    return id ? { id, url, drive: true, name: '', kind: 'other', get: `https://drive.google.com/uc?export=download&id=${id}` } : null;
  }
  if (hostname === 'docs.google.com') {
    const [, type, id] = /^\/(document|spreadsheets|presentation)\/(?:u\/\d+\/)?d\/([\w-]{5,})/.exec(pathname) ?? [];
    return id && id !== 'e' ? { id, url, drive: true, name: '', kind: GOOGLE[type], get: `https://docs.google.com/${type}/d/${id}/export${type === 'presentation' ? '/pdf' : '?format=pdf'}` } : null;
  }
  let name = pathname.split('/').at(-1);
  try { name = decodeURIComponent(name); } catch { /* Then as it is. */ }
  const kind = kindOf(name);
  return kind ? { id: url, url, drive: false, site: hostname.replace(/^www\./, ''), name, kind } : null;
}

/** The files in one text, in their order. With `own`, a file without a link counts too: that's how it looks in the made-up data. */
export function filesIn(text, { own = false } = {}) {
  if (!text.includes('http') && !(own && text.includes('📎'))) return [];
  const found = new Map(), lines = text.split('\n');
  const put = (file, name) => { const known = found.get(file.id); if (!known) found.set(file.id, { ...file, ...told(file, name) }); else if (!known.named) Object.assign(known, told(known, name)); };
  for (const [i, line] of lines.entries()) {
    const links = line.includes('http') ? marks(line).filter((bit) => bit.url) : []; let read = 0; const above = CLIP.exec(lines[i - 1] ?? '')?.[1];
    for (const { url, words } of links) {
      const file = fileAt(url), alone = line.trim() === url, at = line.indexOf(url, read), free = line.slice(read, Math.max(at, read)); // Only the words since the link before it. A name belongs to one link.
      if (at >= 0) read = at + url.length;
      if (file) put(file, words !== url && !/^https?:/i.test(words) ? words.replace(/^🖼️ /u, '') : alone && above && !above.includes('http') ? above : before(free));
    }
    const name = own && !links.length && CLIP.exec(line)?.[1];
    if (name && kindOf(name) && !/https?:/.test(lines[i + 1] ?? '')) put({ id: `📎 ${name}`, url: '', drive: false, name, kind: kindOf(name) }, name);
  }
  return [...found.values()];
}
/** “1) cat.wav (voice): link” has a name, too: the last word before the link that looks like one. */
const before = (words) => words.split(/[\s/:：*"“”「」『』()（）<>|,，、。;；]+/u).findLast(kindOf) ?? '';
/** A name with an ending tells what kind of file it is. */
const told = (file, name) => (filled(name) ? { name: bare(name).trim(), named: true, kind: kindOf(name) ?? file.kind } : {});

/** How a file of yours stands in your words: its name, and its link below. */
export const fileLines = ({ name, link }) => `📎 ${name.replace(/\s+/g, ' ')}${link ? `\n${link}` : ''}`;
/** Your words didn't get through, so they're in a note now. A link in it counts only for a file that's in your Drive for sure. Nobody knows if it is? Then the note says so. */
export const fileNote = ({ name, link, saved, maybe }) => fileLines({ name, link: saved ? link : maybe ? say('(It may be in “Soba files” in your Drive already.)') : '' });

/** Words without the lines that only name a file: its small card below says it already. Only files in them? Then their names stay for a `title`, and nothing for a reply. Your own sheet has no card, so its lines stay. */
export function withoutFiles(text, title = true, sheetID = '') {
  const lines = text.split('\n'), file = (line = '') => { const f = fileAt(line.trim()); return f && f.id !== sheetID; };
  const named = (i) => CLIP.test(lines[i] ?? '') && file(lines[i + 1]), gone = (i) => named(i) || named(i - 1);
  const rest = lines.filter((line, i) => !gone(i) && !(i > 0 && !line.trim() && gone(i - 1) && !(lines.slice(0, i).findLast((_, k) => !gone(k)) ?? '').trim())); // One empty line where the file was, not two.
  return rest.join('\n').trim() || (title ? lines.filter((line, i) => !named(i - 1)).join('\n') : '');
}

/** All files in the sheet, the newest first, each one only once. `you` stands for yourself, `own` is for the made-up data. What's open now comes before the older words in Hall and Bin. */
export function allFiles(data, sheetID, you, own = false) {
  const all = new Map(), names = data.names;
  const add = (files, from, time = '') => { for (const f of files) {
    if (f.id === sheetID) continue;
    const known = all.get(f.id);
    if (!known) all.set(f.id, { ...f, from, time });
    else { if (!known.named && f.named) Object.assign(known, { name: f.name, kind: f.kind, named: true }); known.time ||= time; if (from === you) known.from = you; } // You added it, whoever talks about it later.
  } };
  const item = (i, time) => {
    const c = i.cells;
    if (i.tab === 'Out') { add(filesIn(c[0], { own }), you, time); for (const v of voices(c[1], names)) add(filesIn(v.text), v.name, time); } else {
      const w = i.signed(names); for (const x of w.cells.slice(0, -1)) add(filesIn(x), w.name, time);
      if (i.tab === 'Task') add(filesIn(w.cells.at(-1)), w.name, time);
    }
    if (i.tab !== 'Task') add(filesIn(i.said), you, time);
  };
  for (const tab of ['Out', 'In', 'Draft', 'Task']) for (const i of data.items[tab].toReversed()) item(i);
  const old = [...data.hall.map((m) => ({ time: m.time, m })), ...data.bin.map((b) => ({ time: b.time, b }))].filter(({ m, b }) => (m ?? b).text.includes('http') || (own && b?.text.includes('📎'))).sort((a, b) => (a.time < b.time ? 1 : a.time > b.time ? -1 : 0));
  for (const { time, m, b } of old) if (m) add(filesIn(m.text), m.from, time); else if (b.item) item(b.item, time); else add(filesIn(b.text), null, time);
  return [...all.values()].map((f) => ({ ...f, when: when(f.time) }));
}
