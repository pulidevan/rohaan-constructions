/**
 * Indian mobile number: strip +91 / 91 / leading 0, spaces and dashes; must be 10 digits starting 6–9.
 * Returns the 10-digit number, or null if invalid.
 * @param {string} value
 * @returns {string | null}
 */
export function normalizePhone(value) {
  let d = String(value || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : null;
}

/** 2–60 letters (any script), spaces, dots, apostrophes. */
export function validName(value) {
  return /^[\p{L}\p{M} .']{2,60}$/u.test(String(value || '').trim());
}
