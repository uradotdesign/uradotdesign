import type { BlogPost } from "./directus-types.ts";
import { getLocalizedField, type Language } from "./i18n.ts";
import { calculateReadingTime } from "./reading-time.ts";

// Some German rows were seeded with exact copies of their English fields.
// Mark only fallback text as English, leaving translated controls in German.
export function postFieldLanguage(post: BlogPost, field: "title" | "content" | "excerpt", lang: Language): Language {
  if (lang === "en") return "en";
  const local = getLocalizedField(post, field, lang);
  const english = getLocalizedField(post, field, "en");
  return !local || local === english ? "en" : lang;
}

// Compute both languages on a cache miss. Never store article bodies, blocks
// or the entire author record in listing and related-post caches.
export function blogCard(post: BlogPost) {
  const copy = (lang: Language) => ({
    title: getLocalizedField(post, "title", lang) || post.title,
    titleLanguage: postFieldLanguage(post, "title", lang),
    excerpt: getLocalizedField(post, "excerpt", lang),
    excerptLanguage: postFieldLanguage(post, "excerpt", lang),
    readingTime: calculateReadingTime(getLocalizedField(post, "content", lang)),
  });
  const author = post.author && typeof post.author === "object" ? post.author : null;
  return {
    slug: post.slug,
    published_date: post.published_date,
    badge: post.badge,
    cover_image: post.cover_image,
    author: author && { full_name: author.full_name, photo: author.photo },
    en: copy("en"),
    de: copy("de"),
  };
}

export type BlogCard = ReturnType<typeof blogCard>;
