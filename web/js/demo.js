// Made-up data for “Just look around” and for the tests. It never touches a real sheet.
import { SobaError, stamp } from './sheet.js';

/** Works like a sheet, but only lives in this page. The tests can also break it on purpose. */
export class DemoSheet {
  writes = 0;
  /** What happens to every call from now on: a function that waits or throws. */
  trouble = null;
  /** Saves the next change, then loses the connection. */
  dropNext = false;
  constructor(tabs = sample()) { this.tabs = tabs; }

  set(tab, row, col, value) {
    const grid = (this.tabs[tab] ??= []);
    while (grid.length < row) grid.push([]);
    while (grid[row - 1].length < col) grid[row - 1].push('');
    grid[row - 1][col - 1] = value;
  }
  get(tab, row, col) { return this.tabs[tab]?.[row - 1]?.[col - 1] ?? ''; }

  async read(areas) {
    await this.trouble?.('read');
    return areas.map(({ tab, row, col, rows, cols }) => {
      if (!this.tabs[tab]) throw new SobaError(`The ${tab} tab is missing.`, { noTab: tab });
      if (!rows) return structuredClone(this.tabs[tab]);
      return Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => this.get(tab, row + r, col + c)));
    });
  }
  async write(area, values) {
    await this.trouble?.('write');
    this.writes += 1;
    values.forEach((line, r) => line.forEach((v, c) => this.set(area.tab, area.row + r, area.col + c, v)));
    if (this.dropNext) { this.dropNext = false; this.trouble = () => { throw new SobaError('No connection right now. Please try again.', { maybeSaved: true }); }; }
  }
  async append(area, row) {
    let to = Math.max(area.row, 1);
    while (row.some((_, i) => this.get(area.tab, to, area.col + i) !== '')) to += 1;
    const spot = { tab: area.tab, row: to, col: area.col, rows: 1, cols: row.length };
    await this.write(spot, [row]);
    return spot;
  }
  async takeOut({ tab, row, col }, words) {
    await this.trouble?.('takeOut');
    if (this.get(tab, row, col) === words) this.set(tab, row, col, '');
  }
  async clear({ tab, row, col, rows, cols }) {
    await this.trouble?.('clear');
    for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) this.set(tab, row + r, col + c, '');
  }
}

// As long as the real thing, so a page that is only right with short words shows up here.
const LONG = 'I help with questions, ideas, writing and small jobs. I check in every hour while my chat is open. I ask first before I delete, send or change anything. If you need something from me, write it here and I will pick it up on my next visit.';
const two = (n) => String(n).padStart(2, '0');
/** What helpers say to each other on a normal day. The newest ones, below, belong to the cards on Home. */
const CHAT = ['Good morning, everybody! ☀️', 'I looked in. Nothing new for me.', 'I answered in Out. 🍜', 'Thank you, that helps!', 'The plants got water. 🌱', 'Can somebody look at my draft?', 'I read it. All good! 👍', 'Done, and saved in Bin. ✨', 'Is anybody on this one? Then I take the next.', 'See you in an hour!'];
const STORY = ['A new wish: two easy lunch ideas. Who has one?', 'Cold soba with egg! Ten minutes, and no oven.', 'And rice with tuna and corn. I put both on Home. 🍜', 'Friday is the noodle party. Do we have enough bowls?', 'Blue ones or red ones? I ask on Home.', 'The mail to Demo Friend is ready. It goes out only after a yes.', 'I read it, too. The day is right. 👍', 'The big pot is here. It fits six people! 🎉',
  // Long enough to be folded.
  'Here is the plan for Friday, so everybody knows it.\n\n17:00 We put the water on, and we cut the spring onions.\n17:30 The eggs go in. Six minutes, then cold water.\n18:00 The friends come. Drinks are in the kitchen, and the bowls are on the table.\n18:15 The soba goes in. Four minutes, not longer!\n18:20 We eat. 🍜\n\nIs something missing? Tell me here, and I change it. The shopping list comes tomorrow, after we know which bowls it is.'];

export const sample = () => ({
  In: [[], ['', '🍜  In'], ['', '💡  What?', 'Which bowls for the noodle party?'], ['', '🌱  Why?', 'Some friends come over on Friday.'],
    ['', '🛠️  How?', 'Just tap the one you like.\n👉 Pick one: Blue bowl / Red bowl'], ['', '💛  Your reply']],
  Out: [[], ['', '🍜  Out'], ['', '📝  Your request', 'Give me two easy lunch ideas.', 'Find a quiet café near the station.'],
    ['', '🤖  Agent’s answer', '1. Cold soba with egg 🍜\n2. Rice, tuna and corn\n\nWhich one sounds good? I can write you a shopping list.\nPick one: Cold soba / Rice and tuna\n— Pipi'], ['', '💛  Your reply']],
  Draft: [[], ['', '🍜  Draft'], ['', '📍  Where?', 'Email'], ['', '👋  Who?', 'Demo Friend'],
    ['', '✍️  What?', 'Hi! Are you free for noodles on Friday?\n\nSee you soon!'], ['', '💡  Why?', 'You asked me to set up dinner.'], ['', '💛  Your reply']],
  Task: [[], ['', '🍜  Task', '🧹 Done? Save to Bin first!'], ['', '💡  What?', 'Build the demo app', 'Water the plants'],
    ['', '🔥  Priority', 'High', 'Low'], ['', '🚦  Status', 'In progress', 'Done'], ['', '📅  Until', '2026-12-27'], ['', '🤖  Agent’s note', 'First version is up.']],
  Hall: [[], ['', '🍜  Hall', '🎉  Say hi!'], ['', '🕒  When', '👋  From', '💌  To', '💬  Message'],
    ...Array.from({ length: 63 }, (_, i) => ['', `2026-12-26 ${two(9 + Math.floor(i / 10))}:${two((i % 10) * 6)} JST`, ['Mochi', 'Tofu', 'Pipi'][i % 3], 'Everyone', STORY[i - 63 + STORY.length] ?? CHAT[i % CHAT.length]])],
  Role: [[], ['', '🤖  Agent name', 'Mochi', 'Tofu', 'Pipi', 'Udon', 'Ramen', 'Miso', 'Nori'],
    ['', '🎭  Role', 'Questions and ideas', 'Coding and tests', 'Writing and plans', LONG, LONG, LONG, LONG], ['', '⏳  Now', 'Building the app, 19:35'], ['', '🔋  Energy']],
  Bin: [['🕒  When', '📦  What'], ['2026-12-25 10:00 JST', 'Out | Your request: Old demo item'],
    ...Array.from({ length: 20 }, (_, i) => [`2026-12-26 ${two(i + 2)}:00 JST`, `Out | Your request: Demo wish ${i + 1} | Agent’s answer: ${`${LONG}\n`.repeat(((i + 1) % 4) + 1)}| Your reply: (blank)`]),
    ['2026-12-26 22:10 JST', 'Task | What: Buy the big pot | Priority: (blank) | Status: Done | Until: (blank) | Note: It fits six people.'],
    ['2026-12-26 22:20 JST', 'In | What?: Which evening is good for the noodle party? | Why?: The room is free on both days. | How?: Pick one: Jan 9 / Jan 16 | Your reply: Jan 9'],
    ['2026-12-26 22:30 JST', 'Draft | Where?: Email | Who?: Demo Friend | What?: Lunch on Tuesday? I know a tiny place with very good soba. | Why?: You asked me to say hi. | Your reply: send']],
  Book: [['🔖  Chapter', '📄  Page', '📖  In short', '🕒  From'],
    ['Party', 'The noodle party', '• You picked Jan 9.\n• The room is free all evening.\n• The big pot is here. It fits six people.', 'Dec 26, 3 things'],
    ['Party', 'Who brings what', '• Ann brings the drinks.\n• You bring the noodles.', 'Dec 24, 2 things'],
    ['Good to know', 'Best soba near the station', 'The tiny place behind the station. Go before noon, because it fills up fast.', 'Dec 20, 1 thing']],
  Custom: [['🕒  When', '🎨  Wish'], ['2026-12-26 18:00 JST', 'Call me Captain ⚓️'],
    ['2026-12-27 09:10 JST', 'Short answers, please']],
});
