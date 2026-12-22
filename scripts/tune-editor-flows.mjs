// Run with node --input-type=module - inside the target CMS. Change only
// trigger options and audit detail, leaving operations and schedules intact.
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
const list = () => api('/flows?fields=id,name,status,trigger,accountability,options,operation&limit=-1');
const flows = await list();
function find(name, trigger) {
  const matches = flows.filter(flow => flow.name === name && flow.trigger === trigger);
  assert.equal(matches.length, 1, name);
  assert.ok(matches[0].operation);
  return matches[0];
}
const schedule = find('Publish scheduled content', 'schedule');
const cache = find('Revalidate Astro cache', 'event');
assert.equal(schedule.options.cron, '* * * * *');
assert.ok(['activity', 'all'].includes(schedule.accountability));
assert.equal(cache.options.type, 'action');
const options = {
  ...cache.options,
  collections: [...new Set([...cache.options.collections, 'directus_files'])],
  scope: [...new Set([...cache.options.scope, 'files.upload'])],
};
if (options.collections.length !== cache.options.collections.length || options.scope.length !== cache.options.scope.length) {
  await api('/flows/' + cache.id, 'PATCH', { options });
}
if (schedule.accountability !== 'activity') {
  await api('/flows/' + schedule.id, 'PATCH', { accountability: 'activity' });
}
const updated = await list();
for (const flow of [cache, schedule]) {
  const result = updated.find(item => item.id === flow.id);
  assert.deepEqual(result, flow === cache ? { ...flow, options } : { ...flow, accountability: 'activity' });
}
console.log('Verified activity-only scheduler and media invalidation. Flow status and operations preserved.');
