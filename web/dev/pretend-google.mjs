// A pretend Google Sheets for trying Soba and for the tests. It lives only in this server's memory, with made-up data.
// It answers like the real one: empty ends are left out, and every kind of “no” has Google's own shape.
import { DemoSheet } from '../js/demo.js';
import { area } from '../js/sheet.js';
import { PretendSheet } from './pretend-sheet.mjs';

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

export function pretend() {
  const google = {
    sheets: { 'my-soba': new PretendSheet(), 'shopping-list': new DemoSheet({ Food: [['Eggs']] }) },
    /** What's wrong right now, and only for saving if you like: { kind: 'gone', saving: true } */
    trouble: null,
    calls: [],
    async answer(ask, answer) {
      const url = new URL(ask.url, 'http://localhost');
      let body = '';
      for await (const part of ask) body += part;
      const say = (code, words) => answer.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(words));
      if (url.pathname === '/pretend/trouble') { google.trouble = JSON.parse(body); return say(200, {}); }
      if (url.pathname === '/pretend/friend') { friend(google.sheets['my-soba'], JSON.parse(body)); return say(200, {}); }
      if (url.pathname === '/pretend/long') { grow(google.sheets['my-soba'], JSON.parse(body)); return say(200, {}); }
      if (url.pathname === '/pretend/sheet') return say(200, google.sheets[url.searchParams.get('id') ?? 'my-soba'].tabs);
      if (url.pathname === '/pretend/again') { google.sheets['my-soba'] = new PretendSheet(); google.trouble = null; google.calls = []; return say(200, {}); }

      const [, id, rest] = /^\/pretend\/v4\/spreadsheets(?:\/([^/:]+)(?:\/values)?(.*))?$/.exec(url.pathname) ?? [];
      const saving = ask.method !== 'GET', { kind, saving: only, ms = 4000 } = google.trouble ?? {};
      const act = () => {
        if (!id && saving) { google.sheets['new-soba'] = made(JSON.parse(body)); return { code: 200, body: { spreadsheetId: 'new-soba' } }; }
        if (!google.sheets[id]) return TROUBLES.gone();
        return work(google.sheets[id], ask.method, rest, url, body);
      };
      google.calls.push(`${ask.method} ${decodeURIComponent(rest ?? '')}`);
      if (!ask.headers.authorization?.startsWith('Bearer pretend-')) { const x = TROUBLES.keyEnded(); return say(x.code, x.body); }
      if (kind && !(only && !saving)) {
        if (kind === 'slow') await new Promise((ok) => setTimeout(ok, ms));
        else if (kind === 'noNet') return ask.socket.destroy();
        else if (kind === 'lost' && saving) { await act(); google.trouble = { kind: 'noNet' }; return ask.socket.destroy(); }
        else if (TROUBLES[kind]) { const x = TROUBLES[kind](); return say(x.code, x.body); }
      }
      const { code, body: words } = await act();
      return say(code, words);
    },
  };
  return google;
}

/** A new sheet with the words Google was asked to write. */
const made = ({ sheets }) => Object.assign(new PretendSheet(Object.fromEntries(sheets.map(({ properties, data }) => [properties.title, data[0].rowData.map((r) => r.values.map((v) => v.userEnteredValue?.stringValue ?? ''))]))), {
  ids: Object.fromEntries(sheets.map(({ properties: p }) => [p.title, p.sheetId])), cols: Object.fromEntries(sheets.map(({ properties: p }) => [p.title, p.gridProperties.columnCount])) });

/** Empty boxes at the end of a row, and empty rows at the end, are left out. Just like Google does it. */
function trim(grid) {
  const rows = grid.map((r) => { const row = [...r]; while (row.length && row.at(-1) === '') row.pop(); return row; });
  while (rows.length && !rows.at(-1).length) rows.pop();
  return rows;
}
const place = (range) => area(range) ?? { tab: range.replace(/^'|'$/g, '').replaceAll("''", "'") };

async function work(sheet, method, rest, url, body) {
  try {
    if (rest === ':batchUpdate') { await sheet.change(JSON.parse(body).requests); return { code: 200, body: { replies: [] } }; }
    if (method === 'GET' && !rest) {
      const { tabs, marks } = await sheet.about();
      return { code: 200, body: { sheets: Object.entries(tabs).map(([title, { id: sheetId, cols: columnCount }], index) => ({ properties: { sheetId, title, index, gridProperties: { rowCount: 1000, columnCount } } })),
        ...(marks.length && { developerMetadata: marks.map(({ id, value }) => ({ metadataId: id, metadataKey: 'soba.freezer', metadataValue: value, location: { locationType: 'SPREADSHEET', spreadsheet: true }, visibility: 'DOCUMENT' })) }) } };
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
    return no(400, 'INVALID_ARGUMENT', tab ? `Unable to parse range: '${tab}'` : e.google ?? e.message);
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
