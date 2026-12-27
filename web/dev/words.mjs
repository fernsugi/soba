// Collects every sentence that Soba can say: node dev/words.mjs
// It writes lang/en.json, the list that you copy for a new language. The page itself doesn't read that one.
import { readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const home = fileURLToPath(new URL('..', import.meta.url)), LIST = `${home}lang/en.json`;
/** All sentences in the code, in the order you find them there. Only plain words count: a sentence put together from pieces can't be translated. */
export function collect(files = readdirSync(`${home}js`).filter((f) => f.endsWith('.js') && f !== 'words.js').sort()) {
  const found = new Set(), odd = [];
  for (const file of files) {
    const code = readFileSync(`${home}js/${file}`, 'utf8');
    for (const m of code.matchAll(/(?<![.\w])say\(\s*('(?:[^'\\\n]|\\.)*')?/g)) {
      if (m[1]) found.add(new Function(`return ${m[1]}`)()); // Our own code, and only a plain sentence.
      else if (!/^say\([^)]*\) \{\n/.test(code.slice(m.index))) odd.push(`${file}: ${code.slice(m.index, m.index + 80).split('\n')[0]}`); // One part has its own “say”.
    }
  }
  return { sentences: [...found], odd };
}
export const written = () => JSON.parse(readFileSync(LIST, 'utf8'));

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const { sentences, odd } = collect();
  if (odd.length) { console.error(`These need plain words in say('…'):\n${odd.join('\n')}`); process.exit(1); }
  writeFileSync(LIST, `${JSON.stringify(Object.fromEntries(sentences.map((s) => [s, s])), null, 2)}\n`);
  console.log(`lang/en.json has ${sentences.length} sentences.`);
}
