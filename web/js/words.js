// All of Soba's own words go through here. The English sentence is also its name, so a sentence without a translation simply shows in English.
// Want to add your language? docs/add-your-language.md shows how. The words in your sheet are never touched.

/** What you can pick, by its short code, like 'ko' or 'pt-BR'. Each language has its own name for itself, so you always find yours. All but English have a list in lang/. */
export const choices = { en: 'English', ja: '日本語', ko: '한국어' };
export const LANGUAGES = Object.keys(choices).filter((code) => code !== 'en');

/** What the page speaks right now. */
export let language = 'en';
let list = {}, sequence = 0;

// Only this browser remembers the choice. Automatic follows its preferred languages.
const KEY = 'soba.language';
export let preference = 'auto';

export function savedLanguage() {
  try {
    const code = localStorage.getItem(KEY);
    if (Object.hasOwn(choices, code)) return code;
  } catch { /* Storage is optional. */ }
  return 'auto';
}

export async function useLanguage(code, save = false) {
  preference = Object.hasOwn(choices, code) ? code : 'auto';
  if (save) {
    try {
      if (preference === 'auto') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, preference);
    } catch { /* It still works on this page. */ }
  }
  if (await speak(preference === 'auto' ? undefined : [preference])) document.documentElement.lang = language;
}

/** say('{n} things for you', { n: 3 }) */
export function say(english, values = {}) {
  const mine = Object.hasOwn(list, english) ? list[english] : '';
  // All in one go, so a “{name}” in your own words stays as it is.
  return (typeof mine === 'string' && mine.trim() ? mine : english).replace(/\{(\w+)\}/g, (all, name) => (Object.hasOwn(values, name) ? String(values[name]) : all));
}
/** 3 is “3 days” in English, “3일” in Korean and “3日” in Japanese. Some browsers put a space into the last one, and nobody writes it like that. */
export const days = (n) => new Intl.NumberFormat(language, { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(n).replace(/\s(?=日)/, '');

/** The first language you want that has a list. “ko-KR” finds “ko”. Chinese has two ways to write: Taiwan, Hong Kong and Macau read “zh-Hant”, everyone else “zh-Hans”. */
export function pick(wanted, ready = LANGUAGES) {
  for (const code of wanted.map((w) => w.toLowerCase())) {
    const short = code.split('-')[0], names = short === 'zh' ? [/-(hant|tw|hk|mo)\b/.test(code) ? 'zh-hant' : 'zh-hans'] : [code, short];
    if (short === 'en') break;
    const found = ready.find((r) => names.includes(r.toLowerCase()));
    if (found) return found;
  }
  return 'en';
}
/** Gets your list before the first page shows. No list for you, or no connection? Then it's English. */
export async function speak(wanted = globalThis.navigator?.languages ?? [], ready = LANGUAGES, get = async (code) => (await fetch(new URL(`../lang/${code}.json`, import.meta.url))).json()) {
  const request = ++sequence, code = pick(wanted, ready);
  let found = {};
  if (code !== 'en') { try { found = await get(code); } catch { /* English, then. */ } }
  if (request !== sequence) return false;
  const fine = found && typeof found === 'object' && Object.keys(found).length > 0;
  [language, list] = fine ? [code, found] : ['en', {}];
  return true;
}
