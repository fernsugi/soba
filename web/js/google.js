// Google sign-in, picking one sheet, and talking to Google Sheets.
// There is no server of ours. The page talks straight to Google, with a key that lives only while the page is open.
import { a1, area, SobaError } from './sheet.js';
import { say } from './words.js';

/** The light kind of access: only the one sheet you pick, nothing else in your Drive. */
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';

/** Reads and writes one sheet. `key()` gives Google's key, or throws when it's over. */
export class GoogleSheets {
  #base; #key; #net; #folder = '';
  constructor(id, key, net = (...x) => fetch(...x)) { this.#base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}`; this.#key = key; this.#net = net; }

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
   * Saves one file in your own Drive, in the folder “Soba files”, and gives its link. Soba never changes who can open it: Google Drive decides that.
   * `file.mark` is the number that the file gets in Drive. The answer got lost? Then the next try uses the same number, so you never get it twice.
   */
  async saveFile(file) {
    const ask = (...x) => drive(this.#net, this.#key(), ...x);
    file.mark ??= (await ask('GET', '/drive/v3/files/generateIds?count=1&space=drive&type=files')).ids?.[0];
    if (!file.mark) throw notSaved();
    this.#folder ||= await folder(ask);
    const cut = `soba-${crypto.randomUUID()}`, about = { id: file.mark, name: file.name, parents: [this.#folder] }, type = /^[\w.+-]+\/[\w.+-]+$/.test(file.type) ? file.type : 'application/octet-stream';
    const body = new Blob([`--${cut}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(about)}\r\n--${cut}\r\nContent-Type: ${type}\r\n\r\n`, file.data, `\r\n--${cut}--`]);
    try { await ask('POST', '/upload/drive/v3/files?uploadType=multipart&fields=id', body, `multipart/related; boundary=${cut}`); }
    catch (e) { if (e.code === 404) this.#folder = ''; if (e.code !== 409) throw e; } // 404: someone deleted the folder, so the next try makes a new one. 409: it's there already, from the try before.
    return `https://drive.google.com/file/d/${file.mark}/view`;
  }
  /** A photo that Soba saved, to look at. Null for everything else: Google shows Soba only its own files, and a very big one would take too long. */
  async photo(id) {
    const ask = (more) => this.#net(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?${more}`, { method: 'GET', headers: { Authorization: `Bearer ${this.#key()}` }, signal: AbortSignal.timeout(60000), cache: 'no-store', referrerPolicy: 'no-referrer' });
    const about = await ask('fields=mimeType,size,trashed');
    const no = (x) => { if (![403, 404].includes(x.status)) throw notSaved(x.status); return null; }; // Not Soba's file, or gone. Any other “no” may be over in a moment.
    if (!about.ok) return no(about);
    const { mimeType = '', size, trashed } = await about.json();
    if (trashed || !/^image\/(?!svg)/.test(mimeType) || !(Number(size) <= 10 * 1024 * 1024)) return null;
    const answer = await ask('alt=media');
    return answer.ok ? answer.blob() : no(answer);
  }
  #send(method, path, body) { return send(this.#net, method, this.#base + path, this.#key(), body); }
}

const notSaved = (code) => Object.assign(new SobaError(say('Your file isn’t saved yet. Please try again.')), { code });
/** Finds the folder “Soba files”, or makes it. Its hidden mark is only for Soba, so you can give it any name you like. */
async function folder(ask) {
  const kind = 'application/vnd.google-apps.folder', q = `mimeType='${kind}' and trashed=false and 'me' in owners and appProperties has { key='soba' and value='files' }`;
  const { files = [] } = await ask('GET', `/drive/v3/files?${new URLSearchParams({ q, fields: 'files(id)', pageSize: 1 })}`);
  const { id } = files[0] ?? await ask('POST', '/drive/v3/files?fields=id', JSON.stringify({ name: 'Soba files', mimeType: kind, appProperties: { soba: 'files' } }), 'application/json');
  if (!id) throw notSaved();
  return id;
}
/** Google Drive has its own kinds of “no”, and none of them is about your sheet. So nothing closes here. */
async function drive(net, key, method, path, body, type) {
  let answer, said;
  try {
    answer = await net(`https://www.googleapis.com${path}`, { method, headers: { Authorization: `Bearer ${key}`, ...(type && { 'Content-Type': type }) }, body, signal: AbortSignal.timeout(body ? 120000 : 25000), cache: 'no-store', referrerPolicy: 'no-referrer' });
    said = await answer.json().catch(() => ({}));
  } catch { throw new SobaError(say('No connection right now. Please try again.')); }
  if (answer.ok) return said;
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
