import assert from "node:assert/strict";
import test from "node:test";
import {
  decode,
  encode,
  initial,
  layouts,
  position,
  type Mosaic,
} from "../directus-extensions/ura-interfaces/src/mosaic/model.ts";
import { mosaicContent } from "../src/lib/mosaic-content.ts";

const id = "00000000-0000-4000-8000-000000000001";
const photo = {
  id,
  caption_de: "„Über uns“ & <script>",
  alt_en: "Someone's laptop",
};
const model: Mosaic = { ...initial(), photos: [photo, { id }, { id }] };
const marker = '<figure data-ura-mosaic="' + encode(model) + '"></figure>';

test("mosaics round trip for every preset without losing order, focus or translations", () => {
  for (const [layout, , count] of layouts) {
    const m = {
      ...model,
      layout,
      photos: Array.from({ length: count }, (_, x) => ({ ...photo, x })),
    };
    assert.deepEqual(decode(encode(m)), m);
  }
  assert.equal(
    position(
      { id, x: 0 },
      { width: 800, height: 600, focal_point_x: 100, focal_point_y: 450 }
    ),
    "0% 75%"
  );
});
test("only top-level, validated figures become components, with sanitization on both sides", () => {
  const parts = mosaicContent(
    '<p style="color:red">Start</p>' +
      marker +
      "<script>alert(1)</script>" +
      marker +
      "<p>End</p>"
  );
  assert.deepEqual(parts, ["<p>Start</p>", model, "", model, "<p>End</p>"]);
  assert.ok(
    mosaicContent("<blockquote>" + marker + "</blockquote>").every(
      (p) => typeof p === "string"
    )
  );
  assert.ok(
    mosaicContent("<script>" + marker + "</script>").every(
      (p) => typeof p === "string"
    )
  );
});
test("arbitrary URLs, malformed dimensions, unknown settings and incomplete layouts fail closed", () => {
  for (const item of [
    { id: "https://example.org" },
    { id, x: -1 },
    { id, y: "80%" },
    { id, alt_en: 1 },
    { id, caption_de: "a".repeat(361) },
  ]) {
    assert.equal(
      decode(encode({ ...model, photos: [item, { id }, { id }] } as Mosaic)),
      null
    );
  }
  for (const mutation of [
    { version: 2 },
    { width: "auto" },
    { layout: "unknown" },
    { photos: [] },
    { photos: [photo] },
    { lightbox: "1" },
  ]) {
    assert.equal(decode(encode({ ...model, ...mutation } as Mosaic)), null);
  }
  assert.equal(decode("%E0%"), null);
});
