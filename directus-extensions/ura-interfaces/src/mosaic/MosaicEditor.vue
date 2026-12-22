<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from "vue";

import {
  choices,
  decode,
  encode,
  gridClasses,
  layouts,
  position,
  slots,
  validId,
  type Mosaic,
} from "./model";

type Asset = {
  id: string;
  title: string;
  type: string;
  width: number;
  height: number;
  alt_en?: string;
  alt_de?: string;
  focal_point_x?: number;
  focal_point_y?: number;
};
const props = defineProps<{ value: Mosaic; editing: boolean }>();
const emit = defineEmits<{ close: []; save: [model: Mosaic, failed: () => void] }>();
const model = reactive(props.value);
const dialog = ref<HTMLDialogElement>();
const assets = reactive<Record<string, Asset>>({});
const selected = ref(0);
const selectionTools = ref<HTMLElement>();
const current = computed(() => model.photos[selected.value]);
const total = computed(() => slots(model.layout));
const remaining = computed(() => total.value - model.photos.length);
const language = ref<"en" | "de">("en");
const phone = ref(false);
// Studio owns the theme. A manual Day/Night choice only affects the article preview.
const studioDark = ref(document.body.classList.contains("dark"));
const previewNight = ref<boolean>();
const night = computed(() => previewNight.value ?? studioDark.value);
const themeObserver = new MutationObserver(() => {
  studioDark.value = document.body.classList.contains("dark");
});
const library = ref(false);
const term = ref("");
const page = ref(1);
const pageSize = 12;
const results = ref<Asset[]>([]);
const pending = ref(false);
const saving = ref(false);
const error = ref("");
const message = ref("");
const types = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const fields = "id,title,type,width,height,alt_en,alt_de,focal_point_x,focal_point_y";
const src = (id: string, w = 200) => "/assets/" + id + "?width=" + w + "&fit=inside&format=webp";
const name = (id: string) => assets[id]?.title || "Photo";
const label = (v: string) => v[0].toUpperCase() + v.slice(1);
const centerAllowed = computed(() => ["three", "six", "nine", "staggered"].includes(model.layout));
const altKey = computed(() => (language.value === "en" ? "alt_en" : "alt_de"));
const captionKey = computed(() => (language.value === "en" ? "caption_en" : "caption_de"));
const focus = computed(() =>
  current.value ? position(current.value, assets[current.value.id]).split(" ").map(parseFloat) : [50, 50]
);
const supported = (a: Asset) => validId(a.id) && types.includes(a.type);
let drag = -1;
let request = 0;
function choose(layout: Mosaic["layout"]) {
  model.layout = layout;
  if (!centerAllowed.value && model.start === "center") model.start = "left";
}
function add(asset: Asset) {
  if (!supported(asset) || remaining.value <= 0) return;
  assets[asset.id] = asset;
  model.photos.push({ id: asset.id });
  selected.value = model.photos.length - 1;
  if (!remaining.value) library.value = false;
  error.value = "";
}
function remove(i: number) {
  model.photos.splice(i, 1);
  selected.value = Math.min(selected.value, Math.max(0, model.photos.length - 1));
}
function move(from: number, to: number) {
  if (from < 0 || to < 0 || from >= model.photos.length || to >= model.photos.length) return;
  model.photos.splice(to, 0, model.photos.splice(from, 1)[0]);
  selected.value = to;
  drag = -1;
}
// Studio can create rich-text tools outside a Vue injection context. Use
// the same origin and session as the asset thumbnails, including on upload.
async function filesRequest<T>(params: Record<string, string>, body?: FormData): Promise<T> {
  const response = await fetch("/files?" + new URLSearchParams(params), {
    method: body ? "POST" : "GET",
    body,
    credentials: "same-origin",
    mode: "same-origin",
    redirect: "error",
  });
  if (!response.ok) throw Error("Directus Files HTTP " + response.status);
  return (await response.json()).data;
}

async function browse() {
  const serial = ++request;
  pending.value = true;
  error.value = "";
  try {
    const data = await filesRequest<Asset[]>({
      fields,
      filter: JSON.stringify({ type: { _in: types } }),
      ...(term.value ? { search: term.value } : {}),
      sort: "-uploaded_on,id",
      limit: String(pageSize),
      page: String(page.value),
    });
    if (serial === request) results.value = data.filter(supported);
  } catch {
    if (serial === request)
      error.value = "Could not read the file library. Check your connection and try again.";
  } finally {
    if (serial === request) pending.value = false;
  }
}
function search() {
  page.value = 1;
  results.value = [];
  browse();
}
async function upload(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files || []);
  input.value = "";
  if (files.length > remaining.value || files.some((f) => !types.includes(f.type))) {
    error.value = "Choose up to " + remaining.value + " JPEG, PNG, WebP or AVIF files.";
    return;
  }
  saving.value = true;
  error.value = "";
  message.value = "";
  try {
    for (const file of files) {
      message.value = "Uploading " + file.name;
      const form = new FormData();
      form.append("file", file);
      const data = await filesRequest<Asset>({}, form);
      if (!supported(data)) throw Error("Unsupported file");
      add(data);
    }
    if (library.value) search();
  } catch {
    error.value = "An upload failed. Check the library before retrying. Completed uploads are kept.";
  } finally {
    saving.value = false;
    message.value = "";
  }
}
function save() {
  if (remaining.value !== 0 || saving.value) return;
  if (!decode(encode(model))) {
    error.value = "Check the photo settings and text lengths.";
    return;
  }
  emit("save", model, () => {
    error.value = "The article changed. Close and reopen this mosaic before saving.";
  });
}
function close() {
  if (!saving.value) emit("close");
}
onMounted(async () => {
  themeObserver.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  dialog.value!.showModal();
  if (!model.photos.length) return;
  try {
    const data = await filesRequest<Asset[]>({
      fields,
      filter: JSON.stringify({ id: { _in: model.photos.map((p) => p.id) } }),
    });
    for (const a of data) if (supported(a)) assets[a.id] = a;
    if (model.photos.some((p) => !assets[p.id]))
      error.value =
        "One or more images are missing or inaccessible. Check their permissions or replace them.";
  } catch {
    error.value = "Could not load file metadata. Saved settings are preserved.";
  }
});
onUnmounted(() => {
  themeObserver.disconnect();
  dialog.value?.close();
});
</script>

<template>
  <dialog
    ref="dialog"
    class="ura-composer"
    aria-labelledby="ura-photo-title"
    @cancel.prevent="close"
    @keydown.stop
  >
    <header>
      <h2 id="ura-photo-title">Photo Mosaic</h2>
      <button class="cancel" :disabled="saving" @click="close">Cancel</button>
      <button class="primary" :disabled="!!remaining || saving" @click="save">
        {{ editing ? "Update" : "Insert" }} mosaic
      </button>
    </header>
    <p v-if="error" role="alert">{{ error }}</p>
    <main>
      <aside>
        <h3>Layout <small>Rows × columns</small></h3>
        <div class="presets">
          <button
            v-for="[id, text, n] in layouts"
            :key="id"
            :disabled="saving"
            :aria-pressed="model.layout === id"
            @click="choose(id)"
          >
            <span aria-hidden="true" class="ura-tiles mini" :class="'layout-' + id">
              <span v-for="j in n" :key="j"></span> </span
            >{{ text }} <small>{{ n }}</small>
          </button>
        </div>
        <h3>
          Photos <small aria-live="polite">{{ model.photos.length }} of {{ total }}</small>
        </h3>
        <div class="thumbs">
          <button
            v-for="(photo, i) of model.photos"
            :key="i"
            :aria-label="'Photo ' + (i + 1) + ', ' + name(photo.id)"
            :aria-pressed="i === selected"
            draggable="true"
            @dragstart="
              drag = i;
              $event.dataTransfer?.setData('text/plain', String(i));
            "
            @dragend="drag = -1"
            @dragover.prevent
            @drop.prevent="move(drag, i)"
            @click="selected = i"
          >
            <img :src="src(photo.id)" alt="" draggable="false" /><span>{{ i + 1 }}</span>
          </button>
        </div>
        <div v-if="current" class="row">
          <button :disabled="!selected" @click="move(selected, selected - 1)">← Earlier</button>
          <button :disabled="selected === model.photos.length - 1" @click="move(selected, selected + 1)">
            Later →
          </button>
          <button class="remove" :disabled="saving" @click="remove(selected)">Remove</button>
        </div>
        <p v-if="remaining < 0" role="status">
          Remove {{ -remaining }} photos or select a larger layout. No files will be deleted.
        </p>
        <div v-if="remaining > 0" class="row">
          <button
            :aria-expanded="library"
            :disabled="saving"
            @click="
              library = !library;
              if (library) search();
            "
          >
            {{ library ? "Hide library" : "Choose existing" }}
          </button>
          <button :disabled="saving" @click="($refs.upload as HTMLInputElement).click()">
            Upload photos
          </button>
          <input ref="upload" type="file" multiple hidden :accept="types.join(',')" @change="upload" />
        </div>
        <p aria-live="polite">
          {{
            message ||
            "Drag to reorder or select a photo and use Earlier and Later. Uploads stay in Files even if you cancel."
          }}
        </p>
        <div v-if="library" class="library">
          <form class="row" @submit.prevent="search">
            <input
              type="search"
              v-model.trim="term"
              aria-label="Search files"
              placeholder="Search files"
            /><button>Search</button>
          </form>
          <p v-if="pending">Loading photos…</p>
          <div v-else class="thumbs">
            <button
              v-for="item of results"
              :key="item.id"
              :disabled="saving"
              :title="item.title"
              @click="add(item)"
            >
              <img :src="src(item.id)" :alt="item.title || 'Select photo'" />
            </button>
          </div>
          <p v-if="!pending && !results.length">No matches on this page.</p>
          <div class="row">
            <button
              :disabled="page === 1 || pending"
              @click="
                page--;
                browse();
              "
            >
              Previous
            </button>
            <span>{{ page }}</span><button
              :disabled="results.length < pageSize || pending"
              @click="
                page++;
                browse();
              "
            >
              Next
            </button>
          </div>
        </div>
        <h3>Appearance</h3>
        <div class="options">
          <label v-for="(items, key) in choices" :key="key"
            >{{ key === "start" ? "First photo" : label(key) }}
            <select v-model="model[key]">
              <option v-for="v in items" :key="v" :value="v" :disabled="v === 'center' && !centerAllowed">
                {{ label(v) }}
              </option>
            </select>
          </label>
        </div>
        <label class="row check"
          ><input type="checkbox" v-model="model.lightbox" /> Open photos in a lightbox</label
        >
        <div v-if="current" ref="selectionTools">
          <h3>
            Photo {{ selected + 1 }} <small> {{ name(current.id) }}</small>
          </h3>
          <label
            >Alt text ({{ language.toUpperCase() }})<input
              type="text"
              v-model="current[altKey]"
              maxlength="360"
              :placeholder="assets[current.id]?.[altKey] || 'Describe this image'"
          /></label>
          <label
            >Caption ({{ language.toUpperCase() }})<input
              type="text"
              v-model="current[captionKey]"
              maxlength="360"
              placeholder="Optional caption"
          /></label>
          <div v-if="model.fit === 'cover' && model.ratio !== 'original'" class="options">
            <label v-for="(axis, j) of ['x', 'y'] as const" :key="axis"
              >Focus {{ axis.toUpperCase() }} · {{ Math.round(focus[j]) }}%
              <input
                type="range"
                min="0"
                max="100"
                :value="focus[j]"
                @input="current[axis] = Number(($event.target as HTMLInputElement).value)"
              />
            </label>
          </div>
          <button
            v-if="current.x != null || current.y != null"
            @click="
              delete current.x;
              delete current.y;
            "
          >
            Reset to library focus
          </button>
        </div>
      </aside>
      <section aria-label="Website preview">
        <div class="row switches">
          <button :title="phone ? 'Show desktop preview' : 'Show phone preview'" @click="phone = !phone">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path v-if="phone" d="M6 2h12v20H6zM10 18h4" />
              <path v-else d="M2 4h20v13H2zM12 17v4M8 21h8" />
            </svg>
            {{ phone ? "Phone" : "Desktop" }}
          </button>
          <button :title="night ? 'Show Day preview' : 'Show Night preview'" @click="previewNight = !night">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path v-if="night" d="M21 13a9 9 0 1 1-10-10 8 8 0 0 0 10 10Z" />
              <g v-else>
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
              </g>
            </svg>
            {{ night ? "Night" : "Day" }}
          </button>
          <div class="languages" role="group" aria-label="Photo text language">
            <button
              v-for="lang in ['en', 'de'] as const"
              :key="lang"
              :aria-pressed="language === lang"
              @click="language = lang"
            >
              {{ lang.toUpperCase() }}
            </button>
          </div>
        </div>
        <div class="sheet" :class="{ night, phone }">
          <div class="ura-mosaic" :class="model.width">
            <div :class="gridClasses(model)">
              <figure v-for="i in total" :key="i" class="ura-tile">
                <template v-if="model.photos[i - 1]">
                  <button
                    class="ura-frame"
                    :style="{
                      '--original':
                        (assets[model.photos[i - 1].id]?.width || 1) +
                        ' / ' +
                        (assets[model.photos[i - 1].id]?.height || 1),
                    }"
                    :aria-label="'Select photo ' + i"
                    @click="
                      selected = i - 1;
                      selectionTools?.scrollIntoView({ block: 'nearest' });
                    "
                  >
                    <img
                      :src="src(model.photos[i - 1].id, 640)"
                      alt=""
                      :style="{
                        objectPosition: position(model.photos[i - 1], assets[model.photos[i - 1].id]),
                      }"
                    />
                  </button>
                  <figcaption v-if="model.photos[i - 1][captionKey]">
                    {{ model.photos[i - 1][captionKey] }}
                  </figcaption>
                </template>
                <div v-else class="ura-frame empty">{{ i }}</div>
              </figure>
            </div>
          </div>
        </div>
        <p>
          Choose a photo to edit its focus, alt text or caption. EN and DE switch the language of the photo
          text.
        </p>
      </section>
    </main>
  </dialog>
</template>

<style>
.ura-editor-node {
  padding: 12px;
  border: 1px solid var(--theme--border-color);
  border-radius: 6px;
}
.ura-editor-node button {
  color: var(--theme--primary);
  cursor: pointer;
  padding-bottom: 8px;
}
.ura-editor-node > div {
  display: flex;
  gap: 4px;
  overflow: hidden;
}
.ura-editor-node > div img {
  width: 10%;
  height: 62px;
  object-fit: cover;
  margin: 0;
}
/* Mounted on body outside Studio's Vue app. Use the same theme properties
   as v-card, v-button and v-input, including when the active theme changes. */
.ura-composer {
  --pad: var(--theme--form--field--input--padding, 0.875rem);
  --gap: var(--theme--form--column-gap, 1.75rem);
  --radius: var(--theme--border-radius, 6px);
  --stroke: var(--theme--border-width, 1px);
  --line: var(--stroke) solid var(--theme--border-color);
  --field: var(--theme--form--field--input--background, Canvas);
  --surface: var(--theme--form--field--input--background-subdued, Canvas);
  --focus: var(--focus-ring-width, 2px) solid var(--focus-ring-color, Highlight);
  position: fixed;
  inset: 0;
  margin: auto;
  width: min(77rem, 96vw);
  max-width: none;
  height: 92dvh;
  max-height: none;
  border: 0;
  border-radius: var(--radius);
  padding: 0;
  overflow: hidden;
  background: var(--surface);
  color: var(--theme--foreground, CanvasText);
  color-scheme: inherit;
  font: inherit;
  line-height: 1.5;
}
.ura-composer[open] {
  display: flex;
  flex-direction: column;
}
.ura-composer::backdrop {
  background: var(--overlay-color, rgb(0 0 0 / 60%));
}
.ura-composer * {
  box-sizing: border-box;
}
.ura-composer :is(header, .row) {
  display: flex;
  flex-wrap: wrap;
  gap: 0.625rem;
  align-items: center;
}
.ura-composer header {
  border-bottom: var(--line);
  padding: var(--pad) var(--gap);
}
.ura-composer h2 {
  color: var(--theme--foreground-accent);
  font-size: 1.125rem;
  font-weight: 600;
  margin: 0 auto 0 0;
}
.ura-composer h3 {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--pad);
  color: var(--theme--form--field--label--foreground);
  font-size: 0.9375rem;
  font-weight: var(--theme--form--field--label--font-weight, 600);
  margin: var(--gap) 0 var(--pad);
}
.ura-composer aside > h3:first-child {
  margin-top: 0;
}
.ura-composer :is(small, p) {
  font-size: 0.8125rem;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.ura-composer p {
  margin: var(--pad) 0 0;
}
.ura-composer [role="alert"] {
  background: var(--theme--danger-background);
  padding: var(--pad) var(--gap);
  margin: 0;
  border-inline-start: 4px solid var(--theme--danger);
}
.ura-composer main {
  min-height: 0;
  flex: 1;
  display: grid;
  grid-template-columns: min(27rem, 52%) minmax(0, 1fr);
}
.ura-composer aside,
.ura-composer section {
  min-width: 0;
  padding: var(--gap);
  overflow: auto;
  overscroll-behavior: contain;
}
.ura-composer aside {
  border-inline-end: var(--line);
}
.ura-composer aside .row {
  margin-top: var(--pad);
}
.ura-composer :where(header, aside, .switches) button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-width: 0;
  min-height: var(--button-height-default, 2.5rem);
  padding: 0 1rem;
  border: var(--stroke) solid transparent;
  border-radius: var(--radius);
  background: var(--theme--background-normal);
  color: var(--theme--foreground);
  font: inherit;
  font-weight: 600;
  font-size: 0.875rem;
  line-height: 1.4286;
  cursor: pointer;
  transition: background-color var(--fast, 0s), border-color var(--fast, 0s);
}
.ura-composer :where(header, aside, .switches) button:hover {
  background: var(--theme--background-accent);
}
.ura-composer .cancel {
  background: transparent;
}
.ura-composer .remove {
  margin-inline-start: auto;
  background: var(--theme--danger-background);
  color: var(--theme--foreground-accent);
}
.ura-composer .remove:hover {
  background: var(--theme--danger-accent);
  color: var(--foreground-inverted);
}
.ura-composer button.primary,
.ura-composer .languages button[aria-pressed="true"] {
  background: var(--theme--primary);
  color: var(--foreground-inverted);
}
.ura-composer button.primary:hover {
  background: var(--theme--primary-accent);
}
.ura-composer button:disabled {
  cursor: not-allowed;
  color: var(--theme--foreground-subdued);
  background: var(--theme--background-normal);
}
.ura-composer :focus-visible {
  outline: var(--focus);
  outline-offset: var(--focus-ring-offset, 2px);
}
.ura-composer label {
  display: block;
  min-width: 0;
  color: var(--theme--form--field--label--foreground);
  font-weight: var(--theme--form--field--label--font-weight, 600);
}
.ura-composer :is(select, input[type="search"], input[type="text"]) {
  display: block;
  width: 100%;
  min-width: 0;
  height: var(--theme--form--field--input--height, 3.375rem);
  border: var(--stroke) solid var(--theme--form--field--input--border-color);
  border-radius: var(--radius);
  box-shadow: var(--theme--form--field--input--box-shadow);
  padding: 0 var(--pad);
  background: var(--field);
  color: var(--theme--form--field--input--foreground);
  font: inherit;
  font-weight: 500;
  appearance: none;
}
.ura-composer input::placeholder {
  color: var(--theme--form--field--input--foreground-subdued);
}
.ura-composer :is(select, input[type="search"], input[type="text"]):hover {
  border-color: var(--theme--form--field--input--border-color-hover);
}
.ura-composer :is(select, input[type="search"], input[type="text"]):focus {
  outline: var(--focus-ring-width, 2px) solid var(--theme--form--field--input--focus-ring-color);
  outline-offset: var(--focus-ring-offset-invert, -2px);
}
.ura-composer label :is(input:not([type="checkbox"]), select) {
  margin-top: 0.375rem;
}
.ura-composer label:has(select) {
  position: relative;
}
.ura-composer label:has(select)::after {
  content: "";
  pointer-events: none;
  position: absolute;
  inset-inline-end: var(--pad);
  bottom: calc(var(--theme--form--field--input--height, 3.375rem) / 2 - 2px);
  width: 0.5rem;
  height: 0.5rem;
  border: solid var(--theme--foreground);
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
}
.ura-composer select {
  padding-inline-end: 2.25rem;
  cursor: pointer;
}
.ura-composer :is(input[type="checkbox"], input[type="range"]) {
  appearance: auto;
  accent-color: var(--theme--primary);
  cursor: pointer;
}
.ura-composer input[type="checkbox"] {
  width: 1.125rem;
  height: 1.125rem;
}
.ura-composer input[type="range"] {
  width: 100%;
}
.ura-composer label.check {
  display: flex;
  gap: 0.4375rem;
  color: var(--theme--foreground);
  font-weight: 500;
  cursor: pointer;
}
@media (forced-colors: none) {
  .ura-composer .check input {
    appearance: none;
    display: grid;
    place-content: center;
    flex-shrink: 0;
    border: 2px solid var(--theme--foreground-subdued);
    border-radius: 2px;
    background: transparent;
  }
  .ura-composer .check:hover input,
  .ura-composer .check input:checked {
    border-color: var(--theme--primary);
  }
  .ura-composer .check input:checked {
    background: var(--theme--primary);
  }
  .ura-composer .check input:checked::before {
    content: "";
    width: 6px;
    height: 11px;
    border: solid var(--foreground-inverted);
    border-width: 0 2px 2px 0;
    transform: translateY(-1px) rotate(45deg);
  }
}
.ura-composer :is(label + label, label + .options, .options + button) {
  margin-top: var(--pad);
}
.ura-composer .presets,
.ura-composer .options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.5rem;
}
.ura-composer .options {
  gap: var(--pad);
}
.ura-composer .options label {
  margin: 0;
}
.ura-composer .presets button,
.ura-composer .thumbs button {
  background: var(--field);
  border: var(--stroke) solid var(--theme--form--field--input--border-color);
}
.ura-composer .presets button {
  justify-content: flex-start;
  padding: 0.5rem;
  min-height: 2.875rem;
  text-align: start;
  font-size: 0.8125rem;
}
.ura-composer .presets small {
  margin-inline-start: auto;
}
.ura-composer :is(.presets, .thumbs) button:hover {
  border-color: var(--theme--form--field--input--border-color-hover);
}
.ura-composer :is(.presets, .thumbs) button[aria-pressed="true"],
.ura-composer aside button[aria-expanded="true"] {
  background: var(--theme--primary-background);
  border-color: var(--theme--primary);
  box-shadow: inset 0 0 0 1px var(--theme--primary);
  color: var(--theme--foreground-accent);
}
.ura-composer .mini {
  width: 28px;
  flex: none;
  height: 21px;
  gap: 2px;
  --tile: 28%;
}
.ura-composer .mini > span {
  background: currentColor;
  border-radius: 1px;
  opacity: 0.68;
  min-height: 4px;
}
.ura-composer [aria-pressed="true"] .mini {
  color: var(--theme--primary);
}
.ura-composer .mini.layout-staggered > span {
  flex: 1;
}
.ura-composer input[type="file"][hidden] {
  display: none;
}
.ura-composer .thumbs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.5rem;
}
.ura-composer .thumbs button {
  position: relative;
  padding: 3px;
  aspect-ratio: 1.18;
  min-height: 0;
  overflow: hidden;
}
.ura-composer .thumbs [draggable] {
  cursor: grab;
}
.ura-composer .thumbs img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: calc(var(--radius) - 3px);
}
.ura-composer .thumbs span {
  position: absolute;
  left: 0.375rem;
  top: 0.375rem;
  color: var(--theme--foreground-accent);
  background: var(--field);
  padding: 0 0.3125rem;
  border-radius: calc(var(--radius) / 2);
}
.ura-composer .thumbs [aria-pressed="true"] span {
  color: var(--foreground-inverted);
  background: var(--theme--primary);
}
.ura-composer .library {
  margin-top: var(--pad);
  padding: var(--pad);
  background: var(--theme--background);
  border-radius: var(--radius);
}
.ura-composer .library form {
  margin: 0 0 var(--pad);
}
.ura-composer .library input {
  flex: 1;
}
.ura-composer .library .row {
  justify-content: space-between;
}
.ura-composer section {
  background: var(--theme--background);
}
.ura-composer .switches {
  justify-content: center;
  margin: 0 0 var(--gap);
}
.ura-composer .switches button {
  min-height: var(--button-height-sm, 2rem);
  padding: 0 0.75rem;
  font-size: 0.8125rem;
}
.ura-composer .switches svg {
  width: 1.125rem;
  height: 1.125rem;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.75;
}
.ura-composer .languages {
  display: flex;
}
.ura-composer .languages button:first-child {
  border-start-end-radius: 0;
  border-end-end-radius: 0;
}
.ura-composer .languages button:last-child {
  border-start-start-radius: 0;
  border-end-start-radius: 0;
}
/* Only the canvas represents the website's Day and Night backgrounds. */
.ura-composer .sheet {
  margin: auto;
  padding: 6% 3%;
  border-radius: var(--radius);
  background: #fafafa;
  color: #0d111b;
}
.ura-composer .night {
  background: #0d111b;
  color: #fff;
}
.ura-composer .phone {
  max-width: 390px;
}
.ura-composer .ura-mosaic {
  margin: auto;
}
.ura-composer .ura-tiles .ura-tile figcaption {
  font-family: inherit;
}
.ura-composer .sheet:not(.phone) .content {
  width: 78%;
  max-width: 672px;
}
.ura-composer .sheet:not(.phone) .wide {
  width: 90%;
}
.ura-composer .sheet .ura-frame {
  border: 0;
  padding: 0;
  min-height: 0;
  background: transparent;
}
.ura-composer .sheet button.ura-frame {
  cursor: pointer;
}
.ura-composer .sheet .empty {
  display: grid;
  place-items: center;
  background: color-mix(in srgb, currentColor 12%, transparent);
}
@media (max-width: 52rem) {
  .ura-composer {
    --gap: var(--pad);
    width: 100%;
    height: 100dvh;
    border-radius: 0;
  }
  .ura-composer main {
    display: flex;
    flex-direction: column;
  }
  .ura-composer aside {
    flex: 1;
    border: 0;
  }
  .ura-composer section {
    order: -1;
    max-height: 34dvh;
    border-bottom: var(--line);
  }
  .ura-composer header h2 {
    font-size: 1rem;
  }
  .ura-composer button {
    padding-inline: 0.625rem;
  }
}
@media (max-width: 26rem) {
  .ura-composer :is(header, .row) {
    gap: 0.375rem;
  }
  .ura-composer :is(header, .row) button {
    font-size: 0.8125rem;
    padding-inline: 0.5rem;
  }
  .ura-composer .presets button {
    font-size: 0.75rem;
    gap: 0.375rem;
  }
}
@media (max-width: 22rem) {
  .ura-composer .presets small {
    display: none;
  }
  .ura-composer header h2 {
    width: 100%;
  }
  .ura-composer header {
    justify-content: flex-end;
  }
}
</style>
