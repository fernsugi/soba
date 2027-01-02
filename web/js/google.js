// Google sign-in, picking one sheet, and talking to Google Sheets.
// There is no server of ours. The page talks straight to Google, with a key that lives only while the page is open.
import { a1, area, SobaError } from './sheet.js';
import { say } from './words.js';

/** The light kind of access: only the one sheet you pick, nothing else in your Drive. */
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';

/** The way to Google. With `moved` it tells how much of a file is up already, from 0 to 1. Only the older way of asking can do that. `stop` ends it in the middle. */
export const net = (url, { moved, stop, ...more } = {}) => (!moved ? fetch(url, more) : new Promise((ok, no) => {
  const x = new XMLHttpRequest(), off = () => x.abort();
  let quiet; const alive = () => { clearTimeout(quiet); quiet = setTimeout(off, 60000); }; // A slow net may take its time. But a whole minute without news? Then it's broken.
  x.open(more.method, url);
  for (const [name, value] of Object.entries(more.headers)) x.setRequestHeader(name, value);
  x.upload.onprogress = (e) => { alive(); moved(e.total ? e.loaded / e.total : 0); };
  x.onload = () => ok({ ok: x.status >= 200 && x.status < 300, status: x.status, headers: { get: (name) => x.getResponseHeader(name) }, json: async () => JSON.parse(x.responseText) });
  x.onerror = x.onabort = () => no(new TypeError('It didn’t get there.'));
  x.onloadend = () => clearTimeout(quiet);
  stop?.addEventListener('abort', off);
  if (stop?.aborted) x.onabort(); else { alive(); x.send(more.body); }
}));

/** Reads and writes one sheet. `key()` gives Google's key, or throws when it's over. */
export class GoogleSheets {
  #base; #key; #net; #folder = null; #looked = 0; #team = null; #made;
  constructor(id, key, way = net) { this.#base = `${SHEETS}/${encodeURIComponent(id)}`; this.#key = key; this.#net = way; }

  async read(areas) {
    const ranges = areas.map((a) => `ranges=${encodeURIComponent(a1(a))}`).join('&');
    const { valueRanges = [] } = await this.#send('GET', `/values:batchGet?${ranges}&majorDimension=ROWS&valueRenderOption=FORMATTED_VALUE`);
    return valueRanges.map((r) => r.values ?? []);
  }
  async write(area, values) { await this.#send('PUT', `/values/${encodeURIComponent(a1(area))}?valueInputOption=RAW`, { range: a1(area), majorDimension: 'ROWS', values }); }
  async clear(area) { await this.#send('POST', `/values/${encodeURIComponent(a1(area))}:clear`, {}); }
  async append(under, row) {
    const answer = await this.#send('POST', `/values/${encodeURIComponent(a1(under))}:append?valueInputOption=RAW&insertDataOption=OVERWRITE`, { majorDimension: 'ROWS', values: [row] });
    const spot = area(answer.updates?.updatedRange ?? '');
    if (!spot) throw new SobaError(say('Google answered in a new way. Please check the sheet.'), { changed: true });
    return spot;
  }
  /** Empties one box, but only if it still says exactly these words. Google looks and empties in one step, so something newer in there stays. Only in the very same blink, about a tenth of a second, two changes can still cross. */
  async takeOut({ tab, row, col }, words) {
    const { sheets = [] } = await this.#send('GET', '?fields=sheets.properties(sheetId,title)'), sheetId = sheets.find((s) => s.properties.title === tab)?.properties.sheetId;
    if (sheetId === undefined) return; // Without its number, Google would look in the first tab.
    await this.#send('POST', ':batchUpdate', { requests: [{ findReplace: { range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: col - 1, endColumnIndex: col }, find: words, replacement: '', matchCase: true, matchEntireCell: true } }] });
  }
  /**
   * Brings a file on its way the moment you pick it: all of it but the last piece. So it's no file in your Drive yet. It becomes one when you tap Send, and never if you don't.
   * `file.mark` is the number that it gets there. So its link is known already, and it never gets there twice.
   */
  async bringFile(file, { moved = () => {}, stop } = {}) {
    file.mark ??= (await this.#drive('GET', '/drive/v3/files/generateIds?count=1&space=drive&type=files')).ids?.[0];
    if (!file.mark) throw notSaved();
    Object.assign(file, { link: `https://drive.google.com/file/d/${file.mark}/view`, way: '' });
    const { size } = file.data, most = Math.ceil(size / PIECE - 1) * PIECE;
    if (most <= 0) return; // It's only one small piece, and that one goes with your words.
    try {
      const way = await this.#start(file);
      if (!way || stop?.aborted) return;
      const went = await piece(this.#net, way, file, 0, most, { moved, stop });
      file.got = Number(/-(\d+)$/.exec(went.head('Range'))?.[1] ?? -1) + 1; // So much is there, says Google.
      if (file.got) file.way = way;
    } catch (e) { if (!e.code && !e.offline) throw e; } // The pieces didn't get there? No problem: then the whole file goes with your words.
  }
  /** You tapped Send: the last piece goes up, and now it's a file in your own Drive, in the folder “Soba files”. Soba never changes who can open it: Google Drive decides that. */
  async saveFile(file) {
    if (file.saved) return;
    /** This step makes it a file. No clear answer? Then nobody knows if it's there, and Soba says so when you take it out. */
    const last = (asked) => asked.catch((e) => { file.maybe ||= !!e.offline || e.code >= 500; throw e; });
    const { way, got, data: { size } } = file, rest = async (to, from) => { if (to) file.saved = !!(await last(piece(this.#net, to, file, from, size, { moved() {} }))).id; };
    file.way = ''; // The pieces get one try. After that the whole file goes up.
    try { await rest(way, got); } catch (e) { if (!e.code) throw e; }
    if (file.saved) return;
    try {
      if (size > BIG) await rest(await this.#start(file), 0);
      const cut = `soba-${crypto.randomUUID()}`;
      if (!file.saved) await this.#inFolder(file, (about) => last(this.#drive('POST', '/upload/drive/v3/files?uploadType=multipart&fields=id', new Blob([`--${cut}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(about)}\r\n--${cut}\r\nContent-Type: ${typeOf(file)}\r\n\r\n`, file.data, `\r\n--${cut}--`]), `multipart/related; boundary=${cut}`, { moved() {} })));
    } catch (e) { if (e.code !== 409) throw e; } // 409: it's there already, and only the answer got lost.
    file.saved = true;
  }
  /** Tells Google about a file, and gets a way that is only for this one. Empty when Google's answer is odd. */
  async #start(file) {
    const answer = await this.#inFolder(file, (about) => this.#drive('POST', '/upload/drive/v3/files?uploadType=resumable&fields=id', JSON.stringify(about), 'application/json; charset=UTF-8', { headers: { 'X-Upload-Content-Type': typeOf(file), 'X-Upload-Content-Length': file.data.size } })), way = answer.head('Location');
    return way.startsWith(`${GOOGLE}/upload/`) ? way : '';
  }
  /** Does something with a file in the folder “Soba files”. Two files at the same time look for it together, so there's only one. Someone deleted it? Then the next try makes a new one.
   * After a minute it looks again. Did you put the folder in the trash meanwhile? A new photo in there would be gone with it after 30 days. */
  async #inFolder(file, work) {
    if (!this.#folder || Date.now() - this.#looked > 60000) { this.#folder = folder((...x) => this.#drive(...x), this.#folder); this.#looked = Date.now(); }
    const look = this.#folder; let home;
    try { home = await look; return await work({ id: file.mark, name: file.name, parents: [home] }); } catch (e) { if ((!home || e.code === 404) && this.#folder === look) this.#folder = null; throw e; }
  }
  /** A picture that one of your AIs put in “Soba pictures” for you, or a photo that Soba saved. Null for everything else: Google shows Soba only its own files, and a very big one would take too long. */
  async photo(id) {
    const theirs = await this.#fromTeam(id);
    if (theirs) return theirs;
    const ask = (more, wait = 60000) => this.#net(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?${more}`, { method: 'GET', headers: { Authorization: `Bearer ${this.#key()}` }, signal: AbortSignal.timeout(wait), cache: 'no-store', referrerPolicy: 'no-referrer' });
    const about = await ask('fields=mimeType,size,trashed');
    const no = (x) => { if (![403, 404].includes(x.status)) throw notSaved(x.status); return null; }; // Not Soba's file, or gone. Any other “no” may be over in a moment.
    if (!about.ok) return no(about);
    const { mimeType = '', size, trashed } = await about.json();
    if (trashed || !/^image\/(?!svg)/.test(mimeType) || !(Number(size) <= 10 * 1024 * 1024)) return null;
    const answer = await ask('alt=media', 60000 + Math.round(size / 20)); // On a very slow net, a big photo needs some minutes. Too little time would mean: again and again from the start.
    return answer.ok ? answer.blob() : no(answer);
  }
  /**
   * “Soba pictures”: one more sheet in your own folder “Soba files”, for the pictures that your AIs make for you. Soba may open it, because Soba made it, and Soba shares it with nobody.
   * One tab for each picture. Its name is the number of the file, and the picture stands in column A, written as letters. A box holds 50,000 letters, so a bigger picture just goes on in the next box below.
   * Soba looks at the names of the tabs once for a whole card, and only once a minute as long as you don't have this sheet.
   */
  async #pictures() {
    const now = Date.now();
    if (this.#team && now - this.#team.at < (this.#team.id ? 10000 : 60000)) return this.#team;
    const id = (await this.#drive('GET', `/drive/v3/files?${mine(ALBUM)}&orderBy=createdTime`)).files?.[0]?.id ?? this.#made; // Two of them, after a lost connection? Then everybody takes the older one. And Google's list may need a moment for one that Soba has just made.
    const { sheets = [] } = id ? await send(this.#net, 'GET', `${SHEETS}/${id}?fields=sheets.properties.title`, this.#key()) : {};
    return (this.#team = { at: now, id, tabs: sheets.map((x) => x.properties?.title) });
  }
  async #fromTeam(id) {
    const { id: album, tabs } = await this.#pictures().catch(() => ({ tabs: [] })); // Your own photos never have to wait for this one.
    if (!tabs.includes(id)) return null;
    const { valueRanges } = await send(this.#net, 'GET', `${SHEETS}/${album}/values:batchGet?ranges=${encodeURIComponent(a1({ tab: id, rows: 30, cols: 1 }))}`, this.#key());
    const [, type, letters] = PICTURE.exec((valueRanges?.[0]?.values ?? []).flat().join('').trim()) ?? [];
    return letters && letters.length % 4 === 0 ? new Blob([Uint8Array.from(atob(letters), (c) => c.charCodeAt(0))], { type }) : null;
  }
  /** Soba offers to make “Soba pictures” as long as there's none. Is this your own sheet, or a friend's? Nobody asks for that: you may have two Google accounts, one for the sheet and one for your photos. */
  async wantsPictures() { return !(await this.#pictures()).id; }
  /** You tapped the button, so now Soba makes it. It looks once more before that: another window may have made one meanwhile. */
  async makePictures() {
    this.#team = null;
    if ((await this.#pictures()).id) return;
    this.#made = (await this.#inFolder({ name: 'Soba pictures' }, (about) => this.#drive('POST', '/drive/v3/files?fields=id', JSON.stringify({ ...about, ...ALBUM }), 'application/json'))).id;
    this.#team = null;
  }
  #send(method, path, body) { return send(this.#net, method, this.#base + path, this.#key(), body); }
  #drive(...x) { return drive(this.#net, this.#key(), ...x); }
}

const GOOGLE = 'https://www.googleapis.com', SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
/** Google takes a big file in pieces of this size, or in more of them at once. Only the last one may be smaller. */
const PIECE = 256 * 1024;
/** And a file with more than 5 MB never goes up together with its name, says Google. */
const BIG = 5e6;
const typeOf = ({ type }) => (/^[\w.+-]+\/[\w.+-]+$/.test(type) ? type : 'application/octet-stream');
/** Brings a part of a file. This way is only for that one file, so it needs no key. Google's answer 308 means: I have this part, go on. */
const piece = (way, url, file, from, to, how) => drive(way, '', 'PUT', url.slice(GOOGLE.length), file.data.slice(from, to), typeOf(file), { ...how, headers: { 'Content-Range': `bytes ${from}-${to - 1}/${file.data.size}` } });
const notSaved = (code) => Object.assign(new SobaError(say('Your file isn’t saved yet. Please try again.')), { code });
const FOLDER = { mimeType: 'application/vnd.google-apps.folder', appProperties: { soba: 'files' } }, ALBUM = { mimeType: 'application/vnd.google-apps.spreadsheet', appProperties: { soba: 'pictures' } };
/** The question for the one that Soba made, and that isn't in the trash. */
const mine = ({ mimeType, appProperties: { soba } }) => new URLSearchParams({ q: `mimeType='${mimeType}' and trashed=false and 'me' in owners and appProperties has { key='soba' and value='${soba}' }`, fields: 'files(id)', pageSize: 1 });
/** A picture as letters. Only real pictures count. An SVG can hold more than a picture, so it never does. */
const PICTURE = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/;
/** Finds the folder “Soba files”, or makes it. Its hidden mark is only for Soba, so you can give it any name you like. */
async function folder(ask, before) {
  const known = await before?.catch(() => ''); // The one from a while ago. It's still good when Google says for sure that it isn't in the trash.
  if (known && (await ask('GET', `/drive/v3/files/${known}?fields=trashed`).catch((e) => { if (e.code === 404) return {}; throw e; })).trashed === false) return known;
  const { files = [] } = await ask('GET', `/drive/v3/files?${mine(FOLDER)}`);
  const { id } = files[0] ?? await ask('POST', '/drive/v3/files?fields=id', JSON.stringify({ name: 'Soba files', ...FOLDER }), 'application/json');
  if (!id) throw notSaved();
  return id;
}
/** Google Drive has its own kinds of “no”, and none of them is about your sheet. So nothing closes here. */
async function drive(way, key, method, path, body, type, { headers, ...more } = {}) {
  let answer, said;
  try {
    answer = await way(GOOGLE + path, { ...(more.moved ? more : { signal: AbortSignal.timeout(25000) }), method, headers: { ...(key && { Authorization: `Bearer ${key}` }), ...(type && { 'Content-Type': type }), ...headers }, body, cache: 'no-store', referrerPolicy: 'no-referrer' });
    said = await answer.json().catch(() => ({}));
  } catch { throw new SobaError(say('No connection right now. Please try again.'), { offline: true }); }
  if (answer.ok || answer.status === 308) return { ...said, head: (name) => answer.headers?.get(name) ?? '' };
  if (answer.status === 401) throw new SobaError(say('Google wants to know it’s you.'), { keyEnded: true });
  if ((said.error?.errors ?? []).some((x) => x.reason === 'storageQuotaExceeded')) throw new SobaError(say('Your Google Drive is full. Make some room, then try again.'));
  throw notSaved(answer.status);
}

async function send(net, method, url, key, body) {
  const saving = method !== 'GET', headers = { Authorization: `Bearer ${key}` };
  if (body) headers['Content-Type'] = 'application/json';
  let answer, words;
  try {
    answer = await net(url, { method, headers, body: body && JSON.stringify(body), signal: AbortSignal.timeout(25000), cache: 'no-store', referrerPolicy: 'no-referrer' });
    words = await answer.text();
  } catch {
    // Surely offline? Then nothing left the browser. If not, Google may have saved it before the answer got lost.
    throw new SobaError(say('No connection right now. Please try again.'), { maybeSaved: saving && globalThis.navigator?.onLine !== false });
  }
  let said = null;
  try { said = JSON.parse(words); } catch { /* Not from Google itself, so there's nothing to learn from it. */ }
  if (answer.status !== 200) throw oops(answer.status, said, saving);
  if (!said) throw new SobaError(say('Google answered in a new way. Please try again.'), { maybeSaved: saving });
  return said;
}

/** Makes a fresh Soba in your Drive and gives its ID. The light access is enough, because Soba makes the file itself. */
export async function makeSheet(key, net = (...x) => fetch(...x)) {
  const { blank, longLists } = await import('./blank.js'), all = 'https://sheets.googleapis.com/v4/spreadsheets';
  const { spreadsheetId: id } = await send(net, 'POST', `${all}?fields=spreadsheetId`, key, blank()).catch((e) => {
    throw e.maybeSaved ? new SobaError(say('The connection broke. Your new sheet may be there already. Look in Google Drive for “My Soba” before you try again.')) : e;
  });
  if (!id) throw new SobaError(say('Google answered in a new way. Look in Google Drive for “My Soba”.'));
  await send(net, 'POST', `${all}/${id}:batchUpdate`, key, longLists()).catch(() => {}); // Only colors and letters. Without them the sheet works just as well.
  return id;
}

/** Kind words with the next step, from Google's number and Google's own words. */
export function oops(code, answer, saving = false) {
  const no = answer?.error ?? {}, said = String(no.message ?? ''), list = (x) => (Array.isArray(x) ? x : []);
  // Google writes its reason in “details”, or in “errors”, its older way. “forbidden” only says no once more.
  const reasons = [...list(no.details), ...list(no.errors)].map((x) => String(x?.reason ?? '').toLowerCase()).filter((x) => x && x !== 'forbidden');
  const turnedOff = reasons.includes('service_disabled') || reasons.includes('accessnotconfigured') || said.includes('it is disabled');
  // “Slow down” can be a 403 too. It says nothing about who may open the sheet, so nothing closes.
  const slowDown = code === 429 || (code === 403 && (no.status === 'RESOURCE_EXHAUSTED' || reasons.some((x) => x.includes('limit') || x.includes('quota'))));
  // Google says no (403) for other reasons too, and then it gives a reason. Without one, the sheet itself isn't shared with you.
  const notShared = code === 403 && !reasons.length && !turnedOff && (no.status === 'PERMISSION_DENIED' || said.includes('caller does not have permission'));
  const unclear = !notShared && !slowDown && (code === 403 || code === 404);
  const shut = (text) => new SobaError(text, { wrongSheet: true, notShared, unclear });

  if (code === 401) return new SobaError(say('Google wants to know it’s you.'), { keyEnded: true });
  if (slowDown) return new SobaError(say('Google needs a short break. Try again in a minute.'), { slowDown });
  if (code === 400) {
    if (said.includes('not supported for this document')) return shut(say('This is an Excel file. Open it in Google Sheets, choose “Save as Google Sheets”, and pick the new one.'));
    const tab = /Unable to parse range: '?([^'!]+)/.exec(said)?.[1]; // Only a missing tab is about the sheet itself.
    if (tab) return Object.assign(shut(say('We can’t find the {tab} tab here. Is this your Soba? If you gave the tab a new name, change it back.', { tab })), { noTab: tab });
    if (said.includes('protected cell')) return new SobaError(say('This box is locked in the sheet. Ask the owner to unlock it.'));
    if (/above the limit of [\d,.]+ cells/i.test(said)) return new SobaError(say('This Google Sheet is completely full. It has no room for this.'));
    if (said.includes('exceeds grid limits')) return new SobaError(say('This tab is full. Move something finished to Bin, then try again.'));
  }
  if (turnedOff && code === 403) return shut(say('Google Sheets isn’t turned on for this page yet. The person who runs it needs to turn on the Google Sheets API.'));
  if (notShared) return saving ? new SobaError(say('You can look at this sheet, but not write in it. Ask the owner to let you edit.'), { notShared }) : shut(say('This Google account can’t open this sheet. Try another account, or ask the owner to share it with you.'));
  // Not picked yet, gone, or not shared with you any more. Google may say the same for all of them.
  if (code === 404) return shut(say('We can’t find this sheet right now. Pick it again. If it’s someone else’s sheet, ask them if it’s still shared with you.'));
  if (code === 403 && !saving) return new SobaError(say('We’re not sure you can open this sheet right now. Please try again.'), { unclear });
  return new SobaError(say('Google Sheets didn’t answer ({code}). Please try again.', { code }), { maybeSaved: saving && code >= 500, unclear });
}

const script = (src) => new Promise((ok, no) => {
  const s = Object.assign(document.createElement('script'), { src, async: true, onload: ok });
  s.onerror = () => { s.remove(); no(new SobaError(say('We can’t reach Google right now. Please try again.'))); };
  document.head.append(s);
});
const stopped = () => Object.assign(new SobaError(say('You closed Google’s window.')), { cancelled: true });

/** The values from config.js, or none. During a trial the doors to Google show only at the address with #try at the end. */
export const values = ({ trial = false, ...own }, end = '') => (trial && end !== '#try' ? {} : own);

/** Google's own window, for signing in and for picking your sheet. No password ever reaches this page. */
export class Google {
  #key = ''; #until = 0; #email = ''; #ready = null;
  /** Goes up with every sign-out, so nothing from before can use the next person's key. */
  #round = 0;
  /** Which Google account this is. Only kept while the page is open. */
  who = '';
  constructor({ clientID = '' }) { this.clientID = clientID; }
  get ready() { return this.clientID.endsWith('.apps.googleusercontent.com'); }
  /** Loads Google's own code before you tap, or the browser may block its window. */
  prepare() {
    this.#ready ??= script('https://accounts.google.com/gsi/client').catch((e) => { this.#ready = null; throw e; });
    return this.#ready;
  }

  async signIn({ again = false } = {}) { await this.#window({ prompt: again ? '' : 'select_account', login_hint: (again && this.#email) || undefined }); }
  /**
   * Signs in and picks a sheet, both in the same window. Soba can open only the one you pick. Gives its ID.
   * Google also has a list that sits inside our page. But Safari and Brave hide Google's cookies in there. Then it asks you to sign in once more, in a new tab, and what you pick in that tab never comes back.
   */
  async pick() {
    const answer = await this.#window({ prompt: 'consent', trigger_onepick: true, mimetypes: 'application/vnd.google-apps.spreadsheet' });
    const id = /^[\w-]+/.exec(String(answer.picked_file_ids ?? ''))?.[0]; // With more than one, there's a comma between them.
    if (!id) { this.signOut(); throw new SobaError(say('Google didn’t tell Soba which sheet you picked. Please try again.')); }
    return id;
  }
  async #window(more) {
    if (!this.ready) throw new SobaError(say('Google sign-in isn’t set up yet.'));
    await this.prepare();
    const { oauth2 } = globalThis.google.accounts;
    const answer = await new Promise((ok, no) => {
      oauth2.initTokenClient({
        // Only the light access. Google would also add what you gave other apps of the same project, like Soba on the iPhone.
        include_granted_scopes: false,
        client_id: this.clientID, scope: SCOPE, ...more,
        callback: (r) => (r.error ? no(r.error === 'access_denied' ? stopped() : new SobaError(say('Google sign-in didn’t finish. Please try again.'))) : ok(r)),
        error_callback: (e) => no(e.type === 'popup_closed' ? stopped() : new SobaError(e.type === 'popup_failed_to_open' ? say('Your browser stopped Google’s window. Allow it for this page, then try again.') : say('Google sign-in didn’t finish. Please try again.'))),
      }).requestAccessToken();
    });
    if (!oauth2.hasGrantedAllScopes(answer, SCOPE)) throw new SobaError(say('Please tick the box for the files you pick when you sign in.'));
    this.#key = answer.access_token; this.#until = Date.now() + (Number(answer.expires_in) - 60) * 1000;
    await this.#ask();
    return answer;
  }
  /** Asks Google whose key this is, so your words never go on with another account. Not sure who? Then nobody comes in, and you can try again. */
  async #ask() {
    for (let left = 2; left > 0; left -= 1) {
      try {
        const r = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)', { headers: { Authorization: `Bearer ${this.#key}` }, cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000) });
        const { user } = await r.json();
        if (!user.permissionId) continue;
        this.who = user.permissionId; this.#email = user.emailAddress ?? '';
        return;
      } catch { /* Once more. */ }
    }
    this.#key = ''; this.#until = 0;
    throw new SobaError(say('We can’t reach Google right now. Please try again.'));
  }
  create() { return makeSheet(this.#key); }
  sheet(id) {
    const mine = this.#round;
    return new GoogleSheets(id, () => {
      if (mine !== this.#round) throw new SobaError(say('Please sign in again.'), { signedOut: true });
      if (Date.now() > this.#until) throw new SobaError(say('Google wants to know it’s you.'), { keyEnded: true });
      return this.#key;
    });
  }
  /** Forgets the key, in this browser only. Google's “revoke” would end everything you gave this project, so it could sign you out of Soba on your iPhone too. */
  signOut() { this.#key = ''; this.#until = 0; this.who = ''; this.#email = ''; this.#round += 1; }
}
