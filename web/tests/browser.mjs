// Drives a real Chrome without a window, for the page tests. It uses its own empty profile, never yours.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && existsSync(p));

export async function open() {
  const profile = await mkdtemp(join(tmpdir(), 'soba-test-'));
  // Some computers have no mouse, like the ones at GitHub. The line with “Pointer” gives them one, so a big window is a computer there, too.
  // The three with “disable-background” keep the page awake. Without them the Mac may count this window as hidden, and Soba then acts like a closed page.
  const app = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--disable-background-networking', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-sync', '--disable-extensions', '--mute-audio', '--lang=en-US', '--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const address = await new Promise((ok, no) => {
    let said = '';
    app.stderr.on('data', (d) => { said += d; const m = /DevTools listening on (ws:\S+)/.exec(said); if (m) ok(m[1]); });
    app.on('exit', () => no(new Error(`Chrome closed: ${said}`)));
  });
  const line = new WebSocket(address), waiting = new Map(), hearing = new Set();
  await new Promise((ok) => { line.onopen = ok; });
  let n = 0;
  line.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w.no(new Error(`${w.method}: ${m.error.message}`)); else w.ok(m.result); } else for (const f of hearing) f(m);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { n += 1; waiting.set(n, { ok, no, method }); line.send(JSON.stringify({ id: n, method, params, sessionId })); });
  return {
    async page({ share, width = 375, height = 812, scale = 2, phone = true, dark = false, zone = 'Asia/Tokyo', still = true } = {}) {
      const browserContextId = share?.browserContextId ?? (await send('Target.createBrowserContext')).browserContextId;
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const tell = (method, params) => send(method, params, sessionId);
      const page = {
        browserContextId, errors: [], asked: [], tell,
        size: (w, h, s = scale, p = phone) => tell('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s, mobile: p }),
        look: (d, s = still) => tell('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: d ? 'dark' : 'light' }, { name: 'prefers-reduced-motion', value: s ? 'reduce' : 'no-preference' }] }),
        async run(code, ...given) {
          const text = typeof code === 'function' ? `(${code})(...${JSON.stringify(given)})` : code;
          const r = await tell('Runtime.evaluate', { expression: text, awaitPromise: true, returnByValue: true, userGesture: true });
          if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
          return r.result.value;
        },
        async until(code, ...given) {
          const end = Date.now() + 8000;
          for (;;) {
            const got = await page.run(code, ...given).catch(() => null);
            if (got) return got;
            if (Date.now() > end) throw new Error(`Waited too long for: ${String(code).slice(0, 90)} ${JSON.stringify(given)}\nThe page says: ${(await page.words())?.replace(/\s+/g, " ").slice(0, 400)}`);
            await new Promise((ok) => setTimeout(ok, 30));
          }
        },
        async go(url) { await tell('Page.navigate', { url }); await page.until(() => document.readyState === 'complete' && document.querySelector('#soba h1')); },
        words: () => page.run(() => document.querySelector('dialog')?.innerText ?? document.querySelector('.app')?.innerText),
        sees: (words, inside = 'body') => page.until((w, where) => [...document.querySelectorAll(where)].some((e) => e.innerText.includes(w)), words, inside),
        gone: (words) => page.until((w) => !document.body.innerText.includes(w), words),
        /** Where the middle of a button, link or box with these words is. It has to be on the screen, with nothing on top. */
        async spot(words, inside = 'body') {
          return page.until((w, within) => {
            const area = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.querySelector(within);
            const all = [...area.querySelectorAll('button, a, summary, textarea, input, select')];
            const name = (e) => (e.getAttribute('aria-label') ?? e.innerText ?? '').trim();
            const e = all.find((x) => name(x) === w) ?? all.find((x) => name(x).startsWith(w)) ?? all.find((x) => name(x).includes(w));
            if (!e || e.disabled) return null;
            e.scrollIntoView({ block: 'nearest' });
            const r = e.getClientRects()[0] ?? e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y);
            if (!top || !(e.contains(top) || top.contains(e))) { e.scrollIntoView({ block: 'center' }); return null; }
            return { x, y };
          }, words, inside);
        },
        async tapAt({ x, y }) {
          for (const type of ['mousePressed', 'mouseReleased']) await tell('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
        },
        /** Going back takes the browser a tiny moment, and no finger is faster than that. So after “Back” it waits until you're really there. */
        async tap(words, inside) {
          const at = await page.spot(words, inside), before = words === 'Back' && await page.run(() => history.state);
          await page.tapAt(at);
          if (words === 'Back') await page.until((step) => history.state !== step, before);
        },
        type: (words) => tell('Input.insertText', { text: words }),
        async key(key, modifiers = 0) { for (const type of ['keyDown', 'keyUp']) await tell('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode: { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, End: 35 }[key] ?? 0, modifiers, ...(key === 'Enter' && type === 'keyDown' && { text: '\r' }) }); },
        async picture(file) { const { data } = await tell('Page.captureScreenshot', { format: 'png' }); await writeFile(file, Buffer.from(data, 'base64')); },
        wait: (ms) => new Promise((ok) => setTimeout(ok, ms)),
        close: () => send('Target.disposeBrowserContext', { browserContextId }),
      };
      hearing.add((m) => {
        if (m.sessionId !== sessionId) return;
        if (m.method === 'Runtime.exceptionThrown') page.errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
        if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') page.errors.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`);
        if (m.method === 'Network.requestWillBeSent') page.asked.push(m.params.request.url);
        if (m.method === 'Page.javascriptDialogOpening') tell('Page.handleJavaScriptDialog', { accept: true });
      });
      await Promise.all([tell('Page.enable'), tell('Emulation.setFocusEmulationEnabled', { enabled: true }), tell('Runtime.enable'), tell('Log.enable'), tell('Network.enable'), tell('Emulation.setTimezoneOverride', { timezoneId: zone }), page.size(width, height), page.look(dark), tell('Emulation.setTouchEmulationEnabled', { enabled: phone })]);
      return page;
    },
    async close() { // A polite end could wait for a page with unsent words. And Chrome's little helpers may hold the line open a bit longer than Chrome itself.
      const ended = app.exitCode ?? app.signalCode ?? new Promise((ok) => { app.on('exit', ok); });
      line.close(); app.kill('SIGKILL'); await ended; app.stderr.destroy();
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); },
  };
}
