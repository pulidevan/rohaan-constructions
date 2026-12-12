/* Lead form: validation, spam checks, save to the Google Form, then hand the visitor to WhatsApp
   with a prefilled summary (name, number, project, page) for the sales number in site.json → lead_whatsapp. */
import { normalizePhone, validName } from './phone.js';

const MIN_FILL_MS = 2000;
const fld = (form, key) => form.querySelector(`[data-f="${key}"]`);

function store(key, val) {
  try { sessionStorage.setItem(key, val); } catch { /* private mode */ }
}
function thankYou(slug) {
  location.href = import.meta.env.BASE_URL.replace(/\/$/, '') + '/thank-you/?p=' + encodeURIComponent(slug || '');
}

function setErr(form, input, msg) {
  const err = input && form.querySelector('#' + input.getAttribute('aria-describedby'));
  if (!err) return;
  err.textContent = msg;
  input.setAttribute('aria-invalid', msg ? 'true' : 'false');
}

function validate(form) {
  const name = fld(form, 'name');
  const phone = fld(form, 'phone');
  const consent = fld(form, 'consent');
  const errs = [];
  const nOk = validName(name.value);
  setErr(form, name, nOk ? '' : 'Please enter your name (letters only, 2–60 characters).');
  if (!nOk) errs.push(name);
  const p = normalizePhone(phone.value);
  setErr(form, phone, p ? '' : 'Please enter a valid 10-digit Indian mobile number.');
  if (!p) errs.push(phone);
  setErr(form, consent, consent.checked ? '' : 'Please tick this box so our team can contact you.');
  if (!consent.checked) errs.push(consent);
  return { ok: errs.length === 0, first: errs[0], phone: p };
}

function leadWaHref(form, phone) {
  const v = (n) => (fld(form, n)?.value || '').trim();
  const proj = projectLabel(form);
  const known = proj && proj !== 'Not sure yet';
  const lines = [
    `Hi Rohaan Constructions, I'm ${v('name')}. I'd like the price sheet${known ? ' for ' + proj : ''}.`,
    '',
    '*Enquiry summary*',
    'Name: ' + v('name'),
    'Mobile: +91 ' + phone,
    'Project: ' + (known ? proj : 'Not sure yet'),
    v('bhk') ? 'Configuration: ' + v('bhk') : '',
    v('budget') ? 'Budget: ' + v('budget') : '',
    'Page: ' + document.title.split(' | ')[0],
    'Link: ' + location.origin + location.pathname,
  ].filter((l, i) => l !== '' || i === 1);
  return 'https://wa.me/' + form.dataset.wa + '?text=' + encodeURIComponent(lines.join('\n'));
}

function setBusy(form, busy) {
  const btn = form.querySelector('[data-submit]');
  form.classList.toggle('is-busy', busy);
  btn.disabled = busy;
  btn.querySelector('[data-label]').dataset.text ??= btn.querySelector('[data-label]').textContent;
  btn.querySelector('[data-label]').textContent = busy ? 'Sending…' : btn.querySelector('[data-label]').dataset.text;
}

/** Readable project name for the lead sheet, e.g. "Rohaan Elite, Velachery". */
function projectLabel(form) {
  const el = fld(form, 'project');
  if (!el) return '';
  return (el.selectedOptions ? el.selectedOptions[0]?.textContent : el.dataset.label || el.value || '').trim();
}

/** Copy of the lead for the shared CRM (Google Sheets web app), when site.json → crm_endpoint is set. Fire and forget. */
function sendToCrm(form, phone) {
  const url = form.dataset.crm;
  if (!url) return;
  let attr = {};
  try { attr = JSON.parse(sessionStorage.getItem('rc_attr') || '{}'); } catch { /* ignore */ }
  const v = (n) => (fld(form, n)?.value || '').trim();
  const body = new URLSearchParams({
    name: v('name'), phone, project: projectLabel(form), bhk: v('bhk'), budget: v('budget'),
    site: location.hostname, page_url: location.origin + location.pathname, referrer: attr.referrer || document.referrer,
    utm_source: attr.utm_source || '', utm_medium: attr.utm_medium || '', utm_campaign: attr.utm_campaign || '',
  });
  fetch(url, { method: 'POST', mode: 'no-cors', body, keepalive: true }).catch(() => {});
}

async function onSubmit(e) {
  const form = e.currentTarget;
  e.preventDefault();
  if (form.dataset.busy === '1') return; // double-submit guard
  const res = validate(form);
  if (!res.ok) { res.first.focus(); return; }

  const project = fld(form, 'project')?.value || '';
  const slug = project === 'not-sure' ? '' : project;

  // Spam: honeypot filled, or submitted faster than a human could → pretend success, send nothing.
  const bot = fld(form, 'website').value !== '' || Date.now() - Number(form.dataset.t0) < MIN_FILL_MS;
  form.dataset.busy = '1';
  setBusy(form, true);
  if (bot) { thankYou(slug); return; }

  // Only the Google Form's own fields are sent (named entry.NNN in the HTML).
  const data = new URLSearchParams(new FormData(form));
  data.set(fld(form, 'phone').name, '+91 ' + res.phone);
  const pEl = fld(form, 'project');
  if (pEl) data.set(pEl.name, projectLabel(form));
  const pageEl = fld(form, 'page');
  if (pageEl) data.set(pageEl.name, document.title.split(' | ')[0] + ' – ' + location.origin + location.pathname);

  // Event ID for de-duplicating the conversion on /thank-you/ (a refresh must not count twice).
  store('rc_eid', 'lead-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8));
  store('rc_eid_fired', '');

  // WhatsApp summary opened from /thank-you/ (kept in sessionStorage so no personal data goes in the URL).
  const wa = leadWaHref(form, res.phone);
  store('rc_wa', wa);

  sendToCrm(form, res.phone);

  const endpoint = form.dataset.endpoint;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    // no-cors: Google Forms doesn't allow cross-origin reads. The response is opaque; a resolved fetch = delivered.
    await fetch(endpoint, { method: 'POST', mode: 'no-cors', body: data, signal: ctrl.signal, keepalive: true });
    clearTimeout(timer);
    thankYou(slug);
  } catch {
    // Couldn't reach Google: the WhatsApp message still carries the full lead, so go straight there.
    clearTimeout(timer);
    location.href = wa;
  }
}

export function initLeadForms() {
  const forms = document.querySelectorAll('form[data-lead-form]');
  forms.forEach((form) => {
    if (form.dataset.ready) return;
    form.dataset.ready = '1';
    form.noValidate = true; // JS shows inline errors instead of browser bubbles
    form.dataset.t0 = String(Date.now());
    form.addEventListener('submit', onSubmit);
    // Clear an error as soon as the field becomes valid
    form.addEventListener('input', (ev) => {
      const t = ev.target;
      if (t.getAttribute('aria-invalid') !== 'true') return;
      const k = t.dataset.f;
      if ((k === 'name' && validName(t.value)) || (k === 'phone' && normalizePhone(t.value)) || (k === 'consent' && t.checked)) setErr(form, t, '');
    });
  });

  // Hide the mobile sticky bar while any form is on screen, so it never covers the submit button.
  if ('IntersectionObserver' in window && document.querySelector('.mbar')) {
    const seen = new Set();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => (en.isIntersecting ? seen.add(en.target) : seen.delete(en.target)));
      document.body.classList.toggle('mbar-off', seen.size > 0);
    }, { rootMargin: '0px 0px -40px 0px' });
    forms.forEach((f) => io.observe(f));
    document.addEventListener('focusin', (ev) => { if (ev.target.closest?.('form[data-lead-form]')) document.body.classList.add('mbar-off'); });
  }
}
