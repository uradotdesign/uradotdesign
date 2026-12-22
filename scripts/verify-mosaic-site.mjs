// Run after the production Astro build, with a synthetic CMS and a loopback listener.
import { chromium, webkit } from "@playwright/test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { layouts, encode, initial } from "../directus-extensions/ura-interfaces/src/mosaic/model.ts";

const files = Array.from({ length: 9 }, (_, i) => ({
  id: "00000000-0000-4000-8000-" + String(i + 1).padStart(12, "0"),
  width: 800,
  height: 600,
  type: "image/png",
  modified_on: "2026-01-01T00:00:00Z",
  alt_en: "Photo " + i,
  alt_de: "Bild " + i,
}));
const content = layouts
  .map(([layout, , n], i) => {
    const model = {
      ...initial(),
      layout,
      lightbox: true,
      width: ["content", "wide", "max"][i % 3],
      start: i % 2 ? "right" : "left",
      ratio: ["square", "portrait", "landscape", "original"][i % 4],
      fit: i % 3 ? "cover" : "contain",
      gap: ["small", "medium", "large", "none"][i % 4],
      photos: files
        .slice(0, n)
        .map(({ id }) => ({ id, x: 25, y: 80, caption_en: "<b>English</b>", caption_de: "Deutsch" })),
    };
    return (
      "<p>Before " + i + '</p><figure data-ura-mosaic="' + encode(model) + '"></figure><p>After ' + i + "</p>"
    );
  })
  .join("");
Object.assign(process.env, {
  ASTRO_NODE_AUTOSTART: "disabled",
  DIRECTUS_URL: "http://cms.invalid",
  PUBLIC_DIRECTUS_URL: "http://cms.invalid",
  DIRECTUS_WEBSITE_TOKEN: "fixture",
  DIRECTUS_CONFIG_CACHE: "false",
  HTML_CACHE_ENABLED: "false",
});
globalThis.fetch = async (input) => {
  const u = new URL(input.url || input);
  if (u.hostname !== "cms.invalid") throw Error("Unexpected upstream " + u.hostname);
  const data =
    u.pathname === "/files"
      ? files
      : u.pathname === "/items/posts" && u.searchParams.get("limit") === "1"
        ? [
            {
              id: 1,
              slug: "mosaic",
              title: "Mosaic",
              seo_image: files[0].id,
              content,
              published_date: "2026-01-01",
              status: "published",
            },
          ]
        : [];
  return Response.json({ data });
};
const { handler } = await import("../dist/server/entry.mjs");
const server = createServer(handler);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port;
const browser =
  process.argv[2] === "webkit" ? await webkit.launch() : await chromium.launch({ channel: process.argv[2] });
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  page.setDefaultTimeout(6000);
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/assets/"))
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"/>',
      });
    return url.origin === base ? route.continue() : route.abort();
  });
  for (const [width, lang] of [
    [390, "de"],
    [1440, "en"],
  ]) {
    await page.setViewportSize({ width, height: 840 });
    const response = await page.goto(base + "/" + lang + "/blog/mosaic");
    assert.equal(response.status(), 200);
    const mosaics = page.locator(".photo-mosaic");
    assert.equal(await mosaics.count(), layouts.length);
    for (const [i, [layout, , n]] of layouts.entries()) {
      const block = mosaics.nth(i);
      assert.equal(await block.locator("img").count(), n);
      const info = await block.evaluate((el) => {
        const box = el.getBoundingClientRect();
        return [
          el.previousElementSibling?.textContent,
          (el.nextElementSibling?.matches("script")
            ? el.nextElementSibling.nextElementSibling
            : el.nextElementSibling
          )?.textContent,
          box.left >= 0 &&
            box.right <= innerWidth + 1 &&
            [...el.querySelectorAll("img")].every((img) => {
              const r = img.getBoundingClientRect();
              return r.width > 35 && r.height > 30 && r.left >= box.left - 1 && r.right <= box.right + 1;
            }),
        ];
      });
      assert.deepEqual(info, ["Before " + i, "After " + i, true], layout + " at " + width + "px: " + info);
    }
    const first = mosaics.first();
    assert.equal(
      await first.locator("img").first().getAttribute("alt"),
      lang === "de" ? "Bild 0" : "Photo 0"
    );
    assert.equal(
      await first.locator("figcaption").first().textContent(),
      lang === "de" ? "Deutsch" : "<b>English</b>"
    );
    assert.equal(await first.locator("figcaption b").count(), 0);
    assert.equal(await first.locator('source[type="image/avif"]').count(), 3);
    await first.locator("a").first().click();
    await page.locator("dialog.ura-viewer").waitFor();
    await page.keyboard.press("ArrowRight");
    assert.match(await page.locator(".ura-viewer p").innerText(), /^2 \/ 3/);
    await page.keyboard.press("Escape");
    await page.locator("dialog.ura-viewer").waitFor({ state: "detached" });
    assert.equal(
      await first
        .locator("a:first-of-type")
        .first()
        .evaluate((a) => document.activeElement === a),
      true
    );
    console.log(
      "Verified " + layouts.length + " layouts, captions, AVIF and keyboard lightbox at " + width + "px."
    );
  }
} finally {
  await browser.close();
  server.close();
  server.closeAllConnections();
}
