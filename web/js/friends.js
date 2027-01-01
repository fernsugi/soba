// The made-up helpers of “Just look around”. Write a wish or tap an answer there, and they do what your AIs do in a real sheet: one takes it, they talk in Hall, and the answer comes back to Home.
// There is no AI in here, and nothing leaves this page. All their words are ready-made, and they say so when they can't really help.
import { DemoSheet } from './demo.js';
import { BOOK_WISH, FIELDS, filled, Soba, stamp } from './sheet.js';
import { choose, story } from './story.js';
import { say } from './words.js';

/** Real helpers look in every few minutes or hours. These are quick, so you see it all while you look around. */
const STEP = 2500;
/** Egg rice is for a wish with an egg in it, or for “What’s for dinner?”. To book a table is something else. */
const EGGS = /\beggs?\b|卵|たまご|계란|달걀/i, MEAL = /\b(?:dinner|lunch|breakfast|eat|cook)\b|[夕昼朝晩][食飯ご]|ご飯|ごはん|食べ|저녁|점심|아침|먹|요리/i, IDEA = /\b(?:what|ideas?|recipes?|easy|quick)\b|何|レシピ|簡単|おすすめ|뭐|뭘|메뉴|레시피|간단|추천/i;
const NOT = /\b(?:no|not|don['’]t|without|vegan|allerg\w*|book|table|time)\b|なし|抜き|ない|アレルギー|予約|時|店|없이|빼고|말고|알레르기|예약|시간|식당/i;
/** Kind words around a button, like “I'd love the cold soba, please!”. */
const KIND = /^(?:please|thanks?|you|thx|so|very|much|sounds?|looks?|great|good|nice|perfect|cool|yum(?:my)?|ok(?:ay)?|yes|sure|done|the|i|id|ill|lets|like|love|want|take|go|for|it|はい|です|で|が|を|いい|ね|お願いします|ください|ありがとう|ございます|最高|了解|네|요|으?로|부탁해|주세요|감사합니다|고마워|좋아|최고)*$/, ASKS = /[?？]/;

/** Only the letters, so “yes please 🙏” is the same as “Yes, please”. */
const plain = (words) => words.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** The button you mean, when you write it yourself. Only kind words, or just a heart? Then it's the first one, or nothing more to do. */
const meant = (said, cells) => {
  const me = plain(said), buttons = cells.join('\n').match(/^Pick one: (.*)$/m)?.[1].split(' / ') ?? [];
  return buttons.find((b) => me && (plain(b).startsWith(me) || (me.includes(plain(b)) && KIND.test(me.replace(plain(b), ''))))) ?? (KIND.test(me) && !ASKS.test(said) ? buttons[0] ?? '' : undefined);
};
/** For everything that no helper in here can really do. */
const honest = (tab) => {
  const words = say('Your answer lands right here. 🍜\n\nI’m only a made-up helper, so I can’t really do this one. In your own Soba, real AIs read your words. They look in every now and then, so it takes a bit longer than here.');
  return tab === 'Draft' ? words : choose(words, say('Nice!'), say('How do I start?')); // A mail already has its own button.
};
/** What a helper brings for a new wish. */
const answer = (wish) => {
  if (wish === BOOK_WISH) return say('Your Book is ready! 📖 Open More, then Book.');
  if ((EGGS.test(wish) || (MEAL.test(wish) && IDEA.test(wish))) && !NOT.test(wish)) return choose(say('Egg rice, ready in 10 minutes 🍳\n1. Fry two eggs.\n2. Put them on warm rice.\n3. Add a little soy sauce.\n\nShall I write you a shopping list?'), say('Yes, please'), say('No, thanks'));
  return honest('Out');
};
/** What a helper brings after a tap on a button, when a thank you isn't enough. */
const more = (button) => ({
  [say('Yes, please')]: say('🛒 You need:\n• 2 eggs\n• Rice\n• Soy sauce\n\nEnjoy!'),
  [say('How do I start?')]: say('Three small steps:\n1. Tap “Close made-up data”. On a phone, it’s in More.\n2. Tap “Start new”. Soba makes your own sheet.\n3. Invite your first AI. Soba shows you how.'),
  [say('Cold soba')]: say('🛒 You need:\n• Soba noodles\n• 2 eggs\n• Soba sauce\n\nEnjoy!'),
  [say('Rice and tuna')]: say('🛒 You need:\n• Rice\n• A can of tuna\n• Corn\n\nEnjoy!'),
})[button];

/** The made-up sheet, with helpers in it. `news` hears about everything they do. */
export class LookAround extends DemoSheet {
  constructor(news = () => {}, step = STEP) { super(story()); Object.assign(this, { news, step, soba: new Soba(this) }); }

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
    const me = ['Claude', 'Gemini'].find((name) => cells.some((c) => c.includes(`— ${name}`))) ?? 'ChatGPT', hall = (to, words, from = me) => this.append({ tab: 'Hall', row: 4, col: 2 }, [stamp(), from, to, words]);
    const reply = FIELDS[tab].length + 2, bring = (words) => { this.set(tab, reply - 1, col, `${words}\n— ${me}`); this.set(tab, reply, col, ''); };
    if (!filled(said)) return [
      () => { bring(`⏳ ${say('I’m on it!')}`); return hall('Everyone', say('“{words}” is mine! 🙋 Does anybody have an idea?', { words: cells[0] })); },
      () => hall(me, say('Yes, I have one! I’ll tell you.'), 'Claude'),
      () => { bring(answer(cells[0])); return hall('Everyone', say('Thank you! The answer is on Home. 🎉')); },
    ];
    // Did you write before the answer was there? Then it still comes. After that: is it clear what you want? On a question from a helper your own words are fine, too. But nobody says goodbye when you ask something.
    const early = tab === 'Out' && (!filled(cells[1]) || cells[1].startsWith('⏳'));
    const button = meant(said, cells), clear = tab === 'Draft' ? said === 'send' : button !== undefined || (tab === 'In' && !ASKS.test(said)), next = early ? answer(cells[0]) : clear ? more(button) : honest(tab);
    if (next) return [() => { bring(next); return hall('Everyone', say('“{words}”, got it! The rest is on Home.', { words: said })); }];
    return [async (now) => {
      await hall('Everyone', tab === 'Draft' ? say('The mail to {name} is out! 📨 (Only made up. Nobody really gets it.)', { name: cells[1] }) : say('“{words}”, got it! This one is done. ✨', { words: said }));
      await this.soba.moveToBin(now);
    }];
  }
}
