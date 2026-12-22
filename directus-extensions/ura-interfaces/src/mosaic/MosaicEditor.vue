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
const night = ref(false);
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
onUnmounted(() => dialog.value?.close());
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
      <button :disabled="saving" @click="close">Cancel</button>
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
          <button :disabled="saving" @click="remove(selected)">Remove</button>
        </div>
        <p v-if="remaining < 0" role="status">
          Remove {{ -remaining }} photos or select a larger layout. No files will be deleted.
        </p>
        <div v-if="remaining > 0" class="row">
          <button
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
        <label class="row"
          ><input type="checkbox" v-model="model.lightbox" /> Open photos in a lightbox</label
        >
        <div v-if="current" ref="selectionTools">
          <h3>
            Photo {{ selected + 1 }} <small> {{ name(current.id) }}</small>
          </h3>
          <label
            >Alt text ({{ language.toUpperCase() }})<input
              v-model="current[altKey]"
              maxlength="360"
              :placeholder="assets[current.id]?.[altKey] || 'Describe this image'"
          /></label>
          <label
            >Caption ({{ language.toUpperCase() }})<input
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
      <section>
        <div class="row switches">
          <button :aria-pressed="phone" @click="phone = !phone">{{ phone ? "Phone" : "Desktop" }}</button>
          <button :aria-pressed="night" @click="night = !night">{{ night ? "Night" : "Day" }}</button>
          <button
            v-for="lang in ['en', 'de'] as const"
            :key="lang"
            :aria-pressed="language === lang"
            @click="language = lang"
          >
            {{ lang.toUpperCase() }}
          </button>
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
.ura-composer {
  position: fixed;
  inset: 0;
  margin: auto;
  width: min(1180px, 96vw);
  max-width: none;
  height: 92dvh;
  max-height: none;
  border: 0;
  border-radius: 12px;
  padding: 0;
  overflow: hidden;
  background: #fff;
  color: #192535;
  font: inherit;
  line-height: 1.45;
  --line: #d9dfe9;
  --ink: #344cce;
}
.ura-composer[open] {
  display: flex;
  flex-direction: column;
}
.ura-composer::backdrop {
  background: #07142699;
}
.ura-composer * {
  box-sizing: border-box;
}
.ura-composer :is(header, .row) {
  display: flex;
  gap: 7px;
  align-items: center;
  margin: 10px 0;
}
.ura-composer header {
  border-bottom: 1px solid var(--line);
  padding: 0 16px 10px;
}
.ura-composer h2 {
  font-size: 18px;
  font-weight: 650;
  margin-right: auto;
}
.ura-composer h3 {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 14px;
  font-weight: 650;
  margin: 17px 0 8px;
}
.ura-composer h3:first-child {
  margin-top: 0;
}
.ura-composer :is(small, p) {
  color: #556376;
  font-size: 12px;
  font-weight: 400;
  overflow-wrap: anywhere;
}
.ura-composer :is(button, select, input:not([type="range"], [type="file"], [type="checkbox"])) {
  font: inherit;
  font-size: 13px;
  color: #192535;
  display: block;
  background: white;
  min-width: 0;
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 7px 9px;
}
.ura-composer button {
  cursor: pointer;
}
.ura-composer :disabled {
  opacity: 0.52;
  cursor: default;
}
.ura-composer :focus-visible {
  outline: 3px solid #546bfa;
  outline-offset: 1px;
}
.ura-composer :is(input, select):not([type="checkbox"]) {
  width: 100%;
  margin-top: 3px;
}
.ura-composer :is(input[type="checkbox"], input[type="range"]) {
  appearance: auto;
  accent-color: var(--ink);
}
.ura-composer button:is(:hover, [aria-pressed="true"]) {
  color: var(--ink);
  background: #edf0ff;
  border-color: var(--ink);
}
.ura-composer button.primary {
  background: var(--ink);
  color: white;
}
.ura-composer main {
  min-height: 0;
  flex: 1;
  display: grid;
  grid-template-columns: 360px minmax(0, 1fr);
}
.ura-composer aside,
.ura-composer section {
  padding: 18px;
  overflow: auto;
  overscroll-behavior: contain;
}
.ura-composer section {
  background: #eef1f6;
}
.ura-composer .switches {
  justify-content: center;
  margin: 0 0 15px;
}
.ura-composer .sheet {
  margin: auto;
  padding: 6% 3%;
  background: #fff;
  color: #101622;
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
  background: transparent;
}
.ura-composer .sheet .empty {
  display: grid;
  place-items: center;
  background: #899dc038;
}
.ura-composer .presets,
.ura-composer .options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.ura-composer .presets button {
  display: flex;
  gap: 7px;
  align-items: center;
  font-size: 12px;
  padding: 6px;
}
.ura-composer .presets small {
  margin-left: auto;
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
.ura-composer .mini.layout-staggered > span {
  flex: 1;
}
.ura-composer input[type="file"][hidden] {
  display: none;
}
.ura-composer label {
  display: block;
  margin: 6px 0;
  font-size: 13px;
}
.ura-composer .thumbs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
}
.ura-composer .thumbs button {
  position: relative;
  padding: 2px;
  aspect-ratio: 1.18;
  overflow: hidden;
}
.ura-composer .thumbs img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 4px;
}
.ura-composer .thumbs span {
  position: absolute;
  left: 4px;
  top: 4px;
  color: white;
  background: #111c;
  padding: 0 5px;
  border-radius: 4px;
}
.ura-composer .thumbs [aria-pressed="true"] {
  outline: 2px solid var(--ink);
}
.ura-composer p {
  margin: 8px 0;
}
.ura-composer [role="alert"] {
  color: #942313;
  margin: 0 18px 6px;
}
.ura-composer .library {
  padding: 4px 8px;
  background: #f4f6fb;
  border-radius: 6px;
}
@media (max-width: 760px) {
  .ura-composer main {
    display: flex;
    flex-direction: column;
  }
  .ura-composer aside {
    flex: 1;
  }
  .ura-composer section {
    order: -1;
    max-height: 34dvh;
    padding: 8px;
  }
  .ura-composer header h2 {
    font-size: 14px;
  }
}
</style>
