import { AsyncLocalStorage } from "node:async_hooks";
import { publicDirectusUrl } from "./config.ts";

export type MediaIndex = Record<string, {
  version: number; type: string; title?: string; width?: number; height?: number;
  description?: string | null; focal_point_x?: number | null; focal_point_y?: number | null;
  alt_en?: string | null; alt_de?: string | null;
}>;
const index = new AsyncLocalStorage<{ files: MediaIndex; language: string; preview: boolean }>();
export const withMediaIndex = <T>(files: MediaIndex, render: () => T, language = "en", preview = false) =>
  index.run({ files, language, preview }, render);
export const mediaInfo = (id?: string | null) => id ? index.getStore()?.files[id] : undefined;

export function mediaAlt(idOrUrl?: string | null) {
  if (!idOrUrl) return "";
  const file = mediaInfo(mediaId(idOrUrl) ?? idOrUrl);
  return localizedFileAlt(file);
}

export function localizedFileAlt(file?: Partial<MediaIndex[string]>) {
  return (index.getStore()?.language === "de" ? file?.alt_de : file?.alt_en)?.trim() || "";
}

// Directus stores the focal point in source pixels. CSS object-position
// expects a percentage of each axis, including when the coordinate is zero.
export function mediaObjectPosition(id: string) {
  const { focalX, focalY } = focalPosition(mediaInfo(id));
  return `${focalX}% ${focalY}%`;
}

export function focalPosition(file?: Partial<MediaIndex[string]> | null) {
  const percent = (coordinate?: number | null, size?: number) =>
    coordinate != null && Number.isFinite(coordinate) && size && size > 0
      ? Math.min(100, Math.max(0, Math.round(coordinate / size * 10000) / 100)) : 50;
  return {
    focalX: percent(file?.focal_point_x, file?.width),
    focalY: percent(file?.focal_point_y, file?.height),
  };
}

export function canServeAvif(src?: string | null) {
  return !!src && !src.includes("?") &&
    /^image\/(jpeg|png|webp)$/.test(mediaInfo(mediaId(src))?.type || "");
}

// An explicitly empty local alternative marks a decorative placement.
// Missing translations still fall back to the existing editorial copy.
export function placementAlt(rows: { languages_code: string; alt?: string | null }[] | undefined,
  language: string, fallback = "") {
  const local = rows?.find(row => row.languages_code === language)?.alt;
  return (local ?? fallback).trim();
}

const prefix = publicDirectusUrl + "/assets/";
export function mediaId(src: string) {
  if (!src.startsWith(prefix)) return;
  return /^([0-9a-f-]{36})(?:\.[a-z0-9]+)?(?:\?|$)/i.exec(src.slice(prefix.length))?.[1];
}

// Only version derivatives of known public CMS images. Leave originals,
// previews, private token URLs and external embeds on their original policy.
export function versionDerivative(src: string) {
  if (index.getStore()?.preview) return src;
  const info = mediaInfo(mediaId(src));
  return info?.version && /^image\/(jpeg|png|webp|avif)$/.test(info.type)
    ? src + "&v=" + info.version : src;
}

export function editorialImage(attrs: Record<string, string>) {
  const id = mediaId(attrs.src || "");
  if (!id) return attrs;
  const alt = mediaAlt(id);
  // Directus copies the file title when inserting images. Keep explicit
  // placement text, including an empty alternative for decoration.
  if (alt && (attrs.alt == null || attrs.alt === mediaInfo(id)?.title)) {
    attrs = { ...attrs, alt };
  }
  if (attrs.srcset) return attrs;
  const url = new URL(attrs.src);
  const file = mediaInfo(id);
  let width = Number(url.searchParams.get("width"));
  let height = Number(url.searchParams.get("height"));
  if (!url.search && file?.width && file.height) {
    const scale = Math.min(1, 2400 / Math.max(file.width, file.height));
    width = Math.round(file.width * scale);
    height = Math.round(file.height * scale);
  }
  if (![width, height].every(n => Number.isInteger(n) && n > 0 && n <= 2400)
    || [...url.searchParams.keys()].some(k => !["width", "height"].includes(k))
    || !/^image\/(jpeg|png|webp)$/.test(file?.type || "")) return attrs;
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
