import { defineRichText, useApi } from "@directus/extensions-sdk";
import { Node, type Editor } from "@tiptap/core";
import { createApp, getCurrentInstance } from "vue";
import MosaicEditor from "./MosaicEditor.vue";
import { decode, encode, initial, type Mosaic } from "./model";
import "./layout.css";

const name = "uraMosaic";
type Api = ReturnType<typeof useApi>;

function open(editor: Editor, api: Api | undefined, at?: number) {
  if (!api || !editor.isEditable || editor.isDestroyed) return;
  const { selection, doc } = editor.state;
  const pos = at ?? selection.from;
  const node = doc.nodeAt(pos);
  const editing = node?.type.name === name;
  const value = editing ? decode(node.attrs.value) : initial();
  if (!value) return;
  const host = document.createElement("div");
  document.body.append(host);
  const app = createApp(MosaicEditor, {
    value,
    api,
    editing,
    onClose() {
      app.unmount();
      host.remove();
      if (!editor.isDestroyed) editor.commands.focus();
    },
    onSave(next: Mosaic, failed: () => void) {
      // Keep async uploads from replacing a different selection or revision.
      if (editor.isDestroyed || !editor.isEditable || !doc.eq(editor.state.doc)) return failed();
      const attrs = { value: encode(next) };
      const range = editing ? { from: pos, to: pos + node.nodeSize } : { from: pos, to: pos };
      if (!editor.commands.insertContentAt(range, { type: name, attrs })) return failed();
      app.unmount();
      host.remove();
      editor.commands.focus();
    },
  });
  app.mount(host);
}

// Directus also probes factories outside Vue during schema symmetry checks.
function apiForField() {
  return getCurrentInstance() ? useApi() : undefined;
}

export default defineRichText({
  id: "ura-mosaic",
  name: "Photo Mosaic",
  extensions: () => {
    const api = apiForField();
    return [
      Node.create({
        name,
        group: "block",
        atom: true,
        draggable: true,
        priority: 90,
        addAttributes: () => ({
          value: {
            default: "",
            parseHTML: (el) => el.getAttribute("data-ura-mosaic"),
            renderHTML: (attrs) => ({ "data-ura-mosaic": attrs.value }),
          },
        }),
        parseHTML: () => [{ tag: "figure[data-ura-mosaic]", priority: 1100 }],
        renderHTML: ({ HTMLAttributes }) => ["figure", HTMLAttributes],
        addNodeView() {
          return ({ node, editor, getPos }) => {
            const model = decode(node.attrs.value);
            const dom = document.createElement("figure");
            dom.className = "ura-mosaic ura-editor-node";
            dom.contentEditable = "false";
            if (!model) {
              dom.textContent = "Photo Mosaic · Unsupported data";
              return { dom };
            }
            const edit = document.createElement("button");
            edit.type = "button";
            edit.textContent = "Edit Photo Mosaic · " + model.photos.length + " images";
            edit.addEventListener("click", () => {
              const pos = getPos();
              if (pos != null) open(editor, api, pos);
            });
            const strip = document.createElement("div");
            for (const photo of model.photos) {
              const image = document.createElement("img");
              image.alt = photo.alt_en || "";
              image.src = "/assets/" + photo.id + "?width=160&height=120&fit=cover";
              strip.append(image);
            }
            dom.append(edit, strip);
            strip.ondblclick = () => edit.click();
            return { dom, stopEvent: (e) => edit.contains(e.target as globalThis.Node) };
          };
        },
      }),
    ];
  },
  buttons: () => {
    const api = apiForField();
    return [
      {
        key: "insert",
        label: "Photo Mosaic",
        icon: "photo_library",
        isActive: (editor) => editor.isActive(name),
        isDisabled: (editor) => editor.state.selection.$from.depth > 1 || editor.isActive("codeBlock"),
        command: (editor) => open(editor, api),
      },
    ];
  },
});
