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
const LEADS = 'Leads', SITES = 'Sites', DASH = 'Dashboard';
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

function doGet() { return ContentService.createTextOutput('CRM OK'); }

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
  const headers = name === LEADS ? HEADERS : name === SITES ? SITE_HEADERS : null;
  if (headers && sh.getLastRow() === 0) {
    sh.appendRow(headers); sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#2B1E16').setFontColor('#FFFFFF');
  }
  return sh;
}

/* ------------------------------------------------------------------ setup (run once from the editor) */

function setupCRM() {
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
  ScriptApp.newTrigger('dailySummary').timeBased().atHour(9).everyDays(1).inTimezone(TZ).create();
}

function dailySummary() {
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
