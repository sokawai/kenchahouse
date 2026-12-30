/**
 * Kencha House teacher pages: Google Apps Script backend.
 *
 * Signs teachers in with a one-time code sent to their email, then sends them the
 * class plan. Only emails in the "Allowed emails" tab of this Google Sheet can sign in.
 * The class plan is one private file in Google Drive (never in the public website repo).
 *
 * Setup: see SETUP.md in this folder.
 */

// ---------- Settings ----------
var SETTINGS = {
  businessName: 'Kencha House',
  contactEmail: 'kenchahouse@gmail.com',
  contentFile: 'korean-class-content.json',  // the class plan file in Google Drive
  codeMinutes: 10,        // how long a code works
  codeTries: 5,           // wrong guesses allowed for each code
  codesPerHour: 5,        // codes one email can ask for in an hour
  codesPerDay: 40,        // codes for everyone in a day (Gmail allows 100 emails a day in total)
  waitSeconds: 45,        // wait before asking for another code
  signedInDays: 30        // how long a phone stays signed in
};

var ALLOWED_SHEET = 'Allowed emails';
var ALLOWED_HEADERS = ['Email', 'Name', 'Last signed in'];

// ---------- Web app ----------

function doGet() {
  return json_({ ok: true });
}

/** POST { action: 'code' | 'verify' | 'content' | 'signout', ... } */
function doPost(e) {
  var data;
  try { data = JSON.parse(e.postData.contents) || {}; } catch (err) { return json_(fail_()); }
  try {
    if (data.action === 'code') return json_(sendCode_(data));
    if (data.action === 'verify') return json_(verify_(data));
    if (data.action === 'content') return content_(data);
    if (data.action === 'signout') return json_(signOut_(data));
  } catch (err) {
    console.error(err);
  }
  return json_(fail_());
}

function fail_() {
  return { ok: false, reason: 'error', message: 'Something went wrong. Please try again.' };
}

// ---------- Sign-in codes ----------

/** Emails a code if the address is allowed. The answer is the same either way, so nobody can
 *  use this page to find out who is on the list. */
function sendCode_(data) {
  var email = email_(data.email);
  if (!email) return { ok: false, reason: 'email', message: 'Please check your email address.' };
  var same = { ok: true };
  if (!allowedRow_(email)) return same;

  var code = '';
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var cache = CacheService.getScriptCache();
    var id = hash_('email|' + email);
    if (cache.get('wait|' + id)) return same;
    var hour = Number(cache.get('hour|' + id) || 0);
    var props = PropertiesService.getScriptProperties();
    var today = Utilities.formatDate(new Date(), 'America/Toronto', 'yyyy-MM-dd');
    var sent = JSON.parse(props.getProperty('SENT_TODAY') || '{}');
    if (sent.day !== today) sent = { day: today, count: 0 };
    if (hour >= SETTINGS.codesPerHour || sent.count >= SETTINGS.codesPerDay) return same;

    code = newCode_();
    cache.put('wait|' + id, '1', SETTINGS.waitSeconds);
    cache.put('hour|' + id, String(hour + 1), 3600);
    sent.count++;
    props.setProperty('SENT_TODAY', JSON.stringify(sent));
    cache.put('code|' + id, JSON.stringify({
      hash: hash_('code|' + email + '|' + code), tries: 0, until: Date.now() + SETTINGS.codeMinutes * 60000
    }), SETTINGS.codeMinutes * 60);
  } finally {
    lock.releaseLock();
  }
  emailCode_(email, code);
  return same;
}

/** Checks a code. A right code works once and signs this phone in. */
function verify_(data) {
  var wrong = { ok: false, reason: 'code', message: 'That code didn’t work. Check the newest email, or ask for a new code.' };
  var email = email_(data.email);
  var code = String(data.code || '').replace(/\s/g, '');
  if (!email || !/^\d{6}$/.test(code)) return wrong;

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var cache = CacheService.getScriptCache();
    var key = 'code|' + hash_('email|' + email);
    var saved = JSON.parse(cache.get(key) || 'null');
    if (!saved || Date.now() > saved.until) return wrong;
    if (saved.hash !== hash_('code|' + email + '|' + code)) {
      saved.tries++;
      var left = Math.floor((saved.until - Date.now()) / 1000);
      if (saved.tries >= SETTINGS.codeTries || left < 1) cache.remove(key);
      else cache.put(key, JSON.stringify(saved), left);
      return wrong;
    }
    cache.remove(key);
    var row = allowedRow_(email);
    if (!row) return wrong;

    var token = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    var props = PropertiesService.getScriptProperties();
    clearOldSessions_(props);
    props.setProperty('session|' + hash_('token|' + token),
      JSON.stringify({ email: email, until: Date.now() + SETTINGS.signedInDays * 86400000 }));
    allowedSheet_().getRange(row, 3).setValue(new Date());
    return { ok: true, token: token };
  } finally {
    lock.releaseLock();
  }
}

/** Sends the class plan to a signed-in teacher whose email is still on the list. */
function content_(data) {
  var signedOut = { ok: false, reason: 'signin', message: 'Please sign in again.' };
  var token = String(data.token || '');
  if (!/^[0-9a-f]{64}$/.test(token)) return json_(signedOut);
  var props = PropertiesService.getScriptProperties();
  var key = 'session|' + hash_('token|' + token);
  var session = JSON.parse(props.getProperty(key) || 'null');
  if (!session || Date.now() > session.until || !allowedRow_(session.email)) {
    if (session) props.deleteProperty(key);
    return json_(signedOut);
  }
  var file = contentFile_();
  if (!file) return json_({ ok: false, reason: 'content', message: 'The class plan isn’t ready yet. Please ask Kencha House.' });
  var text = file.getBlob().getDataAsString('UTF-8');
  if (typeof updatePlan_ === 'function') text = updatePlan_(text); // small edits kept in PlanUpdate.gs, in the script only
  return ContentService.createTextOutput('{"ok":true,"content":' + text + '}')
    .setMimeType(ContentService.MimeType.JSON);
}

function signOut_(data) {
  PropertiesService.getScriptProperties().deleteProperty('session|' + hash_('token|' + String(data.token || '')));
  return { ok: true };
}

// ---------- One-time setup ----------

/** Run once from the Apps Script editor. Makes the Allowed emails tab and checks the class plan file. */
function setup() {
  var sheet = allowedSheet_();
  secret_();
  MailApp.getRemainingDailyQuota(); // asks for the email permission now
  var file = contentFile_();
  if (file) {
    var plan = JSON.parse(file.getBlob().getDataAsString('UTF-8'));
    if (plan.kind !== 'kencha-teacher-content') throw new Error(SETTINGS.contentFile + ' is not the class plan file.');
    console.log('Found the class plan: ' + plan.weeks.length + ' weeks.');
  } else {
    console.log('NOT FOUND: upload ' + SETTINGS.contentFile + ' to Google Drive in this account, then run setup again.');
  }
  console.log('Allowed emails so far: ' + Math.max(0, sheet.getLastRow() - 1) + '. Next: deploy as a web app.');
}

/** Run from the editor to sign every teacher out on every phone. */
function signEveryoneOut() {
  var props = PropertiesService.getScriptProperties();
  props.getKeys().forEach(function (k) { if (k.indexOf('session|') === 0) props.deleteProperty(k); });
  console.log('Everyone is signed out.');
}

// ---------- Helpers ----------

function allowedSheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(ALLOWED_SHEET);
  if (!sh) {
    sh = ss.insertSheet(ALLOWED_SHEET);
    sh.getRange(1, 1, 1, ALLOWED_HEADERS.length).setValues([ALLOWED_HEADERS]).setFontWeight('bold').setBackground('#CDEBDC');
    sh.setFrozenRows(1);
    sh.setColumnWidth(1, 280); sh.setColumnWidth(2, 180); sh.setColumnWidth(3, 180);
  }
  return sh;
}

/** The Sheet row of an allowed email, or 0. */
function allowedRow_(email) {
  var sh = allowedSheet_();
  var last = sh.getLastRow();
  if (last < 2) return 0;
  var emails = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < emails.length; i++) {
    if (String(emails[i][0]).trim().toLowerCase() === email) return i + 2;
  }
  return 0;
}

/** The newest class plan file that this account owns. A file someone else shared is never used. */
function contentFile_() {
  var files = DriveApp.searchFiles("title = '" + SETTINGS.contentFile + "' and 'me' in owners and trashed = false");
  var newest = null;
  while (files.hasNext()) {
    var f = files.next();
    if (!newest || f.getLastUpdated() > newest.getLastUpdated()) newest = f;
  }
  return newest;
}

function clearOldSessions_(props) {
  var all = props.getProperties();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('session|') === 0 && Date.now() > JSON.parse(all[k]).until) props.deleteProperty(k);
  });
}

function email_(v) {
  var s = String(v || '').trim().toLowerCase();
  return s.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? s : '';
}

/** Six digits from a secure random source (not Math.random). */
function newCode_() {
  var hex = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
  return ('000000' + (parseInt(hex, 16) % 1000000)).slice(-6);
}

/** Codes and sign-ins are only stored as hashes, mixed with a secret kept in this script. */
function hash_(s) {
  return Utilities.computeHmacSha256Signature(s, secret_(), Utilities.Charset.UTF_8).map(function (b) {
    return ('0' + (b & 255).toString(16)).slice(-2);
  }).join('');
}

function secret_() {
  var props = PropertiesService.getScriptProperties();
  var s = props.getProperty('SECRET');
  if (!s) {
    s = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('SECRET', s);
  }
  return s;
}

function emailCode_(email, code) {
  MailApp.sendEmail({
    to: email,
    name: SETTINGS.businessName,
    replyTo: SETTINGS.contactEmail,
    subject: code + ' is your Kencha House sign-in code',
    body: 'Your Kencha House teacher sign-in code is ' + code + '. It works for ' + SETTINGS.codeMinutes +
      ' minutes.\n\nIf you didn’t ask for it, you can ignore this email. Don’t share the code with anyone.',
    htmlBody: '<div style="font-family:Nunito,Arial,sans-serif;color:#2C2230;background:#FBF6F1;padding:24px">' +
      '<div style="max-width:480px;margin:0 auto;background:#fff;border:2px solid #EADDE4;border-radius:24px;padding:24px 28px;font-size:16px;line-height:1.55">' +
      '<p style="font-family:Fredoka,Arial,sans-serif;font-weight:600;font-size:26px;line-height:.9;margin:0 0 16px">kencha<br>house</p>' +
      '<p style="margin:0">Your teacher sign-in code:</p>' +
      '<p style="font-family:Fredoka,Arial,sans-serif;font-size:38px;font-weight:600;letter-spacing:6px;color:#0F7A50;margin:8px 0 12px">' + code + '</p>' +
      '<p style="margin:0 0 12px">It works for ' + SETTINGS.codeMinutes + ' minutes.</p>' +
      '<p style="margin:0;color:#6A5866;font-size:14px">If you didn’t ask for it, you can ignore this email. Don’t share the code with anyone.</p></div></div>'
  });
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
