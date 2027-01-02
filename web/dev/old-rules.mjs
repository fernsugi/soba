// Writes down how each house rule was worded so far, as short codes. Changed a rule in js/house.js? Then run this: node dev/old-rules.mjs
// So Soba knows which words in a sheet are still our own old ones, and which ones somebody wrote.
// With --history it starts anew, from every version that was ever on main.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HOUSE } from '../js/house.js';
import { KNOWN, code, keys } from '../js/rules.js';

const file = new URL('../js/rules.js', import.meta.url), known = new Map(Object.entries(process.argv.includes('--history') ? {} : KNOWN));
const learn = (house) => keys(house).forEach((key, i) => {
  if (!key) return;
  const list = known.get(key) ?? [], now = code(house[i][2]);
  known.set(key, [...list.filter((c) => c !== now), now]);
});
if (process.argv.includes('--history')) {
  const git = (...a) => execFileSync('git', a, { maxBuffer: 1e8, cwd: new URL('../..', import.meta.url).pathname });
  for (const sha of git('log', '--first-parent', '--reverse', '--format=%H', 'HEAD', '--', 'web/js/house.js', 'web/js/invite.js').toString().trim().split('\n')) {
    const dir = mkdtempSync(join(tmpdir(), 'rules-'));
    mkdirSync(join(dir, 'js'));
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    for (const path of git('ls-tree', '-r', '--name-only', sha, 'web/js', 'web/lang').toString().trim().split('\n')) {
      const to = join(dir, path.replace(/^web\//, ''));
      mkdirSync(join(to, '..'), { recursive: true });
      writeFileSync(to, git('show', `${sha}:${path}`));
    }
    learn((await import(join(dir, 'js/house.js'))).HOUSE);
    rmSync(dir, { recursive: true });
  }
}
learn(HOUSE);
const list = `export const KNOWN = {\n${[...known].map(([key, codes]) => `  ${JSON.stringify(key)}: [${codes.map((c) => `'${c}'`).join(', ')}],\n`).join('')}};\n`;
writeFileSync(file, readFileSync(file, 'utf8').replace(/export const KNOWN = \{[\s\S]*?\n?\};\n/, () => list));
