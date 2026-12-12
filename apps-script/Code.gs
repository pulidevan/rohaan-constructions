/**
 * Basic multi-site CRM on Google Sheets.
 *
 * One spreadsheet holds the leads from every website and from the ElevenLabs voice agent.
 * Each lead is tagged with the site it came from and its channel (Web form, Voice agent, Manual).
 *
 * Tabs (created by setupCRM):
 *   Leads      one row per enquiry. The team edits Status, Assigned To, Next Follow-up, Last Contacted and Notes.
 *   Sites      every site that sends leads, and who gets the email alert for it. New sites are added automatically.
 *   Dashboard  counts by site, status and channel, and leads due for follow-up today.
 *
 * Setup (once): see README.md → "CRM (Google Sheets)".
 *   1. Create a Google Sheet, then Extensions → Apps Script, paste this file, save.
 *   2. Run setupCRM once (it asks for permissions) — it builds the tabs and prints the voice-agent key in the log.
 *   3. Deploy → New deployment → Web app → Execute as: Me, Who has access: Anyone → copy the /exec URL.
 *   4. Put that URL in each site's config (Rohaan: src/content/site.json → crm_endpoint).
 *
 * Endpoints (all POST to the same /exec URL):
 *   Website forms:  form-encoded fields name, phone, project, bhk, budget, site, page_url, referrer, utm_*, website (honeypot).
 *   Voice agent:    JSON body {name, phone, project, bhk, budget, visit_time, lead_quality, summary, site} with ?key=CRM_KEY.
 *                   Also accepts an ElevenLabs post-call webhook body (type "post_call_transcription") with ?key=CRM_KEY.
 */

const TZ = 'Asia/Kolkata';
const LEADS = 'Leads', SITES = 'Sites', DASH = 'Dashboard', USERS = 'Users';
const USER_HEADERS = ['Username', 'Name', 'Role', 'Sites', 'Active', 'Last Login', 'Password Hash', 'Salt'];
const HEADERS = ['Lead ID', 'Created', 'Site', 'Channel', 'Name', 'Phone', 'Project', 'BHK', 'Budget', 'Visit / Call-back',
  'Lead Quality', 'Summary', 'UTM Source', 'UTM Medium', 'UTM Campaign', 'Page URL', 'Referrer',
  'Status', 'Assigned To', 'Next Follow-up', 'Last Contacted', 'Notes', 'Duplicate Of'];
const SITE_HEADERS = ['Site', 'Brand', 'Notify Email', 'Active', 'First Lead', 'Notes'];
const STATUSES = ['New', 'Duplicate', 'Contacted', 'Site Visit Booked', 'Negotiation', 'Booked', 'Not Interested', 'Junk'];
const CHANNELS = ['Web form', 'Voice agent', 'WhatsApp', 'Phone call', 'Walk-in', 'Manual'];
const QUALITY = ['hot', 'warm', 'cold', 'not_a_lead'];
const SEED_SITES = [
  ['rohan.puli.dev', 'Rohaan Constructions', '', 'Yes', '', 'Live site'],
  ['pulidevan.github.io', 'Rohaan Constructions', '', 'Yes', '', 'Staging (test leads)'],
  ['www.rohaanconstructions.com', 'Rohaan Constructions', '', 'Yes', '', 'Final domain'],
  ['voice-rohaan', 'Rohaan Constructions', '', 'Yes', '', 'ElevenLabs Tamil agent (Janani)'],
];
const col = (name) => HEADERS.indexOf(name) + 1;

/* ------------------------------------------------------------------ intake */

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const lead = parse_(e);
    if (!lead) return reply_(e, { ok: true }); // spam or invalid: answer OK, store nothing
    const id = save_(lead);
    return reply_(e, { ok: true, id: id });
  } catch (err) {
    console.error(err);
    return reply_(e, { ok: false });
  } finally {
    lock.releaseLock();
  }
}

/** GET /exec → the CRM login page. GET /exec?health=1 → "CRM OK". */
function doGet(e) {
  if (e && e.parameter && e.parameter.health) return ContentService.createTextOutput('CRM OK');
  return HtmlService.createHtmlOutput(appHtml_())
    .setTitle('Leads CRM')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

/** Turns a request into a lead object, or null to ignore it. */
function parse_(e) {
  const q = (e && e.parameter) || {};
  const raw = e && e.postData && e.postData.contents;
  const isJson = e && e.postData && /json/i.test(e.postData.type || '');
  let p = q, channel = 'Web form';

  if (isJson && raw) {
    // JSON is only accepted from our own systems (voice agent), which pass ?key=
    if (!q.key || q.key !== PropertiesService.getScriptProperties().getProperty('CRM_KEY')) return null;
    const body = JSON.parse(raw);
    if (body.type === 'post_call_transcription' && body.data) {
      const a = body.data.analysis || {}, d = a.data_collection_results || {};
      const v = (k) => (d[k] && d[k].value != null ? String(d[k].value) : '');
      p = { name: v('name'), phone: v('phone'), project: v('project'), bhk: v('bhk'), budget: v('budget'),
        visit_time: v('visit_time'), lead_quality: v('lead_quality'),
        summary: v('summary') || a.transcript_summary || '', site: q.site || 'voice-rohaan',
        page_url: 'elevenlabs:' + (body.data.conversation_id || '') };
    } else {
      p = body;
      if (!p.site) p.site = q.site || 'voice-rohaan';
    }
    channel = p.channel || 'Voice agent';
  } else if (p.website) {
    return null; // honeypot filled
  }

  const phone = String(p.phone || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '').slice(-10);
  if (!/^[6-9]\d{9}$/.test(phone)) return null;
  if (!String(p.name || '').trim() && channel === 'Web form') return null;
  if (p.lead_quality === 'not_a_lead') return null;

  return {
    site: siteOf_(p), channel: CHANNELS.indexOf(channel) >= 0 ? channel : 'Manual',
    name: p.name, phone: phone, project: p.project, bhk: p.bhk, budget: p.budget,
    visit: p.visit_time, quality: p.lead_quality, summary: p.summary,
    utm_source: p.utm_source, utm_medium: p.utm_medium, utm_campaign: p.utm_campaign,
    page_url: p.page_url, referrer: p.referrer, return_url: p.return_url,
  };
}

function siteOf_(p) {
  if (p.site) return String(p.site).toLowerCase().slice(0, 80);
  try { return String(p.page_url || '').match(/^https?:\/\/([^\/?#]+)/i)[1].toLowerCase(); } catch (e) { return 'unknown'; }
}

function save_(l) {
  const sh = sheet_(LEADS);
  const dupOf = findDuplicate_(sh, l.phone, l.site);
  const id = 'L' + Utilities.formatDate(new Date(), TZ, 'yyMMdd') + '-' + Math.random().toString(36).slice(2, 6).toUpperCase();
  const row = {};
  row['Lead ID'] = id;
  row['Created'] = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm');
  row['Site'] = l.site; row['Channel'] = l.channel;
  row['Name'] = clean_(l.name); row['Phone'] = "'" + l.phone;
  row['Project'] = clean_(l.project); row['BHK'] = clean_(l.bhk); row['Budget'] = clean_(l.budget);
  row['Visit / Call-back'] = clean_(l.visit);
  row['Lead Quality'] = QUALITY.indexOf(l.quality) >= 0 ? l.quality : '';
  row['Summary'] = clean_(l.summary, 600);
  row['UTM Source'] = clean_(l.utm_source); row['UTM Medium'] = clean_(l.utm_medium); row['UTM Campaign'] = clean_(l.utm_campaign);
  row['Page URL'] = clean_(l.page_url); row['Referrer'] = clean_(l.referrer);
  row['Status'] = dupOf ? 'Duplicate' : 'New';
  row['Duplicate Of'] = dupOf || '';
  sh.appendRow(HEADERS.map((h) => (row[h] != null ? row[h] : '')));

  const site = registerSite_(l.site);
  if (!dupOf && site.email) notify_(site, row);
  return id;
}

/** Same phone on the same site in the last 24 hours → flagged as a duplicate of the first lead, not dropped. */
function findDuplicate_(sh, phone, site) {
  const last = sh.getLastRow(); if (last < 2) return '';
  const n = Math.min(300, last - 1);
  const rows = sh.getRange(last - n + 1, 1, n, col('Phone')).getValues();
  const cutoff = Date.now() - 24 * 3600 * 1000;
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    const t = r[1] instanceof Date ? r[1].getTime() : new Date(String(r[1]).replace(' ', 'T') + ':00+05:30').getTime();
    if (t < cutoff) break;
    if (String(r[col('Phone') - 1]).replace(/\D/g, '').slice(-10) === phone && r[col('Site') - 1] === site) return r[0];
  }
  return '';
}

function registerSite_(site) {
  const sh = sheet_(SITES);
  const data = sh.getDataRange().getValues();
  for (let i = 1; i < data.length; i++) {
    if (String(data[i][0]).toLowerCase() === site) {
      if (!data[i][4]) sh.getRange(i + 1, 5).setValue(Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'));
      return { site: site, brand: data[i][1], email: data[i][3] === 'No' ? '' : data[i][2] };
    }
  }
  sh.appendRow([site, '', '', 'Yes', Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'), 'Added automatically']);
  return { site: site, brand: '', email: '' };
}

function notify_(site, r) {
  const phone = String(r['Phone']).replace(/\D/g, '');
  const subject = 'New lead: ' + r['Name'] + ' – ' + (r['Project'] || 'General') + ' (' + (site.brand || site.site) + ')';
  const body = ['Name: ' + r['Name'], 'Phone: +91 ' + phone, 'Project: ' + r['Project'], 'BHK: ' + r['BHK'],
    'Budget: ' + r['Budget'], r['Visit / Call-back'] ? 'Visit / call-back: ' + r['Visit / Call-back'] : '',
    r['Summary'] ? 'Summary: ' + r['Summary'] : '', 'Site: ' + r['Site'] + ' · ' + r['Channel'],
    'Call: tel:+91' + phone, '', SpreadsheetApp.getActiveSpreadsheet().getUrl()].filter(String).join('\n');
  MailApp.sendEmail(site.email, subject, body);
}

/** Prevents formula injection and trims long text. */
function clean_(v, max) { v = String(v == null ? '' : v).trim().slice(0, max || 300); return /^[=+\-@]/.test(v) ? "'" + v : v; }

function reply_(e, obj) {
  const p = (e && e.parameter) || {};
  // No-JS website form: send the visitor back to the site's thank-you page.
  if (p.return_url && /^https:\/\//.test(p.return_url)) {
    const url = String(p.return_url).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    return HtmlService.createHtmlOutput(
      '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<div style="font:16px/1.5 Arial,sans-serif;text-align:center;padding:48px 16px">' +
      '<p style="font-size:22px;margin:0 0 16px">Thank you! We have your details.</p>' +
      '<a href="' + url + '" target="_top" style="display:inline-block;background:#B5652E;color:#fff;padding:14px 24px;border-radius:999px;text-decoration:none;font-weight:bold">Continue</a></div>'
    ).setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  }
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  const headers = name === LEADS ? HEADERS : name === SITES ? SITE_HEADERS : name === USERS ? USER_HEADERS : null;
  if (headers && sh.getLastRow() === 0) {
    sh.appendRow(headers); sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#2B1E16').setFontColor('#FFFFFF');
  }
  return sh;
}

/* ------------------------------------------------------------------ setup (run once from the editor) */

function setupCRM() {
  requireOwner_();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ss.setSpreadsheetTimeZone(TZ);
  const leads = sheet_(LEADS), sites = sheet_(SITES);

  if (sites.getLastRow() < 2) SEED_SITES.forEach((r) => sites.appendRow(r));
  sites.getRange(2, 4, sites.getMaxRows() - 1, 1)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['Yes', 'No'], true).build());

  const rows = leads.getMaxRows() - 1;
  const list = (name, values) => leads.getRange(2, col(name), rows, 1)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(values, true).setAllowInvalid(false).build());
  list('Status', STATUSES); list('Channel', CHANNELS); list('Lead Quality', QUALITY.concat(['']));
  leads.getRange(2, col('Next Follow-up'), rows, 2)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireDate().build()).setNumberFormat('yyyy-mm-dd');
  leads.getRange(2, col('Phone'), rows, 1).setNumberFormat('@');

  const st = leads.getRange(2, col('Status'), rows, 1);
  const fu = leads.getRange(2, col('Next Follow-up'), rows, 1);
  const L = String.fromCharCode(64 + col('Next Follow-up')), S = String.fromCharCode(64 + col('Status'));
  const colour = (text, bg, fg) => SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(text).setBackground(bg).setFontColor(fg || '#000000').setRanges([st]).build();
  leads.setConditionalFormatRules([
    colour('New', '#D7F0DF'), colour('Duplicate', '#E5E5E5', '#666666'), colour('Site Visit Booked', '#FFF1C2'),
    colour('Booked', '#B5E3C4'), colour('Not Interested', '#F6D5D1'), colour('Junk', '#EEEEEE', '#999999'),
    SpreadsheetApp.newConditionalFormatRule()
      .whenFormulaSatisfied('=AND($' + L + '2<>"",$' + L + '2<=TODAY(),NOT(REGEXMATCH($' + S + '2,"Booked|Not Interested|Junk|Duplicate")))')
      .setBackground('#FDE2C8').setRanges([fu]).build(),
  ]);
  leads.setColumnWidth(col('Summary'), 320); leads.setColumnWidth(col('Notes'), 260);
  if (!leads.getFilter()) leads.getRange(1, 1, leads.getMaxRows(), HEADERS.length).createFilter();

  const users = sheet_(USERS);
  users.getRange(2, 3, users.getMaxRows() - 1, 1)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['admin', 'agent'], true).build());
  users.getRange(2, 5, users.getMaxRows() - 1, 1)
    .setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['Yes', 'No'], true).build());
  users.hideColumns(7, 2); // password hash and salt

  buildDashboard_();

  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('CRM_KEY')) props.setProperty('CRM_KEY', Utilities.getUuid().replace(/-/g, ''));
  console.log('Voice-agent key (add ?key=… to the web-app URL for the agent): ' + props.getProperty('CRM_KEY'));
}

function buildDashboard_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const d = ss.getSheetByName(DASH) || ss.insertSheet(DASH, 0);
  d.clear();
  const c = (name) => String.fromCharCode(64 + col(name));
  const R = (name) => LEADS + '!' + c(name) + '2:' + c(name);
  d.getRange('A1').setValue('CRM dashboard').setFontSize(16).setFontWeight('bold');
  d.getRange('A3:B3').setValues([['Total leads', '=COUNTA(' + R('Lead ID') + ')']]);
  d.getRange('A4:B4').setValues([['New (not yet contacted)', '=COUNTIF(' + R('Status') + ',"New")']]);
  d.getRange('A5:B5').setValues([['Follow-ups due today or overdue',
    '=COUNTIFS(' + R('Next Follow-up') + ',"<="&TODAY(),' + R('Status') + ',"<>Booked",' + R('Status') + ',"<>Not Interested",' + R('Status') + ',"<>Junk")']]);
  d.getRange('A6:B6').setValues([['Leads in the last 7 days',
    '=COUNTIF(' + R('Created') + ',">="&(TODAY()-6))']]);
  d.getRange('A3:A6').setFontWeight('bold');

  d.getRange('A8').setValue('By site').setFontWeight('bold');
  d.getRange('A9').setFormula('=IFERROR(QUERY(' + LEADS + '!A1:W,"select ' + c('Site') + ', count(' + c('Lead ID') + ') where ' + c('Lead ID') + ' is not null group by ' + c('Site') + ' order by count(' + c('Lead ID') + ') desc label count(' + c('Lead ID') + ') \'Leads\'",1),"No leads yet")');
  d.getRange('D8').setValue('By status').setFontWeight('bold');
  d.getRange('D9').setFormula('=IFERROR(QUERY(' + LEADS + '!A1:W,"select ' + c('Status') + ', count(' + c('Lead ID') + ') where ' + c('Lead ID') + ' is not null group by ' + c('Status') + ' label count(' + c('Lead ID') + ') \'Leads\'",1),"")');
  d.getRange('G8').setValue('By channel').setFontWeight('bold');
  d.getRange('G9').setFormula('=IFERROR(QUERY(' + LEADS + '!A1:W,"select ' + c('Channel') + ', count(' + c('Lead ID') + ') where ' + c('Lead ID') + ' is not null group by ' + c('Channel') + ' label count(' + c('Lead ID') + ') \'Leads\'",1),"")');
  d.getRange('A22').setValue('Follow-ups due').setFontWeight('bold');
  d.getRange('A23').setFormula('=IFERROR(QUERY(' + LEADS + '!A1:W,"select ' + [c('Lead ID'), c('Site'), c('Name'), c('Phone'), c('Project'), c('Status'), c('Assigned To'), c('Next Follow-up')].join(', ') +
    ' where ' + c('Next Follow-up') + ' <= date \'"&TEXT(TODAY(),"yyyy-mm-dd")&"\' and not ' + c('Status') + ' matches \'Booked|Not Interested|Junk|Duplicate\' order by ' + c('Next Follow-up') + '",1),"Nothing due")');
  d.setColumnWidth(1, 240);
}

/* ------------------------------------------------------------------ optional: daily 9 AM summary per site */

function createDailyTrigger() {
  requireOwner_();
  ScriptApp.newTrigger('dailySummary').timeBased().atHour(9).everyDays(1).inTimezone(TZ).create();
}

function dailySummary(e) {
  // Runs from the 9 AM trigger (or the editor); refuses calls from web visitors.
  const fromTrigger = e && e.triggerUid && ScriptApp.getProjectTriggers().some((t) => t.getUniqueId() === String(e.triggerUid));
  if (!fromTrigger) requireOwner_();
  const sh = sheet_(LEADS); const last = sh.getLastRow(); if (last < 2) return;
  const rows = sh.getRange(2, 1, last - 1, HEADERS.length).getValues();
  const since = Date.now() - 24 * 3600 * 1000;
  const sites = sheet_(SITES).getDataRange().getValues().slice(1);
  sites.forEach(function (s) {
    if (!s[2] || s[3] === 'No') return;
    const recent = rows.filter(function (r) {
      const t = r[1] instanceof Date ? r[1].getTime() : new Date(String(r[1]).replace(' ', 'T') + ':00+05:30').getTime();
      return t > since && r[col('Site') - 1] === s[0] && r[col('Status') - 1] !== 'Duplicate';
    });
    if (!recent.length) return;
    const body = recent.map(function (r) {
      return r[col('Name') - 1] + ' | +91 ' + r[col('Phone') - 1] + ' | ' + (r[col('Project') - 1] || 'General') + ' | ' + r[col('Channel') - 1];
    }).join('\n');
    MailApp.sendEmail(s[2], (s[1] || s[0]) + ' leads, last 24h: ' + recent.length, body + '\n\n' + SpreadsheetApp.getActiveSpreadsheet().getUrl());
  });
}

/* ------------------------------------------------------------------ CRM login and web app */
/*
 * The web app URL (/exec) opens a login page. Users are rows in the Users tab:
 *   Role  admin = sees every site; agent = sees only the sites listed in Sites (comma-separated, or * for all).
 *   Active  No = cannot log in.
 * Add a user or reset a password from the sheet: CRM menu → Add user / reset password.
 * Passwords are stored as salted SHA-256 hashes (hidden columns), never in plain text.
 * Sessions last 6 hours. 5 wrong passwords lock that username for 15 minutes.
 */

const SESSION_SECS = 6 * 3600;
const EDITABLE = ['Status', 'Assigned To', 'Next Follow-up', 'Last Contacted', 'Notes'];

/** Blocks anonymous web visitors from calling owner-only functions through the web app. */
function requireOwner_() {
  const active = Session.getActiveUser().getEmail();
  if (!active || active !== Session.getEffectiveUser().getEmail()) throw new Error('Owner only');
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('CRM')
    .addItem('Add user / reset password', 'menuAddUser')
    .addItem('Open CRM web app', 'menuOpenApp')
    .addToUi();
}

function menuAddUser() {
  requireOwner_();
  const ui = SpreadsheetApp.getUi();
  const u = ui.prompt('Add user / reset password', 'Username (letters, numbers, dot or dash):', ui.ButtonSet.OK_CANCEL);
  if (u.getSelectedButton() !== ui.Button.OK) return;
  const username = u.getResponseText().trim().toLowerCase();
  if (!/^[a-z0-9.\-]{3,40}$/.test(username)) return ui.alert('Use 3–40 letters, numbers, dots or dashes.');
  const pw = ui.prompt('Password for ' + username, 'At least 8 characters. Share it with the user privately.', ui.ButtonSet.OK_CANCEL);
  if (pw.getSelectedButton() !== ui.Button.OK) return;
  const password = pw.getResponseText();
  if (password.length < 8) return ui.alert('The password must be at least 8 characters.');

  const sh = sheet_(USERS);
  const salt = Utilities.getUuid();
  const hash = hash_(password, salt);
  const row = findUserRow_(sh, username);
  if (row) {
    sh.getRange(row, 7, 1, 2).setValues([[hash, salt]]);
    ui.alert('Password reset for ' + username + '.');
  } else {
    const first = sh.getLastRow() < 2;
    sh.appendRow([username, '', first ? 'admin' : 'agent', first ? '*' : '', 'Yes', '', hash, salt]);
    ui.alert('Added ' + username + (first ? ' as admin (all sites).' : ' as agent. Set their Sites column (e.g. rohan.puli.dev) in the Users tab.'));
  }
}

function menuOpenApp() {
  requireOwner_();
  const url = ScriptApp.getService().getUrl();
  SpreadsheetApp.getUi().alert(url ? 'CRM web app: ' + url : 'Deploy the web app first (Deploy → New deployment → Web app).');
}

function hash_(password, salt) {
  let h = salt + ':' + password;
  for (let i = 0; i < 2000; i++) {
    h = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, h, Utilities.Charset.UTF_8));
  }
  return h;
}

function findUserRow_(sh, username) {
  const last = sh.getLastRow(); if (last < 2) return 0;
  const names = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = 0; i < names.length; i++) if (String(names[i][0]).toLowerCase() === username) return i + 2;
  return 0;
}

/** Called from the login page. Returns {token, name, role} or {error}. */
function login(username, password) {
  username = String(username || '').trim().toLowerCase();
  const cache = CacheService.getScriptCache();
  const failKey = 'fail:' + username;
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= 5) return { error: 'Too many attempts. Try again in 15 minutes.' };

  const sh = sheet_(USERS);
  const row = findUserRow_(sh, username);
  const u = row ? sh.getRange(row, 1, 1, USER_HEADERS.length).getValues()[0] : null;
  const ok = u && u[4] !== 'No' && u[6] && hash_(String(password || ''), u[7]) === u[6];
  if (!ok) {
    cache.put(failKey, String(fails + 1), 900);
    return { error: 'Wrong username or password.' };
  }
  cache.remove(failKey);
  sh.getRange(row, 6).setValue(Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm'));
  const token = Utilities.getUuid() + Utilities.getUuid();
  cache.put('sess:' + token, JSON.stringify({ u: username }), SESSION_SECS);
  return { token: token, name: u[1] || username, role: u[2] };
}

function logout(token) { CacheService.getScriptCache().remove('sess:' + token); return true; }

/** Resolves a session to the user's current permissions (re-read every call, so changes apply at once). */
function session_(token) {
  const raw = token && CacheService.getScriptCache().get('sess:' + token);
  if (!raw) throw new Error('SESSION_EXPIRED');
  const username = JSON.parse(raw).u;
  const sh = sheet_(USERS);
  const row = findUserRow_(sh, username);
  const u = row && sh.getRange(row, 1, 1, USER_HEADERS.length).getValues()[0];
  if (!u || u[4] === 'No') throw new Error('SESSION_EXPIRED');
  const all = u[2] === 'admin' || String(u[3]).trim() === '*';
  const sites = String(u[3]).split(',').map((x) => x.trim().toLowerCase()).filter(String);
  return { username: username, name: u[1] || username, role: u[2], canSee: (site) => all || sites.indexOf(String(site).toLowerCase()) >= 0 };
}

/** Leads the user may see, newest first (up to 2000), plus the option lists for the page. */
function listLeads(token) {
  const s = session_(token);
  const sh = sheet_(LEADS);
  const last = sh.getLastRow();
  const out = [];
  if (last >= 2) {
    const n = Math.min(2000, last - 1);
    const values = sh.getRange(last - n + 1, 1, n, HEADERS.length).getDisplayValues();
    for (let i = values.length - 1; i >= 0; i--) {
      const r = values[i];
      if (!r[0] || !s.canSee(r[col('Site') - 1])) continue;
      const o = {};
      HEADERS.forEach((h, j) => { o[h] = r[j]; });
      out.push(o);
    }
  }
  return { user: { name: s.name, role: s.role }, leads: out, statuses: STATUSES };
}

/** Saves the team's edits to one lead. Only the follow-up columns can change. */
function updateLead(token, leadId, changes) {
  const s = session_(token);
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const sh = sheet_(LEADS);
    const hit = sh.getRange(2, 1, Math.max(1, sh.getLastRow() - 1), 1).createTextFinder(String(leadId)).matchEntireCell(true).findNext();
    if (!hit) throw new Error('Lead not found');
    const row = hit.getRow();
    if (!s.canSee(sh.getRange(row, col('Site')).getValue())) throw new Error('Not allowed');
    Object.keys(changes || {}).forEach((k) => {
      if (EDITABLE.indexOf(k) < 0) return;
      let v = changes[k];
      if (k === 'Status' && STATUSES.indexOf(v) < 0) return;
      if (k === 'Next Follow-up' || k === 'Last Contacted') {
        v = /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? new Date(v + 'T00:00:00+05:30') : '';
      } else {
        v = clean_(v, k === 'Notes' ? 2000 : 100);
      }
      sh.getRange(row, col(k)).setValue(v);
    });
    if (changes && changes.Status && !changes['Last Contacted'] && changes.Status !== 'New') {
      sh.getRange(row, col('Last Contacted')).setValue(new Date());
    }
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function appHtml_() {
  return `<!doctype html><html><head><meta charset="utf-8"><base target="_top">
<style>
:root{--ink:#2B1E16;--accent:#B5652E;--accent-d:#8C4A1E;--bg:#F7F2EC;--line:#E4D9CC;--card:#fff}
*{box-sizing:border-box}body{margin:0;font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--ink);background:var(--bg)}
button,input,select,textarea{font:inherit}
.btn{min-height:42px;padding:8px 18px;border-radius:999px;border:0;background:var(--accent-d);color:#fff;font-weight:600;cursor:pointer}
.btn--ghost{background:transparent;color:var(--ink);border:1.5px solid var(--line)}
.field{width:100%;min-height:42px;padding:8px 12px;border:1.5px solid var(--line);border-radius:10px;background:#fff}
#login{max-width:360px;margin:12vh auto;background:var(--card);padding:28px;border-radius:16px;box-shadow:0 8px 30px rgb(43 30 22/.08)}
#login h1{margin:0 0 4px;font-size:22px}#login p{margin:0 0 18px;color:#6b5a4e}
#login label{display:block;font-weight:600;margin:12px 0 6px}#login .btn{width:100%;margin-top:18px}
.err{color:#9B1C12;font-weight:600;min-height:22px;margin-top:10px}
header{display:flex;gap:12px;align-items:center;justify-content:space-between;padding:12px 18px;background:var(--ink);color:#fff;position:sticky;top:0;z-index:5}
header b{font-size:17px}header .btn--ghost{color:#fff;border-color:rgb(255 255 255/.35);min-height:36px}
.bar{display:flex;flex-wrap:wrap;gap:8px;padding:12px 18px}.bar .field{width:auto;flex:1 1 160px}
.stats{display:flex;flex-wrap:wrap;gap:8px;padding:0 18px 8px}.stat{background:#fff;border-radius:12px;padding:8px 14px;font-size:13px}.stat b{font-size:18px;display:block}
.list{display:grid;gap:10px;padding:6px 18px 40px}
.lead{background:#fff;border-radius:14px;padding:14px;display:grid;gap:8px;border-left:5px solid var(--line)}
.lead[data-s="New"]{border-left-color:#2E8B57}.lead[data-s="Site Visit Booked"]{border-left-color:#D9A521}.lead[data-s="Booked"]{border-left-color:#1B6E3A}
.lead[data-s="Not Interested"],.lead[data-s="Junk"],.lead[data-s="Duplicate"]{opacity:.65}
.top{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:baseline}.top .nm{font-weight:700;font-size:16px}
.meta{color:#6b5a4e;font-size:13px}.tag{display:inline-block;background:var(--bg);border-radius:999px;padding:2px 10px;font-size:12px;font-weight:600}
.due{background:#FDE2C8}.acts{display:flex;flex-wrap:wrap;gap:8px}.acts a{color:var(--accent-d);font-weight:600;text-decoration:none}
.edit{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
.edit textarea{grid-column:1/-1;min-height:60px;resize:vertical}
.saved{font-size:12px;color:#2E8B57;min-height:16px}.hidden{display:none!important}
.empty{text-align:center;padding:40px;color:#6b5a4e}
</style></head><body>
<form id="login"><h1>Leads CRM</h1><p>Sign in to see your leads.</p>
<label for="u">Username</label><input id="u" class="field" autocomplete="username" required>
<label for="p">Password</label><input id="p" class="field" type="password" autocomplete="current-password" required>
<button class="btn" id="go">Sign in</button><div class="err" id="lerr" role="alert"></div></form>

<div id="app" class="hidden">
<header><b>Leads CRM</b><span><span id="who"></span> &nbsp;<button class="btn btn--ghost" id="out">Sign out</button></span></header>
<div class="bar">
<input class="field" id="q" placeholder="Search name, phone, project">
<select class="field" id="fsite"><option value="">All sites</option></select>
<select class="field" id="fstat"><option value="">All statuses</option><option value="open">Open (not closed)</option><option value="due">Follow-up due</option></select>
<button class="btn btn--ghost" id="reload">Refresh</button></div>
<div class="stats" id="stats"></div>
<div class="list" id="list"></div></div>

<script>
var T='',DATA=null,$=function(id){return document.getElementById(id)};
var CLOSED=['Booked','Not Interested','Junk','Duplicate'];
function today(){var d=new Date(Date.now()+330*60000);return d.toISOString().slice(0,10)}
function call(fn){var args=[].slice.call(arguments,1);return new Promise(function(ok,bad){google.script.run.withSuccessHandler(ok).withFailureHandler(function(e){
  if(String(e&&e.message).indexOf('SESSION_EXPIRED')>=0){signOut(true);bad(e);return}bad(e)})[fn].apply(null,args)})}
function el(tag,attrs,text){var e=document.createElement(tag);for(var k in attrs||{}){if(k==='class')e.className=attrs[k];else e.setAttribute(k,attrs[k])}if(text!=null)e.textContent=text;return e}
$('login').onsubmit=function(ev){ev.preventDefault();$('lerr').textContent='';$('go').disabled=true;$('go').textContent='Signing in…';
  call('login',$('u').value,$('p').value).then(function(r){$('go').disabled=false;$('go').textContent='Sign in';
    if(r.error){$('lerr').textContent=r.error;return}T=r.token;try{sessionStorage.setItem('crm_t',T)}catch(e){}
    $('p').value='';start()},function(){$('go').disabled=false;$('go').textContent='Sign in';$('lerr').textContent='Could not sign in. Try again.'})};
function signOut(expired){if(T&&!expired)call('logout',T);T='';try{sessionStorage.removeItem('crm_t')}catch(e){}
  $('app').classList.add('hidden');$('login').classList.remove('hidden');if(expired)$('lerr').textContent='Your session ended. Please sign in again.'}
$('out').onclick=function(){signOut(false)};
$('reload').onclick=load;['q','fsite','fstat'].forEach(function(id){$(id).oninput=render});
function start(){$('login').classList.add('hidden');$('app').classList.remove('hidden');load()}
function load(){$('list').textContent='Loading…';call('listLeads',T).then(function(d){DATA=d;$('who').textContent=d.user.name+' ('+d.user.role+')';
  var sites={};d.leads.forEach(function(l){sites[l.Site]=1});var fs=$('fsite'),cur=fs.value;fs.length=1;
  Object.keys(sites).sort().forEach(function(s){fs.appendChild(el('option',{value:s},s))});fs.value=cur;
  var st=$('fstat');if(st.length<4)d.statuses.forEach(function(s){st.appendChild(el('option',{value:s},s))});render()})}
function isDue(l){return l['Next Follow-up']&&l['Next Follow-up']<=today()&&CLOSED.indexOf(l.Status)<0}
function render(){if(!DATA)return;var q=$('q').value.toLowerCase(),fs=$('fsite').value,ft=$('fstat').value;
  var rows=DATA.leads.filter(function(l){if(fs&&l.Site!==fs)return false;
    if(ft==='open'&&CLOSED.indexOf(l.Status)>=0)return false;if(ft==='due'&&!isDue(l))return false;
    if(ft&&ft!=='open'&&ft!=='due'&&l.Status!==ft)return false;
    if(q&&(l.Name+' '+l.Phone+' '+l.Project+' '+l.Notes).toLowerCase().indexOf(q)<0)return false;return true});
  var s=$('stats');s.textContent='';[['Showing',rows.length],['New',rows.filter(function(l){return l.Status==='New'}).length],
    ['Follow-up due',rows.filter(isDue).length],['Site visits',rows.filter(function(l){return l.Status==='Site Visit Booked'}).length],
    ['Booked',rows.filter(function(l){return l.Status==='Booked'}).length]].forEach(function(x){var d=el('div',{class:'stat'});d.appendChild(el('b',null,String(x[1])));d.appendChild(document.createTextNode(x[0]));s.appendChild(d)});
  var list=$('list');list.textContent='';if(!rows.length){list.appendChild(el('div',{class:'empty'},'No leads match.'));return}
  rows.slice(0,300).forEach(function(l){list.appendChild(card(l))});
  if(rows.length>300)list.appendChild(el('div',{class:'empty'},'Showing the first 300. Use search or filters to narrow down.'))}
function card(l){var c=el('div',{class:'lead','data-s':l.Status});
  var top=el('div',{class:'top'});top.appendChild(el('span',{class:'nm'},l.Name||'(no name)'));
  top.appendChild(el('span',{class:'tag'},l.Site));top.appendChild(el('span',{class:'tag'},l.Channel));
  if(l['Lead Quality'])top.appendChild(el('span',{class:'tag'},l['Lead Quality']));c.appendChild(top);
  c.appendChild(el('div',{class:'meta'},[l.Created,l.Project,l.BHK,l.Budget,l['Visit / Call-back']].filter(String).join(' · ')));
  if(l.Summary)c.appendChild(el('div',{class:'meta'},l.Summary));
  if(l['Page URL'])c.appendChild(el('div',{class:'meta'},l['Page URL']));
  var a=el('div',{class:'acts'}),ph=String(l.Phone).replace(/\\D/g,'');
  a.appendChild(el('a',{href:'tel:+91'+ph},'📞 +91 '+ph));a.appendChild(el('a',{href:'https://wa.me/91'+ph,target:'_blank',rel:'noopener'},'WhatsApp'));c.appendChild(a);
  var ed=el('div',{class:'edit'});
  var st=el('select',{class:'field','aria-label':'Status'});DATA.statuses.forEach(function(s){var o=el('option',{value:s},s);if(s===l.Status)o.selected=true;st.appendChild(o)});
  var as=el('input',{class:'field',placeholder:'Assigned to','aria-label':'Assigned to'});as.value=l['Assigned To']||'';
  var fu=el('input',{class:'field',type:'date','aria-label':'Next follow-up'});fu.value=(l['Next Follow-up']||'').slice(0,10);if(isDue(l))fu.classList.add('due');
  var nt=el('textarea',{class:'field',placeholder:'Notes','aria-label':'Notes'});nt.value=l.Notes||'';
  var sv=el('div',{class:'saved'});
  function save(field,val){sv.textContent='Saving…';var ch={};ch[field]=val;call('updateLead',T,l['Lead ID'],ch).then(function(){l[field]=val;if(field==='Status')c.setAttribute('data-s',val);sv.textContent='Saved'},function(){sv.textContent='Not saved. Try again.'})}
  st.onchange=function(){save('Status',st.value)};as.onchange=function(){save('Assigned To',as.value)};
  fu.onchange=function(){save('Next Follow-up',fu.value)};nt.onchange=function(){save('Notes',nt.value)};
  [st,as,fu,nt].forEach(function(x){ed.appendChild(x)});c.appendChild(ed);c.appendChild(sv);return c}
try{T=sessionStorage.getItem('crm_t')||''}catch(e){}if(T)start();
</script></body></html>`;
}
