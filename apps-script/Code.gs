/**
 * Rohaan Constructions — website leads → Google Sheets
 * Setup steps: see README.md → "Connect the lead form to Google Sheets".
 *
 * Changes from the original spec version:
 *  - isDuplicate_ handles the Timestamp cell as a Date (Sheets converts "yyyy-MM-dd HH:mm:ss" text into a date).
 *  - done_ shows a visible "Continue" link with target="_top" because Apps Script pages run in a sandboxed
 *    iframe: a script redirect is not reliable there, and with JavaScript disabled only the link works.
 *  - Optional helpers at the bottom: setupSheet() adds the Status dropdown and colours; dailySummary() for a 9 AM email.
 */
const SHEET_NAME = 'Leads';
const SITE_URL = 'https://www.rohaanconstructions.com'; // TODO set final domain
const NOTIFY_EMAIL = 'sales@rohaanconstructions.com';
const HEADERS = ['Timestamp','Name','Phone','Project','BHK','Budget','Consent','UTM Source','UTM Medium','UTM Campaign','UTM Term','UTM Content','GCLID','FBCLID','Landing Page','Page URL','Referrer','Device','Status','Assigned To','Notes'];
const STATUSES = ['New','Duplicate','Called','Site Visit Booked','Negotiation','Booked','Not Interested'];

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const p = (e && e.parameter) || {};
    if (p.website) return done_(p); // honeypot
    const phone = String(p.phone || '').replace(/\D/g, '').replace(/^(91|0)/, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(phone) || !p.name) return done_(p);
    const sh = getSheet_();
    // De-duplicate: same phone + project within 24h is flagged, not dropped
    const dup = isDuplicate_(sh, phone, p.project);
    sh.appendRow([
      Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm:ss'),
      clean_(p.name), "'" + phone, clean_(p.project), clean_(p.bhk), clean_(p.budget), p.consent ? 'Yes' : 'No',
      clean_(p.utm_source), clean_(p.utm_medium), clean_(p.utm_campaign), clean_(p.utm_term), clean_(p.utm_content),
      clean_(p.gclid), clean_(p.fbclid), clean_(p.landing_page), clean_(p.page_url), clean_(p.referrer), clean_(p.device),
      dup ? 'Duplicate' : 'New', '', ''
    ]);
    if (!dup && NOTIFY_EMAIL) {
      MailApp.sendEmail(NOTIFY_EMAIL, 'New lead: ' + clean_(p.name) + ' – ' + (clean_(p.project) || 'General'),
        'Name: ' + clean_(p.name) + '\nPhone: +91 ' + phone + '\nProject: ' + clean_(p.project) + '\nBHK: ' + clean_(p.bhk) +
        '\nBudget: ' + clean_(p.budget) + '\nSource: ' + clean_(p.utm_source) + ' / ' + clean_(p.utm_campaign) + '\nCall: tel:+91' + phone);
    }
    return done_(p);
  } finally { lock.releaseLock(); }
}

function doGet() { return ContentService.createTextOutput('OK'); }

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) { sh.appendRow(HEADERS); sh.setFrozenRows(1); sh.getRange(1,1,1,HEADERS.length).setFontWeight('bold'); }
  return sh;
}

function isDuplicate_(sh, phone, project) {
  const last = sh.getLastRow(); if (last < 2) return false;
  const n = Math.min(200, last - 1);
  const rows = sh.getRange(last - n + 1, 1, n, 4).getValues();
  const cutoff = Date.now() - 24 * 3600 * 1000;
  return rows.some(function (r) {
    const t = r[0] instanceof Date ? r[0].getTime() : new Date(String(r[0]).replace(' ', 'T') + '+05:30').getTime();
    return String(r[2]).replace(/\D/g, '').slice(-10) === phone && String(r[3]) === String(project || '') && t > cutoff;
  });
}

// Prevent formula injection in Sheets
function clean_(v) { v = String(v || '').trim().slice(0, 300); return /^[=+\-@]/.test(v) ? "'" + v : v; }

// For the no-JS fallback: send the browser to the thank-you page
function done_(p) {
  const url = SITE_URL + '/thank-you/?p=' + encodeURIComponent(p.project || '');
  const safe = url.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const html =
    '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<div style="font:16px/1.5 Arial,sans-serif;text-align:center;padding:48px 16px">' +
    '<p style="font-size:22px;margin:0 0 16px">Thank you! We have your details.</p>' +
    '<a href="' + safe + '" target="_top" style="display:inline-block;background:#B5652E;color:#fff;padding:14px 24px;border-radius:10px;text-decoration:none;font-weight:bold">Continue</a></div>' +
    '<script>try{window.top.location.href=' + JSON.stringify(url) + '}catch(e){}</script>';
  return HtmlService.createHtmlOutput(html).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/* ---------- Optional: run once from the editor (Run → setupSheet) ---------- */
function setupSheet() {
  const sh = getSheet_();
  const col = HEADERS.indexOf('Status') + 1;
  const range = sh.getRange(2, col, sh.getMaxRows() - 1, 1);
  range.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).build());
  const rules = sh.getConditionalFormatRules().concat([
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('New').setBackground('#D7F0DF').setRanges([range]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Duplicate').setBackground('#E5E5E5').setFontColor('#666666').setRanges([range]).build(),
  ]);
  sh.setConditionalFormatRules(rules);
}

/* ---------- Optional: daily 9 AM summary. Run createDailyTrigger() once. ---------- */
function createDailyTrigger() {
  ScriptApp.newTrigger('dailySummary').timeBased().atHour(9).everyDays(1).inTimezone('Asia/Kolkata').create();
}
function dailySummary() {
  const sh = getSheet_();
  const last = sh.getLastRow(); if (last < 2) return;
  const rows = sh.getRange(2, 1, last - 1, HEADERS.length).getValues();
  const since = Date.now() - 24 * 3600 * 1000;
  const recent = rows.filter(function (r) {
    const t = r[0] instanceof Date ? r[0].getTime() : new Date(String(r[0]).replace(' ', 'T') + '+05:30').getTime();
    return t > since && r[18] !== 'Duplicate';
  });
  const body = recent.length
    ? recent.map(function (r) { return r[1] + ' | +91 ' + r[2] + ' | ' + (r[3] || 'General') + ' | ' + (r[7] || 'direct'); }).join('\n')
    : 'No new leads in the last 24 hours.';
  MailApp.sendEmail(NOTIFY_EMAIL, 'Rohaan leads, last 24h: ' + recent.length, body + '\n\n' + SpreadsheetApp.getActiveSpreadsheet().getUrl());
}
