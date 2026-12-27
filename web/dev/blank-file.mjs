// The blank Soba as a file, for people who like to start by hand. Same tabs, words and colors as “Start new”: both come from js/blank.js.
// Make it: node dev/blank-file.mjs ../docs/blank-soba.xlsx
// Use it: in Google Sheets, open an empty sheet, then File, Import, Upload.
import { realpathSync, writeFileSync } from 'node:fs';
import { crc32, deflateRawSync } from 'node:zlib';
import { blank, longLists } from '../js/blank.js';

const safe = (words) => words.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const color = ({ rgbColor: c }) => `rgb="FF${[c.red, c.green, c.blue].map((n) => Math.round(n * 255).toString(16).padStart(2, '0')).join('').toUpperCase()}"`;
const letter = (i) => String.fromCharCode(65 + i); // Soba never goes past column Z.
const top = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', main = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
/** A list where each thing is in only once. `at` gives its number. */
const once = (...all) => ({ all, at: (x) => (all.includes(x) ? all.indexOf(x) : all.push(x) - 1) });
const block = (name, all, more = '') => (all.length ? `<${name} count="${all.length}"${more}>${all.join('')}</${name}>` : '');
const links = (all) => `${top}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${all.map(([type, target, more = ''], i) => `<Relationship Id="rId${i + 1}" Type="${office}/${type}" Target="${safe(target)}"${more}/>`).join('')}</Relationships>`;

/** Every file inside the .xlsx: [its name, its words]. */
export function files() {
  const { sheets } = blank(), words = once(), dates = once(), changing = once();
  const fonts = once('<font><sz val="10"/><name val="Arial"/></font>'), fills = once('<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'),
    borders = once('<border><left/><right/><top/><bottom/><diagonal/></border>'), looks = once('<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>');

  const look = (f) => {
    if (!f) return 0;
    const { bold, link, fontSize, fontFamily, foregroundColorStyle } = f.textFormat, line = (side) => (f.borders?.[side] ? `<${side} style="thick"><color ${color(f.borders[side].colorStyle)}/></${side}>` : `<${side}/>`);
    const font = fonts.at(`<font>${bold ? '<b/>' : ''}${link ? '<u/>' : ''}<sz val="${fontSize}"/><color ${color(foregroundColorStyle)}/><name val="${fontFamily}"/></font>`);
    const fill = f.backgroundColorStyle ? fills.at(`<fill><patternFill patternType="solid"><fgColor ${color(f.backgroundColorStyle)}/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const border = borders.at(`<border><left/>${line('right')}<top/>${line('bottom')}<diagonal/></border>`), day = f.numberFormat ? 164 + dates.at(f.numberFormat.pattern) : 0;
    return looks.at(`<xf numFmtId="${day}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="${f.horizontalAlignment.toLowerCase()}" vertical="${f.verticalAlignment === 'TOP' ? 'top' : 'center'}"${f.wrapStrategy === 'WRAP' ? ' wrapText="1"' : ''}/></xf>`);
  };
  const box = ({ userEnteredValue: v, userEnteredFormat }, place) => {
    const start = `<c r="${place}" s="${look(userEnteredFormat)}"`;
    if (v?.formulaValue) return `${start} t="str"><f>${safe(v.formulaValue.slice(1))}</f><v></v></c>`;
    return v ? `${start} t="s"><v>${words.at(v.stringValue)}</v></c>` : `${start}/>`;
  };
  const empty = longLists().requests.map((r) => r.repeatCell);

  const pages = sheets.map(({ properties: p, data: [{ rowData, columnMetadata, rowMetadata }], conditionalFormats = [] }, n) => {
    const { frozenRowCount: down, frozenColumnCount: right } = p.gridProperties, corner = letter(right) + (down + 1), pane = right ? 'bottomRight' : 'bottomLeft';
    const more = empty.filter((e) => e.range.sheetId === p.sheetId), last = Math.max(rowData.length, ...more.map((e) => e.range.endRowIndex)), menus = [], web = [], rows = [];
    for (let y = 0; y < last; y += 1) {
      const cells = rowData[y]?.values ?? [], height = rowMetadata[y]?.pixelSize;
      for (const { range: r, cell } of more) if (y >= r.startRowIndex && y < r.endRowIndex) for (let x = r.startColumnIndex; x < r.endColumnIndex; x += 1) cells[x] = { ...cells[x], ...cell };
      rows.push(`<row r="${y + 1}"${height ? ` ht="${height * 0.75}" customHeight="1"` : ''}>${Array.from(cells, (c, x) => (c && Object.keys(c).length ? box(c, letter(x) + (y + 1)) : '')).join('')}</row>`);
      cells.forEach((c, x) => { if (c?.userEnteredFormat?.textFormat.link) web.push([letter(x) + (y + 1), c.userEnteredFormat.textFormat.link.uri]); });
      const menu = cells[2]?.dataValidation?.condition; // The same menu for the whole row.
      if (menu) menus.push(`<dataValidation ${menu.type === 'ONE_OF_LIST' ? 'type="list"' : 'type="date" operator="greaterThan"'} allowBlank="1" showErrorMessage="1" sqref="C${y + 1}:Z${y + 1}"><formula1>${menu.type === 'ONE_OF_LIST' ? `&quot;${safe(menu.values.map((v) => v.userEnteredValue).join())}&quot;` : 1}</formula1></dataValidation>`);
    }
    const colors = conditionalFormats.map(({ ranges: [r], booleanRule: { condition, format: f } }, i) => {
      const id = changing.at(`<dxf><font>${f.textFormat.bold ? '<b/>' : ''}<color ${color(f.textFormat.foregroundColorStyle)}/></font><fill><patternFill patternType="solid"><fgColor ${color(f.backgroundColorStyle)}/><bgColor ${color(f.backgroundColorStyle)}/></patternFill></fill></dxf>`);
      return `<conditionalFormatting sqref="${letter(r.startColumnIndex)}${r.endRowIndex}:Z${r.endRowIndex}"><cfRule type="expression" dxfId="${id}" priority="${i + 1}"><formula>${safe(condition.values[0].userEnteredValue.slice(1))}</formula></cfRule></conditionalFormatting>`;
    });
    const page = `${top}<worksheet ${main} xmlns:r="${office}"><sheetPr><tabColor ${color(p.tabColorStyle)}/></sheetPr>`
      + `<sheetViews><sheetView showGridLines="0"${n ? '' : ' tabSelected="1"'} workbookViewId="0"><pane${right ? ` xSplit="${right}"` : ''} ySplit="${down}" topLeftCell="${corner}" activePane="${pane}" state="frozen"/><selection pane="${pane}" activeCell="${corner}" sqref="${corner}"/></sheetView></sheetViews>`
      + `<sheetFormatPr defaultRowHeight="15.75"/><cols>${columnMetadata.map((c, x) => `<col min="${x + 1}" max="${x + 1}" width="${Math.round((c.pixelSize / 7) * 100) / 100}" customWidth="1"/>`).join('')}</cols>`
      + `<sheetData>${rows.join('')}</sheetData>${colors.join('')}${block('dataValidations', menus)}${web.length ? `<hyperlinks>${web.map(([place], i) => `<hyperlink ref="${place}" r:id="rId${i + 1}"/>`).join('')}</hyperlinks>` : ''}</worksheet>`;
    return { name: p.title, hidden: p.hidden, page, web: web.map(([, target]) => ['hyperlink', target, ' TargetMode="External"']) };
  });

  const type = (name, kind) => `<Override PartName="/${name}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${kind}+xml"/>`;
  return [
    ['[Content_Types].xml', `${top}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type('xl/workbook.xml', 'sheet.main')}${pages.map((_, i) => type(`xl/worksheets/sheet${i + 1}.xml`, 'worksheet')).join('')}${type('xl/styles.xml', 'styles')}${type('xl/sharedStrings.xml', 'sharedStrings')}</Types>`],
    ['_rels/.rels', links([['officeDocument', 'xl/workbook.xml']])],
    ['xl/workbook.xml', `${top}<workbook ${main} xmlns:r="${office}"><bookViews><workbookView/></bookViews><sheets>${pages.map((p, i) => `<sheet name="${safe(p.name)}" sheetId="${i + 1}"${p.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', links([...pages.map((_, i) => ['worksheet', `worksheets/sheet${i + 1}.xml`]), ['styles', 'styles.xml'], ['sharedStrings', 'sharedStrings.xml']])],
    ['xl/styles.xml', `${top}<styleSheet ${main}>${block('numFmts', dates.all.map((d, i) => `<numFmt numFmtId="${164 + i}" formatCode="${safe(d)}"/>`))}${block('fonts', fonts.all)}${block('fills', fills.all)}${block('borders', borders.all)}<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${block('cellXfs', looks.all)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>${block('dxfs', changing.all)}</styleSheet>`],
    ['xl/sharedStrings.xml', `${top}<sst ${main} uniqueCount="${words.all.length}">${words.all.map((w) => `<si><t xml:space="preserve">${safe(w)}</t></si>`).join('')}</sst>`],
    ...pages.flatMap((p, i) => [[`xl/worksheets/sheet${i + 1}.xml`, p.page], ...(p.web.length ? [[`xl/worksheets/_rels/sheet${i + 1}.xml.rels`, links(p.web)]] : [])]),
  ];
}

/** Packs the files into one .zip, which is what an .xlsx is. No clock inside, so the same words always make the same file. */
export function zip(all) {
  const parts = [], list = [];
  let at = 0;
  for (const [name, words] of all) {
    const title = Buffer.from(name), raw = Buffer.from(words), small = deflateRawSync(raw, { level: 9 }), head = Buffer.alloc(26);
    [[20, 0], [0x0800, 2], [8, 4], [0x21, 8], [title.length, 22]].forEach(([n, i]) => head.writeUInt16LE(n, i));
    [[crc32(raw), 10], [small.length, 14], [raw.length, 18]].forEach(([n, i]) => head.writeUInt32LE(n, i));
    const start = Buffer.alloc(4), rest = Buffer.alloc(14);
    start.writeUInt32LE(0x04034b50); rest.writeUInt32LE(at, 10);
    const entry = Buffer.alloc(6);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(20, 4);
    parts.push(start, head, title, small); list.push(entry, head, rest, title);
    at += 30 + title.length + small.length;
  }
  const index = Buffer.concat(list), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(all.length, 8); end.writeUInt16LE(all.length, 10); end.writeUInt32LE(index.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, index, end]);
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) writeFileSync(process.argv[2] ?? 'blank-soba.xlsx', zip(files()));
