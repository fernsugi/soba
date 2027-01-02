// What a Soba sheet looks like, and how to read and write it safely.
// The same rules as in the iPhone app. No page code in here, so it can be tested on its own.

import { bare } from './marks.js';
import { dayLine, half, oldRules } from './rules.js';
import { language, say } from './words.js';

/** The four tabs with one item per column, and the labels of their boxes from row 3 down. */
export const FIELDS = {
  In: ['What?', 'Why?', 'How?', 'Your reply'],
  Out: ['Your request', 'Agent’s answer', 'Your reply'],
  Draft: ['Where?', 'Who?', 'What?', 'Why?', 'Your reply'],
  Task: ['What?', 'Priority', 'Status', 'Until', 'Agent’s note'],
};
export const PRIORITIES = ['High', 'Medium', 'Low'];
export const STATUSES = ['To do', 'In progress', 'Waiting', 'Stuck', 'Done'];
/** In the sheet these words are always English, or Soba can't find things. On the page they may be in your language. */
const SHOWN = { High: () => say('High'), Medium: () => say('Medium'), Low: () => say('Low'), 'To do': () => say('To do'), 'In progress': () => say('In progress'), Waiting: () => say('Waiting'), Stuck: () => say('Stuck'), Done: () => say('Done') };
export const shown = (word) => (Object.hasOwn(SHOWN, word) ? SHOWN[word]() : word);
/** What “Make my Book” writes in Out for you. Your AIs know these words, so they stay in English. The end may change one day, so only the start counts. */
export const BOOK_WISH = 'Please make my Book 📖 Write the good parts of Hall and Bin in it. Make it easy to read, with Markdown: one bold line first, then small headlines and short lists.';
/** Did you write it yourself, like a new Book says? “Please make my Book” counts, too. “Please make my booking” is something else. */
const BOOK_START = /^\s*(?:please )?make my book(?:\s*📖|[\s.!。！]*$)/iu;
/** Hall and Bin get longer every day. With more than FULL rows Soba offers to make your Book. Your AIs move the old rows then. Soba itself never moves or deletes a row. */
export const FULL = 1000;
const TABS = Object.keys(FIELDS);
const FIRST = 3; // Items start in column C, and in row 3.

// MARK: small helpers for words

export const filled = (s) => !!s && s.trim() !== '';
const letters = new Intl.Segmenter();
/** The letters you see. An emoji counts as one. */
export const split = (s) => Array.from(letters.segment(s), (x) => x.segment);
/** A short number for some words. So a place or a person can be remembered without the words themselves. */
export const number = (words) => { let n = 5381; for (const c of words) n = (Math.imul(n, 33) ^ c.codePointAt(0)) >>> 0; return n.toString(36); };
/** “Ｓｏｂａ” in wide letters is “soba”, too. */
const plain = (s) => s.normalize('NFKC').toLocaleLowerCase();
/** Without the signs of Markdown, quickly. So “bold word” finds “a **bold** word”, too. */
const light = (s) => s.replace(/\]\([^()\s]*\)|[*_~`[\]\\]+/g, '');
export const has = (s, words) => { const all = plain(s), find = plain(words), some = light(find); return all.includes(find) || (some !== '' && light(all).includes(some)); };

/** The first part of a long text, or null when it's short enough already. */
export function short(text, size, lines) {
  if (text.length <= size && text.split('\n').length <= lines) return null;
  const all = split(text);
  let cut = 0, n = 0;
  while (cut < all.length && cut < size && n < lines) { if (/[\r\n]/.test(all[cut])) n += 1; cut += 1; }
  if (split(all.slice(cut).join('').trim()).length <= 40) return null;
  const head = all.slice(0, cut);
  const gap = n < lines ? head.findLastIndex((c) => c === ' ' || c === '\n') : -1;
  return head.slice(0, gap < 0 ? cut : gap).join('').trim() + '…';
}

/** The words around the first match, on one line. */
export function around(text, words) {
  const at = text.toLocaleLowerCase().indexOf(words.toLocaleLowerCase());
  if (at < 0) return null;
  let from = Math.max(0, at - 24), to = Math.min(text.length, at + words.length + 60);
  // Cut between words, never inside one.
  if (from > 0) { const gap = text.slice(from, at).search(/\s/); if (gap >= 0) from += gap + 1; }
  if (to < text.length) { const gap = text.slice(at + words.length, to).search(/\s\S*$/); if (gap >= 0) to = at + words.length + gap; }
  return (from > 0 ? '…' : '') + text.slice(from, to).split(/\s+/).filter(Boolean).join(' ') + (to < text.length ? '…' : '');
}

/** In your own time zone: “2026-12-27 09:30 JST”, or “2026-12-27 01:30 GMT+1”. */
export function stamp(date = new Date(), zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const get = (options) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, ...options }).formatToParts(date).map((p) => [p.type, p.value]));
  const d = get({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `${d.year}-${d.month}-${d.day} ${d.hour}:${d.minute} ${zone === 'Asia/Tokyo' ? 'JST' : get({ timeZoneName: 'short' }).timeZoneName ?? 'UTC'}`;
}
/** The same day as in `stamp()`, only much quicker: Hall and Bin ask for it again for every line they show. */
const thisDay = (d = new Date()) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
/** Writes a day in your language: “12월 26일”. Making one of these is slow, so each one stays. It knows only UTC, so the day stays right when you travel with the page open. */
const WRITERS = {}, writer = (year) => WRITERS[`${language} ${year}`] ??= new Intl.DateTimeFormat(language, { timeZone: 'UTC', month: 'short', day: 'numeric', ...(year && { year: 'numeric' }) });
/** “2026-12-27 00:26 JST” becomes “00:26” today, or “Dec 26, 21:10” before that. */
export function when(text, today = thisDay()) {
  const t = text.trim().replace(/^(\d{4}-\d\d-\d\d(?: \d\d?:\d\d)?) (?:[A-Z]{2,5}|(?:GMT|UTC)[+-]\d{1,2}(?::\d\d)?)$/, '$1');
  if (t.startsWith(today)) return t.slice(today.length).trim();
  const m = /^(\d{4})-(\d\d)-(\d\d)(?: (.+))?$/.exec(t), month = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m?.[2]) - 1];
  if (!month) return t;
  if (language !== 'en') return writer(m[1] !== today.slice(0, 4)).format(Date.UTC(m[1], m[2] - 1, m[3])) + (m[4] ? ` ${m[4]}` : ''); // “12월 26일 21:10”
  return `${month} ${Number(m[3])}${m[1] === today.slice(0, 4) ? '' : ` ${m[1]}`}${m[4] ? `, ${m[4]}` : ''}`;
}

/** The first line of a page in your Book, without its dot. */
export const hint = (text) => (bare(text).split('\n').find(filled) ?? '').replace(/^[•·▎\-–*\s]+|[•·\-–*\s]+$/g, '');

// MARK: places in the sheet

const column = (n) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
/** {tab, row, col, rows, cols} the way the sheet writes it: 'Out'!C3:C5. Without rows it's the whole tab. */
export function a1({ tab, row = 1, col = 1, rows, cols }) {
  const name = `'${tab.replaceAll("'", "''")}'`;
  return rows ? `${name}!${column(col)}${row}:${column(col + cols - 1)}${row + rows - 1}` : name;
}
/** “Hall!B48:E48” back into numbers. */
export function area(text) {
  const m = /^(.+)!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(text);
  if (!m) return null;
  const number = (s) => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
  const row = Number(m[3]), col = number(m[2]);
  return { tab: m[1].replace(/^'|'$/g, '').replaceAll("''", "'"), row, col, rows: Number(m[5] ?? row) - row + 1, cols: number(m[4] ?? m[2]) - col + 1 };
}
const at = (grid, row, col) => String(grid[row - 1]?.[col - 1] ?? '');
const width = (grid) => grid.reduce((n, row) => Math.max(n, row.length), 0);

/** Something you should know, in kind words. The marks say what kind of trouble it is. */
export class SobaError extends Error {
  constructor(text, marks = {}) { super(text); Object.assign(this, marks); }
}
/** Behind the words that are about to go, before a number that's nowhere else. Did the net drop in the middle? Then it's still in the sheet, but Soba never shows it. */
const GOING = ' 🗑️ ', unmarked = (words) => words.replace(/ 🗑️ [\da-f]{8}$/, '');
const changed = () => new SobaError(say('Someone just updated this. Take another look, then try again.'), { changed: true });
const unsure = (marks) => new SobaError(say('The connection dropped while saving. Check if it’s there before you do it again.'), { ...marks, maybeSaved: true });

// MARK: what's in the sheet

/** A line like “👉 Pick one: yes / no / later”. */
const PICK = /^[^\p{L}\p{N}_\r\n]*pick one[^\p{L}\p{N}_\r\n]*[:：](.*)$/gimu;
/**
 * An answer button never says send, share, publish, delete, pay or buy, also not in other big languages. For a big step you type the word yourself.
 * No list has every language. What keeps you safe is the house rule: a tap here is a choice, and big steps need your yes in the AI's own chat.
 */
const BIG = new RegExp([
  // English, then Japanese, Chinese and Korean.
  String.raw`\b(?:(?:re-?)?(?:send|sent|share|publish|delete|erase|wipe|pay|buy|purchase|submit)(?:s|d|ed)?|(?:re-?)?(?:send|shar|publish|delet|eras|wip|pay|buy|purchas|submitt)ing|(?:post|order) (?:it|this|now))\b`,
  '送信|(?<!見)送(?:る|っ|り|付|金)|提出|共有|シェア|公開|投稿|削除|消(?:す|去|して)|(?<!取り)消し|支払|払(?:う|っ|い)|振り?込|購入|買(?:う|っ|い(?!物))|注文|設定を', // 見送る is only “not this time”.
  '发送|發送|寄出|寄给|分享|共享|公开|发布|發布|删除|刪除|删掉|支付|付款|购买|購買|转账|轉帳',
  '보(?:내|낼|낸|냄|냅)|발송|전송|제출|공유|게시|공개|올(?:려|리기|릴)|삭제|지(?:우기|워|울)|결제|지불|송금|이체|구매|구입|주문|설정을',
  // Whole words in Spanish, Portuguese, Italian, French, German, Dutch, Indonesian, Turkish, Vietnamese and Filipino.
  String.raw`(?<!\p{L})(?:${[
    'env[ií](?:a|o|e|ar|al[oa]|en|ado)', 'm[aá]nd(?:a|ar|are|al[oa]|e)', 'invi(?:a|o|are|al[oa])', 'compart(?:e|ir|a|o)', 'compartilh(?:a|e|ar)', 'partilh(?:a|e|ar)', 'condivid(?:i|ere|o)',
    'publi(?:ca|car|que|co|er|ez|e|é)', 'pubblic(?:a|are|o)', 'b[oó]rr(?:a|ar|al[oa]|e)', 'elim[ií]n(?:a|ar|are|al[oa]|e)', 'apag(?:a|ar|ue)', 'exclu(?:i|ir|a)', 'cancell(?:a|are)',
    'pag(?:a|ar|are|o|ue|al[oa])', 'compr(?:a|ar|are|o|e|al[oa])', 'envo(?:ie|yer|yez)', 'partag(?:e|er|ez)', 'supprim(?:e|er|ez)', 'efface[rz]?', 'pa(?:ie|ye|yer|yez)', 'ach(?:ète|eter|etez)',
    '(?:ab|ver)?(?:senden?|schicken?)', 'teilen?', 'veröffentlichen?', 'löschen?', '(?:be)?zahlen?', 'kaufen?', 'verst(?:uur|uren)', 'verzend(?:en)?', 'de(?:el|len)', 'publice(?:er|ren)', 'verwijder(?:en)?', 'beta(?:al|len)', 'ko(?:op|pen)',
    'kirim(?:kan)?', 'bagikan', 'hapus', 'bayar', 'beli', 'terbitkan', 'gönder', 'paylaş', 'sil', 'öde', 'satın al', 'yayınla', 'gửi', 'chia sẻ', 'x[oó][aá]', 'thanh toán', 'mua', 'đăng', 'ipadala', 'ibahagi', 'burahin', 'bayaran', 'bilhin',
  ].join('|')})(?!\p{L})`,
  // Russian, Thai, Hindi and Arabic.
  'отправ|пошл|поделит|опублик|удал|сотри|оплат|заплат|купи|ส่ง|แชร์|ลบ|จ่าย|ซื้อ|เผยแพร่|भेज|साझा|हटा|मिटा|भुगतान|खरीद|ارسل|أرسل|إرسال|شارك|مشاركة|احذف|حذف|ادفع|دفع|شراء|اشتر|انشر|نشر',
].join('|'), 'iu');
const big = (words) => BIG.test(words.normalize('NFKC'));
/** “Which one?” and “Write your name” need your own words, so “Go for it” is no answer there. In English, Korean and Japanese.
 *  The iPhone app has the same two, openWhat and openHow in Sheet.swift. Both follow the same examples: tests/quick.json. */
const OPEN_WHAT = /^[^\p{L}\p{N}_]*(?:which|what|when|where|who|how)\b|언제(?!든|나)|어디|누구|누가|무엇|무슨|뭐|뭘|어느|어떤|어떻게|몇|얼마|왜|(?:いつ|どこ|誰|だれ|何|なに)(?![かも])|どの|どれ|どちら|どっち|どう(?![かぞ])|いくつ|いくら|なぜ/iu;
const OPEN_HOW = /\b(?:write|type|reply|say|tell|pick|choose|which)\b|(?:써|적어|골라|알려|답해|답장해|말해|정해|선택해|입력해) ?(?:줘|주|봐)|(?:書い|答え|教え|決め|選択し|入力し|返事し|返信し|伝え|知らせ)て|選んで/iu;

/**
 * Who wrote what: splits words at their signs, like a last line “— Mochi”. Only the name of a helper in Role counts, so a quote keeps its “— Somebody”.
 * No name means we don't know who it was, and then Soba never guesses. A name is a label, not a proof: nothing is ever allowed because of it.
 */
export function voices(text, names) {
  const known = names.map((n) => n.trim()).filter(filled), lines = text.split('\n'), last = lines.findLastIndex(filled);
  if (!known.length || !/[—–]/.test(text)) return filled(text) ? [{ name: null, text: text.trim() }] : [];
  const sign = new RegExp(`(?:^|\\s)[*_]*[—–]\\s*[*_]*(${known.map((n) => n.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')).join('|')})([^\\p{L}\\p{N}]*)$`, 'iu');
  const alone = (line) => sign.exec(line.trimStart())?.index === 0;
  const lastSign = lines.findLastIndex((line, i) => i === last ? sign.test(line) : alone(line));
  // A blank line and just “— Momo” can still be one answer. Look for words before the next sign.
  const anotherAnswer = (i) => {
    if (i >= lastSign || filled(lines[i + 1])) return false;
    // A list can pair each item with a name, like “• Soup — Pip”.
    if (/^\s*(?:>\s*)*(?:(?:[•◦▪*+–—✅⬜👉-]\uFE0F?|\d+[.)])\s|\d\uFE0F?\u20E3|[①-⑳🔟・])/u.test(lines[i])) return false;
    let next = i + 2;
    while (next < lastSign && !filled(lines[next])) next++;
    return !alone(lines[next]);
  };
  const list = [];
  let part = [];
  const close = (name, suffix = '') => {
    let words = part.join('\n').trim();
    part = [];
    if (!words) return;
    // Close only open notes, even across lines. An earlier smiley like :) cannot close a later note. Japanese has wide brackets, and some people mix them.
    const open = [...words].reduce((n, c) => ('(（'.includes(c) ? n + 1 : ')）'.includes(c) && n ? n - 1 : n), 0);
    words += [...suffix].filter((c) => ')）'.includes(c)).slice(0, open).join('');
    // “Pick one: …” under a sign still belongs to that helper.
    if (!name && list.length && !words.includes('\n') && words.match(PICK)) list.at(-1).text += `\n\n${words}`;
    else list.push({ name, text: words });
  };
  for (const [i, line] of lines.entries()) {
    const m = sign.exec(line), before = line.slice(0, m?.index);
    // An inline sign can also end a paragraph before another signed answer. Keep questions like “Who — Pip?” intact.
    // “I asked — Pip” at that same break can look just like a sign. A sign on its own line is clearer.
    const signed = m && (i === last || !filled(before) || (anotherAnswer(i) && /^[*_\s)）\p{Extended_Pictographic}\p{Emoji_Component}]*$/u.test(m[2])));
    part.push(signed ? before : line);
    if (signed) close(known.find((n) => n.toLowerCase() === m[1].toLowerCase()) ?? m[1], m[2]);
  }
  close(null);
  return list;
}
const SEND = ['send', 'it', 'this', 'now', 'please', 'just', 'ok', 'okay', 'yes', 'thanks'], NOT_SURE = /[?？؟¿❓❔⁉❌❎✖✗✘🚫⛔🛑✋🙅👎🤔⏳⏸]|[~～〜][^]*[~～〜]/u;
/**
 * Words that only mean “send it”. In a draft's box they are the same as the button: never without a name, and with time to undo.
 * “send?” is a question, and “send 2” may mean the second one, so these go to your team. The iPhone app has the same one, saysSend in Sheet.swift. Both follow the same examples: tests/send.json.
 */
export const saysSend = (text) => {
  const words = text.toLowerCase().replaceAll('thank you', 'thanks').match(/(?:[\p{Alphabetic}\p{N}]\p{M}*)+/gu) ?? [];
  return words.includes('send') && words.every((w) => SEND.includes(w)) && !NOT_SURE.test(text);
};
export const noName = () => say('There’s no name on this draft yet, so it can’t be sent.');
/** A line like “— Mochi”, and one that starts with ⏳. Both may be **bold** or in a title. */
const signs = (l) => /^[*_]*— /.test(l) && l.length < 25, BUSY = /^(?:#+ )?[*_]*⏳/u;
/** Plain web links: they open the app when it's there, and the website when it isn't. */
const HELPERS = [['Claude', 'https://claude.ai/code/'], ['Codex', 'https://chatgpt.com/codex/open-app'], ['ChatGPT', 'https://chatgpt.com/']];

/** One column in In, Out, Draft or Task. */
export class Item {
  constructor(tab, col, cells) { this.tab = tab; this.col = col; this.cells = cells; }
  get id() { return `${this.tab}-${this.col}-${this.cells[0]}`; }
  get said() { return this.cells.at(-1); }
  /** A number for all its words but your reply. Another number means someone changed it, so you look again before a tap counts. */
  get look() { return number(this.cells.slice(0, this.tab === 'Task' ? 1 : -1).join('\n')); }
  /** The name of the box where your half-typed words for it wait: its place and a number, so no words from the sheet get into the browser's memory.
   *  For a draft it's this very letter: where, who and what. Another letter in the same place starts with an empty box.
   *  A change of your reply belongs to that one reply. Did someone write a newer one there? Then it's another box, so your change never lands on top of it. */
  box(start = '', cells = this.tab === 'Draft' ? 3 : 1) { return `${start}${this.tab}-${this.col}-${number(this.cells.slice(0, cells).join('\n'))}${start === 'edit-reply-' ? `-${number(this.said)}` : ''}`; }
  /** The boxes you can type in right now. */
  get boxes() {
    if (this.tab === 'Task') return [];
    if (this.tab === 'Out' && !this.answered) return [this.box('edit-request-')];
    return [this.box(filled(this.said) ? 'edit-reply-' : '')];
  }
  /** ⏳ in front of any line means: not done yet, the team is still on it. Only the newest words count, the ones after the last “— Name”.
   *  Do they also ask you something with “Pick one”? Then it's your turn, unless ⏳ comes first. An older “Pick one” above doesn't count. */
  get stillGoing() {
    if (this.tab !== 'Out' || !this.cells[1].includes('⏳')) return false;
    const lines = this.cells[1].split('\n').map((l) => l.trim()).filter(Boolean), start = lines.slice(0, -1).findLastIndex(signs) + 1;
    const newest = lines.slice(start), ask = this.#pick;
    return BUSY.test(newest[0]) || ((!ask || ask.over) && newest.some((l) => BUSY.test(l)));
  }
  get answered() { return this.tab === 'Out' && filled(this.cells[1]); }
  get done() { return this.tab === 'Task' && this.cells[2] === 'Done'; }
  /** Waiting for you, not for the team. */
  get needsYou() {
    if (this.tab === 'Task' || filled(this.said)) return false;
    return this.tab === 'In' ? filled(this.cells[0]) : this.tab === 'Draft' ? filled(this.cells[2]) : this.answered && !this.stillGoing;
  }
  /** The team may be sending it already, so “send” can't be changed afterwards. */
  get sending() { return this.tab === 'Draft' && this.said.trim().toLowerCase() === 'send'; }
  /** Why a draft can't go out yet, or nothing. A helper may still be writing it: “send” under an empty letter would count for words you never saw. */
  get notReady() { return !filled(this.cells[1]) ? noName() : filled(this.cells[2]) ? '' : say('There are no words in this draft yet, so it can’t be sent.'); }
  /** The words after the last “— Name” but one. A “Pick one” line belongs to the helper above it. */
  get #newestPart() {
    const lines = this.cells[1].split('\n').map((l) => l.trim()).filter((l) => l && !l.match(PICK));
    return lines.slice(lines.slice(0, -1).findLastIndex(signs) + 1).join('\n');
  }
  /** An app you're asked to open, in In or in the newest part of an answer. “Open Claude”, “open the Claude app” and “open our chat in Claude” count, a helper's signature doesn't.
   *  Not after a no, like “Don't open Claude” or “You don't have to open Claude”. */
  get app() {
    if (!['In', 'Out'].includes(this.tab) || !this.needsYou) return null;
    const words = bare(this.tab === 'In' ? this.cells.slice(0, 3).join('\n') : this.#newestPart);
    const found = HELPERS.find(([name]) => new RegExp(`(?<!\\b(?:don['’]t|do not|never|no need to|don['’]t (?:need|have) to|do not (?:need|have) to) )\\bopen (?:(?:the |your )?|[^.!?\\n]{1,60} in (?:the |your )?)${name}\\b`, 'i').test(words));
    return found ? { name: found[0], link: found[1] } : null;
  }

  /** Where a helper asks: How in In, the answer itself in Out. */
  get #asked() { return this.tab === 'Out' ? this.cells[1] : this.cells[2]; }
  /** The line there that sets your one-tap answers: “Pick one: yes / no / later”. ⏳ or ✅ in front of a line below it means: a helper took your answer already, so that question is over. */
  get #pick() {
    const line = [...this.#asked.matchAll(PICK)].at(-1);
    if (line) line.over = this.#asked.slice(line.index + line[0].length).split('\n').some((l) => /^[*_]*[⏳✅]/u.test(l.trim()));
    return line;
  }
  /** All the answers in that line. */
  get #offered() {
    const { 1: rest, over } = this.#pick;
    if (over) return [];
    // With spaces around the slashes, a date like 1/9 stays in one piece.
    const line = rest.replaceAll('／', '/'), list = line.split(line.includes(' / ') ? ' / ' : '/').map((x) => x.replace(/^[\s“”「」"*_`]+|[\s“”「」"*_`]+$/g, '')).filter(filled);
    const fine = list.length >= 2 && list.length <= 4 && list.every((x) => split(x).length < 23) && new Set(list.map((x) => x.toLowerCase())).size === list.length;
    return fine ? list : [];
  }
  /** A big step like “Post it on X” is never a button. Two or more other answers still are, and then the whole line stays on the card, so nothing is hidden. */
  get #choices() {
    const safe = this.#offered.filter((x) => !big(x));
    return safe.length > 1 ? safe : [];
  }
  /** How, or the answer in Out, without the line that your buttons say already. */
  get how() {
    const text = this.#asked, line = this.#pick;
    if (!line || !this.quick.length || this.quick.length < this.#offered.length) return text;
    return (text.slice(0, line.index) + text.slice(line.index + line[0].length)).replace(/\n{3,}/g, '\n\n').trim();
  }
  /** The one helper who wrote this question, draft or note, and the words without the sign. A draft's own words are never touched. */
  signed(names) {
    const cells = [...this.cells], found = new Set(), nobody = { name: null, cells: this.cells };
    for (const i of { In: [0, 1, 2], Draft: [3], Task: [4] }[this.tab] ?? []) {
      const list = voices(cells[i], names);
      if (list.length > 1) return nobody;
      if (!list[0]?.name) continue;
      found.add(list[0].name);
      cells[i] = i === 2 ? voices(this.how, names)[0]?.text ?? '' : list[0].text; // Without the line that the buttons say.
    }
    return found.size === 1 ? { name: [...found][0], cells } : nobody;
  }
  /**
   * Answers you can give with one tap. A helper can set them with a line: “Pick one: yes / no / later”.
   * Without that line, in In only: Write “yes” or “later”, or Write 1, 2 or 3.
   */
  get quick() {
    if ((this.tab !== 'In' && this.tab !== 'Out') || !this.needsYou) return [];
    if (this.#pick) return this.#choices;
    if (this.tab === 'Out') return [];
    // “Don't write “delete” yet” is a warning, so “delete” is no answer to tap.
    const how = this.cells[2].replace(/\b(?:\w+n[’']t|cannot|not|never|no need to)(?: (?:just|ever|only|need to|have to))? (?:write|type|reply|say)(?: with)? (?:[“"][^”"\n]*[”"]|\w{1,2}\b)(?:(?:,|,? (?:or|and)) (?:[“"][^”"\n]*[”"]|\w{1,2}\b))*/gi, '');
    const plain = /\b(?:write|type|reply|say)(?: with)? ((?:\w{1,2}, )*\w{1,2},? or \w{1,2})\b/i.exec(how);
    const list = plain ? plain[1].replace(/,? or /g, ',').split(',').map((x) => x.trim()) : [];
    // Every quoted answer in that sentence counts, so “yes” never stands alone without its “no”.
    for (const part of how.matchAll(/\b(?:write|type|reply|say)(?: with)? ([“"][^.\n!?]*)/gi)) list.push(...Array.from(part[1].matchAll(/[“"]([^”"\n]{1,22})[”"]/g), (m) => m[1]));
    const seen = new Set(), own = list.filter((x) => filled(x) && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
    if (own.length) return own.some(big) ? [] : own.slice(0, 4);
    // “Ok” is no answer to “Reply with a name”, so then you write your own.
    return OPEN_HOW.test(this.cells[2]) || OPEN_WHAT.test(this.cells[0]) ? [] : [say('Go for it'), say('Not now')];
  }

  get title() {
    const t = this.tab === 'Draft' ? (filled(this.cells[1]) ? say('To {name}', { name: this.cells[1] }) : this.cells[2]) : this.cells[0];
    return filled(t) ? t.trim() : say('(no words yet)');
  }
  get state() {
    if (this.tab === 'In') return this.needsYou ? say('A question for you') : say('You replied');
    if (this.tab === 'Draft') return this.needsYou ? say('A draft to check') : this.sending ? say('You said send') : filled(this.said) ? say('You asked for changes') : say('Being written');
    if (this.tab === 'Out') return filled(this.said) ? say('You replied') : this.stillGoing ? say('The team is on it') : this.answered ? say('Your answer is here') : say('Waiting for the team');
    return filled(this.cells[2]) ? shown(this.cells[2]) : say('No status');
  }
  /** What the card on Home shows under the title. */
  get cardWords() { return (this.tab === 'In' ? [this.cells[1], this.how] : this.tab === 'Out' ? [this.how] : [this.cells[2]]).filter(filled).join('\n\n'); }
  /** The card can't show everything you'd say yes to, so you read the page first. A draft counts where it goes and every name too. */
  get readFirst() {
    const long = (s) => short(s, 110, 3) !== null;
    if (short(this.cardWords, 240, 7) !== null) return true;
    if (this.tab === 'In') return long(this.title);
    return this.tab === 'Draft' && (!filled(this.cells[0]) || !filled(this.cells[1]) || long(this.cells[0]) || long(this.title));
  }
}

/** The small buttons on top of Bin, one for each tab, and one for the rest. */
const TABS_IN_BIN = ['In', 'Out', 'Task', 'Draft'];
// Stable filter IDs keep a selected Bin category across language changes.
export const KINDS = ['Questions', 'Requests', 'Tasks', 'Drafts', 'Other'];
export const kindNames = () => [say('Questions'), say('Requests'), say('Tasks'), say('Drafts'), say('Other')];
/** One finished row in Bin. */
export class Binned {
  constructor(row, time, text) { this.row = row; this.time = time; this.text = unmarked(text); this.item = Binned.#read(this.text); }
  /** The saved words as an item again. Null when a helper saved them in another way: then you see them just as they are. */
  static #read(text) {
    const cut = text.indexOf(' | '), tab = text.slice(0, Math.max(cut, 0)).trim();
    if (!TABS.includes(tab)) return null;
    const skip = '[^\\p{L}|]*'; // Some helpers copy the label with its emoji.
    // Some wrote “What:” or “Note:”, so the small differences don't matter.
    const labels = FIELDS[tab].map((f) => `${f.endsWith('note') ? '(?:Agent[’\']s )?note' : f.replace('?', '').replaceAll('’', "[’']")}\\??:[ \\t]*`);
    let rest = text.slice(cut + 3);
    const cells = [];
    for (const [i, label] of labels.entries()) {
      const m = new RegExp((i ? '\\s\\|\\s' : '^') + skip + label, 'iu').exec(rest);
      if (!m) return null;
      if (i) cells.push(rest.slice(0, m.index));
      rest = rest.slice(m.index + m[0].length);
    }
    return new Item(tab, 0, [...cells, rest].map((c) => (c.trim() === '(blank)' ? '' : c.trim())));
  }
  get kind() { return KINDS[TABS_IN_BIN.indexOf(this.item?.tab)] ?? KINDS.at(-1); }
  get label() { return { In: say('Question'), Out: say('Request'), Draft: say('Draft'), Task: say('Task') }[this.item?.tab] ?? (this.text.startsWith('Custom |') ? say('Wish') : ''); }
  get title() {
    return this.item?.title ?? (this.text.replaceAll(' | ', '\n').split('\n').find((l) => l.trim().includes(' ')) ?? this.text).trim();
  }
  /** All the words inside, without our own labels. So “reply” doesn't find every single row. A task's “High” and “Done” are in your language, like on its page. */
  get words() { return this.item ? this.item.cells.map((c) => (this.item.tab === 'Task' ? shown(c) : c)).filter(filled).join('\n') : this.text; }
  /** For the search. The words you see find it, and so do the ones in the sheet: “완료”, and “Done”. */
  matches(words) { return has(this.words, words) || (!!this.item && this.item.cells.some((c) => has(c, words))); }
}

/** Everything the page shows. */
export class Snapshot {
  items = { In: [], Out: [], Draft: [], Task: [] };
  hall = [];
  bros = [];
  bin = [];
  /** Your own wishes on top of Soba. A helper writes them down, and all of them follow them. */
  custom = [];
  /** Your little library: short pages in chapters. The helpers write them from Bin, you read. */
  book = [];
  /** The pages under their chapters, in the order of the sheet. */
  chapters(find = '') {
    const q = find.trim(), all = [];
    for (const page of this.book) {
      if (q && ![page.chapter, page.title, page.text].some((t) => has(t, q))) continue;
      const c = all.find((x) => x.name.toLowerCase() === page.chapter.toLowerCase());
      if (c) c.pages.push(page); else all.push({ name: page.chapter, pages: [page] });
    }
    return all;
  }
  /** You asked for your Book, and a helper is on it or will be soon. */
  get bookOnItsWay() { return this.items.Out.some((i) => BOOK_START.test(i.cells[0]) && (!i.answered || i.stillGoing)); }
  get names() { return this.bros.map((b) => b.name); }
  /** Your turn: questions, then drafts, then answers. */
  get forYou() { return ['In', 'Draft', 'Out'].flatMap((t) => this.items[t]).filter((i) => i.needsYou); }
  /** What's stuck comes first. Finished tasks rest in Bin, so they're not in this list. */
  get openTasks() {
    const order = ['Stuck', 'In progress', 'To do', 'Waiting'], spot = (i) => (order.indexOf(i.cells[2]) + 5) % 5;
    return this.items.Task.filter((i) => !i.done).sort((a, b) => spot(a) - spot(b));
  }
  /** Everything else you asked for or replied to. The store puts the newest change first. */
  get withTeam() { return ['Out', 'Draft', 'In'].flatMap((t) => this.items[t].toReversed()).filter((i) => !i.needsYou); }
  get needs() { return this.forYou.length; }
  copy() {
    const s = new Snapshot();
    for (const t of TABS) s.items[t] = this.items[t].map((i) => new Item(i.tab, i.col, [...i.cells]));
    return Object.assign(s, { hall: this.hall, bros: this.bros, bin: this.bin, custom: this.custom, book: this.book });
  }

  // How a change looks before the sheet has it. Doing it twice is harmless.
  change(item, edit) { const i = this.items[item.tab].find((x) => x.id === item.id); if (i) edit(i); }
  said(item, words) { this.change(item, (i) => { i.cells[i.cells.length - 1] = words; }); }
  remove(item) { this.items[item.tab] = this.items[item.tab].filter((i) => i.id !== item.id); }
  wipe({ row, time, text }) { this.bin = this.bin.filter((b) => b.row !== row || b.time !== time || b.text !== text); }
  ask(text) {
    const used = new Set(this.items.Out.map((i) => i.col));
    let col = FIRST;
    while (used.has(col)) col += 1;
    this.items.Out = [...this.items.Out, new Item('Out', col, [text, '', ''])].sort((a, b) => a.col - b.col);
  }
}

// MARK: every Soba action

/**
 * Each write reads the boxes first and stops if someone changed them. Then it looks once more: did someone change them in that very moment? Then it takes its words out again.
 * `backend` is where the boxes live: Google Sheets, or made-up data. It can read(areas), write(area, values),
 * clear(area), append(area, row) and takeOut(area, words, instead), which empties one box if it still says exactly these words, or puts others there, and gives 1 when it did.
 * Words are stored just as typed, so “=1+1” never becomes a formula.
 * It can do nothing else. So whatever goes wrong here, no row ever moves or goes away.
 */
export class Soba {
  /** An older sheet may not have the newest tabs yet. Then everything else still opens. After ten minutes it looks for them again. */
  #newest = ['Custom', 'Book'];
  #missing = 0;
  /** What was on its way when the connection dropped. Did it land after all? Then a second try doesn't save it twice. */
  #tried = new Map();
  /** The store checks that the visit is still active after each read and just before each write. */
  beforeWrite = () => {};
  constructor(backend, clock = () => new Date()) { this.backend = backend; this.clock = clock; }

  async load() {
    const names = [...TABS, 'Hall', 'Role', 'Bin'], read = (tabs) => this.backend.read(tabs.map((tab) => ({ tab })));
    if (this.#missing && this.clock() - this.#missing > 600000) { this.#newest = ['Custom', 'Book']; this.#missing = 0; }
    let grids;
    while (!grids) {
      try { grids = await read([...names, ...this.#newest]); }
      catch (e) { if (!this.#newest.includes(e.noTab)) throw e; this.#newest = this.#newest.filter((t) => t !== e.noTab); this.#missing = this.clock().getTime(); }
    }
    if (grids.length !== names.length + this.#newest.length) throw new SobaError(say('The sheet looks different today. Please try again.'));
    const extra = (tab) => (this.#newest.includes(tab) ? grids[names.length + this.#newest.indexOf(tab)] : []);
    const s = new Snapshot(), [hall, role, bin] = grids.slice(TABS.length), custom = extra('Custom'), book = extra('Book');
    TABS.forEach((tab, i) => {
      if (grids[i].length) inPlace(tab, grids[i].map((_, y) => at(grids[i], y + 1, 2)).slice(FIRST - 1));
      for (let col = FIRST; col <= width(grids[i]); col += 1) {
        const cells = FIELDS[tab].map((_, n) => at(grids[i], 3 + n, col));
        if (cells.some(filled)) s.items[tab].push(new Item(tab, col, cells));
      }
    });
    hall.forEach((_, i) => {
      const [time, from, to, text] = [2, 3, 4, 5].map((c) => at(hall, i + 1, c));
      if (i > 2 && [time, from, to, text].some(filled)) s.hall.push({ row: i + 1, time, from, to, text });
    });
    for (let c = FIRST; c <= width(role); c += 1) if (filled(at(role, 2, c))) s.bros.push({ name: at(role, 2, c), role: at(role, 3, c), now: at(role, 4, c) });
    // Only a time? You deleted the words.
    bin.forEach((_, i) => { if (i > 0 && filled(at(bin, i + 1, 2))) s.bin.push(new Binned(i + 1, at(bin, i + 1, 1), at(bin, i + 1, 2))); });
    custom.forEach((_, i) => { if (i > 0 && filled(at(custom, i + 1, 2))) s.custom.push({ row: i + 1, time: at(custom, i + 1, 1), text: at(custom, i + 1, 2) }); });
    book.forEach((_, i) => {
      const [chapter, title, text, from] = [1, 2, 3, 4].map((c) => at(book, i + 1, c).trim());
      if (i > 0 && (title || text)) s.book.push({ row: i + 1, chapter: chapter || say('More'), title: title || chapter || say('A page'), text, from });
    });
    return s;
  }

  async ask(text) {
    text = need(text, say('Write your request first.'));
    const [grid] = await this.backend.read([{ tab: 'Out' }]);
    inPlace('Out', grid.map((_, y) => at(grid, y + 1, 2)).slice(FIRST - 1));
    let col = FIRST;
    while (FIELDS.Out.some((_, n) => filled(at(grid, 3 + n, col)))) {
      if (this.#tried.has(text) && at(grid, 3, col) === text) { this.#tried.delete(text); return text; }
      col += 1;
    }
    this.#tried.set(text, true);
    await this.#put({ tab: 'Out', row: 3, col }, text);
    this.#tried.delete(text);
    return text;
  }
  /** Writes your reply, or changes the one that's there. */
  async reply(item, text) {
    text = need(text, say('Write your reply first.'));
    if (item.tab === 'Task') throw new SobaError(say('You can’t reply there.'));
    if (item.sending) throw new SobaError(say('The team may be sending it already.'));
    if (item.tab === 'Draft' && saysSend(text) && item.notReady) throw new SobaError(item.notReady);
    await this.#same(item);
    await this.#fill(item, item.cells.length - 1, text);
  }
  /** Your own request can change until the team has answered it. */
  async rewrite(item, text) {
    text = need(text, say('Write your request first.'));
    if (item.tab !== 'Out' || item.answered) throw new SobaError(say('The team has answered this already. Send a reply instead.'));
    await this.#same(item);
    await this.#fill(item, 0, text);
  }
  async setTask(item, { status, priority }) {
    await this.#same(item);
    if (status !== undefined) { await this.#fill(item, 2, status); item = new Item('Task', item.col, item.cells.with(2, status)); }
    if (priority !== undefined) await this.#fill(item, 1, priority);
  }
  /** Save a copy, check the copy, and only then clear the column. */
  async moveToBin(item) {
    await this.#same(item);
    const copy = [item.tab, ...FIELDS[item.tab].map((f, i) => `${f}: ${filled(item.cells[i]) ? item.cells[i] : '(blank)'}`)].join(' | ');
    const key = `${item.col} ${copy}`, before = this.#tried.get(key), row = before ?? [stamp(this.clock()), copy];
    this.#tried.set(key, row);
    await this.#add('Bin', 1, 2, row, !!before);
    await afterSaving(async () => {
      await this.#same(item);
      this.beforeWrite();
      await this.backend.clear(boxes(item));
    });
    this.#tried.delete(key);
  }
  /**
   * Wipes the words of one finished item in Bin, for good. Only its time stays, so every row keeps its place, and a helper who saves something in that very moment loses nothing.
   * Two finished things can have the very same words, and the rows can move in any moment. So the box gets a mark first, one that's nowhere else. Is the right time next to it? Only then Soba empties the box with that mark, in the row where it is by now.
   * Do two have the same words and the same time? Nobody can tell them apart, so both stay. `seen` is Bin as you saw it when you tapped: a helper may have moved one of the two away a blink ago.
   */
  async wipe({ row, time, text }, seen = []) {
    const spot = { tab: 'Bin', row, col: 2, rows: 1, cols: 1 }, marked = text + GOING + crypto.randomUUID().slice(0, 8), all = async () => (await this.backend.read([{ tab: 'Bin' }]))[0];
    const mine = (when, words) => when === time && unmarked(words) === text, here = (lines) => mine(at(lines, row, 1), at(lines, row, 2)), two = (lines) => lines.filter((l, i) => mine(at(lines, i + 1, 1), at(lines, i + 1, 2))).length > 1;
    const alike = () => new SobaError(say('Two things in Bin say the same, with the same time. Soba can’t tell them apart, so both are still there. You can clear one in your sheet.'), { changed: true });
    const safe = (e) => { throw Object.assign(e, { maybeSaved: false }); }; // The net drops before the last step? No words are gone yet, for sure. So you just try again.
    const lines = await all(), old = at(lines, row, 2);
    if (!here(lines)) throw changed(); // Your helpers made the Book, and the rows moved? Then this could be something else.
    if (two(lines) || seen.filter((b) => mine(b.time, b.text)).length > 1) throw alike();
    this.beforeWrite();
    // Words that begin like a formula could turn into one, so those stay. And Google's search skips some boxes, like one with a formula. Clearing one in another way could hit the wrong words, if the rows move in that very moment.
    const hit = /^[=+']/.test(text) ? 0 : await this.backend.takeOut(spot, old, marked).catch(safe);
    if (hit !== 1) throw here(await all()) ? new SobaError(say('Soba can’t delete this one, so it’s still in Bin. You can clear it in your sheet.'), { changed: true }) : changed();
    for (let i = 0; i < 3; i += 1) { // It moved in that very moment? Then it's in another row now.
      const now = await all(), n = now.findIndex((l) => l[1] === marked) + 1, right = at(now, n, 1) === time, twins = right && two(now), box = { ...spot, row: n };
      if (!n) break; // Someone wrote something new there.
      this.beforeWrite();
      if (right && !twins) { if (await saving(() => this.backend.takeOut(box, marked)) === 1) return; }
      else if (await this.backend.takeOut(box, marked, old).catch(safe) === 1) throw twins ? alike() : changed(); // Not the one you chose, or nobody can tell? Then it gets its own words back.
    }
    throw changed();
  }

  /** “New rules are out!”: which house rules in this sheet still have our own old words? A sheet without the Soba tab has none. */
  async oldRules() {
    try { return await oldRules((await this.backend.read([{ tab: 'Soba' }]))[0], stamp(this.clock())); }
    catch (e) { if (e.noTab) return []; throw e; }
  }
  /**
   * Changes exactly the rules in this list, the one you just saw. First it saves all their old words in Bin and reads that copy back. Is anything in them different by now, before or after that? Then it stops, and no rule changes.
   * The new day comes last, when all the other rules are in and read back. Until then the old day stays, with “not finished yet” behind it. So nobody takes half of the rules for all of them.
   */
  async updateRules(list) {
    if (!list.length) return;
    const day = dayLine(list), wait = day && half(day.old);
    if (!day) throw new SobaError(say('In your sheet, the line that says when the rules changed is different. Your AIs look there for new rules. So Soba changes nothing here.'));
    const still = async () => { const [grid] = await this.backend.read([{ tab: 'Soba' }]); if (list.some((r) => at(grid, r.row, 2) !== r.label || at(grid, r.row, 3) !== r.old)) throw changed(); };
    await still();
    await this.#add('Bin', 1, 2, [stamp(this.clock()), `Old house rules | ${list.map((r) => `${r.label}: ${r.old}`).join(' | ')}`]);
    await still();
    let begun = false;
    const put = async ({ row, label }, old, words) => {
      const [now] = await this.backend.read([{ tab: 'Soba', row, col: 2, rows: 1, cols: 2 }]); // Once more, right before. So a word that someone wrote there a moment ago stays.
      if (at(now, 1, 1) !== label || at(now, 1, 2) !== old) throw changed();
      if (old === words) return;
      this.beforeWrite(); begun = true;
      await this.backend.write({ tab: 'Soba', row, col: 3, rows: 1, cols: 1 }, [[words]]);
    };
    const all = async (want) => { const [grid] = await this.backend.read([{ tab: 'Soba' }]); if (list.some((r) => at(grid, r.row, 2) !== r.label || at(grid, r.row, 3) !== want(r))) throw changed(); };
    try {
      await put(day, day.old, wait);
      for (const r of list) if (r !== day) await put(r, r.old, r.words);
      await all((r) => (r === day ? wait : r.words));
      await put(day, wait, day.words); await all((r) => r.words);
    } catch (e) { throw !begun ? e : new SobaError(say('It stopped in the middle, so some rules may still be old. Your old words are safe in Bin. Tap “New rules are out!” to finish.'), { changed: true, signedOut: e.signedOut, keyEnded: e.keyEnded }); }
  }

  async #same(item) {
    const [now, labels] = await this.backend.read([boxes(item), { tab: item.tab, row: FIRST, col: 2, rows: 8, cols: 1 }]);
    inPlace(item.tab, labels.map((_, y) => at(labels, y + 1, 1)));
    if (item.cells.some((c, i) => at(now, i + 1, 1) !== c)) throw changed();
  }
  /** Writes one box of a card, then reads the whole card back. Did someone change it in that very moment?
   *  Then your words come out again, so a “send” or a “yes” never stays under something you haven't read. */
  async #fill(item, i, text) {
    const spot = { tab: item.tab, row: FIRST + i, col: item.col, rows: 1, cols: 1 };
    this.beforeWrite();
    await saving(() => this.backend.write(spot, [[text]]));
    await afterSaving(async () => {
      const [now] = await this.backend.read([boxes(item)]), others = item.cells.map((c, n) => [c, at(now, n + 1, 1)]).filter((_, n) => n !== i);
      if (at(now, i + 1, 1) !== text) throw new SobaError(say('The sheet shows something else in that box. Take another look.'), { changed: true });
      if (others.every(([old, cell]) => old === cell)) return;
      // An old reply never goes under new words. And moved to Bin meanwhile? Then nothing stays behind in that column.
      const empty = (item.tab !== 'Task' && i === item.cells.length - 1) || !others.some(([, cell]) => filled(cell));
      await (empty ? this.#takeOut(spot, text) : this.#put(spot, item.cells[i]));
      throw changed();
    });
  }
  /** Takes your words out of a box again, and only yours. Is something newer in there by now? Then it stays. */
  async #takeOut(spot, text) {
    this.beforeWrite();
    await this.backend.takeOut(spot, text);
    if (at((await this.backend.read([spot]))[0], 1, 1) === text) throw unsure();
  }
  /** Writes only into an empty box or the one we just checked, then reads it back. */
  async #put(place, text) {
    const spot = { ...place, rows: 1, cols: 1 };
    this.beforeWrite();
    await saving(() => this.backend.write(spot, [[text]]));
    await afterSaving(() => this.#check(spot, [text]));
  }
  /** Adds a whole row in one step, so a helper writing at the same moment gets a different row. A second try first looks if the row is there already. */
  async #add(tab, col, first, row, again) {
    const [grid] = await this.backend.read([{ tab }]);
    if (again && grid.some((_, y) => row.every((v, i) => at(grid, y + 1, col + i) === v))) return;
    let last = Math.max(grid.length, first - 1);
    while (last >= first && !row.some((_, i) => filled(at(grid, last, col + i)))) last -= 1;
    this.beforeWrite();
    const spot = await saving(() => this.backend.append({ tab, row: last, col, rows: 1, cols: row.length }, row));
    await afterSaving(async () => {
      const right = spot?.tab === tab && spot.col === col && spot.row > last, ours = (words, y, x) => row.every((v, i) => at(words, y, x + i) === v);
      if (right && ours((await this.backend.read([spot]))[0], 1, 1)) return;
      // A helper who makes your Book can move old rows in this very second, and then ours sits higher up. So look for it in the whole tab first.
      const [now] = await this.backend.read([{ tab }]);
      if (!now.some((_, y) => ours(now, y + 1, col))) throw new SobaError(right ? say('The sheet shows something else in that box. Take another look.') : say('That landed in an odd place. Please check the sheet.'), { changed: true });
    });
  }
  async #check(spot, row) {
    const [now] = await this.backend.read([spot]);
    if (row.some((v, i) => at(now, 1, i + 1) !== v)) throw new SobaError(say('The sheet shows something else in that box. Take another look.'), { changed: true });
  }
}
/** The little pictures in front of the three rows of Out. */
const PICTURES = ['📝', '🤖', '💛'];
/** Soba finds a box by its row. If the last label sits in another row, someone added or took away one, and your words could land in the wrong box. */
function inPlace(tab, labels) {
  const y = labels.findIndex((l) => has(l, FIELDS[tab].at(-1)));
  // A new request goes in an empty column, so there's nothing next to it that would look odd. That's why Soba has to know each row of Out for sure: by our name, or by its little picture.
  // So your own names are fine, also in your own language, as long as the picture stays.
  const name = (s) => s.replace(/^[^\p{L}\p{N}]*/u, '').trim().replace(/\s+/g, ' ').replaceAll("'", '’').toLowerCase();
  const is = (label = '', n) => name(label) === name(FIELDS.Out[n]) || label.includes(PICTURES[n]);
  const wrong = tab === 'Out' && PICTURES.some((_, i) => PICTURES.some((_, n) => is(labels[i], n) !== (n === i)));
  if (wrong || (y >= 0 && y !== FIELDS[tab].length - 1)) throw new SobaError(say('The rows in “{tab}” are different now. Soba stops here, so your words don’t land in the wrong box. Please put them back like this, from row 3 down: {rows}.', { tab, rows: FIELDS[tab].join(', ') }));
}
const boxes = (item) => ({ tab: item.tab, row: FIRST, col: item.col, rows: FIELDS[item.tab].length, cols: 1 });

/** A lost answer doesn't mean a lost save. “Try again” is only safe when nothing left the browser. */
async function saving(work) {
  try { return await work(); }
  catch (e) { throw e instanceof SobaError && !e.maybeSaved ? e : unsure(); }
}
/** The words are in the sheet already, so any trouble from here means “look first”. */
async function afterSaving(work) {
  try { await work(); }
  catch (e) { throw e.changed ? e : unsure({ signedOut: e.signedOut, keyEnded: e.keyEnded }); }
}
function need(text, message) {
  const t = text.trim().replaceAll('\r\n', '\n');
  if (!t) throw new SobaError(message);
  if (split(t).length > 20000) throw new SobaError(say('That’s too long for one box.'));
  return t;
}
