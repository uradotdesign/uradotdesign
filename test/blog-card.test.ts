import assert from "node:assert/strict";
import test from "node:test";
import { blogCard, postFieldLanguage } from "../src/lib/blog-card.ts";
import type { BlogPost } from "../src/lib/directus-types.ts";

const en = { languages_code: "en", title: "A walk", excerpt: "Outside", content: "<p>One step</p>" };
const post: BlogPost = {
  id: 1, status: "published", slug: "walk", published_date: "2026-01-01", title: "Legacy",
  author: { id: "1", full_name: "Author", photo: "photo", email: "private@example.org" },
  translations: [en],
};

test("blog cards keep localized reading times without storing article bodies or author contact details", () => {
  const de = { languages_code: "de", title: "Ein Spaziergang", content: "<p>" + "Schritt ".repeat(201) + "</p>" };
  const card = blogCard({ ...post, translations: [en, de] });
  assert.equal(card.en.readingTime, 1);
  assert.equal(card.de.readingTime, 2);
  assert.equal(card.de.title, de.title);
  assert.equal(card.de.titleLanguage, "de");
  assert.equal(card.de.excerpt, en.excerpt);
  assert.equal(card.de.excerptLanguage, "en");
  assert.deepEqual(card.author, { full_name: "Author", photo: "photo" });
  assert.doesNotMatch(JSON.stringify(card), /<p>|private@/);
});

test("missing and copied translations use English, independently for each field", () => {
  assert.equal(postFieldLanguage(post, "content", "de"), "en");
  assert.equal(blogCard(post).de.readingTime, 1);
  const partial = { ...post, translations: [en, { ...en, languages_code: "de", content: "Ein Schritt" }] };
  assert.equal(postFieldLanguage(partial, "title", "de"), "en");
  assert.equal(postFieldLanguage(partial, "content", "de"), "de");
  assert.equal(postFieldLanguage(partial, "content", "en"), "en");
});
