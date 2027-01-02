// Google's answers, and what Soba makes of them. No real Google in here.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { Google, GoogleSheets, makeSheet, oops, SCOPE, values } from '../js/google.js';
import { SobaError } from '../js/sheet.js';

const say = (code, message, status = 'X', reason = '', saving = false) => oops(code, { error: { code, message, status, details: reason ? [{ reason }] : [] } }, saving);
const older = (message, reason, status, saving = false) => oops(403, { error: { code: 403, message, status, errors: [{ message, domain: 'usageLimits', reason }] } }, saving);

const someone = async () => ({ json: async () => ({ user: { permissionId: '7', emailAddress: 'made up' } }) });

test('the sign-in asks for the light access, and for nothing you gave another app before', async (t) => {
  const asked = [], old = globalThis.google;
  globalThis.google = { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: (o) => { asked.push(o); return { requestAccessToken: () => o.callback({ access_token: 'made-up', expires_in: 3600 }) }; } } } };
  t.after(() => { globalThis.google = old; }); t.mock.method(globalThis, 'fetch', someone);
  const g = Object.assign(new Google({ clientID: 'made-up.apps.googleusercontent.com' }), { prepare: async () => {} });
  await g.signIn(); await g.signIn({ again: true });
  assert.deepEqual(asked.map((o) => [o.scope, o.include_granted_scopes, o.prompt]), [['https://www.googleapis.com/auth/drive.file', false, 'select_account'], ['https://www.googleapis.com/auth/drive.file', false, '']]);
});
test('not sure who you are? Then nobody comes in, so your words never end up with someone else', async (t) => {
  const old = globalThis.google, keys = []; let net = [], key = 'first';
  globalThis.google = { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: (o) => ({ requestAccessToken: () => o.callback({ access_token: key, expires_in: 3600 }) }) } } };
  t.after(() => { globalThis.google = old; }); t.mock.method(globalThis, 'fetch', async (url, more) => { keys.push(more.headers.Authorization); return net.shift()(); });
  const g = Object.assign(new Google({ clientID: 'made-up.apps.googleusercontent.com' }), { prepare: async () => {} });
  const nobody = async () => ({ json: async () => ({ error: { code: 500 } }) }), noNet = async () => { throw new Error('no net'); };
  net = [noNet, someone]; await g.signIn();
  assert.equal(g.who, '7', 'the second try is enough');
  net = [noNet, nobody]; key = 'unknown';
  await assert.rejects(g.signIn({ again: true }), /We can’t reach Google right now/);
  assert.equal(g.who, '7', 'still the same person');
  net = [async () => ({ status: 200, text: async () => '{}' })]; await g.sheet('one').read([{ tab: 'In' }]); assert.equal(keys.at(-1), 'Bearer first', 'a key we don’t know is never used, and the old one still works');
  const fresh = Object.assign(new Google({ clientID: 'made-up.apps.googleusercontent.com' }), { prepare: async () => {} }); net = [noNet, nobody];
  await assert.rejects(fresh.signIn(), /We can’t reach Google right now/); await assert.rejects(fresh.sheet('one').read([{ tab: 'In' }]), (e) => e.keyEnded, 'nobody was here before, so nobody comes in');
});
test('somebody else in Google’s window: what you save meanwhile goes out as you, and after that your sheet gets no key any more', async (t) => {
  const old = globalThis.google, keys = []; let key = 'miso', wait = null;
  globalThis.google = { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: (o) => ({ requestAccessToken: () => o.callback({ access_token: key, expires_in: 3600, picked_file_ids: 'a' }) }) } } };
  t.after(() => { globalThis.google = old; }); t.mock.method(globalThis, 'fetch', async (url, more) => {
    if (!url.includes('/about?')) { keys.push(more.headers.Authorization); return { status: 200, text: async () => '{}' }; }
    const user = { permissionId: more.headers.Authorization, emailAddress: 'made up' }; await wait; return { json: async () => ({ user }) };
  });
  const g = Object.assign(new Google({ clientID: 'made-up.apps.googleusercontent.com' }), { prepare: async () => {} });
  await g.signIn(); const sheet = g.sheet('one'), save = () => sheet.write({ tab: 'In', row: 6, col: 3 }, [['Blue']]);
  for (const [who, after] of [['miso', null], ['yuzu', 'signedOut']]) {
    let go; wait = new Promise((ok) => { go = ok; }); key = who; const window = g.pickPhotos(['a']); await new Promise((ok) => { setTimeout(ok, 5); });
    await save(); assert.deepEqual([keys.at(-1), g.who], ['Bearer miso', 'Bearer miso'], 'Google hasn’t said yet who it is');
    go(); assert.deepEqual(await window, ['a']); assert.equal(g.who, `Bearer ${who}`);
    if (after) await assert.rejects(save(), (e) => e[after]); else await save();
  }
  assert.ok(!keys.includes('Bearer yuzu'));
});
test('every “no” has a next step', () => {
  const noHall = 'We can’t find the Hall tab here. Is this your Soba? If you gave the tab a new name, change it back.';
  for (const words of ["Unable to parse range: 'Hall'", "Unable to parse range: 'Hall'!C3:C6", 'Unable to parse range: Hall!A1']) assert.equal(say(400, words).message, noHall);
  assert.equal(say(400, "Unable to parse range: 'Custom'").noTab, 'Custom', 'so an older sheet can open without it');
  assert.match(say(400, 'This operation is not supported for this document').message, /^This is an Excel file\./);
  assert.match(say(403, 'Google Sheets API has not been used in project 123 before or it is disabled. Enable it, then retry.').message, /turn on the Google Sheets API/);
  assert.match(say(403, 'New words', 'PERMISSION_DENIED', 'SERVICE_DISABLED').message, /turn on the Google Sheets API/);
  assert.match(say(403, 'The caller does not have permission').message, /ask the owner to share it/);
  assert.match(say(404, 'Requested entity was not found.').message, /Pick it again/);
  assert.match(say(400, 'This action would increase the number of cells in the workbook above the limit of 10000000 cells.').message, /completely full/);
  for (const e of [say(403, 'The caller does not have permission', 'X', '', true), say(400, 'You are trying to edit a protected cell or object.', 'X', '', true), say(400, 'Range (Out!AA3) exceeds grid limits. Max rows: 1000, max columns: 26', 'X', '', true)]) assert.ok(!e.wrongSheet && !e.message.includes('didn’t answer'), e.message);
});
test('a clear no, an unclear no, and “slow down” are three different things', () => {
  assert.ok(say(403, 'The caller does not have permission').notShared);
  assert.ok(say(403, 'New words for the same no', 'PERMISSION_DENIED').notShared, 'the status counts, not the sentence');
  assert.ok(older('The caller does not have permission', 'forbidden', 'PERMISSION_DENIED').notShared, 'the older way to say it');
  assert.ok(!say(403, 'Google Sheets API has not been used in project 123 before or it is disabled.', 'PERMISSION_DENIED').notShared);
  for (const e of [say(403, 'Permission denied on the service.', 'PERMISSION_DENIED', 'ACCESS_DENIED'), say(403, 'Something new'), oops(403, null), say(404, 'Requested entity was not found.'), older('Something new', 'aNewReason', 'PERMISSION_DENIED')]) assert.ok(e.unclear && !e.notShared, e.message);
  for (const e of [say(403, 'The caller does not have permission'), say(429, 'Quota exceeded'), say(503, 'Try later'), say(400, "Unable to parse range: 'Hall'")]) assert.ok(!e.unclear, e.message);
  for (const saving of [false, true]) {
    for (const e of [say(429, 'Quota exceeded', 'X', '', saving), say(403, 'Quota exceeded', 'PERMISSION_DENIED', 'RATE_LIMIT_EXCEEDED', saving), say(403, 'Quota exceeded', 'RESOURCE_EXHAUSTED', '', saving), older('Rate Limit Exceeded', 'rateLimitExceeded', undefined, saving), older('User Rate Limit Exceeded', 'userRateLimitExceeded', 'PERMISSION_DENIED', saving), older('Daily Limit Exceeded', 'dailyLimitExceeded', undefined, saving)]) {
      assert.equal(e.message, 'Google needs a short break. Try again in a minute.');
      assert.ok(!e.wrongSheet && !e.notShared && !e.unclear && !e.maybeSaved, 'a busy morning closes nothing');
    }
  }
  for (const e of [say(400, 'Your input contains more than the maximum of 50000 characters in a single cell.'), say(503, 'Try later'), oops(500, null), oops(502, 'nonsense')]) assert.ok(!e.wrongSheet, `${e.message} isn't about the sheet`);
  assert.ok(say(503, 'Try later', 'X', '', true).maybeSaved);
  assert.ok(!say(403, 'The caller does not have permission', 'X', '', true).maybeSaved);
  assert.ok(oops(401, null).keyEnded);
});

const answer = (status, words) => ({ status, text: async () => (typeof words === 'string' ? words : JSON.stringify(words)) });
test('asks only Google Sheets, with the key in the header and never in the address', async () => {
  const asked = [], sheet = new GoogleSheets('id/../x', () => 'secret-key', async (url, more) => { asked.push([url, more]); return answer(200, { valueRanges: [{ values: [['a', 1]] }, {}] }); });
  assert.deepEqual(await sheet.read([{ tab: 'In' }, { tab: 'Out', row: 3, col: 3, rows: 3, cols: 1 }]), [[['a', 1]], []]);
  await sheet.write({ tab: 'Out', row: 3, col: 3, rows: 1, cols: 1 }, [['=1+1']]);
  await sheet.clear({ tab: 'Out', row: 3, col: 3, rows: 3, cols: 1 });
  for (const [url, more] of asked) {
    assert.ok(url.startsWith('https://sheets.googleapis.com/v4/spreadsheets/id%2F..%2Fx/values'), url);
    assert.ok(!url.includes('secret-key'));
    assert.equal(more.headers.Authorization, 'Bearer secret-key');
    assert.equal(more.cache, 'no-store');
  }
  assert.match(asked[1][0], /valueInputOption=RAW/, '“=1+1” stays plain words');
  assert.equal(JSON.parse(asked[1][1].body).values[0][0], '=1+1');
});
test('a new row tells where it landed', async () => {
  const sheet = (words) => new GoogleSheets('id', () => 'k', async () => answer(200, words));
  assert.deepEqual(await sheet({ updates: { updatedRange: "'Bin'!A25:B25" } }).append({ tab: 'Bin', row: 24, col: 1, rows: 1, cols: 2 }, ['a', 'b']), { tab: 'Bin', row: 25, col: 1, rows: 1, cols: 2 });
  await assert.rejects(sheet({}).append({ tab: 'Bin', row: 24, col: 1, rows: 1, cols: 2 }, ['a', 'b']), (e) => e.changed);
});
test('taking your words out of a box again: this one box, exactly these words, and nothing else', async () => {
  const asked = [], sheet = new GoogleSheets('id', () => 'k', async (url, { method, body }) => {
    asked.push([method, url.split('/id')[1], body && JSON.parse(body)]);
    return answer(200, method === 'GET' ? { sheets: ['Hall', 'In', 'Draft'].map((title, i) => ({ properties: { sheetId: i * 7, title } })) } : { replies: [{}] });
  });
  const which = ['GET', '?fields=sheets.properties(sheetId,title)', undefined];
  await sheet.takeOut({ tab: 'Draft', row: 7, col: 3, rows: 1, cols: 1 }, 'send');
  assert.deepEqual(asked, [which, ['POST', ':batchUpdate', { requests: [{ findReplace: { range: { sheetId: 14, startRowIndex: 6, endRowIndex: 7, startColumnIndex: 2, endColumnIndex: 3 }, find: 'send', replacement: '', matchCase: true, matchEntireCell: true } }] }]]);
  asked.length = 0; await sheet.takeOut({ tab: 'Drafts', row: 7, col: 3, rows: 1, cols: 1 }, 'send');
  assert.deepEqual(asked, [which], 'the tab has a new name? Then it touches nothing, and never the first tab');
});
test('“Start new” asks Google once for the sheet, then makes the long lists pretty', async () => {
  const asked = [], net = (...answers) => async (url, more) => { asked.push([url, more]); const a = answers.shift(); if (a instanceof Error) throw a; return a; };
  assert.equal(await makeSheet('secret-key', net(answer(200, { spreadsheetId: 'new' }), answer(200, {}))), 'new');
  assert.deepEqual(asked.map(([url]) => url), ['https://sheets.googleapis.com/v4/spreadsheets?fields=spreadsheetId', 'https://sheets.googleapis.com/v4/spreadsheets/new:batchUpdate']);
  for (const [url, more] of asked) assert.deepEqual([url.includes('secret-key'), more.method, more.headers.Authorization], [false, 'POST', 'Bearer secret-key']);
  assert.equal(JSON.parse(asked[0][1].body).properties.title, 'My Soba');
  assert.equal(await makeSheet('k', net(answer(200, { spreadsheetId: 'new' }), answer(500, {}))), 'new', 'only the colors are missing then');
  asked.length = 0; // The answer got lost: the sheet may be there. It never tries twice by itself.
  await assert.rejects(makeSheet('k', net(new TypeError('Failed to fetch'))), /Look in Google Drive for “My Soba”/); assert.equal(asked.length, 1);
  await assert.rejects(makeSheet('k', net(answer(200, {}))), /Look in Google Drive for “My Soba”/);
  await assert.rejects(makeSheet('k', net(answer(429, { error: { code: 429, message: 'x', status: 'RESOURCE_EXHAUSTED' } }))), (e) => e instanceof SobaError && !/Drive/.test(e.message), 'a clear no: nothing was made');
});
test('no net, half an answer or a strange page: always kind words', async () => {
  const with_ = (net) => new GoogleSheets('id', () => 'k', net), box = { tab: 'In', row: 3, col: 3, rows: 1, cols: 1 };
  const down = with_(async () => { throw new TypeError('Failed to fetch'); });
  await assert.rejects(down.read([{ tab: 'In' }]), (e) => e instanceof SobaError && !e.maybeSaved);
  await assert.rejects(down.write(box, [['x']]), (e) => e instanceof SobaError && e.maybeSaved, 'it may be saved');
  await assert.rejects(with_(async () => ({ status: 200, text: async () => { throw new TypeError('cut'); } })).write(box, [['x']]), (e) => e.maybeSaved);
  await assert.rejects(with_(async () => answer(200, '<html>Welcome to the hotel wifi</html>')).read([{ tab: 'In' }]), (e) => e instanceof SobaError && !e.wrongSheet && !e.unclear);
  await assert.rejects(with_(async () => answer(403, '<html>Blocked</html>')).read([{ tab: 'In' }]), (e) => e.unclear && !e.notShared);
});
test('an ended key stops before anything is sent', async () => {
  let asked = 0;
  const sheet = new GoogleSheets('id', () => { throw new SobaError('over', { keyEnded: true }); }, async () => { asked += 1; });
  await assert.rejects(sheet.read([{ tab: 'In' }]), (e) => e.keyEnded);
  assert.equal(asked, 0);
});
test('signing out forgets the key here, and leaves Soba on your other devices alone', async (t) => {
  const old = globalThis.google; let ended = 0;
  globalThis.google = { accounts: { oauth2: { hasGrantedAllScopes: () => true, revoke: () => { ended += 1; }, initTokenClient: (o) => ({ requestAccessToken: () => o.callback({ access_token: 'made-up', expires_in: 3600 }) }) } } };
  t.after(() => { globalThis.google = old; }); t.mock.method(globalThis, 'fetch', someone);
  const g = Object.assign(new Google({ clientID: 'made-up.apps.googleusercontent.com' }), { prepare: async () => {} });
  await g.signIn(); const sheet = g.sheet('one'), who = g.who; g.signOut();
  assert.ok(who && !g.who); assert.equal(ended, 0);
  await assert.rejects(sheet.read([{ tab: 'In' }]), (e) => e.signedOut);
});
test('signing in and picking your sheet is one Google window, so it also works where the browser hides Google’s cookies', async (t) => {
  const old = globalThis.google, asked = []; let answer;
  globalThis.google = { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: (o) => { asked.push(o); return { requestAccessToken: () => o.callback({ access_token: 'made-up', expires_in: 3600, ...answer }) }; } } } };
  t.after(() => { globalThis.google = old; }); t.mock.method(globalThis, 'fetch', someone);
  const g = Object.assign(new Google({ clientID: 'made-up.apps.googleusercontent.com' }), { prepare: async () => {} });
  for (const picked of ['a-Sheet_1', 'a-Sheet_1,another', ['a-Sheet_1', 'another']]) {
    answer = { picked_file_ids: picked };
    assert.deepEqual([await g.pick(), g.who], ['a-Sheet_1', '7']);
  }
  assert.deepEqual(asked.map((o) => [o.scope, o.include_granted_scopes, o.prompt, o.trigger_onepick, o.mimetypes]), Array(3).fill([SCOPE, false, 'consent', true, 'application/vnd.google-apps.spreadsheet']), 'one window each time');
  answer = { error: 'access_denied' }; await assert.rejects(g.pick(), (e) => e.cancelled, 'closed without picking');
  for (const nothing of [undefined, null, '', ',', []]) {
    answer = { picked_file_ids: 'one' }; await g.pick(); const sheet = g.sheet('one');
    answer = { picked_file_ids: nothing }; await assert.rejects(g.pick(), /didn’t tell Soba which sheet you picked/);
    assert.equal(g.who, ''); await assert.rejects(sheet.read([{ tab: 'In' }]), (e) => e.signedOut, 'nobody is half signed in');
  }
});
test('photos from your AIs: Google’s window shows only these, and gives back only what you picked', async (t) => {
  const old = globalThis.google, asked = []; let answer;
  globalThis.google = { accounts: { oauth2: { hasGrantedAllScopes: () => true, initTokenClient: (o) => { asked.push(o); return { requestAccessToken: () => o.callback({ access_token: 'made-up', expires_in: 3600, ...answer }) }; } } } };
  t.after(() => { globalThis.google = old; }); t.mock.method(globalThis, 'fetch', someone);
  const g = Object.assign(new Google({ clientID: 'made-up.apps.googleusercontent.com' }), { prepare: async () => {} });
  for (const [picked, got] of [['a,b-1', ['a', 'b-1']], [['b-1'], ['b-1']], ['another', []], [undefined, []], ['', []]]) { answer = { picked_file_ids: picked }; assert.deepEqual(await g.pickPhotos(['a', 'b-1']), got); assert.equal(g.who, '7', 'you stay signed in'); }
  for (const o of asked) assert.deepEqual([o.scope, o.include_granted_scopes, o.prompt, o.trigger_onepick, o.allow_multiple, o.file_ids, o.mimetypes], [SCOPE, false, 'consent', true, true, 'a,b-1', undefined]);
  answer = { error: 'access_denied' }; await assert.rejects(g.pickPhotos(['a']), (e) => e.cancelled);
});
test('the page lets in only Google’s code for signing in, and never a Google page inside it that shows your files', async () => {
  const rules = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(await readFile(new URL('../index.html', import.meta.url), 'utf8'))[1].split('; ').map((r) => r.split(' '));
  const list = (name) => rules.find(([n]) => n === name).slice(1);
  assert.deepEqual([list('default-src'), list('script-src'), list('frame-src')], [["'none'"], ["'self'", 'https://accounts.google.com/gsi/client'], ['https://accounts.google.com/gsi/']]);
});
test('when you share the link, its picture is really there, in the size we say', async () => {
  const page = await readFile(new URL('../index.html', import.meta.url), 'utf8'), says = (name) => new RegExp(`(?:property|name)="${name}" content="([^"]+)"`).exec(page)?.[1];
  const home = says('og:url'), picture = says('og:image'); assert.ok(picture.startsWith(`${home}icons/`), picture);
  const file = await readFile(new URL(`../${picture.slice(home.length)}`, import.meta.url)); // A PNG says its size in the first few bytes.
  assert.deepEqual([file.readUInt32BE(16), file.readUInt32BE(20)], [Number(says('og:image:width')), Number(says('og:image:height'))]);
  assert.equal(says('og:description'), says('description')); assert.equal(JSON.parse(await readFile(new URL('../soba.webmanifest', import.meta.url), 'utf8')).description, says('description'));
});
test('Google isn’t used until it’s set up, and asks for one light kind of access', async () => {
  assert.equal(new Google({}).ready, false);
  const own = { clientID: '1.apps.googleusercontent.com' };
  assert.equal(new Google(own).ready, true);
  for (const [trial, end, open] of [[false, '', true], [false, '#try', true], [undefined, '', true], [true, '', false], [true, '#other', false], [true, '#try', true]]) assert.equal(new Google(values({ ...own, trial }, end)).ready, open, `trial ${trial}, address ends with “${end}”`);
  await assert.rejects(new Google({}).signIn(), /isn’t set up yet/);
  assert.equal(SCOPE, 'https://www.googleapis.com/auth/drive.file');
});
