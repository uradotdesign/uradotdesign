import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { PATCHED_NAME, PATCHED_ROUTER, ROUTER_NAME, PATCHED_EDITOR, EDITOR_NAME, verifyEditor } from './patch-directus-picker.mjs';

// Run inside the pinned image. Exercise the real API resolver: a valid app
// entry alone does not prove that custom interfaces can import shared Vue/SDK.
const { getSharedDepsMapping } = await import('/directus/node_modules/@directus/api/dist/extensions/lib/get-shared-deps-mapping.js');
const dependencies = ['vue', 'vue-router', 'vue-i18n', 'pinia', '@directus/extensions-sdk', '@tiptap/core'];
const mapping = await getSharedDepsMapping(dependencies);
assert.deepEqual(Object.keys(mapping).sort(), [...dependencies].sort());
const dist = '/directus/node_modules/.pnpm/@directus+app@file+app/node_modules/@directus/app/dist';
for (const url of Object.values(mapping)) assert.ok((await readFile(join(dist, 'assets', basename(url)))).length > 0);
assert.ok((await readFile(join(dist, 'index.html'), 'utf8')).includes(PATCHED_NAME));
const entry = await readFile(join(dist, 'assets', PATCHED_NAME), 'utf8');
assert.ok(entry.includes(PATCHED_ROUTER) && !entry.includes(ROUTER_NAME), 'Studio must load the patched router.');
const router = await readFile(join(dist, 'assets', PATCHED_ROUTER), 'utf8');
assert.ok(router.includes(PATCHED_EDITOR) && !router.includes(EDITOR_NAME), 'Studio must load the patched editor.');
verifyEditor(await readFile(join(dist, 'assets', PATCHED_EDITOR), 'utf8'));
const menu = router.slice(router.indexOf('e.enableCreate&&Ee.value.length>0?')).split('e.enableSelect&&q(we)?');
assert.ok(menu.length >= 2, 'Missing Studio picker controls.');
assert.match(menu[0], /he\(Ee\.value,[^]*?onClick:n=>pe\(e\.collection\)/, 'Create New must use the permission-filtered list.');
assert.match(menu[1].slice(0, 1200), /he\(h\.value,[^]*?onClick:n=>ue\.value=e\.collection/, 'Add Existing must retain the original list.');
await writeFile('/directus/ura-ui-patch.json', JSON.stringify({ directus: '12.7.0', patch: 'm2a1-paste1', entry: PATCHED_NAME, router: PATCHED_ROUTER, editor: PATCHED_EDITOR, sharedDependencies: mapping }, null, 2));
console.log('Verified the Studio entry, paste hooks, both picker menus and all six shared extension dependency mappings.');
