// Upload a built site folder to a Hostinger website's public_html (used by the "Deploy live" step in GitHub Actions).
// Usage: HOSTINGER_API_TOKEN=… HOSTINGER_USERNAME=u123 HOSTINGER_DOMAIN=example.com node scripts/deploy-hostinger.mjs dist
// Files are overwritten in place. Old hashed files in public_html/_astro are left behind (harmless; clean up in File Manager if wanted).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const dir = process.argv[2] || 'dist';
const { HOSTINGER_API_TOKEN: token, HOSTINGER_USERNAME: username, HOSTINGER_DOMAIN: domain } = process.env;
if (!token || !username || !domain) {
  console.error('Set HOSTINGER_API_TOKEN, HOSTINGER_USERNAME and HOSTINGER_DOMAIN.');
  process.exit(1);
}

const res = await fetch('https://developers.hostinger.com/api/hosting/v1/files/upload-urls', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + token, Accept: 'application/json', 'Content-Type': 'application/json' },
  body: JSON.stringify({ username, domain }),
});
if (!res.ok) {
  console.error(`Hostinger refused upload credentials: HTTP ${res.status}. Check the token and that ${domain} exists on account ${username}.`);
  process.exit(1);
}
const cred = await res.json();
const H = { 'X-Auth': cred.auth_key, 'X-Auth-Rest': cred.rest_auth_key, 'Tus-Resumable': '1.0.0' };

const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    statSync(p).isDirectory() ? walk(p) : files.push(relative(dir, p).split('\\').join('/'));
  }
})(dir);
// HTML last, so pages never reference assets that aren't uploaded yet.
files.sort((a, b) => Number(a.endsWith('.html')) - Number(b.endsWith('.html')));

async function upload(rel) {
  const body = readFileSync(join(dir, rel));
  // TUS: create, then PATCH the bytes to the same URL.
  const url = cred.url + '/' + rel.split('/').map(encodeURIComponent).join('/') + '?override=true';
  const c = await fetch(url, { method: 'POST', headers: { ...H, 'Upload-Length': String(body.length) } });
  if (c.status >= 300) throw new Error('create HTTP ' + c.status);
  const p = await fetch(url, { method: 'PATCH', headers: { ...H, 'Upload-Offset': '0', 'Content-Type': 'application/offset+octet-stream' }, body });
  if (p.status >= 300) throw new Error('upload HTTP ' + p.status);
}

const assets = files.filter((f) => !f.endsWith('.html'));
const pages = files.filter((f) => f.endsWith('.html'));
let ok = 0;
const failed = [];
async function run(list) {
  const queue = [...list];
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (queue.length) {
      const f = queue.shift();
      for (let attempt = 1; ; attempt++) {
        try { await upload(f); ok++; break; } catch (e) {
          if (attempt === 3) { failed.push(`${f} (${e.message})`); break; }
          await new Promise((r) => setTimeout(r, 1000 * attempt));
        }
      }
    }
  }));
}
await run(assets);
await run(pages);
console.log(`Uploaded ${ok} of ${files.length} files to ${domain}.`);
if (failed.length) {
  console.error('Failed:\n' + failed.join('\n'));
  process.exit(1);
}
