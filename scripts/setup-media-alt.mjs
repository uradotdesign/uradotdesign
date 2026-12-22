// Run inside the Directus container before deploying localized media.
import assert from 'node:assert/strict';

const base = 'http://127.0.0.1:8055';
let token;
async function api(path, method = 'GET', body) {
  const response = await fetch(base + path, {
    method, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
  });
  assert.ok(response.ok, `${method} ${path} HTTP ${response.status}`);
  return (await response.json()).data;
}

token = (await api('/auth/login', 'POST', {
  email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD,
})).access_token;

const collection = 'directus_files';
const fields = await api('/fields/' + collection);
const names = ['alt_en', 'alt_de'];
for (const field of names) {
  const existing = fields.find(item => item.field === field);
  if (existing) {
    assert.equal(existing.type, 'text');
    continue;
  }
  const en = field === 'alt_en';
  await api('/fields/' + collection, 'POST', {
    field, type: 'text', schema: { is_nullable: true },
    meta: {
      interface: 'input-multiline', width: 'full',
      translations: [
        { language: 'en-US', translation: en ? 'Alt text (English)' : 'Alt text (German)' },
        { language: 'de-DE', translation: en ? 'Alternativtext (Englisch)' : 'Alternativtext (Deutsch)' },
      ],
      note: 'Describe what the image conveys. Page-specific alternatives take precedence.',
    },
  });
}

const policies = await api('/policies?fields=id,name,admin_access&limit=-1');
const matches = policies.filter(p => p.name === 'Astro Website (server content)' && !p.admin_access);
assert.equal(matches.length, 1);
const permissions = await api('/permissions?filter[policy][_eq]=' + matches[0].id +
  '&filter[collection][_eq]=directus_files&filter[action][_eq]=read');
assert.equal(permissions.length, 1);
const [permission] = permissions;
assert.ok(permission.fields.includes('modified_on'));
if (!names.every(name => permission.fields.includes(name))) {
  await api('/permissions/' + permission.id, 'PATCH', {
    fields: [...new Set([...permission.fields, ...names])],
  });
}
console.log('Localized file fields and website read access configured.');
