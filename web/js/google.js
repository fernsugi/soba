// Google sign-in, picking one sheet, and talking to Google Sheets.
// There is no server of ours. The page talks straight to Google, with a key that lives only while the page is open.
import { a1, area, SobaError } from './sheet.js';
import { say } from './words.js';

/** The light kind of access: only the one sheet you pick, nothing else in your Drive. */
export const SCOPE = 'https://www.googleapis.com/auth/drive.file';

/** Reads and writes one sheet. `key()` gives Google's key, or throws when it's over. */
export class GoogleSheets {
  #base; #key; #net;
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
  /** What the file has besides words: each tab's number and size, and the marks that Soba leaves when it moves old rows. */
  async about() {
    const { sheets = [], developerMetadata = [] } = await this.#send('GET', '?fields=sheets.properties,developerMetadata');
    return { tabs: Object.fromEntries(sheets.map(({ properties: p }) => [p.title, { id: p.sheetId ?? 0, cols: p.gridProperties?.columnCount ?? 0 }])), marks: developerMetadata.map((m) => ({ id: m.metadataId, value: m.metadataValue })) };
  }
  /** Many changes in one step. Google does all of them, or none. */
  async change(requests) { await this.#send('POST', ':batchUpdate', { requests }); }

  #send(method, path, body) { return send(this.#net, method, this.#base + path, this.#key(), body); }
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
    if (/metadata with that ID already exists/i.test(said)) return new SobaError(say('Someone else is doing this right now. Please try again in a minute.'), { taken: true });
    if (/above the limit of [\d,.]+ cells/i.test(said)) return new SobaError(say('This Google Sheet is completely full. It has no room for this.'));
    if (said.includes('exceeds grid limits')) return new SobaError(say('This tab is full. Move something finished to Bin, then try again.'));
  }
  if (turnedOff && code === 403) return shut(say('Google Sheets isn’t turned on for this page yet. The person who runs it needs to turn on the Google Sheets API.'));
  if (notShared) return saving ? new SobaError(say('You can look at this sheet, but not write in it. Ask the owner to let you edit.'), { notShared }) : shut(say('This Google account can’t open this sheet. Try another account, or ask the owner to share it with you.'));
  // Not picked yet, gone, or not shared with you any more. Google may say the same for all of them.
  if (code === 404) return shut(say('We can’t find this sheet right now. Pick it again. If it’s someone else’s sheet, ask them if it’s still shared with you.'));
  if (code === 403 && !saving) return new SobaError(say('We’re not sure you can open this sheet right now. Please try again.'), { unclear });
  return new SobaError(say('Google Sheets didn’t answer ({code}). Please try again.', { code }), { maybeSaved: saving && code >= 500, unclear, odd: code === 400 });
}

const script = (src) => new Promise((ok, no) => {
  const s = Object.assign(document.createElement('script'), { src, async: true, onload: ok });
  s.onerror = () => { s.remove(); no(new SobaError(say('We can’t reach Google right now. Please try again.'))); };
  document.head.append(s);
});
const stopped = () => Object.assign(new SobaError(say('You closed Google’s window.')), { cancelled: true });

/** The values from config.js, or none. During a trial the doors to Google show only at the address with #try at the end. */
export const values = ({ trial = false, ...own }, end = '') => (trial && end !== '#try' ? {} : own);

/** Google's own windows for signing in and for picking a sheet. No password ever reaches this page. */
export class Google {
  #key = ''; #until = 0; #email = ''; #ready = null;
  /** Goes up with every sign-out, so nothing from before can use the next person's key. */
  #round = 0;
  /** Which Google account this is. Only kept while the page is open. */
  who = '';
  constructor({ clientID = '', apiKey = '', project = '' }) { Object.assign(this, { clientID, apiKey, project }); }
  get ready() { return this.clientID.endsWith('.apps.googleusercontent.com') && this.apiKey !== '' && this.project !== ''; }
  /** Loads Google's own code before you tap, or the browser may block its window. */
  prepare() {
    this.#ready ??= Promise.all([script('https://accounts.google.com/gsi/client'), script('https://apis.google.com/js/api.js').then(() => new Promise((ok, no) => {
      globalThis.gapi.load('picker', { callback: ok, onerror: () => no(new SobaError(say('We can’t reach Google right now. Please try again.'))) });
    }))]).catch((e) => { this.#ready = null; throw e; });
    return this.#ready;
  }

  async signIn({ again = false } = {}) {
    if (!this.ready) throw new SobaError(say('Google sign-in isn’t set up yet.'));
    await this.prepare();
    const { oauth2 } = globalThis.google.accounts;
    const answer = await new Promise((ok, no) => {
      oauth2.initTokenClient({
        // Only the light access. Google would also add what you gave other apps of the same project, like Soba on the iPhone.
        include_granted_scopes: false,
        client_id: this.clientID, scope: SCOPE, prompt: again ? '' : 'select_account', login_hint: (again && this.#email) || undefined,
        callback: (r) => (r.error ? no(r.error === 'access_denied' ? stopped() : new SobaError(say('Google sign-in didn’t finish. Please try again.'))) : ok(r)),
        error_callback: (e) => no(e.type === 'popup_closed' ? stopped() : new SobaError(e.type === 'popup_failed_to_open' ? say('Your browser stopped Google’s window. Allow it for this page, then try again.') : say('Google sign-in didn’t finish. Please try again.'))),
      }).requestAccessToken();
    });
    if (!oauth2.hasGrantedAllScopes(answer, SCOPE)) throw new SobaError(say('Please tick the box for the files you pick when you sign in.'));
    this.#key = answer.access_token; this.#until = Date.now() + (Number(answer.expires_in) - 60) * 1000;
    await this.#ask();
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
  /** Google's window with your sheets. Soba can open only the one you pick. Gives its ID, or null when you close the window. */
  async pick() {
    const { picker } = globalThis.google;
    return new Promise((ok) => {
      // Google only hides its window, with the key still in there. So it leaves the page right away.
      const done = (id) => { ok(id); setTimeout(() => win.dispose(), 0); };
      const win = new picker.PickerBuilder().setAppId(this.project).setDeveloperKey(this.apiKey).setOAuthToken(this.#key).setTitle(say('Pick your Soba'))
        .addView(new picker.DocsView(picker.ViewId.SPREADSHEETS).setMode(picker.DocsViewMode.LIST))
        .setCallback((d) => { if (d.action === picker.Action.PICKED) done(d.docs[0].id); if (d.action === picker.Action.CANCEL) done(null); })
        .build();
      win.setVisible(true);
    });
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
