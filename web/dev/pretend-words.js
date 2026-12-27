// Made-up languages for the tests. Nobody speaks them, but they show if every sentence can be translated, and if the page still looks right then.
const SIGNS = '通知設定変更確認保存送信質問回答下書作業完了待機名前今日明日会議予定連絡資料';
/** Only the words change. What stands in curly brackets stays. */
const around = (s, change) => s.split(/(\{\w+\})/).map((part) => (part.startsWith('{') ? part : change(part))).join('');

export const madeUp = {
  /** Puts a sign around every sentence, so the ones without it were forgotten. */
  marked: (s) => `⟦${s}⟧`,
  /** One very long word at the end of everything, and long texts get almost twice as long. */
  long: (s) => `${s.length > 40 ? `${s} Donaudampfschifffahrtsgesellschaft, ${'und noch ein paar Wörter mehr '.repeat(Math.ceil(s.length / 60)).trim()}` : s}${/\p{L}$/u.test(s) ? '' : ' '}benachrichtigungseinstellungen`,
  /** Signs like in Japanese or Chinese, without any space. Half as many, because each one is wider and says more. */
  plain: (s) => s,
  signs: (s) => around(s, (part) => Array.from(part.replaceAll(' ', '')).filter((c, i) => i % 2 === 0 || !/\p{L}/u.test(c)).map((c, i) => (/\p{L}/u.test(c) ? SIGNS[(c.codePointAt(0) * 7 + i * 3 + part.length) % SIGNS.length] : c)).join('')),
};
