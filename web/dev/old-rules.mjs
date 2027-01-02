// Writes js/old-rules.js: every older wording of our house rules that was ever online, word for word.
// So Soba knows which words in a sheet are still our own old ones, and which ones somebody wrote.
// Changed a rule in js/house.js? Then run: git fetch origin main, and node dev/old-rules.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOUSE } from '../js/house.js';
import { body, keys, mark } from '../js/rules.js';

const git = (...a) => execFileSync('git', a, { maxBuffer: 1e8, cwd: new URL('../..', import.meta.url).pathname });
const old = new Map(), learn = (house) => keys(house).forEach((key, i) => old.set(key, (old.get(key) ?? new Map()).set(body(house[i][2]), house[i][2]))); // Another day alone is no other wording.
for (const sha of git('log', '--first-parent', '--reverse', '--format=%H', 'origin/main', '--', 'web/js/house.js', 'web/js/invite.js').toString().trim().split('\n')) {
  const dir = mkdtempSync(join(tmpdir(), 'rules-'));
  writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
  for (const path of git('ls-tree', '-r', '--name-only', sha, 'web/js', 'web/lang').toString().trim().split('\n')) {
    const to = join(dir, path.replace(/^web\//, ''));
    mkdirSync(join(to, '..'), { recursive: true });
    writeFileSync(to, git('show', `${sha}:${path}`));
  }
  learn((await import(join(dir, 'js/house.js'))).HOUSE);
  rmSync(dir, { recursive: true });
}
keys(HOUSE).forEach((key, i) => old.get(key)?.delete(body(HOUSE[i][2])));
const lines = [...old].filter(([, words]) => words.size).map(([key, words]) => `  ${JSON.stringify(key)}: [\n${[...words.values()].map((w) => `    ${JSON.stringify(w)},\n`).join('')}  ],\n`);
writeFileSync(new URL('../js/old-rules.js', import.meta.url), `// Every older wording of our house rules. Don't change this by hand: node dev/old-rules.mjs writes it.
// The page reads it only when the rules in a sheet aren't today's.
export const MADE_FOR = '${mark(HOUSE)}';
export const OLD = {\n${lines.join('')}};\n`);
