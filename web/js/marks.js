// A small Markdown reader. Helpers like to write **bold**, lists and [links](https://…), and Soba shows them the way they're meant.
// A text goes in, and pieces come out, like { words: 'Hi', bold: true }. The page puts them in as plain words, never as code.
// No page code in here, so it can be tested on its own. The iPhone app follows the same examples: tests/markdown.json.

const LETTER = /[\p{L}\p{M}\p{N}]/u;
/** Here a word may touch the next one, like in “이건 *중요*해요”. */
const TOUCHES = /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}]/u;
/** A letter or number in every other language. So “5*3*2” and “it`s” stay as they are. */
const near = (x) => LETTER.test(x) && !TOUCHES.test(x);
/** Slanted words start and end like words do. So “^_^” and “*.txt” stay as they are. */
const STARTS = /^[*_~`[]*[\p{L}\p{N}\p{Cs}\p{RI}\p{Extended_Pictographic}\p{Ps}\p{Pi}\p{Sc}"'+…]/u, ENDS = /[\p{L}\p{M}\p{N}\p{Cs}\p{RI}\p{Extended_Pictographic}\p{Pe}\p{Pf}\p{Sc}"'+.,:;!?…%。、！？][*_~`]*$/u;

const ADDRESS = /https?:\/\/[^\s<>"“”„«»「」、。]+/gu;
/** One after the other: a little face like (*^_^*), a sign with “\” in front, code, a link with a name, an address, and stars, lines or waves around words. */
const SIGN = new RegExp(String.raw`[(（](?!${'`'}|\*\*[^*]{1,9}\*\*[)）])(?:[^\s()（）\p{L}\p{N}]|[\p{L}\p{N}](?![\p{L}\p{N}])){2,12}[)）]|\\[!-\/:-@[-${'`'}\{-~]|${'`'}+|!?\[|<?${ADDRESS.source}|\*+|_+|~~+`, 'gu');
const NAMED = /!?\[((?:[^[\]\\]|\\.|\[[^[\]]*\])*)\]\(\s*<?([^\s()<>]*(?:\([^\s()<>]*\)[^\s()<>]*)*)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/yu;
const LOOK = { '*': { slanted: true }, '**': { bold: true }, '***': { bold: true, slanted: true }, '~~': { gone: true } };
LOOK._ = LOOK['*']; LOOK.__ = LOOK['**']; LOOK.___ = LOOK['***'];

/** A real web address. Never anything that could run in the page. */
const web = (words) => /^https?:\/\//i.test(words ?? '') && URL.canParse(words);
/** An address without the dot, bracket or star that belongs to the sentence. “…/wiki/Soba_(food)” keeps its own bracket. */
function trimmed(words, open) {
  for (const sign of ['**', '~~']) if (open.has(sign) && words.includes(sign)) words = words.slice(0, words.indexOf(sign));
  const extra = open.size ? '.,;:!?\'’)]`*_~' : '.,;:!?\'’)]`';
  let end = words.length;
  while (end && extra.includes(words[end - 1])) end -= 1;
  const bracket = words.includes('(') ? words.indexOf(')', end) : -1;
  return words.slice(0, bracket < 0 ? end : bracket + 1);
}
/** The boxes in one line of a table. */
const boxes = (line) => line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map((box) => box.split(/<br ?\/?>/i).map((x) => x.trim()).filter(Boolean).join(', ') || '–');
/** The line of dashes under the names in a table. */
const dashes = (names, line) => !!line?.includes('|') && names.includes('|') && /^[\s|:-]+$/.test(line) && boxes(line).every((x) => /^:?-+:?$/.test(x)) && boxes(line).length === boxes(names).length;

/**
 * `heads`: a short line that ends with “:” is a small heading. `cut`: the end is missing, so what's still open ends there.
 * `exact`: only addresses count, and every sign stays. That's for a message you send: you see what the other person gets.
 */
export function marks(text, { heads = false, cut = false, exact = false } = {}) {
  const bits = [], open = new Map(), steps = [], lines = (cut ? text.replace(/!?\[([^[\]\n]*)\]\([^()\s]*…$/, '$1…') : text).split('\n');
  const put = (words, look) => { if (words) bits.push({ ...look, words }); };
  /** Everything since the opening sign gets the look, and both signs go away. */
  const shut = (sign) => { const from = open.get(sign); open.delete(sign); bits[from].words = ''; for (const bit of bits.slice(from + 1)) Object.assign(bit, LOOK[sign]); };

  /** The real place stands behind the name, so nobody is led astray. Another address as the name? Then you see the real one. Only the address alone needs no place behind it: “bad.example (bank.example)” does. */
  function link(name, address, look) {
    const { hostname, username } = new URL(address), site = hostname.replace(/^www\./, ''), start = name.toLowerCase().replace(/^(?:https?:\/\/)?(?:www\.)?/, '');
    const told = start.startsWith(site) && /^(?:[/?#:][\p{L}\p{M}\p{N}/?#:@!$&'*+,;=.~%_-]*)?$/u.test(start.slice(site.length)), fake = !told && /^(?:https?:|www\.)/i.test(name), plain = !name || fake;
    put(plain ? address : name, { ...look, url: address });
    if (plain ? username : !told) put(` (${site})`, { ...look, soft: true, site: true });
  }
  function read(words, look, last) {
    const signs = exact ? ADDRESS : SIGN;
    for (let at = 0; ;) {
      signs.lastIndex = at;
      const m = signs.exec(words), start = m?.index ?? words.length;
      put(words.slice(at, start), look);
      if (!m) return;
      const sign = m[0], c = sign[0], n = sign.length, before = words[start - 1] ?? ' ';
      at = start + n;
      const after = words[at] ?? ' ';
      if (c === '(' || c === '（') put(sign, look);
      else if (c === '\\') put(before === '¯' ? sign : sign[1], look); // “¯\_(ツ)_/¯” keeps its arm.
      else if (c === '`') {
        let end = words.indexOf(sign, at);
        while (end >= 0 && words[end + n] === '`') { end += n; while (words[end] === '`') end += 1; end = words.indexOf(sign, end); }
        if (end < 0 && last) end = words.length;
        const inside = words.slice(at, Math.max(end, at));
        if (!inside.trim() || (near(before) && near(after)) || /^[^([（]{0,6}[)）]/u.test(inside)) { put(sign, look); continue; } // “it`s”, and “( ´∀`)” is a face, too.
        put(inside, { ...look, code: true });
        at = end + n;
      } else if (c === '!' || c === '[') {
        NAMED.lastIndex = start;
        const [all, name = '', to] = NAMED.exec(words) ?? [], label = bare(name).trim(), mail = /^mailto:([^?]+)/i.exec(to ?? '')?.[1];
        if (!mail && !web(to)) { put(sign, look); continue; }
        if (mail) put(!label || label === mail ? mail : `${label} (${mail})`, look); else link(c === '!' && label ? `🖼️ ${label}` : label, to, look); // A picture is only a link. Nothing is loaded from other places.
        at = start + all.length;
      } else if (c === 'h' || c === '<') {
        const framed = c === '<' && after === '>', address = framed ? sign.slice(1) : trimmed(sign.replace('<', ''), open);
        if (c === '<' && !framed) put('<', look);
        if (web(address)) link('', address, look); else put(address, look);
        at = framed ? at + 1 : start + (c === '<') + address.length;
      } else {
        const loose = c === '*' && n > 1; // Two stars are nearly always meant. One star or line can be many things.
        const opens = LOOK[sign] && (loose ? after.trim() && after !== '/' && !(near(before) && near(after)) : STARTS.test(words.slice(at, at + 4)) && !(c === '*' ? near : (x) => LETTER.test(x))(before));
        const closes = loose ? before.trim() : ENDS.test(words.slice(Math.max(0, start - 4), start)) && !(c === '*' ? near(after) : c === '_' && LETTER.test(after));
        const done = !closes ? [] : open.has(sign) ? [sign] : n === 3 && open.has(c) && open.has(c + c) ? [c, c + c] : [];
        done.forEach(shut);
        if (done.length) continue;
        put(sign, look);
        if (opens) open.set(sign, bits.length - 1);
      }
    }
  }

  const headed = (words) => (heads && words.length < 80 && words.endsWith(':') && !/^[•\-–*0-9]/.test(words) ? { bold: true } : {});
  let code = 0, table = false, first = true;
  const line = (look) => { if (!first) put('\n', look); first = false; };
  for (const [i, words] of lines.entries()) {
    if (exact) { line(); read(words, headed(words)); continue; }
    if (/^\s*```+[^`]*$/.test(words) && (!code || words.trim().endsWith('```'))) { code = code ? 0 : 1; open.clear(); continue; }
    if (code) { line(code > 1 && { code: true }); put(words, { code: true }); code = 2; continue; }
    if (table && dashes(lines[i - 1], words)) continue;
    const names = !table && dashes(words, lines[i + 1]), last = cut && i === lines.length - 1;
    table = names || (table && words.includes('|'));
    line();
    if (table) { // Side by side is too wide for a phone. So each line stays one line: “Tea · 500”.
      for (const [n, box] of boxes(words).entries()) { open.clear(); if (n) put(' · ', { soft: true }); read(box, names ? { bold: true } : {}, last); }
      open.clear(); continue;
    }
    if (!words.trim()) { open.clear(); continue; }
    if (/^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,})$/.test(words)) { open.clear(); put('· · ·', { soft: true }); continue; }
    let rest = words, look = {};
    const quote = /^\s*(?:>\s*)*>(?:\s+|$)/.exec(rest);
    if (quote) { open.clear(); rest = rest.slice(quote[0].length); look = { soft: true }; put('▎ ', look); }
    const title = /^\s{0,3}(#{1,6})\s+(?=\S)/.exec(rest);
    if (title) { open.clear(); read(rest.slice(title[0].length).trimEnd().replace(/\s#+$/, '').trimEnd(), { ...look, bold: true, ...(title[1].length < 3 && { big: true }) }, last); open.clear(); continue; }
    const item = /^(\s*)(?:([-*])\s+(?:\[([ xX])\]\s+)?|\d{1,3}[.)]\s+)(?=\S)/.exec(rest);
    if (item) {
      const [all, space, dot, box] = item, deep = space.replaceAll('\t', '    ').length;
      while (steps.length && steps.at(-1) >= deep) steps.pop();
      open.clear();
      put('\u2003'.repeat(steps.length) + (!dot ? all.slice(space.length) : box === undefined ? '• ' : box === ' ' ? '⬜ ' : '✅ '), look);
      steps.push(deep); rest = rest.slice(all.length);
    } else if (!/^\s/.test(rest)) steps.length = 0;
    read(rest, { ...look, ...headed(words) }, last);
  }
  if (cut) for (const sign of ['***', '**', '___', '__', '~~']) if (open.has(sign)) shut(sign);

  return tidy(bits);
}

/** Pieces that look the same become one. */
function tidy(bits) {
  const out = [], same = (a, b) => ['bold', 'slanted', 'gone', 'code', 'soft', 'big', 'site', 'url'].every((k) => a[k] === b[k]);
  for (const bit of bits.filter((b) => b.words)) if (out.length && !bit.url && same(out.at(-1), bit)) out.at(-1).words += bit.words; else out.push(bit);
  return out;
}

const LISTED = /^(\u2003*)(?:[•⬜✅]|\d{1,3}[.)])\s+/;
/**
 * The same pieces again, row by row. Each line of a list gets a row of its own, so a long line can go on under its words and not under the dot. A quote gets one, too.
 * All plain lines that follow each other stay together, with their empty lines. The iPhone app does it the same way, in Marks.swift.
 * `sign`: “• ”, “10. ” or “✅ ”, with the space in front for a list inside a list. `wide`: the longest sign of the same list, so all words start at the same place. `next`: the row before belongs to the list, too.
 */
export function rows(bits) {
  const lines = [[]], starts = [], out = [];
  for (const bit of bits) for (const [n, words] of bit.words.split('\n').entries()) {
    if (n) { starts.push({ ...bit, words: '\n' }); lines.push([]); }
    if (words) lines.at(-1).push({ ...bit, words });
  }
  let wide;
  for (const [n, line] of lines.entries()) {
    const [one] = line, last = out.at(-1), start = starts[n - 1];
    const [sign, deep] = (one && !one.big && !one.code && !one.url && LISTED.exec(one.words)) || [];
    if (one?.soft && one.words.startsWith('▎ ')) {
      one.words = one.words.slice(2);
      if (last?.quote) last.marks.push({ ...start, soft: true }, ...line); else out.push({ quote: true, marks: line });
    } else if (sign && (line.length > 1 || one.words.length > sign.length)) { // Only a sign and no words: that's no list.
      const next = !!last?.sign, at = deep.length;
      if (!next) wide = [];
      if (!(wide[at]?.length >= sign.length)) wide[at] = sign;
      out.push({ sign: { ...one, words: sign }, wide, at, next, marks: line });
      one.words = one.words.slice(sign.length);
    } else if (last && !last.sign && !last.quote) last.marks.push(start, ...line);
    else out.push({ marks: line });
  }
  return out.map(({ wide: all, at, ...row }) => ({ ...row, ...(all && { wide: all[at] }), marks: tidy(row.marks) }));
}

/** Only the words, for a title or a small line. */
export const bare = (text) => marks(text).filter((bit) => !bit.site).map((bit) => bit.words).join('');
