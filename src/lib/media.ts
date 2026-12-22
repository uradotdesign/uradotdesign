import { AsyncLocalStorage } from "node:async_hooks";
import { publicDirectusUrl } from "./config.ts";

export type MediaIndex = Record<string, { version: number; type: string }>;
const index = new AsyncLocalStorage<MediaIndex>();
export const withMediaIndex = <T>(files: MediaIndex, render: () => T) => index.run(files, render);
export const mediaInfo = (id?: string | null) => id ? index.getStore()?.[id] : undefined;

// An explicitly empty local alternative marks a decorative placement.
// Missing translations still fall back to the existing editorial copy.
export function placementAlt(rows: { languages_code: string; alt?: string | null }[] | undefined,
  language: string, fallback = "") {
  const local = rows?.find(row => row.languages_code === language)?.alt;
  return (local ?? fallback).trim();
}

const prefix = publicDirectusUrl + "/assets/";
function mediaId(src: string) {
  if (!src.startsWith(prefix)) return;
  return /^([0-9a-f-]{36})(?:\.[a-z0-9]+)?(?:\?|$)/i.exec(src.slice(prefix.length))?.[1];
}

// Only version derivatives of known public CMS images. Leave originals,
// previews, private token URLs and external embeds on their original policy.
export function versionDerivative(src: string) {
  const info = mediaInfo(mediaId(src));
  return info?.version && /^image\/(jpeg|png|webp|avif)$/.test(info.type)
    ? src + "&v=" + info.version : src;
}

export function editorialImage(attrs: Record<string, string>) {
  const id = mediaId(attrs.src || "");
  if (!id || attrs.srcset) return attrs;
  const url = new URL(attrs.src);
  const width = Number(url.searchParams.get("width"));
  const height = Number(url.searchParams.get("height"));
  if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 2400)
    || [...url.searchParams.keys()].some(k => !["width", "height"].includes(k))
    || !/^image\/(jpeg|png|webp)$/.test(mediaInfo(id)?.type || "")) return attrs;
  const image = (w: number) => versionDerivative(
    prefix + id + "?width=" + w + "&height=" + Math.max(1, Math.round(w * height / width)) + "&quality=80&format=webp"
  );
  const widths = [320, 480, 800, 1200, 1600].filter(n => n < width).concat(width);
  return {
    ...attrs, src: image(width),
    srcset: widths.map(w => image(w) + " " + w + "w").join(", "),
    sizes: "(max-width: " + width + "px) 100vw, " + width + "px",
    width: attrs.width || String(width), height: attrs.height || String(height),
    loading: attrs.loading || "lazy", decoding: "async",
  };
}
