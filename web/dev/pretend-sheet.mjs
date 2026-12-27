// A pretend Google Sheet for the tests. Besides words in boxes it can do Google's bigger job: many changes in one step, all of them or none.
import { DemoSheet, sample } from '../js/demo.js';
import { oops } from '../js/google.js';

export const FREEZER = ['🕒  When', '📦  What', '🧊  Frozen', '📍  Old place', '👋  From', '💌  To'];

export class PretendSheet extends DemoSheet {
  /** The marks that Soba leaves when it moves old rows: { id, key, value } */
  marks = [];
  /** How many columns a tab has, and its number. */
  cols = {}; ids = {};
  constructor(tabs = { ...sample(), Freezer: [[...FREEZER]], Soba: [[], ['', '🍜  Soba'], ['', '🧊  Freezer', 'Only the app moves rows there.']] }) { super(tabs); }
  id(tab) { return this.ids[tab] ?? Object.keys(this.tabs).indexOf(tab); }
  width(tab) { return this.cols[tab] ?? Math.max(10, ...this.tabs[tab].map((r) => r.length)); }

  async about() {
    await this.trouble?.('about');
    return { tabs: Object.fromEntries(Object.keys(this.tabs).map((t) => [t, { id: this.id(t), cols: this.width(t) }])), marks: this.marks.map(({ id, value }) => ({ id, value })) };
  }

  async change(requests) {
    await this.trouble?.('change');
    const tabs = structuredClone(this.tabs), marks = [...this.marks], cols = Object.fromEntries(Object.keys(tabs).map((t) => [t, this.width(t)])), title = (id) => Object.keys(tabs).find((t) => this.id(t) === id);
    for (const [i, request] of requests.entries()) {
      const [[kind, r]] = Object.entries(request), no = (words) => { const said = `Invalid requests[${i}].${kind}: ${words}`; throw Object.assign(oops(400, { error: { message: said } }, true), { google: said }); };
      const grid = (id) => tabs[title(id)] ?? no(`No grid with id: ${id}`);
      const get = (id, y, x) => grid(id)[y]?.[x] ?? '';
      const set = (id, y, x, value) => {
        if (x >= cols[title(id)]) no(`Range (${title(id)}!${y + 1}) exceeds grid limits.`);
        const g = grid(id);
        while (g.length <= y) g.push([]);
        while (g[y].length <= x) g[y].push('');
        g[y][x] = value;
      };
      const each = ({ sheetId, startRowIndex, endRowIndex, startColumnIndex, endColumnIndex }, act) => { for (let y = startRowIndex; y < endRowIndex; y += 1) for (let x = startColumnIndex; x < endColumnIndex; x += 1) act(sheetId, y, x); };
      const words = r.fields?.split(',').includes('userEnteredValue');
      if (kind === 'createDeveloperMetadata') {
        const { metadataId: id, metadataKey: key, metadataValue: value, location } = r.developerMetadata;
        if (!location?.spreadsheet) no('This mark needs a place.');
        if (marks.some((m) => m.id === id)) no(`Cannot add developer metadata with ID [${id}] because developer metadata with that ID already exists.`);
        marks.push({ id, key, value });
      } else if (kind === 'insertDimension') { grid(r.range.sheetId).splice(r.range.startIndex, 0, ...Array.from({ length: r.range.endIndex - r.range.startIndex }, () => [])); }
      else if (kind === 'deleteDimension') { grid(r.range.sheetId).splice(r.range.startIndex, r.range.endIndex - r.range.startIndex); }
      else if (kind === 'appendDimension') { grid(r.sheetId); if (r.dimension === 'COLUMNS') cols[title(r.sheetId)] += r.length; }
      else if (kind === 'cutPaste') {
        const s = r.source, cut = [];
        each(s, (id, y, x) => { cut.push([y - s.startRowIndex, x - s.startColumnIndex, get(id, y, x)]); set(id, y, x, ''); });
        for (const [y, x, v] of cut) set(r.destination.sheetId, r.destination.rowIndex + y, r.destination.columnIndex + x, v);
      } else if (kind === 'updateCells') r.rows.forEach((line, y) => line.values.forEach((c, x) => { if (words) set(r.start.sheetId, r.start.rowIndex + y, r.start.columnIndex + x, c.userEnteredValue?.stringValue ?? ''); }));
      else if (kind === 'repeatCell') { if (words) each(r.range, (id, y, x) => set(id, y, x, r.cell.userEnteredValue?.stringValue ?? '')); }
      else if (kind !== 'copyPaste' || r.pasteType !== 'PASTE_FORMAT') no('Unknown request.'); // Looks don't matter here.
    }
    Object.assign(this, { tabs, marks, cols });
    this.writes += 1;
  }
}
