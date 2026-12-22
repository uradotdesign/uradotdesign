import { Parser } from "htmlparser2";
import { mediaAlt } from "./media.ts";

// Shared custom HTML has no translation rows. Patch only image alternatives,
// keeping script/style bodies, whitespace and interactive attributes intact.
export function sharedMedia(html: string) {
  if (!html.includes("/assets/")) return html;
  const edits: { start: number; end: number; value: string }[] = [];
  const ranges = new Map<string, [number, number]>();
  const parser = new Parser({
    onopentagname() { ranges.clear(); },
    onattribute(key, _value, quote) {
      if (quote && !ranges.has(key)) ranges.set(key, [parser.startIndex, parser.endIndex]);
    },
    onopentag(tag, attrs) {
      const localize = (source: string, key: string) => {
        const alt = mediaAlt(attrs[source]);
        if (!alt || attrs[key] === "") return;
        const value = alt.replaceAll("&", "&amp;").replaceAll('"', "&quot;")
          .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
        const range = ranges.get(key);
        if (range) {
          edits.push({ start: range[0], end: range[1], value: key + '="' + value + '"' });
        } else if (attrs[key] == null) {
          const start = parser.startIndex + 1 + tag.length;
          edits.push({ start, end: start, value: " " + key + '="' + value + '"' });
        }
      };
      if (tag === "img") localize("src", "alt");
      if (tag === "before-after-toggle") {
        localize("before", "before-alt");
        localize("after", "after-alt");
      }
    },
  });
  parser.end(html);
  for (const { start, end, value } of edits.sort((a, b) => b.start - a.start)) {
    html = html.slice(0, start) + value + html.slice(end);
  }
  return html;
}
