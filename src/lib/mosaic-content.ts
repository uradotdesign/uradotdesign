import { parseDocument } from "htmlparser2";
import { decode, type Mosaic } from "../../directus-extensions/ura-interfaces/src/mosaic/model.ts";
import { richText } from "./rich-text.ts";

// Only Studio's top-level, empty atomic figures can become components.
// Preserve the original HTML slices and sanitize every surrounding fragment.
export function mosaicContent(value: unknown): (string | Mosaic)[] {
  if (typeof value !== "string" || !value.includes("data-ura-mosaic")) return [richText(value)];
  const doc = parseDocument(value, { withStartIndices: true, withEndIndices: true });
  const parts: (string | Mosaic)[] = [];
  let offset = 0;
  for (const node of doc.children) {
    if (
      node.type !== "tag" ||
      node.name !== "figure" ||
      node.children.length ||
      node.startIndex == null ||
      node.endIndex == null
    )
      continue;
    const model = decode(node.attribs["data-ura-mosaic"]);
    if (!model) continue;
    if (offset < node.startIndex) parts.push(richText(value.slice(offset, node.startIndex)));
    parts.push(model);
    offset = node.endIndex + 1;
  }
  if (offset < value.length) parts.push(richText(value.slice(offset)));
  return parts;
}
