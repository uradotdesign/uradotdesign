import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile, unlink } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Directus 12.7.0 list-m2a.vue gates the Create New menu on the
// permission-filtered createCollections but still renders allowedCollections
// instead of it. Fail closed on a different upstream build; review/remove on
// every upgrade.
export const ORIGINAL_NAME = 'index.SSmSJQKg.entry.js';
export const ROUTER_NAME = 'router-BUA4W3VI.js';
export const EDITOR_NAME = 'input-rich-text-html-BYwQ77hj.js';
const EDITOR_SHA = 'edf141a4f2da3f48b12a590b78a32039579a6183cfa78632b33a6ed5f7aaf9f2';
const ENTRY_SHA = 'f4fadb304db29572e6572d3475cded2e2a5dbeca5b28dcede3a7a2438b7b4387';
export function patchedAssetName(name) {
  // Directus's extension resolver requires exactly eight hash characters.
  // The 12.7 build also emits a nine-character hash on a non-entry chunk.
  const pattern = name.endsWith('.entry.js')
    ? /(\.)[A-Za-z0-9_-]{8}(\.entry)\.js$/
    : /([.-])[A-Za-z0-9_-]{8,9}\.js$/;
  assert.ok(pattern.test(name), `Unreviewed asset naming convention: ${name}`);
  const hash = createHash('sha256').update(`ura-m2a1-paste1:${name}`).digest('base64url').slice(0, 8);
  return name.replace(pattern, (_, separator) => `${separator}${hash}${name.endsWith('.entry.js') ? '.entry' : ''}.js`);
}
export const PATCHED_NAME = patchedAssetName(ORIGINAL_NAME);
export const PATCHED_ROUTER = patchedAssetName(ROUTER_NAME);
export const PATCHED_EDITOR = patchedAssetName(EDITOR_NAME);
const ROUTER_SHA = '95417cb9144d81727b879ae6f6daa9fdc0eaa4b1abc8fb9c02c514d6be81160d';
const PATCHED_SHA = '396a44e8d35b72b28ffaaa8a2c8ce4f92d21832b6855735bdf222bbb45bb8351';
// Ee is the createAllowed filter used by the menu guard. Match the create
// callback as well, since Add Existing uses the same unfiltered list.
const BEFORE = 'he(h.value,e=>(y(),S(qd,{key:e.collection,clickable:``,disabled:q(Bu)(e),onClick:n=>pe(e.collection)';
const AFTER = BEFORE.replace('he(h.value', 'he(Ee.value');
const sha = source => createHash('sha256').update(source).digest('hex');

export function patchPicker(source) {
  assert.equal(sha(source), ROUTER_SHA, 'Unreviewed Directus app bundle; review the upstream picker fix before upgrading.');
  assert.equal(source.split(BEFORE).length - 1, 1, 'Expected exactly one Create New loop.');
  const patched = source.replace(BEFORE, AFTER);
  assert.equal(sha(patched), PATCHED_SHA);
  return patched;
}

// Injected as a standalone browser function. Parse only the clipboard fragment
// in an inert template, never the existing document or the raw HTML editor.
export function uraCleanPaste(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  let changed = false;
  for (const el of template.content.querySelectorAll('[style], [color], [bgcolor]')) {
    for (const attr of ['color', 'bgcolor']) {
      if (el.hasAttribute(attr)) {
        el.removeAttribute(attr);
        changed = true;
      }
    }
    if (!el.style) continue;
    for (const prop of ['color', 'background', 'background-color', '-webkit-text-fill-color', '-webkit-text-stroke-color']) {
      // Avoid removing longhands (e.g. a standalone background image) when
      // the clipboard did not supply a shorthand.
      if (prop === 'background' && !el.style.background) continue;
      if (el.style.removeProperty(prop)) {
        changed = true;
        if (!el.style.length) el.removeAttribute('style');
      }
    }
  }
  return changed ? template.innerHTML : html;
}

// ProseMirror handles normal paste. Studio also reads the original clipboard
// for the comparison dialog and inserts toolbar HTML directly via Tiptap.
const pasteHooks = [
  ['editorProps:{attributes:{class:`richtext-content`}', 'editorProps:{transformPastedHTML:uraCleanPaste,attributes:{class:`richtext-content`}'],
  ['let c=fn(a,e.state.schema),l=Ce(c,t)', 'let c=fn(uraCleanPaste(a),e.state.schema),l=Ce(c,t)'],
  ['.getType(`text/html`)).text();e.chain().focus().insertContent(t)', '.getType(`text/html`)).text();e.chain().focus().insertContent(uraCleanPaste(t))'],
];

export function verifyEditor(source) {
  for (const [before, after] of pasteHooks) {
    assert.ok(!source.includes(before) && source.split(after).length === 2, 'Missing Studio paste hook.');
  }
  assert.ok(source.includes(uraCleanPaste.toString()), 'Missing paste cleanup function.');
}

export function patchEditor(source) {
  assert.equal(sha(source), EDITOR_SHA, 'Unreviewed Directus rich text editor bundle.');
  for (const [before, after] of pasteHooks) {
    assert.equal(source.split(before).length, 2, 'Expected exactly one Studio paste hook.');
    source = source.replace(before, after);
  }
  const patched = uraCleanPaste.toString() + '\n' + source;
  verifyEditor(patched);
  return patched;
}

async function filesIn(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesIn(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

export async function patchApp(appDirectory) {
  const pkg = JSON.parse(await readFile(join(appDirectory, 'package.json'), 'utf8'));
  assert.equal(pkg.version, '19.2.0', 'Unreviewed @directus/app version; expected the package shipped in Directus 12.7.0.');
  const dist = join(appDirectory, 'dist');
  const entry = await readFile(join(dist, 'assets', ORIGINAL_NAME), 'utf8');
  assert.equal(sha(entry), ENTRY_SHA, 'Unreviewed Studio entry bundle.');
  assert.ok(entry.includes(ROUTER_NAME), 'Missing Studio router import.');
  const original = join(dist, 'assets', ROUTER_NAME);
  const patched = patchPicker(await readFile(original, 'utf8'));
  assert.ok(patched.includes(EDITOR_NAME), 'Missing Studio editor import.');
  const editor = join(dist, 'assets', EDITOR_NAME);
  const patchedEditor = patchEditor(await readFile(editor, 'utf8'));
  const files = await filesIn(dist);
  // Rename every JS chunk, not only the entry: cached chunks can import the
  // old entry module and otherwise initialize two incompatible app instances.
  const names = files.filter(path => path.endsWith('.js')).map(path => {
    const name = path.slice(path.lastIndexOf('/') + 1).split('\\').at(-1);
    return [name, patchedAssetName(name)];
  });
  assert.ok(names.some(([before, after]) => before === ORIGINAL_NAME && after === PATCHED_NAME));
  assert.equal(new Set(names.map(([, name]) => name)).size, names.length, 'Conflicting chunk names.');
  const replaceNames = source => names.reduce((text, [before, after]) => text.replaceAll(before, after), source);
  const writes = [];
  for (const path of files) {
    if (!/\.(?:html|js|json|css|map)$/.test(path)) continue;
    const source = path === original ? patched : path === editor ? patchedEditor : await readFile(path, 'utf8');
    const updated = replaceNames(source);
    if (path.endsWith('.js') || source !== updated) writes.push([path, updated]);
  }
  assert.ok(writes.some(([path]) => path.endsWith('index.html')), 'Missing entry HTML reference; refusing a partial patch.');
  for (const [path, content] of writes) {
    const destination = replaceNames(path);
    await writeFile(destination, content);
    // Do not serve stale precompressed copies if an upstream image adds them.
    for (const suffix of ['.gz', '.br']) await unlink(path + suffix).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (destination !== path) await unlink(path);
  }
  console.log(`Directus 12.7.0 picker and paste handling patched; ${writes.length} files updated and ${names.length} JS chunk URLs refreshed.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await patchApp(process.argv[2] || '/directus/node_modules/.pnpm/@directus+app@file+app/node_modules/@directus/app');
}
