#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const START_MARKER = '<!-- notes-start -->';
const END_MARKER = '<!-- notes-end -->';
const START_LINE_RE = /^[ \t]*<!-- notes-start -->[ \t]*$/;
const END_LINE_RE = /^[ \t]*<!-- notes-end -->[ \t]*$/;
const NOTE_FILENAME_RE = /^(\d{4})-(\d{2})-(\d{2})-[A-Za-z0-9._-]+\.md$/;

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function formatDateHeading(year, month, day) {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return `${MONTH_NAMES[month - 1]} ${day}, ${year}`;
}

function parseNoteFile(name, raw) {
  const match = name.match(NOTE_FILENAME_RE);
  if (!match) {
    throw new Error(`Invalid note filename (expected YYYY-MM-DD-slug.md): ${name}`);
  }

  const [, y, m, d] = match;
  const dateHeading = formatDateHeading(Number(y), Number(m), Number(d));
  if (!dateHeading) {
    throw new Error(`Invalid calendar date in note filename: ${name}`);
  }

  const rawLines = raw.replace(/\r\n/g, '\n').split('\n');
  let start = 0;
  while (start < rawLines.length && rawLines[start] === '') start += 1;
  let end = rawLines.length - 1;
  while (end >= start && rawLines[end] === '') end -= 1;

  const lines = rawLines.slice(start, end + 1);
  if (lines.length === 0 || lines.every((ln) => ln.trim().length === 0)) {
    throw new Error(`Empty note file: ${name}`);
  }
  if (!lines[0].startsWith('- ')) {
    throw new Error(`Malformed note line in ${name} (must start with "- "): ${lines[0]}`);
  }
  for (let i = 1; i < lines.length; i += 1) {
    const ln = lines[i];
    if (START_LINE_RE.test(ln) || END_LINE_RE.test(ln)) {
      throw new Error(`Note file must not contain standalone boundary marker line: ${name}`);
    }
    if (ln !== '' && !ln.startsWith('- ') && !ln.startsWith('  ')) {
      throw new Error(`Malformed note line in ${name} (must start with "- " or two-space indent): ${ln}`);
    }
  }

  return {
    name,
    dateKey: `${y}-${m}-${d}`,
    dateHeading,
    content: lines.join('\n'),
  };
}

function splitChangelog(normalizedChangelog) {
  const lines = normalizedChangelog.split('\n');
  const startLines = [];
  const endLines = [];

  for (let i = 0; i < lines.length; i += 1) {
    if (START_LINE_RE.test(lines[i])) startLines.push(i);
    if (END_LINE_RE.test(lines[i])) endLines.push(i);
  }

  if (startLines.length > 0 || endLines.length > 0) {
    if (startLines.length > 1 || endLines.length > 1) {
      throw new Error(`Duplicate ${START_MARKER} / ${END_MARKER} markers in CHANGELOG.md`);
    }
    if (startLines.length !== 1 || endLines.length !== 1 || endLines[0] < startLines[0]) {
      throw new Error(`Malformed ${START_MARKER} / ${END_MARKER} markers in CHANGELOG.md`);
    }
    const header = lines.slice(0, startLines[0]).join('\n').replace(/\n*$/, '');
    const history = lines.slice(endLines[0] + 1).join('\n').replace(/^\n+/, '');
    return { header, history };
  }

  const firstSection = normalizedChangelog.match(/^## /m);
  if (firstSection && firstSection.index !== undefined) {
    const header = normalizedChangelog.slice(0, firstSection.index).replace(/\n*$/, '');
    const history = normalizedChangelog.slice(firstSection.index);
    return { header, history };
  }

  return {
    header: normalizedChangelog.replace(/\n*$/, ''),
    history: '',
  };
}

/**
 * Pure, idempotent release-notes regenerator (`notes/*.md` -> `CHANGELOG.md`).
 * - Never modifies or deletes any file in `notes/`.
 * - Preserves everything above the generated block and everything below
 *   `<!-- notes-history -->` verbatim.
 * - Writes atomically via temp file + rename so an interrupted run never
 *   leaves a partial `CHANGELOG.md`. Re-running is always safe and deterministic.
 */
export function foldNotes({ rootDir = process.cwd(), _hooks = {} } = {}) {
  const notesDir = path.join(rootDir, 'notes');
  const changelogPath = path.join(rootDir, 'CHANGELOG.md');

  if (!fs.existsSync(notesDir)) {
    return { status: 'noop', count: 0, files: [] };
  }

  const fragmentNames = fs
    .readdirSync(notesDir)
    .filter((name) => name.endsWith('.md') && name.toLowerCase() !== 'readme.md')
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  if (fragmentNames.length === 0) {
    return { status: 'noop', count: 0, files: [] };
  }

  if (!fs.existsSync(changelogPath)) {
    throw new Error(`Missing CHANGELOG.md at ${changelogPath}`);
  }

  const originalRaw = fs.readFileSync(changelogPath, 'utf8');
  const eol = originalRaw.includes('\r\n') ? '\r\n' : '\n';
  const normalized = originalRaw.replace(/\r\n/g, '\n');

  const notes = fragmentNames.map((name) => {
    const raw = fs.readFileSync(path.join(notesDir, name), 'utf8');
    return parseNoteFile(name, raw);
  });

  // Group by date (newest date first; filenames sorted deterministically within each date).
  const byDate = new Map();
  for (const note of notes) {
    if (!byDate.has(note.dateKey)) {
      byDate.set(note.dateKey, { heading: note.dateHeading, items: [] });
    }
    byDate.get(note.dateKey).items.push(note.content);
  }

  const generatedSections = [...byDate.entries()]
    .sort(([a], [b]) => (a > b ? -1 : a < b ? 1 : 0))
    .map(([, group]) => `## ${group.heading}\n\n${group.items.join('\n')}`)
    .join('\n\n');

  const { header, history } = splitChangelog(normalized);
  const block = `${START_MARKER}\n${generatedSections}\n${END_MARKER}`;
  const parts = [header, block];
  if (history) parts.push(history.replace(/\n*$/, ''));
  const rebuiltNormalized = `${parts.join('\n\n')}\n`;
  const rebuiltOutput = eol === '\r\n'
    ? rebuiltNormalized.replace(/\n/g, '\r\n')
    : rebuiltNormalized;

  if (rebuiltOutput === originalRaw) {
    return { status: 'unchanged', count: notes.length, files: fragmentNames };
  }

  const tmpPath = path.join(rootDir, `.CHANGELOG.md.tmp.${process.pid}.${Date.now()}`);
  try {
    if (_hooks.beforeWrite) _hooks.beforeWrite(tmpPath);
    fs.writeFileSync(tmpPath, rebuiltOutput, 'utf8');
    if (_hooks.beforeRename) _hooks.beforeRename(tmpPath);
    fs.renameSync(tmpPath, changelogPath);
  } catch (err) {
    if (fs.existsSync(tmpPath)) {
      try { fs.unlinkSync(tmpPath); } catch {}
    }
    throw err;
  }

  return { status: 'updated', count: notes.length, files: fragmentNames };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(foldNotes({ rootDir: process.cwd() })));
}
