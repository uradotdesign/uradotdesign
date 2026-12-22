/** Run after deploying ura-interfaces. Adds the Photo Mosaic tool and formatting presets. */
import { createDirectusAdmin } from "./lib/directus-admin.mjs";
import { withEditorFormats } from "./lib/editor-formats.mjs";
const { authRequest } = createDirectusAdmin();
const installed = (await authRequest("/extensions")).data;
if (!installed.some((e) => e.schema?.name === "ura-mosaic" && e.meta?.enabled))
  throw new Error("Enable the Photo Mosaic extension before configuring fields.");
const fields = (await authRequest("/fields")).data;
let changed = 0;
for (const field of fields) {
  if (field.collection.startsWith("directus_") || field.meta?.interface !== "input-rich-text-html") continue;
  const options = withEditorFormats(field.meta.options || {});
  if (JSON.stringify(options) === JSON.stringify(field.meta.options)) continue;
  if (!process.argv.includes("--dry-run"))
    await authRequest(`/fields/${field.collection}/${field.field}`, {
      method: "PATCH",
      body: JSON.stringify({ meta: { options } }),
    });
  changed++;
}
console.log(
  `${process.argv.includes("--dry-run") ? "Would update" : "Updated"} format menus on ${changed} rich-text fields.`
);
