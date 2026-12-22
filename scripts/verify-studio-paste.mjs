// Exercise the actual Studio and Tiptap bundles offline, without a database,
// credentials, browser clipboard permissions or a saved Directus record.
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium, webkit } from '@playwright/test';
import { PATCHED_EDITOR, verifyEditor } from './patch-directus-picker.mjs';

const assets = process.argv[2];
const files = await readdir(assets);
const editor = await readFile(join(assets, PATCHED_EDITOR), 'utf8');
verifyEditor(editor);
const entry = prefix => files.find(name => name.startsWith(prefix) && name.endsWith('.entry.js'));
const browser = process.argv[3] === 'webkit' ? await webkit.launch()
  : await chromium.launch({ channel: process.argv[3] });
try {
  const page = await browser.newPage();
  await page.route('**/*', route => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (name === 'test.html') return route.fulfill({ contentType: 'text/html', body: '<div id="mount"></div>' });
    if (!files.includes(name)) return route.abort();
    // Expose the private extension builder, comparison and clipboard helpers
    // only in this isolated test page. The production file is never modified.
    if (name === PATCHED_EDITOR) return route.fulfill({
      contentType: 'text/javascript',
      body: editor + '\nexport {uraCleanPaste,lt as build,ut as configure,ln as comparison,Ai as toolbar};',
    });
    return route.fulfill({ contentType: 'text/javascript', path: join(assets, name) });
  });
  await page.goto('http://localhost/test.html');
  const results = await page.evaluate(async ({ core, vue, studio }) => {
    const { Editor } = await import('./' + core);
    const { shallowRef } = await import('./' + vue);
    const { uraCleanPaste, build, configure, comparison, toolbar } = await import('./' + studio);
    const settings = configure({
      customFormats: [{ title: 'Ura: Highlight', inline: 'span', classes: 'ura-highlight' }],
      keepInlineStyles: true,
    });
    const editor = new Editor({
      element: document.querySelector('#mount'),
      extensions: build(settings.extensions),
      editorProps: {
        transformPastedHTML: uraCleanPaste,
        handlePaste: (view, event) => warning.handlePaste(view, event),
      },
    });
    const warning = comparison(shallowRef(editor), settings.extensions);
    function paste(html) {
      const data = new DataTransfer();
      data.setData('text/html', html);
      data.setData('text/plain', 'Fallback');
      editor.view.dom.dispatchEvent(new ClipboardEvent('paste', {
        clipboardData: data, bubbles: true, cancelable: true,
      }));
      return editor.getHTML();
    }
    const html = '<p style="color:#000!important;background:white;text-align:center"><strong>Bold</strong> ' +
      '<a href="/en" style="color:blue">Link</a> <span class="ura-highlight" style="background-color:yellow;color:red">Note</span></p>';
    const keyboard = paste(html);
    editor.commands.clearContent();
    warning.dismissPasteWarning();
    Object.defineProperty(navigator, 'clipboard', { value: {
      read: async () => [{ types: ['text/html'], getType: async () => new Blob([html], { type: 'text/html' }) }],
    } });
    await toolbar().paste(editor);
    const button = editor.getHTML();
    editor.commands.clearContent();
    paste('<div style="color:red"><p><span style="background:#000;letter-spacing:4px">Normal</span></p>' +
      '<div><h3 data-x="1" style="color:blue">Test</h3><input type="text"><hr></div></div>');
    const raw = warning.takeRawPaste();
    editor.destroy();
    return {
      keyboard, button, raw, cleaned: uraCleanPaste(html),
      table: uraCleanPaste('<table><tr><td bgcolor="#fff" style="width:50%"><font color="black">Cell</font></td></tr></table>'),
      untouched: uraCleanPaste('<p dir="rtl">A &amp; B</p>'),
    };
  }, { core: entry('@tiptap_core.'), vue: entry('vue.'), studio: PATCHED_EDITOR });
  for (const value of Object.values(results)) assert.doesNotMatch(value, /color|background/i);
  for (const value of [results.keyboard, results.button]) {
    assert.match(value, /<strong>Bold<\/strong>/);
    assert.match(value, /href="\/en">Link/);
    assert.match(value, /class="ura-highlight">Note/);
  }
  assert.match(results.raw, /Normal.*<h3[^>]*>Test/);
  assert.match(results.cleaned, /text-align: ?center/);
  assert.match(results.table, /width: ?50%.*Cell/);
  assert.equal(results.untouched, '<p dir="rtl">A &amp; B</p>');
  console.log('Verified keyboard, toolbar and comparison paste with the compiled Studio editor.');
} finally {
  await browser.close();
}
