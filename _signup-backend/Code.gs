/**
 * Kencha House sign-ups: Google Apps Script backend.
 *
 * Receives sign-ups from the website form, checks them, saves them to the
 * "Sign-ups" tab of this Google Sheet, and emails the parent (with e-Transfer
 * instructions) and Kencha House. Free: runs on a normal Gmail account.
 *
 * Setup: see SETUP.md in this folder. In short:
 *   1. Paste this file into Extensions > Apps Script of a new Google Sheet.
 *   2. Run setup() once and allow the permissions.
 *   3. Deploy > New deployment > Web app (Execute as: Me, Access: Anyone).
 *   4. Paste the web app URL into signup/signup-config.js on the website.
 *
 * Unsubscribes from kenchahouse.ca/unsubscribe/ also come here. They go to a
 * separate Google Sheet, "Kencha House Unsubscribes" (run setupUnsubscribes once).
 *
 * To add a new class later: add an entry to CLASSES below, then
 * Deploy > Manage deployments > Edit > Version: New version.
 */

// ---------- Settings ----------
var SETTINGS = {
  businessName: 'Kencha House',
  etransferEmail: 'kenchahouse@gmail.com',
  notifyEmail: 'kenchahouse@gmail.com',   // gets a copy of every sign-up
  paymentHours: 24,
  address: '222 Finch Ave W, Suite 105, North York, ON M2R 1M6',
  waiverVersion: 'Kencha House Baby Play Cafe + Class Waiver (Dec 2026)',
  waiverMonths: 6,
  minSecondsOnPage: 3                      // faster than this = a bot
};

var CLASSES = {
  'korean-language-class': {
    name: 'Korean Language Class',
    dates: 'Saturdays, January 9 to February 13, 2027',
    price: 270,
    firstClass: '2027-01-09',
    slots: {
      '9:15':  { label: '9:15 to 10:15 AM',     capacity: 3 },
      '11:30': { label: '11:30 AM to 12:30 PM', capacity: 3 }
    }
  }
};

var SHEET_NAME = 'Sign-ups';
var HEADERS = [
  'Submitted at', 'Class', 'Time slot', 'Status', 'Paid', 'Payment due by',
  'Child first name', 'Child birthday', 'Age at first class', 'Experience with Korean', 'Allergies / notes',
  'Parent name', 'Phone', 'Email', 'Home address', 'Heard about us',
  'Waiver signed by', 'Waiver version', 'Waiver signed at', 'Waiver expires',
  'Privacy agreed', 'Paid email sent', 'Class ID', 'Slot ID', 'Child last name'
];
var COL = {}; HEADERS.forEach(function (h, i) { COL[h] = i + 1; });

// ---------- Web app ----------

/** GET ?class=<id> returns which slots are full (never how many are left). */
function doGet(e) {
  var classId = e && e.parameter && e.parameter['class'];
  var cls = CLASSES[classId];
  if (!cls) return json_({ ok: false, message: 'Unknown class.' });
  return json_({ ok: true, slots: slotStatus_(classId) });
}

/** POST: a sign-up from the website. */
function doPost(e) {
  var data;
  try { data = JSON.parse(e.postData.contents); } catch (err) {
    return json_({ ok: false, message: 'Something went wrong. Please try again.' });
  }

  // Spam checks. Bots get a quiet "ok" so they learn nothing.
  if (data.website) return json_({ ok: true });
  if (!(Number(data.elapsedMs) >= SETTINGS.minSecondsOnPage * 1000)) return json_({ ok: true });

  if (data.action === 'unsubscribe') return unsubscribe_(data);

  var problem = validate_(data);
  if (problem) return json_({ ok: false, message: problem });

  var cls = CLASSES[data.classId];
  var slot = cls.slots[data.slot];

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sheet = sheet_();
    var rows = activeRows_(sheet, data.classId);

    var dupe = rows.some(function (r) {
      return String(r[COL['Email'] - 1]).toLowerCase() === data.email.toLowerCase() &&
             String(r[COL['Child first name'] - 1]).toLowerCase() === data.childName.toLowerCase();
    });
    if (dupe) {
      return json_({ ok: false, message: 'It looks like ' + data.childName + ' is already signed up for this class. Check your email, or write to ' + SETTINGS.etransferEmail + '.' });
    }

    var taken = rows.filter(function (r) { return r[COL['Slot ID'] - 1] === data.slot; }).length;
    if (taken >= slot.capacity) {
      return json_({ ok: false, message: 'Sorry, the ' + slot.label + ' class just filled up. Please pick another time, or email ' + SETTINGS.etransferEmail + ' to join the waitlist.', slots: slotStatus_(data.classId) });
    }

    var now = new Date();
    var due = new Date(now.getTime() + SETTINGS.paymentHours * 3600 * 1000);
    var expires = new Date(now); expires.setMonth(expires.getMonth() + SETTINGS.waiverMonths);

    var row = [];
    row[COL['Submitted at'] - 1] = now;
    row[COL['Class'] - 1] = cls.name;
    row[COL['Time slot'] - 1] = slot.label;
    row[COL['Status'] - 1] = 'Awaiting payment';
    row[COL['Paid'] - 1] = false;
    row[COL['Payment due by'] - 1] = due;
    row[COL['Child first name'] - 1] = data.childName;
    row[COL['Child birthday'] - 1] = data.childBirthday;
    row[COL['Age at first class'] - 1] = ageOn_(data.childBirthday, cls.firstClass);
    row[COL['Experience with Korean'] - 1] = data.koreanExperience;
    row[COL['Allergies / notes'] - 1] = data.notes || '';
    row[COL['Parent name'] - 1] = data.parentName;
    row[COL['Phone'] - 1] = "'" + data.phone;
    row[COL['Email'] - 1] = data.email;
    row[COL['Home address'] - 1] = data.address;
    row[COL['Heard about us'] - 1] = data.heard || '';
    row[COL['Waiver signed by'] - 1] = data.signature;
    row[COL['Waiver version'] - 1] = SETTINGS.waiverVersion;
    row[COL['Waiver signed at'] - 1] = now;
    row[COL['Waiver expires'] - 1] = expires;
    row[COL['Privacy agreed'] - 1] = 'Yes';
    row[COL['Paid email sent'] - 1] = '';
    row[COL['Class ID'] - 1] = data.classId;
    row[COL['Slot ID'] - 1] = data.slot;
    row[COL['Child last name'] - 1] = data.childLastName;
    // Keep text typed by parents as plain text, never as a formula.
    row = row.map(function (v) { return (typeof v === 'string' && /^[=+\-@]/.test(v)) ? "'" + v : v; });

    sheet.appendRow(row);
    sheet.getRange(sheet.getLastRow(), COL['Paid']).insertCheckboxes();
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  try { sendParentEmail_(data, cls, slot); } catch (err) { console.error(err); }
  try { sendNotifyEmail_(data, cls, slot); } catch (err) { console.error(err); }

  return json_({ ok: true });
}

// ---------- Unsubscribe (from kenchahouse.ca/unsubscribe/) ----------

var UNSUB_SHEET = 'Unsubscribes';
var UNSUB_HEADERS = ['Unsubscribed at', 'Email', 'Reason', 'Removed from list'];

/** Saves an unsubscribe to the separate "Kencha House Unsubscribes" Sheet and tells Kencha House. */
function unsubscribe_(data) {
  var email = String(data.email || '').trim().toLowerCase().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json_({ ok: false, message: 'Please check your email address.' });
  var reason = String(data.reason || '').trim().slice(0, 500);
  if (/^[=+\-@]/.test(reason)) reason = "'" + reason;
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = unsubSheet_();
    sh.appendRow([new Date(), email, reason, false]);
    sh.getRange(sh.getLastRow(), 4).insertCheckboxes();
  } finally {
    lock.releaseLock();
  }
  try {
    MailApp.sendEmail({
      to: SETTINGS.notifyEmail,
      name: SETTINGS.businessName,
      subject: 'Unsubscribe: ' + email,
      body: email + ' asked to stop getting Kencha House emails.' + (reason ? '\n\nReason: ' + reason : '') +
        '\n\nLeave them out of future emails. Unsubscribes Sheet: ' + sh.getParent().getUrl()
    });
  } catch (err) { console.error(err); }
  return json_({ ok: true });
}

/** The separate "Kencha House Unsubscribes" Google Sheet (made on first use, in this account's Drive). */
function unsubSheet_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('UNSUB_SHEET_ID');
  var ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (err) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('Kencha House Unsubscribes');
    props.setProperty('UNSUB_SHEET_ID', ss.getId());
    var first = ss.getSheets()[0];
    first.setName(UNSUB_SHEET);
    first.getRange(1, 1, 1, UNSUB_HEADERS.length).setValues([UNSUB_HEADERS]).setFontWeight('bold').setBackground('#F1E1EA');
    first.setFrozenRows(1);
    first.setColumnWidth(1, 170); first.setColumnWidth(2, 260); first.setColumnWidth(3, 320);
  }
  return ss.getSheetByName(UNSUB_SHEET) || ss.getSheets()[0];
}

/** Run once to make the Unsubscribes Sheet now. The log shows its link. */
function setupUnsubscribes() {
  console.log('Kencha House Unsubscribes Sheet: ' + unsubSheet_().getParent().getUrl());
}

// ---------- Paid checkbox: send a "spot confirmed" email ----------

/** Installed by setup(). Runs when someone ticks the Paid box: marks the row Confirmed and puts a
 *  "spot confirmed" email in Gmail Drafts for you to send. */
function onPaidEdit(e) {
  var range = e.range;
  var sheet = range.getSheet();
  if (sheet.getName() !== SHEET_NAME || range.getColumn() !== COL['Paid'] || range.getRow() < 2) return;
  if (e.value !== 'TRUE') return;
  var r = range.getRow();
  var vals = sheet.getRange(r, 1, 1, HEADERS.length).getValues()[0];
  sheet.getRange(r, COL['Status']).setValue('Confirmed');
  if (vals[COL['Paid email sent'] - 1]) return;
  var cls = CLASSES[vals[COL['Class ID'] - 1]] || {};
  var html = confirmEmailHtml_({
    child: String(vals[COL['Child first name'] - 1] || '').trim(),
    className: vals[COL['Class'] - 1],
    slot: vals[COL['Time slot'] - 1],
    firstDay: cls.firstClass ? niceDate_(cls.firstClass) : '',
    dates: cls.dates || ''
  });
  // Makes a Gmail DRAFT (not sent) in this script's account, so Kay can check it and press Send.
  GmailApp.createDraft(vals[COL['Email'] - 1],
    "You're confirmed! " + vals[COL['Class'] - 1] + (cls.firstClass ? ' starts ' + niceDate_(cls.firstClass) : ''),
    stripHtml_(html),
    { htmlBody: html, name: CONFIRM.senderName, replyTo: SETTINGS.etransferEmail });
  sheet.getRange(r, COL['Paid email sent']).setValue(new Date());
}

// ---------- One-time setup ----------

/** Run once from the Apps Script editor. Creates the tab and the Paid trigger. */
function setup() {
  var sheet = sheet_();
  sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold').setBackground('#CDEBDC');
  sheet.setFrozenRows(1);
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'onPaidEdit') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('onPaidEdit').forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
  MailApp.getRemainingDailyQuota(); // asks for the email permission now
  GmailApp.getDrafts();              // and for Gmail drafts
  console.log('Setup done. Now deploy as a web app.');
}

// ---------- Helpers ----------

function validate_(d) {
  var cls = CLASSES[d.classId];
  if (!cls) return 'This class is not taking sign-ups.';
  if (!cls.slots[d.slot]) return 'Please pick a class time.';
  var need = ['childName', 'childBirthday', 'koreanExperience', 'parentName', 'phone', 'address', 'email', 'signature'];
  for (var i = 0; i < need.length; i++) {
    if (!d[need[i]] || String(d[need[i]]).trim() === '') return 'Please fill in every required field.';
    d[need[i]] = String(d[need[i]]).trim().slice(0, 300);
  }
  d.childLastName = String(d.childLastName || '').trim().slice(0, 60);
  d.notes = String(d.notes || '').slice(0, 1000);
  d.heard = String(d.heard || '').slice(0, 60);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) return 'Please check your email address.';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.childBirthday)) return 'Please check your child’s birthday.';
  if (String(d.phone).replace(/\D/g, '').length < 10) return 'Please check your phone number.';
  if (d.waiverAgreed !== 'yes') return 'Please read and agree to the waiver.';
  if (d.privacyAgreed !== 'yes') return 'Please agree to the privacy note.';
  return '';
}

function sheet_() {
  var ss = SpreadsheetApp.getActive();
  var sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  // Add any new column headings (for example after a script update).
  var have = sh.getLastColumn();
  if (have < HEADERS.length) {
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight('bold').setBackground('#CDEBDC');
  }
  return sh;
}

function activeRows_(sheet, classId) {
  var last = sheet.getLastRow();
  if (last < 2) return [];
  return sheet.getRange(2, 1, last - 1, HEADERS.length).getValues().filter(function (r) {
    return r[COL['Class ID'] - 1] === classId && r[COL['Status'] - 1] !== 'Cancelled';
  });
}

function slotStatus_(classId) {
  var cls = CLASSES[classId];
  var rows = activeRows_(sheet_(), classId);
  var out = {};
  Object.keys(cls.slots).forEach(function (id) {
    var taken = rows.filter(function (r) { return r[COL['Slot ID'] - 1] === id; }).length;
    out[id] = { full: taken >= cls.slots[id].capacity };
  });
  return out;
}

function ageOn_(birthday, onDate) {
  var b = new Date(birthday + 'T12:00:00'), d = new Date(onDate + 'T12:00:00');
  var age = d.getFullYear() - b.getFullYear();
  if (d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate())) age--;
  return age;
}

function sendParentEmail_(d, cls, slot) {
  var child = (d.childName + ' ' + d.childLastName).trim();
  var due = Utilities.formatDate(new Date(Date.now() + SETTINGS.paymentHours * 3600 * 1000), 'America/Toronto', "EEE, MMM d 'at' h:mm a");
  var html = card_(
    '<p>Hi ' + esc_(d.parentName) + ',</p>' +
    '<p>Thank you for signing up <b>' + esc_(d.childName) + '</b> for ' + esc_(cls.name) + ', ' +
    esc_(cls.dates) + ', at <b>' + esc_(slot.label) + '</b>.</p>' +
    '<p style="background:#FFD97A;border:2px solid #2C2230;border-radius:12px;padding:10px 14px;font-weight:800">Your spot is not confirmed yet. Please send your e-Transfer by ' + esc_(due) + ' to hold it.</p>' +
    '<div style="background:#CDEBDC;border-radius:16px;padding:16px 20px;margin:16px 0">' +
    '<p style="margin:0 0 8px;font-weight:800">To hold the spot, please send $' + cls.price + ' by Interac e-Transfer within ' + SETTINGS.paymentHours + ' hours:</p>' +
    '<p style="margin:0">Send to: <b>' + SETTINGS.etransferEmail + '</b><br>Amount: <b>$' + cls.price + '</b><br>' +
    'Message: <b>' + esc_(child) + ', ' + esc_(slot.label) + '</b></p></div>' +
    '<p>We’ll email you once payment arrives. Your spot is confirmed at that point.</p>' +
    '<p>Where: ' + esc_(SETTINGS.address) + '</p>' +
    '<p>Questions? Just reply to this email.</p><p>' + SETTINGS.businessName + '</p>');
  MailApp.sendEmail({
    to: d.email,
    replyTo: SETTINGS.etransferEmail,
    name: SETTINGS.businessName,
    subject: 'Action needed: send your e-Transfer to hold ' + d.childName + '’s spot',
    htmlBody: html,
    body: stripHtml_(html)
  });
}

function sendNotifyEmail_(d, cls, slot) {
  var lines = [
    ['Class', cls.name + ', ' + slot.label],
    ['Child', (d.childName + ' ' + d.childLastName).trim() + ' (born ' + d.childBirthday + ')'],
    ['Korean', d.koreanExperience],
    ['Allergies / notes', d.notes || '-'],
    ['Parent', d.parentName],
    ['Phone', d.phone],
    ['Email', d.email],
    ['Address', d.address],
    ['Heard about us', d.heard || '-'],
    ['Waiver signed by', d.signature]
  ];
  var html = '<p>New sign-up. Payment is due within ' + SETTINGS.paymentHours + ' hours. Tick Paid in the Sheet when the e-Transfer arrives.</p><table>' +
    lines.map(function (l) { return '<tr><td style="padding:2px 12px 2px 0;color:#6A5866">' + l[0] + '</td><td><b>' + esc_(l[1]) + '</b></td></tr>'; }).join('') +
    '</table><p><a href="' + SpreadsheetApp.getActive().getUrl() + '">Open the sign-up Sheet</a></p>';
  MailApp.sendEmail({
    to: SETTINGS.notifyEmail,
    replyTo: d.email,
    name: SETTINGS.businessName + ' sign-ups',
    subject: 'New sign-up: ' + (d.childName + ' ' + d.childLastName).trim() + ', ' + cls.name + ' ' + slot.label,
    htmlBody: html,
    body: stripHtml_(html)
  });
}

// ---------- "Spot confirmed" email (sent when Paid is ticked) ----------

var CONFIRM = {
  senderName: 'Kay from Kencha House',
  mapsUrl: 'https://maps.google.com/?q=222+Finch+Ave+W+Suite+105+North+York+ON+M2R+1M6',
  logoUrl: 'https://kenchahouse.ca/email/kencha-house-logo-badge.png',
  parkingMapUrl: 'https://kenchahouse.ca/email/parking-map.png',
  instagramIconUrl: 'https://kenchahouse.ca/email/instagram.png'
};

/** "2027-01-09" -> "Saturday, January 9" */
function niceDate_(iso) {
  return Utilities.formatDate(new Date(iso + 'T12:00:00'), 'America/Toronto', 'EEEE, MMMM d');
}

function confirmEmailHtml_(o) {
  var F = "font-family:'Nunito','Trebuchet MS',Arial,Helvetica,sans-serif;";
  var D = "font-family:'Fredoka','Trebuchet MS',Arial,Helvetica,sans-serif;";
  var P = 'margin:0 0 16px 0;';
  function h(t) { return '<p style="margin:0 0 6px 0;' + D + 'font-size:19px;line-height:1.25;font-weight:600;color:#7D3F66;">' + t + '</p>'; }
  function row(label, value) {
    return '<tr><td valign="top" style="padding:0 12px 8px 0;' + F + 'font-size:14px;font-weight:800;color:#0B4F36;white-space:nowrap;">' + label + '</td>' +
      '<td style="padding:0 0 8px 0;' + F + 'font-size:16px;font-weight:700;color:#2C2230;">' + value + '</td></tr>';
  }
  var first = o.firstDay ? 'on ' + esc_(o.firstDay) : 'soon';
  return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only"><title>You’re confirmed</title></head>' +
  '<body style="margin:0;padding:0;background-color:#F4EBE6;">' +
  '<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:#F4EBE6;">Your spot is confirmed. Here’s everything you need for the first class.</div>' +
  '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F4EBE6;"><tr><td align="center" style="padding:24px 12px;">' +
  '<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:#FBF6F1;border:2px solid #EADDE4;border-radius:16px;">' +

  // header
  '<tr><td align="center" style="padding:24px 32px 16px 32px;border-bottom:2px solid #EADDE4;">' +
  '<a href="https://kenchahouse.ca/" style="text-decoration:none;"><img src="' + CONFIRM.logoUrl + '" width="240" height="112" alt="Kencha House" style="display:block;border:0;width:240px;height:112px;"></a></td></tr>' +

  // greeting
  '<tr><td style="padding:32px 36px 8px 36px;' + F + 'font-size:16px;line-height:1.6;color:#2C2230;">' +
  '<p style="margin:0 0 8px 0;' + F + 'font-size:13px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:#0F7A50;">Spot confirmed</p>' +
  '<p style="margin:0 0 16px 0;' + D + 'font-size:26px;line-height:1.2;font-weight:600;color:#2C2230;">Hi there!</p>' +
  '<p style="' + P + '">We are so excited to welcome your little one to our ' + esc_(o.className || 'Korean Language Class') + ' ' + first + '. We have a great first class planned and cannot wait to get started!</p>' +
  '</td></tr>' +

  // details card
  '<tr><td style="padding:0 36px 24px 36px;">' +
  '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#CDEBDC;border:2px solid #2C2230;border-radius:16px;">' +
  '<tr><td style="padding:22px 24px 14px 24px;">' +
  '<p style="margin:0 0 12px 0;' + D + 'font-size:21px;line-height:1.2;font-weight:600;color:#2C2230;">' + esc_(o.className || '') + '</p>' +
  '<table role="presentation" cellpadding="0" cellspacing="0" border="0">' +
  (o.child ? row('Child', esc_(o.child)) : '') +
  (o.firstDay ? row('First class', esc_(o.firstDay)) : '') +
  (o.slot ? row('Time', esc_(o.slot)) : '') +
  (o.dates ? row('Dates', esc_(o.dates)) : '') +
  row('Where', '222 Finch Ave W, Suite 105<br>North York, ON M2R 1M6') +
  '</table></td></tr>' +
  '<tr><td style="padding:4px 24px 22px 24px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>' +
  '<td align="center" bgcolor="#0F7A50" style="background-color:#0F7A50;border:2px solid #2C2230;border-radius:999px;">' +
  '<a href="' + CONFIRM.mapsUrl + '" style="display:inline-block;padding:12px 26px;' + F + 'font-size:16px;line-height:1;font-weight:800;color:#FBF6F1;text-decoration:none;border-radius:999px;">Open in Google Maps</a>' +
  '</td></tr></table></td></tr></table></td></tr>' +

  // notes
  '<tr><td style="padding:0 36px 8px 36px;' + F + 'font-size:16px;line-height:1.6;color:#2C2230;">' +
  '<p style="margin:0 0 20px 0;font-weight:700;">A couple of things to note:</p>' +
  h('Location') +
  '<p style="' + P + '">222 Finch Ave W, Suite 105, North York, ON M2R 1M6 (<a href="' + CONFIRM.mapsUrl + '" style="color:#0F7A50;font-weight:700;">Google Map</a>)</p>' +
  h('Parking') +
  '<p style="margin:0 0 14px 0;">There is limited parking at the rear of the building. Street parking is also available on Glenborough Park Crescent. See the parking map below.</p>' +
  '</td></tr>' +
  '<tr><td style="padding:0 36px 24px 36px;">' +
  '<img src="' + CONFIRM.parkingMapUrl + '" width="528" alt="Parking map: limited free parking behind the building, free street parking on Glenborough Park Crescent, then walk around to the front door on Finch Ave W." style="display:block;border:2px solid #2C2230;border-radius:16px;width:100%;max-width:528px;height:auto;">' +
  '</td></tr>' +
  '<tr><td style="padding:0 36px 8px 36px;' + F + 'font-size:16px;line-height:1.6;color:#2C2230;">' +
  h('Washroom') +
  '<p style="' + P + '">There is no washroom inside the studio. Washrooms are located on the second floor of the building (a key is available in our class), so please make sure your little one visits the bathroom before class begins.</p>' +
  h('Drop-off') +
  '<p style="' + P + '">Our classes are designed as drop-off classes, as we find that children often settle in and engage more quickly once they have a chance to explore independently. However, we understand that starting something new can be a big transition! Parents are welcome to stay for the first couple of classes if it helps their child feel more comfortable. We will work together to make the transition a positive one and will take great care of your little one throughout the class.</p>' +
  h('What to bring') +
  '<p style="margin:0 0 24px 0;">Please send your child with a labeled water bottle. No other items are required for class.</p>' +
  '<p style="' + P + '">If you have any questions before the first class, feel free to reach out via <a href="mailto:' + SETTINGS.etransferEmail + '" style="color:#0F7A50;font-weight:700;">email</a> or <a href="https://www.instagram.com/kenchahouse/" style="color:#0F7A50;font-weight:700;">Instagram DM</a>. We can’t wait to see you!</p>' +
  '<p style="margin:0 0 32px 0;">Warm regards,<br><span style="' + D + 'font-size:18px;font-weight:600;color:#7D3F66;">Kay from Kencha House</span></p>' +
  '</td></tr>' +

  // footer
  '<tr><td align="center" bgcolor="#2C2230" style="background-color:#2C2230;padding:28px 32px;border-radius:0 0 14px 14px;' + F + 'font-size:14px;line-height:1.6;color:#FBF6F1;">' +
  '<p style="margin:0 0 4px 0;' + D + 'font-size:14px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:#FFD97A;">Kencha House</p>' +
  '<p style="margin:0 0 16px 0;color:#FBF6F1;">222 Finch Ave W, Ste 105, North York, ON M2R 1M6</p>' +
  '<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center"><tr>' +
  '<td valign="middle" style="padding-right:8px;"><a href="https://www.instagram.com/kenchahouse/" style="text-decoration:none;"><img src="' + CONFIRM.instagramIconUrl + '" width="26" height="26" alt="Instagram" style="display:block;border:0;width:26px;height:26px;"></a></td>' +
  '<td valign="middle"><a href="https://www.instagram.com/kenchahouse/" style="' + F + 'font-size:14px;font-weight:700;color:#FBF6F1;text-decoration:none;">@kenchahouse</a></td>' +
  '<td valign="middle" style="padding:0 10px;color:#C08FAE;">&#183;</td>' +
  '<td valign="middle"><a href="https://kenchahouse.ca/" style="' + F + 'font-size:14px;font-weight:700;color:#FBF6F1;text-decoration:none;">kenchahouse.ca</a></td>' +
  '</tr></table></td></tr>' +
  '</table></td></tr></table></body></html>';
}

/** Run from the editor to put a sample "spot confirmed" email in your Gmail Drafts. */
function draftConfirmTest() {
  var id = Object.keys(CLASSES)[0], cls = CLASSES[id], slotId = Object.keys(cls.slots)[0];
  var html = confirmEmailHtml_({ child: 'Sample', className: cls.name, slot: cls.slots[slotId].label, firstDay: niceDate_(cls.firstClass), dates: cls.dates });
  GmailApp.createDraft(SETTINGS.notifyEmail, "[TEST] You're confirmed! " + cls.name + ' starts ' + niceDate_(cls.firstClass),
    stripHtml_(html), { htmlBody: html, name: CONFIRM.senderName, replyTo: SETTINGS.etransferEmail });
  console.log('Sample draft created. Open Gmail > Drafts.');
}

function card_(inner) {
  return '<div style="font-family:Nunito,Arial,sans-serif;color:#2C2230;background:#FBF6F1;padding:24px">' +
    '<div style="max-width:560px;margin:0 auto;background:#fff;border:2px solid #EADDE4;border-radius:24px;padding:24px 28px;font-size:16px;line-height:1.55">' +
    '<p style="font-family:Fredoka,Arial,sans-serif;font-weight:600;font-size:26px;line-height:.9;margin:0 0 16px">kencha<br>house</p>' +
    inner + '</div></div>';
}

function esc_(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function stripHtml_(h) {
  return h.replace(/<head[\s\S]*?<\/head>/i, '').replace(/<div style="display:none[\s\S]*?<\/div>/i, '')
    .replace(/<a [^>]*href="(https?:[^"]+)"[^>]*>([^<]+)<\/a>/g, '$2 ($1)').replace(/&#183;/g, '|')
    .replace(/<\/td>/g, ' ').replace(/<br>/g, '\n').replace(/<\/(p|div|tr)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\n{3,}/g, '\n\n').trim();
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
