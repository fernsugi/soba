// The blank Soba as a file: is everything from “Start new” in it, and can other apps read it?
import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, inflateRawSync } from 'node:zlib';
import { blank } from '../js/blank.js';
import { files, zip } from '../dev/blank-file.mjs';

/** Opens the packed file again, the way another app does: the list at the end first, then each part. */
function unzip(b) {
  const end = b.length - 22, all = {};
  assert.equal(b.readUInt32LE(end), 0x06054b50);
  for (let n = b.readUInt16LE(end + 10), at = b.readUInt32LE(end + 16); n > 0; n -= 1) {
    assert.equal(b.readUInt32LE(at), 0x02014b50);
    const [sum, small, size] = [16, 20, 24].map((i) => b.readUInt32LE(at + i)), long = b.readUInt16LE(at + 28), name = b.toString('utf8', at + 46, at + 46 + long), start = b.readUInt32LE(at + 42);
    assert.equal(b.readUInt32LE(start), 0x04034b50);
    const from = start + 30 + b.readUInt16LE(start + 26) + b.readUInt16LE(start + 28), words = inflateRawSync(b.subarray(from, from + small));
    assert.deepEqual([crc32(words), words.length], [sum, size], name);
    all[name] = words.toString();
    at += 46 + long + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return all;
}
const inside = unzip(zip(files())), plain = (s) => s.replace(/&(amp|lt|gt|quot);/g, (_, n) => ({ amp: '&', lt: '<', gt: '>', quot: '"' })[n]);
const words = [...inside['xl/sharedStrings.xml'].matchAll(/<t [^>]*>([^<]*)<\/t>/g)].map((m) => plain(m[1]));

test('every tag in the file is closed again', () => {
  for (const [name, text] of Object.entries(inside)) {
    const open = [];
    for (const [, close, tag, self] of text.matchAll(/<(\/?)([\w:]+)(?:\s+[\w:]+="[^"<]*")*\s*(\/?)>/g)) {
      if (close) assert.equal(open.pop(), tag, name); else if (!self) open.push(tag);
    }
    assert.deepEqual(open, [], name);
    assert.ok(!/&(?!(?:amp|lt|gt|quot);)/.test(text), `${name}: a loose &`);
  }
});
test('it has the same tabs, words and formulas as “Start new”', () => {
  const { sheets } = blank();
  assert.deepEqual([...inside['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)"[^>]*?( state="hidden")? r:id/g)].map((m) => [plain(m[1]), !!m[2]]), sheets.map((s) => [s.properties.title, !!s.properties.hidden]));
  sheets.forEach((s, i) => {
    const page = inside[`xl/worksheets/sheet${i + 1}.xml`];
    s.data[0].rowData.forEach((r, y) => (r.values ?? []).forEach(({ userEnteredValue: v }, x) => {
      if (!v) return;
      const place = String.fromCharCode(65 + x) + (y + 1), found = page.match(new RegExp(`<c r="${place}" [^>]*>(.*?)</c>`))?.[1] ?? '';
      if (v.formulaValue) assert.equal(`=${plain(found.match(/<f>(.*?)<\/f>/)[1])}`, v.formulaValue, `${s.properties.title} ${place}`);
      else assert.equal(words[found.match(/<v>(\d+)<\/v>/)?.[1]], v.stringValue, `${s.properties.title} ${place}`);
    }));
  });
});
test('making it twice gives the very same file', () => assert.ok(zip(files()).equals(zip(files()))));
