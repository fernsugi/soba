// The made-up helpers of “Just look around”. Write a wish or tap an answer there, and they do what your AIs do in a real sheet: one takes it, they talk in Hall, and the answer comes back to Home.
// There is no AI in here, and nothing leaves this page. All their words are ready-made, and they say so when they can't really help.
import { DemoSheet } from './demo.js';
import { BOOK_WISH, FIELDS, filled, Soba, stamp } from './sheet.js';
import { say } from './words.js';

/** Real helpers look in every few minutes or hours. These are quick, so you see it all while you look around. */
const STEP = 2500;
const EGGS = /\b(?:eggs?|dinner|lunch|breakfast)\b|卵|たまご|夕[食飯]|昼[食飯ご]|朝[食ご]|ご飯|ごはん|계란|달걀|저녁|점심|아침/i, NOT = /\b(?:no|not|don['’]t|without|vegan|allerg\w*)\b|なし|抜き|ない|アレルギー|없이|빼고|말고|알레르기/i;
const choose = (...answers) => `\nPick one: ${answers.join(' / ')}`; // Two words that stay in English, so the app finds them.

/** What a helper brings for a new wish. */
const answer = (wish) => {
  if (wish === BOOK_WISH) return say('Your Book is ready! 📖 Open More, then Book.');
  if (EGGS.test(wish) && !NOT.test(wish)) return say('Egg rice, ready in 10 minutes 🍳\n1. Fry two eggs.\n2. Put them on warm rice.\n3. Add a little soy sauce.\n\nShall I write you a shopping list?') + choose(say('Yes, please'), say('No, thanks'));
  return say('Your answer lands right here. 🍜\n\nI’m only a made-up helper, so I can’t really do this one. In your own Soba, real AIs read your words. They look in every now and then, so it takes a bit longer than here.') + choose(say('Nice!'), say('How do I start?'));
};
/** What a helper brings for your reply, when a thank you isn't enough. */
const more = (reply) => ({
  [say('Yes, please')]: say('🛒 You need:\n• 2 eggs\n• Rice\n• Soy sauce\n\nEnjoy!'),
  [say('How do I start?')]: say('Three small steps:\n1. Close the made-up data.\n2. Tap “Start new”. Soba makes your own sheet.\n3. Invite your first AI. Soba shows you how.'),
  'Cold soba': say('🛒 You need:\n• Soba noodles\n• 2 eggs\n• Soba sauce\n\nEnjoy!'),
  'Rice and tuna': say('🛒 You need:\n• Rice\n• A can of tuna\n• Corn\n\nEnjoy!'),
})[reply];

/** The made-up sheet, with helpers in it. `news` hears about everything they do. */
export class LookAround extends DemoSheet {
  constructor(news = () => {}, step = STEP) { super(); Object.assign(this, { news, step, soba: new Soba(this) }); }

  async write(area, values) {
    await super.write(area, values);
    const box = FIELDS[area.tab]?.[area.row - 3];
    if (filled(values[0][0]) && (box === 'Your request' || box === 'Your reply')) this.#take(area.tab, area.col).catch(() => {}); // You changed the card in that very second? Then it stays with you.
  }
  /** One helper takes the card and does one step after the other. Did you change it, or put it away? Then the helper stops, and your newest words start a new round. */
  async #take(tab, col) {
    const card = async () => (await this.soba.load()).items[tab].find((i) => i.col === col), was = await card();
    for (const step of was ? this.#steps(was) : []) {
      await new Promise((ok) => setTimeout(ok, this.step));
      const now = await card();
      if (now?.cells[0] !== was.cells[0] || now.said !== was.said) return;
      await step(now); this.news();
    }
  }
  #steps({ tab, col, cells, said }) {
    const me = cells[1].includes('— Pipi') ? 'Pipi' : 'Mochi', hall = (to, words, from = me) => this.append({ tab: 'Hall', row: 4, col: 2 }, [stamp(), from, to, words]);
    const bring = (words) => { this.set(tab, 4, col, `${words}\n— ${me}`); this.set(tab, 5, col, ''); };
    if (!filled(said)) return [
      () => { bring(`⏳ ${say('I’m on it!')}`); return hall('Everyone', say('“{words}” is mine! 🙋 Does anybody have an idea?', { words: cells[0] })); },
      () => hall(me, say('Yes, I have one! I’ll tell you.'), 'Tofu'),
      () => { bring(answer(cells[0])); return hall('Everyone', say('Thank you! The answer is on Home. 🎉')); },
    ];
    if (tab === 'Out' && more(said)) return [() => { bring(more(said)); return hall('Everyone', say('“{words}”, got it! The rest is on Home.', { words: said })); }];
    if (tab === 'Draft' && said !== 'send') return []; // They can't really write you a new letter.
    return [async (now) => {
      await hall('Everyone', tab === 'Draft' ? say('The mail to {name} is out! 📨 (Only made up. Nobody really gets it.)', { name: cells[1] }) : say('“{words}”, got it! This one is done. ✨', { words: said }));
      await this.soba.moveToBin(now);
    }];
  }
}
