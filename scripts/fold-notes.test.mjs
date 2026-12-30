import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { foldNotes } from './fold-notes.mjs';

const INITIAL_CHANGELOG = `# What’s new in Soba 🍜

The newest things come first.

## December 29, 2026

- Public Google sign-in is live.
`;

function makeTempRepo(changelog = INITIAL_CHANGELOG) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soba-notes-test-'));
  fs.mkdirSync(path.join(dir, 'notes'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'notes', 'README.md'), '# Notes guide\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), changelog, 'utf8');
  return dir;
}

test('keeps every original fragment, preserves historical sections, and is deterministic on re-runs', () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, 'notes', '2026-12-30-41-hall.md'), '- Hall appends under the last row.\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'notes', '2026-12-30-42-data.md'), '- Uses less mobile data.\n', 'utf8');

  const r1 = foldNotes({ rootDir: dir });
  assert.deepEqual(r1, {
    status: 'updated',
    count: 2,
    files: ['2026-12-30-41-hall.md', '2026-12-30-42-data.md'],
  });

  // Original fragments stay untouched in notes/ permanently.
  assert.equal(fs.existsSync(path.join(dir, 'notes', 'README.md')), true);
  assert.equal(fs.existsSync(path.join(dir, 'notes', '2026-12-30-41-hall.md')), true);
  assert.equal(fs.existsSync(path.join(dir, 'notes', '2026-12-30-42-data.md')), true);

  const afterFirst = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
  assert.ok(afterFirst.includes('## December 30, 2026'));
  assert.ok(afterFirst.includes('- Hall appends under the last row.'));
  assert.ok(afterFirst.includes('- Uses less mobile data.'));
  assert.ok(afterFirst.includes('## December 29, 2026\n\n- Public Google sign-in is live.'));
  assert.ok(afterFirst.indexOf('## December 30, 2026') < afterFirst.indexOf('## December 29, 2026'));

  // Re-running with no changes is byte-identical.
  const r2 = foldNotes({ rootDir: dir });
  assert.deepEqual(r2, {
    status: 'unchanged',
    count: 2,
    files: ['2026-12-30-41-hall.md', '2026-12-30-42-data.md'],
  });
  assert.equal(fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8'), afterFirst);

  // Adding a newer date inserts cleanly above earlier generated and historical sections.
  fs.writeFileSync(path.join(dir, 'notes', '2026-12-31-43-next.md'), '- Faster startup.\n', 'utf8');
  const r3 = foldNotes({ rootDir: dir });
  assert.equal(r3.status, 'updated');
  const afterThird = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
  assert.ok(afterThird.indexOf('## December 31, 2026') < afterThird.indexOf('## December 30, 2026'));
  assert.ok(afterThird.indexOf('## December 30, 2026') < afterThird.indexOf('## December 29, 2026'));
  assert.ok(afterThird.includes('- Public Google sign-in is live.'));
});

test('preserves identical wording across distinct notes verbatim', () => {
  const dir = makeTempRepo();
  const sameLine = '- Fixed a small wording typo.';
  fs.writeFileSync(path.join(dir, 'notes', '2026-12-30-51-browser.md'), `${sameLine}\n`, 'utf8');
  fs.writeFileSync(path.join(dir, 'notes', '2026-12-30-52-iphone.md'), `${sameLine}\n`, 'utf8');

  const res = foldNotes({ rootDir: dir });
  assert.equal(res.status, 'updated');
  assert.equal(res.count, 2);

  const cl = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
  assert.equal(cl.split('\n').filter((ln) => ln === sameLine).length, 2);
});

test('interrupted run leaves previous CHANGELOG.md and notes intact, and re-run succeeds cleanly', () => {
  const dir = makeTempRepo();
  const clBefore = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
  fs.writeFileSync(path.join(dir, 'notes', '2026-12-30-60-a.md'), '- First note.\n', 'utf8');
  fs.writeFileSync(path.join(dir, 'notes', '2026-12-30-61-b.md'), '- Second note.\n', 'utf8');

  assert.throws(
    () =>
      foldNotes({
        rootDir: dir,
        _hooks: {
          beforeRename() {
            throw new Error('Simulated crash before rename');
          },
        },
      }),
    /Simulated crash before rename/
  );

  // Previous CHANGELOG.md, all fragments, and workspace remain clean.
  assert.equal(fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8'), clBefore);
  assert.equal(fs.existsSync(path.join(dir, 'notes', '2026-12-30-60-a.md')), true);
  assert.equal(fs.existsSync(path.join(dir, 'notes', '2026-12-30-61-b.md')), true);
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('.CHANGELOG.md.tmp.')), []);

  // Re-running completes cleanly with both notes and zero duplicates.
  const retry = foldNotes({ rootDir: dir });
  assert.equal(retry.status, 'updated');
  const clAfter = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
  assert.equal(clAfter.split('\n').filter((ln) => ln === '- First note.').length, 1);
  assert.equal(clAfter.split('\n').filter((ln) => ln === '- Second note.').length, 1);
});

test('preserves Japanese, Korean, emoji, CRLF, and meaningful Markdown whitespace verbatim', () => {
  const crlfInitial = INITIAL_CHANGELOG.replace(/\n/g, '\r\n');
  const dir = makeTempRepo(crlfInitial);
  const block = [
    '- 日本語の案内がもっと分かりやすくなりました 🍜  ',
    '  한국어 안내가 더 쉬워졌어요 ✨',
    '  - Nested detail stays indented.',
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'notes', '2026-12-30-70-i18n.md'), `${block}\n`, 'utf8');

  const res = foldNotes({ rootDir: dir });
  assert.equal(res.status, 'updated');
  const cl = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
  assert.ok(cl.includes('\r\n'));
  assert.ok(cl.replace(/\r\n/g, '\n').includes(block));
});

test('refuses invalid filename, empty/malformed note, or duplicate history marker without touching files', () => {
  const dir = makeTempRepo();
  const clBefore = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');

  fs.writeFileSync(path.join(dir, 'notes', 'bad-name.md'), '- Missing date prefix.\n', 'utf8');
  assert.throws(() => foldNotes({ rootDir: dir }), /Invalid note filename/);
  assert.equal(fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8'), clBefore);
  fs.unlinkSync(path.join(dir, 'notes', 'bad-name.md'));

  fs.writeFileSync(path.join(dir, 'notes', '2026-02-31-impossible.md'), '- Bad date.\n', 'utf8');
  assert.throws(() => foldNotes({ rootDir: dir }), /Invalid calendar date/);
  fs.unlinkSync(path.join(dir, 'notes', '2026-02-31-impossible.md'));

  fs.writeFileSync(path.join(dir, 'notes', '2026-12-30-empty.md'), '   \n', 'utf8');
  assert.throws(() => foldNotes({ rootDir: dir }), /Empty note file/);
  fs.unlinkSync(path.join(dir, 'notes', '2026-12-30-empty.md'));

  fs.writeFileSync(path.join(dir, 'notes', '2026-12-30-bad.md'), 'No leading dash\n', 'utf8');
  assert.throws(() => foldNotes({ rootDir: dir }), /Malformed note line/);
  fs.unlinkSync(path.join(dir, 'notes', '2026-12-30-bad.md'));

  fs.writeFileSync(path.join(dir, 'notes', '2026-12-30-good.md'), '- Valid.\n', 'utf8');
  fs.writeFileSync(
    path.join(dir, 'CHANGELOG.md'),
    '# Log\n\n<!-- notes-start -->\n\n## December 29, 2026\n\n- Old.\n',
    'utf8'
  );
  assert.throws(() => foldNotes({ rootDir: dir }), /Malformed <!-- notes-start -->/);
  assert.equal(fs.existsSync(path.join(dir, 'notes', '2026-12-30-good.md')), true);
});

test('distinguishes real standalone boundary markers from inline documentation examples', () => {
  const changelogWithDocExample = `# What’s new in Soba 🍜

Notes are generated between \`<!-- notes-start -->\` and \`<!-- notes-end -->\`.

## December 29, 2026

- Documented \`<!-- notes-start -->\` and \`<!-- notes-end -->\` in README.
`;
  const dir = makeTempRepo(changelogWithDocExample);
  fs.writeFileSync(
    path.join(dir, 'notes', '2026-12-30-doc.md'),
    '- Mentions `<!-- notes-start -->` and `<!-- notes-end -->` inline.\n',
    'utf8'
  );

  const r1 = foldNotes({ rootDir: dir });
  assert.equal(r1.status, 'updated');
  const after1 = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');
  assert.ok(after1.includes('Notes are generated between `<!-- notes-start -->` and `<!-- notes-end -->`.'));
  assert.ok(after1.includes('- Mentions `<!-- notes-start -->` and `<!-- notes-end -->` inline.'));
  assert.ok(after1.includes('- Documented `<!-- notes-start -->` and `<!-- notes-end -->` in README.'));

  // Re-running stays byte-identical despite inline marker mentions in header, generated block, and history.
  const r2 = foldNotes({ rootDir: dir });
  assert.equal(r2.status, 'unchanged');
  assert.equal(fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8'), after1);

  // A standalone boundary marker line inside a note file is still refused loudly.
  fs.writeFileSync(
    path.join(dir, 'notes', '2026-12-30-spoof.md'),
    '- Valid first line.\n<!-- notes-end -->\n',
    'utf8'
  );
  assert.throws(() => foldNotes({ rootDir: dir }), /standalone boundary marker/);
});

test('works cleanly with the current main CHANGELOG.md as the historical fixture (before and after first generated release)', () => {
  const realChangelogPath = path.resolve(import.meta.dirname, '..', 'CHANGELOG.md');
  const realChangelog = fs.readFileSync(realChangelogPath, 'utf8');

  // Extract only the historical portion (below standalone <!-- notes-end --> if already present),
  // so this test keeps passing even after the first real generated release lands on main.
  const extractHistorical = (text) => {
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const endIdx = lines.findIndex((ln) => /^[ \t]*<!-- notes-end -->[ \t]*$/.test(ln));
    return endIdx !== -1 ? lines.slice(endIdx + 1).join('\n') : text;
  };

  const historicalPart = extractHistorical(realChangelog);
  const historicalHeadings = historicalPart.match(/^## .+$/gm) || [];
  const historicalBullets = historicalPart.match(/^- .+$/gm) || [];
  assert.ok(historicalHeadings.length > 0, 'expected at least one historical heading in CHANGELOG.md');
  assert.ok(historicalBullets.length > 0, 'expected at least one historical bullet in CHANGELOG.md');

  const dir = makeTempRepo(realChangelog);
  fs.writeFileSync(path.join(dir, 'notes', '2026-12-30-sample.md'), '- Sample pilot note.\n', 'utf8');

  const r1 = foldNotes({ rootDir: dir });
  assert.equal(r1.status, 'updated');
  const afterFirstRelease = fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8');

  assert.ok(afterFirstRelease.includes('<!-- notes-start -->'));
  assert.ok(afterFirstRelease.includes('<!-- notes-end -->'));
  assert.ok(afterFirstRelease.includes('- Sample pilot note.'));
  for (const h of historicalHeadings) {
    assert.ok(afterFirstRelease.includes(h), `missing historical heading: ${h}`);
  }
  for (const b of historicalBullets) {
    assert.ok(afterFirstRelease.includes(b), `missing historical bullet: ${b}`);
  }

  const r2 = foldNotes({ rootDir: dir });
  assert.equal(r2.status, 'unchanged');
  assert.equal(fs.readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8'), afterFirstRelease);

  // Also verify feeding a post-first-release CHANGELOG.md back into the same historical check passes.
  const dir2 = makeTempRepo(afterFirstRelease);
  fs.writeFileSync(path.join(dir2, 'notes', '2026-12-31-next.md'), '- Second release note.\n', 'utf8');
  const r3 = foldNotes({ rootDir: dir2 });
  assert.equal(r3.status, 'updated');
  const afterSecondRelease = fs.readFileSync(path.join(dir2, 'CHANGELOG.md'), 'utf8');
  assert.ok(afterSecondRelease.includes('- Second release note.'));
  for (const h of historicalHeadings) {
    assert.ok(afterSecondRelease.includes(h), `missing historical heading after 2nd release: ${h}`);
  }
  for (const b of historicalBullets) {
    assert.ok(afterSecondRelease.includes(b), `missing historical bullet after 2nd release: ${b}`);
  }
});
