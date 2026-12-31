// Nothing sticks out: small phones, very big letters, half and wide windows.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { address, browser, signedIn, skip } from './kitchen.mjs';

/** Every line of words has to be inside its button, card or page. */
const outside = () => {
  const out = [], walk = document.createTreeWalker(document.querySelector('.app'), NodeFilter.SHOW_TEXT), words = document.createRange();
  while (walk.nextNode()) {
    const e = walk.currentNode.parentElement, box = (e.closest('.button, .tag, .card, .toast, .door, nav button, .page') ?? document.querySelector('.app')).getBoundingClientRect();
    words.selectNodeContents(walk.currentNode);
    if (!e.closest('.ghost, .badge, select, .chips, .line') && [...words.getClientRects()].some((r) => r.width && (r.left < box.left - 1 || r.right > box.right + 1))) out.push(e.innerText.slice(0, 50));
  }
  return out;
};
const PHONE = [[], ['Hall', '.tabs'], ['Tasks', '.tabs'], ['Build the demo app'], ['More', '.tabs'], ['The bros'], ['Invite an AI'], ['Back'], ['Back'], ['Bin'], ['Which evening'], ['Back'], ['Back'], ['Book'], ['The noodle party'], ['Back'], ['Back'], ['Custom'], ['Home', '.tabs'], ['lunch ideas'], ['Back'], ['Which bowls']];
const DESK = [[], ['Hall', '.side'], ['Tasks', '.side'], ['Build the demo app'], ['The bros', '.side'], ['Invite an AI'], ['Bin', '.side'], ['Which evening'], ['Book', '.side'], ['The noodle party'], ['Custom', '.side'], ['How Soba works', '.side'], ['Home', '.side'], ['You: Give me two easy']];
const SIZES = [[320, 568, 17, PHONE], [375, 812, 40, PHONE], [375, 667, 53, PHONE], [844, 390, 17, PHONE], [720, 500, 16, DESK], [860, 760, 16, DESK], [1080, 620, 16, DESK], [1440, 900, 20, DESK]];
test('nothing sticks out', { skip, concurrency: 3 }, async (all) => {
  await Promise.all(SIZES.map(([width, height, size, steps]) => all.test(`${width} × ${height}, letters ${size}`, async () => {
    const p = await browser.page({ width, height, scale: 1, phone: steps === PHONE });
    for (const page of ['', 'dev/pretend.html?test']) { // The real first page, and then the one with the long made-up sheet.
      await p.go(`${address}/${page}`);
      await p.run((s) => { document.documentElement.style.fontSize = `${s}px`; }, size);
      assert.deepEqual(await p.run(outside), [], 'start');
    }
    await p.tap('Just look around'); await p.sees('3 things for you'); await p.wait(650);
    for (const step of steps) {
      if (step.length) await p.tap(...step);
      await p.wait(30);
      assert.deepEqual(await p.run(outside), [], step.join(' '));
    }
    assert.deepEqual(p.errors, []);
    await p.close();
  })));
});

for (const [width, height] of [[320, 568], [375, 667]]) {
  test(`“Undo” is always in reach, also with very big letters and a long name: ${width} × ${height}`, { skip }, async () => {
    const p = await signedIn({ width, height, scale: 1 });
    for (const size of [17, 34, 53]) for (const name of ['Demo Friend', 'Our friends from the very friendly little noodle shop next door']) {
      await p.run((s, who) => { document.documentElement.style.fontSize = `${s}px`; store.sendDraft(store.data.items.Draft[0], who); }, size, name);
      await p.sees('Undo');
      const [inside, onTop] = await p.run(() => {
        const undo = document.querySelector('.toast .pill'), r = undo.getBoundingClientRect();
        return [r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, undo.contains(document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2))];
      });
      assert.deepEqual([inside, onTop], [true, true], `letters ${size}, ${name}`);
      assert.deepEqual(await p.run(outside), [], `letters ${size}, ${name}`);
      await p.wait(650); await p.tap('Undo'); await p.sees('Stopped. Nothing changed.');
    }
    assert.deepEqual(p.errors, []);
  });
}
