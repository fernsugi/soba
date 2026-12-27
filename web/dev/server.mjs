// A small server for trying Soba on your own computer: node dev/server.mjs
// With --google it talks to the real Google, with your own values from config.local.js. That file stays on your computer.
// It only answers this computer. The real page needs no server of ours.
import { realpathSync } from 'node:fs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pretend } from './pretend-google.mjs';

const home = fileURLToPath(new URL('..', import.meta.url));
const KINDS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const OWN = '/config.local.js';
/** `own` is another config.js, for the tests. */
export function serve(port = 0, { real = false, own = '' } = {}) {
  const google = pretend();
  const server = createServer(async (ask, answer) => {
    const { pathname } = new URL(ask.url, 'http://localhost');
    if (pathname.startsWith('/pretend/')) return google.answer(ask, answer);
    const name = real && pathname === '/config.js' ? OWN : pathname;
    const file = normalize(join(home, name.endsWith('/') ? `${name}index.html` : decodeURIComponent(name)));
    try {
      if (!real && file === normalize(join(home, OWN))) throw new Error('private');
      if (!file.startsWith(home) || file.split(sep).some((x) => x.startsWith('.') && x.length > 1)) throw new Error('outside');
      const words = own && name === '/config.js' ? own : await readFile(file);
      answer.writeHead(200, { 'Content-Type': KINDS[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer-when-downgrade' }).end(words); // Google asks for this one on localhost.
    } catch { answer.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not here'); }
  });
  return new Promise((ok) => server.listen(port, '127.0.0.1', () => ok({ server, google, address: `http://localhost:${server.address().port}` })));
}

if (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename) {
  const real = process.argv.includes('--google'), { address } = await serve(Number(process.env.PORT ?? 4180), { real });
  console.log(real ? `Soba with the real Google: ${address}/` : `Soba with made-up data: ${address}/\nSoba with a pretend Google: ${address}/dev/pretend.html`);
}
