/** Native Directus formats backed by committed CSS, independent of CMS scans. */
export const EDITOR_FORMATS = [
  { title: "Ura: Section label", block: "p", classes: "ura-section-label" },
  { title: "Ura: Lead paragraph", block: "p", classes: "ura-lead" },
  { title: "Ura: Highlight", inline: "span", classes: "ura-highlight" },
];

// The built-in Directus 12.7 toolbar applies only when options.toolbar is
// absent. Preserve it when adding the first contributed button to a field.
const builtin = [
  "bold",
  "italic",
  "underline",
  "h1",
  "h2",
  "h3",
  "numlist",
  "bullist",
  "removeformat",
  "blockquote",
  "customLink",
  "customImage",
  "customMedia",
  "hr",
  "code",
  "fullscreen",
];

export function withMosaic(options = {}) {
  const extensions = options.extensions ?? [];
  const toolbar = options.toolbar ?? builtin;
  if (!Array.isArray(extensions) || !Array.isArray(toolbar)) throw new Error("Unknown Studio toolbar format");
  const button = "ura-mosaic:insert";
  return {
    ...options,
    extensions: extensions.includes("ura-mosaic") ? extensions : [...extensions, "ura-mosaic"],
    toolbar: toolbar.includes(button) ? toolbar : [button, ...toolbar],
  };
}

export function withEditorFormats(options = {}) {
  const stored =
    typeof options.customFormats === "string" ? JSON.parse(options.customFormats) : options.customFormats;
  if (stored != null && !Array.isArray(stored)) {
    throw new Error("Existing custom formats must be an array; refusing to replace them.");
  }
  const formats = [...(stored || [])];
  for (const format of EDITOR_FORMATS) {
    if (!formats.some((item) => item.classes === format.classes)) formats.push(format);
  }
  return withMosaic({ ...options, customFormats: formats });
}
