// A pretend Google Sheets for trying Soba and for the tests. It lives only in this server's memory, with made-up data.
// It answers like the real one: empty ends are left out, and every kind of “no” has Google's own shape.
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { DemoSheet, sample } from '../js/demo.js';
import { area } from '../js/sheet.js';

const no = (code, status, message, more = {}) => ({ code, body: { error: { code, status, message, ...more } } });
const why = (reason) => ({ details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason }] });
/** Every kind of trouble you can switch on. */
export const TROUBLES = {
  keyEnded: () => no(401, 'UNAUTHENTICATED', 'Request had invalid authentication credentials.'),
  notShared: () => no(403, 'PERMISSION_DENIED', 'The caller does not have permission'),
  unclear: () => no(403, 'PERMISSION_DENIED', 'Request had insufficient authentication scopes.', why('ACCESS_TOKEN_SCOPE_INSUFFICIENT')),
  gone: () => no(404, 'NOT_FOUND', 'Requested entity was not found.'),
  slowDown: () => no(429, 'RESOURCE_EXHAUSTED', 'Quota exceeded for quota metric.', why('RATE_LIMIT_EXCEEDED')),
  slowDownOld: () => no(403, 'PERMISSION_DENIED', 'User Rate Limit Exceeded', { errors: [{ domain: 'usageLimits', reason: 'userRateLimitExceeded' }] }),
  sick: () => no(500, 'INTERNAL', 'Internal error encountered.'),
};

/** A whole Soba, with the two tabs that the app never opens. */
const soba = () => new DemoSheet({ ...sample(), Soba: [[], ['', '🍜  Soba']],
  Freezer: [['🕒  When', '📦  What', '🧊  Frozen', '📍  Old place', '👋  From', '💌  To'], ['2026-12-20 09:00 JST', 'Hello from long ago', '2026-12-24 09:00 JST', 'Hall 4', 'Mochi', 'Everyone']] });

export function pretend() {
  const google = {
    sheets: { 'my-soba': soba(), 'shopping-list': new DemoSheet({ Food: [['Eggs']] }) },
    /** What's wrong right now, and only for saving if you like: { kind: 'gone', saving: true } */
    trouble: null,
    calls: [],
    /** The pretend Drive: { id, name, parents, type, size }. Only what Soba made itself is in here, like with the real light access. `half`: files that still miss a piece. */
    files: [], half: new Map(), owned: true,
    async answer(ask, answer) {
      const url = new URL(ask.url, 'http://localhost');
      const parts = [];
      for await (const part of ask) parts.push(part);
      const body = Buffer.concat(parts).toString('latin1'), text = Buffer.concat(parts).toString();
      const say = (code, words = {}, head = {}) => answer.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...head }).end(JSON.stringify(words));
      if (url.pathname === '/pretend/trouble') { google.trouble = JSON.parse(text); return say(200, {}); }
      if (url.pathname === '/pretend/friend') { const words = JSON.parse(text); friend(google.sheets[words.id ?? 'my-soba'], words); return say(200, {}); }
      if (url.pathname === '/pretend/long') { grow(google.sheets['my-soba'], JSON.parse(text)); return say(200, {}); }
      if (url.pathname === '/pretend/rules') { google.sheets['my-soba'].tabs.Soba = JSON.parse(text); return say(200, {}); } // An older sheet, with its own Soba tab.
      if (url.pathname === '/pretend/owner') { google.owned = JSON.parse(text); return say(200, {}); } // false: it's a friend's sheet.
      if (url.pathname === '/pretend/files') return say(200, google.files.map(({ data, ...f }) => f));
      if (url.pathname === '/pretend/sheet') return say(200, google.sheets[url.searchParams.get('id') ?? 'my-soba'].tabs);
      if (url.pathname === '/pretend/again') { google.sheets['my-soba'] = soba(); delete google.sheets['the-pictures']; google.trouble = null; google.owned = true; google.calls = []; google.files = []; google.half.clear(); return say(200, {}); }

      const [, id, rest] = /^\/pretend\/v4\/spreadsheets(?:\/([^/:]+)(?:\/values)?(.*))?$/.exec(url.pathname) ?? [];
      const saving = ask.method !== 'GET', { kind, saving: only, ms = 4000 } = google.trouble ?? {};
      const act = () => {
        if (/^\/pretend\/(upload\/)?drive\//.test(url.pathname)) return keep(google, ask, url, body);
        if (!id && saving) { google.sheets['new-soba'] = made(JSON.parse(text)); return { code: 200, body: { spreadsheetId: 'new-soba' } }; }
        if (!google.sheets[id]) return TROUBLES.gone();
        return work(google.sheets[id], ask.method, rest, url, text);
      };
      google.calls.push(`${ask.method} ${decodeURIComponent(rest ?? url.pathname)}`);
      if (!url.searchParams.has('upload_id') && !ask.headers.authorization?.startsWith('Bearer pretend-')) { const x = TROUBLES.keyEnded(); return say(x.code, x.body); } // A piece needs no key: its long address is only for this one file.
      if (kind && !(only && !saving)) {
        if (kind === 'slow') await new Promise((ok) => setTimeout(ok, ms));
        else if (kind === 'noNet') return ask.socket.destroy();
        else if (kind === 'lost' && saving) { await act(); google.trouble = { kind: 'noNet' }; return ask.socket.destroy(); }
        else if (TROUBLES[kind]) { const x = TROUBLES[kind](); return say(x.code, x.body); }
      }
      const { code, body: words, raw, type, head } = await act();
      if (raw) return answer.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(raw);
      return say(code, words, head);
    },
  };
  return google;
}

/** The few things Soba asks Google Drive for: a number for a new file, its own folder, and saving, in one go or in pieces. A file with a missing piece isn't in Drive yet. */
function keep({ files, half, sheets, owned }, ask, url, body) {
  const utf8 = (x) => Buffer.from(x, 'latin1').toString(), mark = url.searchParams.get('upload_id');
  const add = (f) => { if (files.some((x) => x.id === f.id)) return no(409, 'ALREADY_EXISTS', 'A file already exists with the provided ID.'); files.push(f); return { code: 200, body: { id: f.id } }; };
  if (url.pathname.endsWith('/generateIds')) return { code: 200, body: { ids: [`file-${randomUUID()}`] } };
  const one = ask.method === 'GET' && /\/files\/([\w-]+)$/.exec(url.pathname)?.[1], it = one && files.find((f) => f.id === one);
  if (sheets[one] && url.searchParams.get('fields') === 'ownedByMe') return { code: 200, body: { ownedByMe: owned } };
  if (one && !it) return TROUBLES.gone();
  if (one) return url.searchParams.get('alt') === 'media' ? { code: 200, raw: Buffer.from(it.data, 'latin1'), type: it.type } : { code: 200, body: { mimeType: it.type, size: String(it.size), trashed: false } };
  if (ask.method === 'GET') return { code: 200, body: { files: files.filter((f) => f.appProperties && url.searchParams.get('q').includes(`mimeType='${f.mimeType}' and trashed=false and 'me' in owners and appProperties has { key='soba' and value='${f.appProperties.soba}' }`)).map(({ id }) => ({ id })) } };
  if (ask.method === 'PUT') {
    const f = half.get(mark), [from, to, size] = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(ask.headers['content-range'] ?? '')?.slice(1).map(Number) ?? [];
    if (!f) return TROUBLES.gone();
    if (size !== f.size || from !== f.data.length || to - from + 1 !== body.length || (to + 1 < size && (to + 1) % 262144)) return no(400, 'INVALID_ARGUMENT', 'Not the next piece.');
    f.data += body;
    if (to + 1 < size) return { code: 308, head: { Range: `bytes=0-${to}` } };
    half.delete(mark); return add(f);
  }
  const home = (f) => files.some((x) => x.id === f.parents[0]);
  if (!url.pathname.startsWith('/pretend/upload/')) {
    const f = JSON.parse(utf8(body)), sheet = f.mimeType?.endsWith('.spreadsheet');
    if (sheet && !home(f)) return TROUBLES.gone();
    if (sheet) sheets['the-pictures'] = new DemoSheet({ Sheet1: [] });
    return add({ id: sheet ? 'the-pictures' : 'the-folder', ...f });
  }
  if (url.searchParams.get('uploadType') === 'resumable') {
    const f = JSON.parse(utf8(body)), id = randomUUID();
    if (!home(f)) return TROUBLES.gone();
    half.set(id, { ...f, type: ask.headers['x-upload-content-type'], size: Number(ask.headers['x-upload-content-length']), data: '' });
    return { code: 200, head: { Location: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=${id}` } };
  }
  const cut = `--${/boundary=(.+)$/.exec(ask.headers['content-type'])[1]}`, [, about, file] = body.split(cut), [, words] = about.split('\r\n\r\n'), f = JSON.parse(utf8(words)), start = file.indexOf('\r\n\r\n');
  return home(f) ? add({ ...f, type: /Content-Type: (.+)/.exec(file)[1].trim(), size: file.length - start - 6, data: file.slice(start + 4, -2) }) : TROUBLES.gone();
}

/** A new sheet with the words Google was asked to write. */
const made = ({ sheets }) => new DemoSheet(Object.fromEntries(sheets.map(({ properties, data }) => [properties.title, data[0].rowData.map((r) => r.values.map((v) => v.userEnteredValue?.stringValue ?? ''))])));

/** Empty boxes at the end of a row, and empty rows at the end, are left out. Just like Google does it. */
function trim(grid) {
  const rows = grid.map((r) => { const row = [...r]; while (row.length && row.at(-1) === '') row.pop(); return row; });
  while (rows.length && !rows.at(-1).length) rows.pop();
  return rows;
}
const place = (range) => area(range) ?? { tab: range.replace(/^'|'$/g, '').replaceAll("''", "'") };

async function work(sheet, method, rest, url, body) {
  try {
    const tabs = Object.keys(sheet.tabs).map((title, i) => ({ sheetId: 100 + i, title }));
    if (method === 'GET' && !rest) return { code: 200, body: { sheets: tabs.map((properties) => ({ properties })) } };
    // The real one can do much more here, like moving or deleting rows. Soba only takes its own words out of one box, or paints a fresh sheet. So anything else is a mistake.
    if (rest === ':batchUpdate') {
      const [{ findReplace: f }, more] = JSON.parse(body).requests, { sheetId, startRowIndex: row, startColumnIndex: col } = f?.range ?? {}, tab = tabs.find((t) => t.sheetId === sheetId)?.title;
      if (tab && !more && f.find && isDeepStrictEqual(f, { range: { sheetId, startRowIndex: row, endRowIndex: row + 1, startColumnIndex: col, endColumnIndex: col + 1 }, find: f.find, replacement: '', matchCase: true, matchEntireCell: true })) {
        await sheet.takeOut({ tab, row: row + 1, col: col + 1 }, f.find);
        return { code: 200, body: { replies: [{ findReplace: {} }] } };
      }
      const other = JSON.parse(body).requests.find((r) => r.repeatCell?.fields !== 'userEnteredFormat');
      return other ? no(400, 'INVALID_ARGUMENT', `Soba never asks for this: ${Object.keys(other)}`) : { code: 200, body: { replies: [] } };
    }
    if (method === 'GET') {
      const ranges = url.searchParams.getAll('ranges');
      const grids = await sheet.read(ranges.map(place));
      return { code: 200, body: { valueRanges: grids.map((g, i) => { const values = trim(g); return { range: ranges[i], majorDimension: 'ROWS', ...(values.length && { values }) }; }) } };
    }
    const range = decodeURIComponent(rest.slice(1).replace(/:(clear|append)$/, '')), spot = place(range);
    if (rest.endsWith(':clear')) { await sheet.clear(spot); return { code: 200, body: { clearedRange: range } }; }
    const { values } = JSON.parse(body);
    if (rest.endsWith(':append')) {
      const at = await sheet.append(spot, values[0]);
      const letter = (n) => String.fromCharCode(64 + n);
      return { code: 200, body: { updates: { updatedRange: `${at.tab}!${letter(at.col)}${at.row}:${letter(at.col + at.cols - 1)}${at.row}` } } };
    }
    await sheet.write(spot, values);
    return { code: 200, body: { updatedRange: range } };
  } catch (e) {
    const tab = /The (.+) tab/.exec(e.message)?.[1];
    return no(400, 'INVALID_ARGUMENT', tab ? `Unable to parse range: '${tab}'` : e.message);
  }
}

/** Someone else writes in the sheet: { tab, row, col, value }, or { ask: 'A new question?' }. */
function friend(sheet, { ask, tab, row, col, value }) {
  if (!ask) return sheet.set(tab, row, col, value);
  let free = 3;
  while ([3, 4, 5, 6].some((r) => sheet.get('In', r, free) !== '')) free += 1;
  [ask, 'A friend wants to know.', 'Pick one: yes / no / later'].forEach((words, i) => sheet.set('In', 3 + i, free, words));
}

/** A team that has worked for a long time: { Hall: 1500, Bin: 1200 } */
export function grow(sheet, { Hall, Bin }) {
  if (Hall !== undefined) sheet.tabs.Hall = [...sheet.tabs.Hall.slice(0, 3), ...Array.from({ length: Hall }, (_, i) => ['', '2026-12-26 09:00 JST', ['Mochi', 'Tofu', 'Pipi'][i % 3], 'Everyone', `Chat ${i + 1} from a busy team`])];
  if (Bin !== undefined) sheet.tabs.Bin = [...sheet.tabs.Bin.slice(0, 1), ...Array.from({ length: Bin }, (_, i) => ['2026-12-26 09:00 JST', `Out | Your request: Wish ${i + 1} | Agent’s answer: One old answer | Your reply: (blank)`])];
}
