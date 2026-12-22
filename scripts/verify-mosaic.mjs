// Run the compiled bundle through Studio's own extension registry, serializer
// and normalization check. File operations are isolated from real CMS data.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { chromium, webkit } from "@playwright/test";
import { PATCHED_EDITOR } from "./patch-directus-picker.mjs";

const assets = process.argv[2];
const files = await readdir(assets);
const entry = (prefix) => "./" + files.find((name) => name.startsWith(prefix) && name.endsWith(".entry.js"));
const imports = {
  "@tiptap/core": entry("@tiptap_core."),
  "@directus/extensions-sdk": entry("@directus_extensions-sdk."),
  vue: entry("vue."),
};
const browser =
  process.argv[3] === "webkit" ? await webkit.launch() : await chromium.launch({ channel: process.argv[3] });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (e) => {
    console.error(e.message);
    errors.push(e.message);
  });
  await page.route("**/*", async (route) => {
    const path = new URL(route.request().url()).pathname.slice(1);
    if (!path)
      return route.fulfill({
        contentType: "text/html",
        body:
          '<style>body { font: 500 13px/1.5 "Studio Test", sans-serif; }</style><script type="importmap">' +
          JSON.stringify({ imports }) +
          '</script><div id="mount"></div><div id="body"></div>',
      });
    if (path === "files") {
      const file = (i) => ({
        id: "00000000-0000-4000-8000-" + String(i).padStart(12, "0"),
        title: "Test " + i,
        type: "image/png",
        width: 800,
        height: 600,
      });
      const upload = route.request().method() === "POST";
      if (upload) assert.match(route.request().postData() || "", /name="file"; filename="photo.png"/);
      return route.fulfill({
        json: { data: upload ? file(10) : Array.from({ length: 9 }, (_, i) => file(i + 1)) },
      });
    }
    if (path === "bundle.js")
      return route.fulfill({
        contentType: "text/javascript",
        path: "directus-extensions/ura-interfaces/dist/app.js",
      });
    if (path.startsWith("assets/"))
      return route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="60"/>',
      });
    if (!files.includes(path)) return route.abort();
    if (path === PATCHED_EDITOR)
      return route.fulfill({
        contentType: "text/javascript",
        body:
          (await readFile(join(assets, path), "utf8")) +
          "\nexport {lt as build,ut as configure,it as output,at as input,Yt as check};",
      });
    return route.fulfill({ contentType: "text/javascript", path: join(assets, path) });
  });
  await page.goto("http://localhost/");
  await page.evaluate(
    async ({ studio, registry }) => {
      const { Editor } = await import("@tiptap/core");
      const { shallowRef } = await import("vue");
      const { richtexts } = await import("./bundle.js");
      const { l: register } = await import(registry);
      const { build, configure, output, input, check } = await import(studio);
      register(richtexts);
      // Match Studio's detached extension context. No injected API or parent Vue app.
      const config = configure({ extensions: ["ura-mosaic"] });
      const button = config.buttons.find((b) => b.key === "ura-mosaic:insert");
      if (!button) throw Error("Missing toolbar button");
      const editor = new Editor({
        element: document.querySelector("#body"),
        extensions: build(config.extensions),
        content: "<p>Before</p><p>After</p>",
      });
      window.insert = () => {
        editor.commands.setTextSelection(7);
        button.command(editor);
      };
      window.reopen = () => {
        const saved = output(editor.getHTML());
        const state = check(shallowRef(saved), config.extensions, config.key);
        state.checkValue();
        if (state.normalizationLocked.value) throw Error("Studio normalization changed the mosaic");
        editor.commands.setContent(input(saved));
        if (output(editor.getHTML()) !== saved) throw Error("Mosaic round trip failed");
        return saved;
      };

      window.insert();
    },
    { studio: "./" + PATCHED_EDITOR, registry: "./" + files.find((n) => /^extensions-.*\.js$/.test(n)) }
  );
  const click = (text) => page.getByRole("button", { name: text, exact: true }).click();
  await click("Choose existing");
  await click("Test 1");
  await click("Test 2");
  await page
    .locator("input[type=file]")
    .setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from("fixture") });
  const photos = page.locator("aside > .thumbs button");
  if (process.argv[3] !== "webkit") {
    await photos.first().dragTo(photos.nth(2));
    assert.match(await photos.nth(2).getAttribute("aria-label"), /Test 1/);
    await photos.nth(2).dragTo(photos.first());
    await photos.nth(2).click();
  }
  await click("← Earlier");
  await page.getByLabel("Caption (EN)").fill("Photo & <text>");
  const studioFont = await page.locator("body").evaluate((el) => getComputedStyle(el).fontFamily);
  for (const selector of ["h2", "label", "button", "select", "input[placeholder]", "figcaption"]) {
    const family = await page
      .locator(`.ura-composer ${selector}`)
      .first()
      .evaluate((el) => getComputedStyle(el).fontFamily);
    assert.equal(family, studioFont, `Studio font for ${selector}`);
  }
  await click("DE");
  await page.getByLabel("Caption (DE)").fill("Überblick");
  await click("Insert mosaic");
  const saved = await page.evaluate(() => window.reopen());
  assert.match(saved, /^<p>Before<\/p><figure data-ura-mosaic="[^"]+"><\/figure><p>After<\/p>$/);
  const unpack = (html) => JSON.parse(decodeURIComponent(html.match(/data-ura-mosaic="([^"]+)"/)[1]));
  const data = unpack(saved);
  assert.deepEqual(
    data.photos.map((p) => Number(p.id.slice(-2))),
    [1, 10, 2]
  );
  assert.equal(data.photos[1].caption_en, "Photo & <text>");
  assert.equal(data.photos[1].caption_de, "Überblick");
  await page.locator(".ura-editor-node button").click();
  await page.locator(".presets button").filter({ hasText: "Staggered" }).click();
  await click("Update mosaic");
  assert.equal(unpack(await page.evaluate(() => window.reopen())).layout, "staggered");
  assert.deepEqual(errors, []);
  console.log("Verified toolbar, upload, library, order, localization, normalization and editing.");
} finally {
  await browser.close();
}
