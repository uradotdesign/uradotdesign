// Shared by the Studio extension and Astro. Only file IDs and placement
// settings travel with the article, including revisions and translations.
export const layouts = [
  ["three", "1 × 3", 3],
  ["four", "1 × 4", 4],
  ["square", "2 × 2", 4],
  ["six", "2 × 3", 6],
  ["staggered", "Staggered", 3],
  ["left", "Featured left", 3],
  ["right", "Featured right", 3],
  ["magazine", "Magazine", 5],
  ["pair", "Side by side", 2],
  ["banner", "Banner + pair", 3],
  ["nine", "3 × 3", 9],
  ["eight", "2 × 4", 8],
] as const;

export const choices = {
  gap: ["none", "small", "medium", "large"],
  width: ["content", "wide", "max"],
  start: ["left", "center", "right"],
  ratio: ["square", "landscape", "portrait", "original"],
  fit: ["cover", "contain"],
  corners: ["square", "rounded"],
} as const;
export type Photo = {
  id: string;
  x?: number;
  y?: number;
  alt_en?: string;
  alt_de?: string;
  caption_en?: string;
  caption_de?: string;
};
export type Mosaic = {
  version: 1;
  layout: (typeof layouts)[number][0];
  lightbox: boolean;
  photos: Photo[];
} & { [K in keyof typeof choices]: (typeof choices)[K][number] };

export function initial(): Mosaic {
  return {
    version: 1,
    layout: "three",
    gap: "small",
    width: "content",
    start: "left",
    ratio: "square",
    fit: "cover",
    corners: "square",
    lightbox: false,
    photos: [],
  };
}
export function slots(layout: Mosaic["layout"]) {
  return layouts.find((l) => l[0] === layout)?.[2] ?? 0;
}
export const validId = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);

export function encode(model: Mosaic) {
  return encodeURIComponent(JSON.stringify(model));
}
export function decode(value: unknown): Mosaic | null {
  if (typeof value !== "string" || value.length > 160000) return null;
  try {
    const v = JSON.parse(decodeURIComponent(value));
    if (
      v?.version !== 1 ||
      typeof v.lightbox !== "boolean" ||
      !Array.isArray(v.photos) ||
      !v.photos.length ||
      v.photos.length !== slots(v.layout)
    )
      return null;
    for (const [key, options] of Object.entries(choices)) {
      if (!(options as readonly string[]).includes(v[key])) return null;
    }
    for (const photo of v.photos) {
      if (!validId(photo?.id)) return null;
      for (const axis of ["x", "y"]) {
        if (axis in photo && !(Number.isFinite(photo[axis]) && photo[axis] >= 0 && photo[axis] <= 100))
          return null;
      }
      for (const field of ["alt_en", "alt_de", "caption_en", "caption_de"]) {
        if (field in photo && (typeof photo[field] !== "string" || photo[field].length > 360)) return null;
      }
    }
    return v;
  } catch {
    return null;
  }
}

// Apply visual placement separately from reading order. Center starts work
// on odd column counts. Other grids use their natural leading edge.
export function gridClasses(m: Mosaic) {
  return [
    "ura-tiles",
    "layout-" + m.layout,
    "space-" + m.gap,
    "start-" + m.start,
    "ratio-" + m.ratio,
    "fit-" + m.fit,
    "corners-" + m.corners,
  ].join(" ");
}
export function position(
  p: Photo,
  file?: { width?: number; height?: number; focal_point_x?: number | null; focal_point_y?: number | null }
) {
  const axis = (v?: number | null, length?: number) =>
    v != null && length && length > 0 ? Math.max(0, Math.min(100, (100 * v) / length)) : 50;
  return (
    (p.x ?? axis(file?.focal_point_x, file?.width)) +
    "% " +
    (p.y ?? axis(file?.focal_point_y, file?.height)) +
    "%"
  );
}
