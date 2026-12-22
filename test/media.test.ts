import assert from 'node:assert/strict';
import test from 'node:test';
import { publicDirectusUrl } from '../src/lib/config.ts';
import { withMediaIndex, placementAlt } from '../src/lib/media.ts';
import { getOptimizedAssetUrl } from '../src/lib/directus.ts';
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
