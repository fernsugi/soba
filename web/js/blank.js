// A fresh Soba: every tab with its labels, colors and menus. “Start new” sends it to Google once.
// The words on its Soba tab are in house.js.
import { HOUSE } from './house.js';
import { PRIORITIES, STATUSES } from './sheet.js';

const WHITE = '#ffffff', INK = '#26394d';
const color = (hex) => { const [red, green, blue] = [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) / 0.255) / 1000); return { rgbColor: { red, green, blue } }; };
// White lines between the boxes. Below and on the right is enough, because the next box starts there.
const thick = { style: 'SOLID_THICK', colorStyle: color(WHITE) }, lines = { borders: { bottom: thick, right: thick } };
const air = { padding: { top: 10, right: 14, bottom: 10, left: 14 } };
/** How a box looks: its color, the color of its words, and the small extras. */
const look = (fill, ink = WHITE, { size = 11, bold = false, side = 'LEFT', font = 'Arial', link, ...more } = {}) => ({
  ...(fill && { backgroundColorStyle: color(fill) }), horizontalAlignment: side, verticalAlignment: 'MIDDLE', wrapStrategy: 'WRAP',
  textFormat: { foregroundColorStyle: color(ink), fontFamily: font, fontSize: size, bold, ...(link && { link: { uri: link } }) }, ...more });
const day = { numberFormat: { type: 'DATE', pattern: 'mmm d, yyyy' } };
const cell = (words, userEnteredFormat, menu) => ({ ...(words && { userEnteredValue: words.startsWith('=') ? { formulaValue: words } : { stringValue: words } }), userEnteredFormat, ...(menu && { dataValidation: menu }) });
const choose = (list) => ({ condition: { type: 'ONE_OF_LIST', values: list.map((userEnteredValue) => ({ userEnteredValue })) }, strict: true, showCustomUi: true });

// Label, its words, the box, its words.
const MINT = ['#c5efe4', '#124d4b', '#e8f8f3', '#183e3a'], SKY = ['#c9e1ff', '#163e73', '#eaf4ff', '#1e3b5b'], PEACH = ['#ffceb9', '#713022', '#fff0e8', '#512b23'],
  LILAC = ['#dccdf7', '#4c3069', '#f3edff', '#382453'], GOLD = ['#ffca60', '#573600', '#fff1bf', '#563c0d'], GRAY = ['#dce6ef', '#2d4960', '#f1f5fa', '#283f56'], LEAF = ['#294d31', WHITE, '#eff7ef', '#23472f'];

/** In, Out, Draft, Task and Role: labels on the left, and one column for each thing. */
const COLUMNS = 24; // From C to Z.
const BOXES = [
  { name: 'In', tab: '#08665f', label: 178, box: 332, size: 13, title: ['🍜  In', '#074f4b', '#11665f'], state: (c) => `=IF(${c}3="","",IF(${c}6="","🙋 For you","💬 Reply is in!"))`,
    rows: [['💡  What?', 105, MINT], ['🌱  Why?', 98, ['#d2e9fc', '#15486f', '#eef6ff', '#203e59']], ['🛠️  How?', 110, ['#e5dcf9', '#543881', '#f5f1ff', '#453565']], ['💛  Your reply', 124, GOLD]] },
  { name: 'Out', tab: '#31579d', label: 194, box: 350, title: ['🍜  Out', '#1e407b', '#31579d'], rows: [['📝  Your request', 132, PEACH], ['🤖  Agent’s answer', 200, SKY], ['💛  Your reply', 130, GOLD]] },
  { name: 'Draft', tab: '#744494', label: 180, box: 400, title: ['🍜  Draft', '#542b71', '#744494'], rows: [['📍  Where?', 58, LILAC], ['👋  Who?', 64, SKY], ['✍️  What?', 250, MINT], ['💡  Why?', 86, PEACH], ['💛  Your reply', 104, GOLD]] },
  { name: 'Task', tab: '#2d4960', label: 180, box: 278, title: ['🍜  Task', '#1d3347', '#2d4960', '🧹 Done? Save to Bin first!'],
    rows: [['💡  What?', 116, MINT], ['🔥  Priority', 56, PEACH, { bold: true }, choose(PRIORITIES)], ['🚦  Status', 56, SKY, { bold: true }, choose(STATUSES)],
      ['📅  Until', 56, LILAC, day, { condition: { type: 'DATE_IS_VALID' }, strict: true }], ['🤖  Agent’s note', 138, GRAY]] },
  { name: 'Role', tab: '#426739', label: 173, box: 320, size: 14, title: ['🤖  Agent name', '#294d31', '#426739'], names: true, rows: [['🎭  Role', 255, LEAF, { verticalAlignment: 'TOP' }], ['⏳  Now', 80, LEAF, { verticalAlignment: 'TOP' }], ['🔋  Energy', 80, LEAF, { verticalAlignment: 'TOP' }]] },
];
/** Colors in Task that change by themselves: which row, when, the box, its words. */
const task = (row, when, fill, ink, bold = true) => ({ ranges: [{ sheetId: 4, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: 2 }],
  booleanRule: { condition: { type: 'CUSTOM_FORMULA', values: [{ userEnteredValue: `=AND(LEN(TRIM(C$3))>0,${when})` }] }, format: { backgroundColorStyle: color(fill), textFormat: { foregroundColorStyle: color(ink), ...(bold && { bold }) } } } });
const RED = ['#ffd3cc', '#91271c'], ORANGE = ['#ffe9ca', '#874215'], PLAIN = ['#edf2f6', '#425a70'];
const RULES = [task(3, 'C$5="Done"', '#eff3f6', '#576c7e', false), task(6, 'C$5<>"Done",COUNT(C$6)=1,C$6>=TODAY(),C$6<TODAY()+8', ...ORANGE), task(6, 'C$5<>"Done",COUNT(C$6)=1,C$6>0,C$6<TODAY()', ...RED),
  task(5, 'C$5="Done"', '#c9f4de', '#10573b'), task(5, 'C$5="In progress"', '#d5ebff', '#134f8e'), task(5, 'C$5="Stuck"', ...RED), task(5, 'C$5="Waiting"', '#f1e2ff', '#653286'), task(5, 'C$5="To do"', ...PLAIN),
  task(4, 'C$4="Low"', ...PLAIN), task(4, 'C$4="Medium"', ...ORANGE), task(4, 'C$4="High"', ...RED)];

/**
 * Bin, Book, Custom and the hidden Freezer: one row for each thing.
 * Hall, Bin and Book start with one kind line. A helper’s new row looks like the row above it, and without that line it would look like the headline.
 */
const LISTS = [
  { name: 'Bin', tab: '#59687e', fill: '#42546c', rows: 1000, columns: [['🕒  When', 210], ['📦  What', 810]], hello: ['Day 1 🌱', 'Welcome to your Bin! 🧹 Finished things rest here, with all their words.'] },
  { name: 'Book', tab: '#446bb2', fill: '#33518c', rows: 300, columns: [['🔖  Chapter', 190], ['📄  Page', 270], ['📖  In short', 600], ['🕒  From', 210]],
    hello: ['🌱 Hello', 'Your Book', '**Your AIs write the good parts of Hall and Bin here, in plain words.**\n\n## 🍜 Want some now?\n- Write “Please make my Book” in Out.', 'Soba'] },
  { name: 'Custom', tab: '#bc4477', fill: '#993360', rows: 300, columns: [['🕒  When', 210], ['🎨  Wish', 640]] },
  { name: 'Freezer', tab: '#8cbfd8', fill: '#3f6b84', rows: 300, columns: [['🕒  When', 210], ['📦  What', 700], ['🧊  Frozen', 210], ['📍  Old place', 210], ['👋  From', 165], ['💌  To', 165]], hidden: true },
];
const HALL = [['🕒  When', 170, '#e0e9f3', '#354b63'], ['👋  From', 165, '#ffcdbe', '#783027'], ['💌  To', 165, '#fbd5e6', '#7c2b50'], ['💬  Message', 575, '#c5efe4', '#124d4b']];
const HALL_HELLO = ['Day 1 🌱', 'Soba', 'Everyone', 'Welcome home! 🍜 Who says hi first?'];
const HALL_WORDS = [look('', '#526779', { size: 10, side: 'RIGHT' }), look('', '#783027', { size: 10, bold: true }), look('', '#273b50', { size: 10 }), look('', '#273b50')];

const HOUSE_LOOK = { title: ['#103e42', WHITE, '#103e42', WHITE], people: ['#ffe1a0', '#674109', '#fff7e7', '#21354a'], agents: ['#126560', WHITE, '#126560', WHITE], yellow: ['#ffe1a0', '#674109', '#fff7e7', '#21354a'], mint: ['#c5efe4', '#124d4b', '#e8f8f3', '#21354a'],
  sky: ['#c9e1ff', '#1e3b5b', '#eaf4ff', '#21354a'], lilac: ['#e6ddf9', '#503376', '#f3edff', '#21354a'], peach: ['#ffd5c5', '#773926', '#fff0e8', '#21354a'], dark: ['#d3e4f8', '#1c4372', '#22374b', WHITE] };
function house([kind, label, words, link]) {
  const [fill, ink, box, text] = HOUSE_LOOK[kind], big = ['title', 'people', 'agents'].includes(kind);
  return [{}, cell(label, look(fill, ink, { size: big ? 14 : 11, bold: true, link, ...lines, ...air })), cell(words, look(box, text, { bold: big, font: kind === 'dark' ? 'Roboto Mono' : 'Arial', ...lines, ...air }))];
}

const sheet = (sheetId, title, tab, { rows = 1000, columns = 26, frozen = [2, 0], widths, heights, hidden = false }, cells, conditionalFormats) => ({
  properties: { sheetId, title, hidden, tabColorStyle: color(tab), gridProperties: { rowCount: rows, columnCount: columns, frozenRowCount: frozen[0], frozenColumnCount: frozen[1], hideGridlines: true } },
  data: [{ rowData: cells.map((values) => ({ values })), columnMetadata: widths.map((pixelSize) => ({ pixelSize })), rowMetadata: heights.map((pixelSize) => (pixelSize ? { pixelSize } : {})) }],
  ...(conditionalFormats && { conditionalFormats }) });
const boxes = ({ name, tab, label, box, size = 12, title: [title, dark, light, note = ''], state, names, rows }, id) => {
  const across = (make) => Array.from({ length: COLUMNS }, (_, i) => make(String.fromCharCode(67 + i), i)), top = look(light, WHITE, state || names ? { bold: true, side: 'CENTER', size: names ? 14 : 11, ...lines } : {});
  return sheet(id, name, tab, { frozen: [2, 2], widths: [18, label, ...across(() => box)], heights: [12, names ? 56 : 48, ...rows.map((r) => r[1])] }, [[],
    [{}, cell(title, look(dark, WHITE, { size: names ? 14 : 16, bold: true, ...lines })), ...across((c, i) => cell(state?.(c) ?? (i ? '' : note), top))],
    ...rows.map(([words, , [fill, ink, inside, text], more, menu]) => [{}, cell(words, look(fill, ink, { size, bold: true, ...lines })), ...across(() => cell('', look(inside, text, { ...lines, ...more }), menu))]),
  ], name === 'Task' && RULES);
};

/** What Google needs to make the sheet. `zone` is your time zone, so “today” in Task is your today. */
export function blank(zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const [In, Out, Draft, Task, Role] = BOXES.map((b, i) => boxes(b, i + 1));
  const hall = sheet(6, 'Hall', '#a04238', { columns: 1 + HALL.length, frozen: [3, 0], /* Empty columns count, too. Without them a very long Hall fits. */ widths: [18, ...HALL.map((c) => c[1])], heights: [12, 48, 46] }, [[],
    [{}, cell('🍜  Hall', look('#88342e', WHITE, { size: 16, bold: true })), ...[0, 1, 2].map((i) => cell(i ? '' : '🎉  Say hi, cheer someone on or ask for a hand!', look('#a04238', WHITE, { bold: true, wrapStrategy: 'OVERFLOW_CELL' })))],
    [{}, ...HALL.map(([words, , fill, ink]) => cell(words, look(fill, ink, { bold: true, side: 'CENTER', ...lines })))],
    [{}, ...HALL_HELLO.map((words, i) => cell(words, HALL_WORDS[i]))]]);
  const lists = LISTS.map(({ name, tab, fill, rows, columns, hidden, hello }, i) => sheet(7 + i, name, tab, { rows, columns: 10, frozen: [1, 0], widths: columns.map((c) => c[1]), heights: [48], hidden }, [columns.map(([words]) => cell(words, look(fill, WHITE, { size: 14, bold: true, ...air }))),
    ...(hello ? [hello.map((words) => cell(words, look('', INK, air)))] : [])]));
  const soba = sheet(11, 'Soba', '#ef892f', { widths: [18, 232, 684], heights: [12] }, [[], ...HOUSE.map(house)]);
  return { properties: { title: 'My Soba', locale: 'en_US', ...(zone?.includes('/') && { timeZone: zone }) }, sheets: [In, Out, Draft, Task, hall, Role, ...lists, soba] };
}
/** The look of the long lists, for rows that are still empty. One short line for Google instead of thousands of boxes. Rows get as tall as their words by themselves. */
export const longLists = () => ({ requests: [
  ...HALL_WORDS.map((userEnteredFormat, i) => paint(6, 3, 1000, 1 + i, 2 + i, userEnteredFormat)), ...LISTS.map(({ rows, columns }, i) => paint(7 + i, 1, rows, 0, columns.length, look('', INK, air)))] });
const paint = (sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex, userEnteredFormat) => ({ repeatCell: { range: { sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex }, cell: { userEnteredFormat }, fields: 'userEnteredFormat' } });
