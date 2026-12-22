import assert from 'node:assert/strict';
import test from 'node:test';
import { publicDirectusUrl } from '../src/lib/config.ts';
import { withMediaIndex, placementAlt, focalPosition, mediaObjectPosition, canServeAvif, mediaAlt } from '../src/lib/media.ts';
import { getAssetMeta, getFileMetadata, getOptimizedAssetUrl, getAssetThumbUrl, buildAssetSrcSet } from '../src/lib/directus.ts';
import { sharedMedia } from '../src/lib/shared-media.ts';
import { richText } from '../src/lib/rich-text.ts';

const id = '425aed99-37e3-42d7-bb2a-8259a5c2cff2';
const src = publicDirectusUrl + '/assets/' + id;
const index = { [id]: { type: 'image/png', version: 1776761062587 } };

test('only known image derivatives get a revision, isolated to this render', async () => {
  await withMediaIndex(index, async () => {
    await Promise.resolve();
    assert.match(getOptimizedAssetUrl(src)!, /&v=1776761062587$/);
    assert.doesNotMatch(getOptimizedAssetUrl(src + '?access_token=test')!, /&v=/);
    assert.doesNotMatch(getOptimizedAssetUrl('https://example.org/assets/' + id)!, /&v=/);
  });
  assert.doesNotMatch(getOptimizedAssetUrl(src)!, /&v=/);
});

test('sized editorial images keep aspect ratio and alternative text without rewriting embeds', () => {
  const image = (url: string) => richText(`<img src="${url}" alt="Diagram">`);
  const original = src + '.png?width=500&amp;height=550';
  assert.doesNotMatch(image(original), /srcset/);
  withMediaIndex(index, () => {
    const html = image(original);
    assert.match(html, /width=320&amp;height=352/);
    assert.match(html, /format=webp&amp;v=1776761062587/);
    assert.match(html, /alt="Diagram"/);
    assert.match(html, /width="500" height="550"/);
    assert.doesNotMatch(image(original + '&amp;key=private'), /srcset/);
    assert.doesNotMatch(image('https://example.org/photo.png'), /srcset/);
  });
});

test('decorative placements can explicitly override a translated fallback', () => {
  const rows = [{ languages_code: 'de', alt: '' }];
  assert.equal(placementAlt(rows, 'de', 'Caption'), '');
  assert.equal(placementAlt(rows, 'en', 'Caption'), 'Caption');
});

const translated = { [id]: {
  ...index[id], title: 'Photo', alt_en: 'A tree', alt_de: 'Baum "A" & <B>',
} };

test('library descriptions follow the request, keeping editorial and decorative overrides', async () => {
  await Promise.all(['en', 'de'].map(language => withMediaIndex(translated, async () => {
    await Promise.resolve();
    assert.equal(mediaAlt(src), language === 'en' ? 'A tree' : 'Baum "A" & <B>');
    for (const alt of ['', ' alt="Photo"']) {
      assert.match(richText(`<img src="${src}.png"${alt}>`), language === 'en' ? /A tree/ : /Baum/);
    }
    for (const alt of ['', 'An oak']) {
      assert.ok(richText(`<img src="${src}" alt="${alt}">`).includes(`alt="${alt}"`));
    }
  }, language)));
  assert.equal(mediaAlt(src), '');
});

test('shared markup keeps scripts and decoration intact, escaping file descriptions', () => {
  withMediaIndex(translated, () => {
    const script = `<script>const html = '<img src="${src}" alt="old">';</script>`;
    const decorative = `<img src="${src}" alt="">`;
    const expected = 'Baum &quot;A&quot; &amp; &lt;B&gt;';
    assert.equal(sharedMedia(script + decorative), script + decorative);
    assert.equal(sharedMedia(`<img src="${src}" alt="old" />`), `<img src="${src}" alt="${expected}" />`);
    assert.equal(sharedMedia(`<img src="${src}">`), `<img alt="${expected}" src="${src}">`);
    assert.equal(sharedMedia(`<before-after-toggle before="${src}" before-alt='old'></before-after-toggle>`),
      `<before-after-toggle before="${src}" before-alt="${expected}"></before-after-toggle>`);
  }, 'de');
});

test('AVIF candidates are limited to known public raster sources', () => {
  assert.equal(canServeAvif(src), false);
  withMediaIndex(translated, () => {
    assert.equal(canServeAvif(src), true);
    assert.equal(canServeAvif(src + '?key=private'), false);
    assert.equal(canServeAvif('https://example.org/assets/' + id), false);
  });
  withMediaIndex({ [id]: { ...index[id], type: 'image/svg+xml' } }, () => {
    assert.equal(canServeAvif(src), false);
  });
});

test('vectors keep their original URL and have no duplicate placeholder', () => {
  withMediaIndex({ [id]: { ...index[id], type: 'image/svg+xml' } }, () => {
    assert.equal(getOptimizedAssetUrl(src), src);
    assert.equal(buildAssetSrcSet(src), null);
    assert.equal(getAssetThumbUrl(src), null);
  });
});

test('unsized editorial images use native dimensions and cap responsive candidates', () => {
  const files = { [id]: { ...index[id], width: 640, height: 400 } };
  withMediaIndex(files, () => {
    const html = richText(`<img src="${src}">`);
    assert.match(html, /width=320&amp;height=200/);
    assert.match(html, /sizes="/);
    assert.match(buildAssetSrcSet(src)!, /640w$/);
    assert.doesNotMatch(buildAssetSrcSet(src)!, /800w/);
  });
  withMediaIndex(files, () => assert.doesNotMatch(getOptimizedAssetUrl(src)!, /&v=/), 'en', true);
});

test('the render index supplies localized metadata and converts pixel focal points to percentages', async () => {
  const file = { ...translated[id], width: 800, height: 600, focal_point_x: 200, focal_point_y: 0 };
  await withMediaIndex({ [id]: file }, async () => {
    assert.deepEqual(await getFileMetadata(id), {
      type: file.type, modified_on: new Date(file.version).toISOString(),
    });
    assert.deepEqual(await getAssetMeta(id), { alt: file.alt_de, focalX: 25, focalY: 0 });
    assert.equal(mediaObjectPosition(id), '25% 0%');
  }, 'de');
  assert.deepEqual(focalPosition({ ...file, width: 0, focal_point_y: null }), { focalX: 50, focalY: 50 });
  assert.deepEqual(focalPosition({ ...file, focal_point_x: -1, focal_point_y: 700 }), { focalX: 0, focalY: 100 });
});
