import { Extension, type Editor } from "@tiptap/core";
import Image from "@tiptap/extension-image";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { TableCell, TableHeader, TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { imageFiles, openLink, resolveImageSrc, saveImage } from "../lib/images";
import { htmlToMarkdown, isRichHtml } from "../lib/paste";
import { htmlToMarkdownSync, looksLikeMarkdown, markdownToHtml } from "../lib/richtext";
import { errorMessage } from "../services/settingsService";

export interface RichEditorHandle {
  focus: (position?: "start" | "end") => void;
  editor: Editor | null;
}

interface Props {
  /** Stored Markdown. */
  value: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  onImageError?: (message: string) => void;
  /** Ctrl+Backspace (clear the draft) — handled by the parent instead of deleting a word. */
  onClearRequest?: () => void;
  /** Ctrl+K — the parent's toolbar shows its link box. */
  onLinkRequest?: () => void;
  /** Receives the editor instance (for the toolbar). */
  onEditor?: (editor: Editor | null) => void;
}

/** Table cells remember their column alignment (Markdown `:---:` / `---:`). */
const alignAttr = {
  align: {
    default: null as string | null,
    parseHTML: (el: HTMLElement) => el.style.textAlign || el.getAttribute("align") || null,
    renderHTML: (attrs: { align?: string | null }) => (attrs.align ? { style: `text-align: ${attrs.align}` } : {}),
  },
};
const AlignedCell = TableCell.extend({ addAttributes() { return { ...this.parent?.(), ...alignAttr }; } });
const AlignedHeader = TableHeader.extend({ addAttributes() { return { ...this.parent?.(), ...alignAttr }; } });

/** Images keep their `qnimg://` reference in the document but display through the app's image server. */
const NoteImage = Image.extend({
  addNodeView() {
    return ({ node }) => {
      const wrap = document.createElement("span");
      wrap.className = "qn-img";
      const img = document.createElement("img");
      img.alt = node.attrs.alt ?? "";
      img.draggable = false;
      const url = resolveImageSrc(node.attrs.src ?? "");
      const fail = () => {
        wrap.textContent = `🖼 ${node.attrs.alt || "Image unavailable"}`;
        wrap.className = "qn-img qn-img-missing";
      };
      if (url) {
        img.src = url;
        img.onerror = fail;
        wrap.appendChild(img);
      } else fail();
      return { dom: wrap };
    };
  },
}).configure({ inline: false, allowBase64: false });

async function insertImageFiles(editor: Editor, files: File[], onError?: (m: string) => void) {
  for (const file of files) {
    try {
      const src = await saveImage(file);
      const alt = file.name && !/^image\.\w+$/i.test(file.name) ? file.name.replace(/\.[^.]+$/, "") : "";
      editor.chain().focus().setImage({ src, alt }).run();
    } catch (e) {
      onError?.(`Couldn't add ${file.name || "the image"}: ${errorMessage(e)}`);
    }
  }
}

/** Formatted (WYSIWYG) note editor that reads and writes Markdown. */
export const RichEditor = forwardRef<RichEditorHandle, Props>(function RichEditor(
  { value, onChange, placeholder = "What's on your mind?", disabled, className = "", onImageError, onClearRequest, onLinkRequest, onEditor },
  ref,
) {
  const lastEmitted = useRef(value);
  const plainPaste = useRef(false);
  const editorRef = useRef<Editor | null>(null);
  // Latest callbacks for handlers created once at editor construction.
  const cb = useRef({ onChange, onImageError, onClearRequest, onLinkRequest });
  cb.current = { onChange, onImageError, onClearRequest, onLinkRequest };

  const shortcuts = useRef(
    Extension.create({
      name: "qnShortcuts",
      addKeyboardShortcuts() {
        return {
          "Mod-Shift-x": () => this.editor.commands.toggleStrike(),
          "Mod-Shift-.": () => this.editor.commands.toggleBlockquote(),
          "Mod-Shift-h": () => {
            const e = this.editor;
            if (e.isActive("heading", { level: 1 })) return e.commands.setHeading({ level: 2 });
            if (e.isActive("heading", { level: 2 })) return e.commands.setHeading({ level: 3 });
            if (e.isActive("heading", { level: 3 })) return e.commands.setParagraph();
            return e.commands.setHeading({ level: 1 });
          },
          "Mod-k": () => {
            cb.current.onLinkRequest?.();
            return !!cb.current.onLinkRequest;
          },
          "Mod-Backspace": () => {
            if (!cb.current.onClearRequest) return false;
            cb.current.onClearRequest();
            return true;
          },
        };
      },
    }),
  ).current;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        underline: false, // Markdown has no underline
        link: { openOnClick: false, autolink: true, linkOnPaste: true, HTMLAttributes: { rel: null, target: null } },
      }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({ table: { resizable: false }, tableCell: false, tableHeader: false }),
      AlignedCell,
      AlignedHeader,
      NoteImage,
      Placeholder.configure({ placeholder }),
      shortcuts,
    ],
    content: markdownToHtml(value),
    editable: !disabled,
    editorProps: {
      attributes: { class: "qn-editor", spellcheck: "true", "aria-label": "Note content", role: "textbox", "aria-multiline": "true" },
      handleKeyDown: (_view, event) => {
        if (event.ctrlKey && event.shiftKey && event.code === "KeyV") plainPaste.current = true;
        return false;
      },
      handleClick: (_view, _pos, event) => {
        // Ctrl+click opens a link (a plain click just places the cursor, as in Word).
        const a = (event.target as HTMLElement).closest("a");
        if (a && (event.ctrlKey || event.metaKey)) {
          void openLink(a.getAttribute("href") ?? "");
          return true;
        }
        return false;
      },
      handlePaste: (view, event) => {
        const plain = plainPaste.current;
        plainPaste.current = false;
        const data = event.clipboardData;
        const ed = editorRef.current;
        if (!data || !ed) return false;
        const files = imageFiles(data.items);
        const html = data.getData("text/html");
        const text = data.getData("text/plain");

        if (files.length && !html) {
          void insertImageFiles(ed, files, cb.current.onImageError);
          return true;
        }
        if (plain) return false; // Ctrl+Shift+V: ProseMirror pastes plain text
        // Rich text goes through the note's Markdown pipeline so the result matches what gets saved.
        if (html && isRichHtml(html)) {
          void htmlToMarkdown(html).then((md) => md && ed.chain().focus().insertContent(markdownToHtml(md)).run());
          return true;
        }
        // Markdown typed elsewhere (raw "## heading", "| table |", "- item"): render it.
        if (!html && text && looksLikeMarkdown(text) && !view.state.selection.$from.parent.type.spec.code) {
          ed.chain().focus().insertContent(markdownToHtml(text)).run();
          return true;
        }
        return false;
      },
      handleDrop: (_view, event) => {
        const files = imageFiles((event as DragEvent).dataTransfer?.files);
        const ed = editorRef.current;
        if (!files.length || !ed) return false;
        event.preventDefault();
        void insertImageFiles(ed, files, cb.current.onImageError);
        return true;
      },
    },
    onUpdate: ({ editor }) => {
      const md = htmlToMarkdownSync(editor.getHTML());
      lastEmitted.current = md;
      cb.current.onChange(md);
    },
  });

  editorRef.current = editor;

  useEffect(() => {
    onEditor?.(editor);
    return () => onEditor?.(null);
  }, [editor]); // eslint-disable-line react-hooks/exhaustive-deps

  // Outside changes (note loaded into the edit window, switched note, cleared after save)
  // replace the document. Tracked per editor instance: React (StrictMode) and TipTap can
  // recreate the editor, and a new instance must always receive the current value.
  const syncedEditor = useRef<Editor | null>(null);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (syncedEditor.current === editor && value === lastEmitted.current) return; // our own edit echoing back
    syncedEditor.current = editor;
    lastEmitted.current = value;
    if (htmlToMarkdownSync(editor.getHTML()) !== value.trim()) {
      editor.commands.setContent(markdownToHtml(value), { emitUpdate: false });
    }
  }, [value, editor]);

  useEffect(() => {
    // `false`: don't emit an "update" — it would report the (possibly not yet loaded) content as an edit.
    if (editor && !editor.isDestroyed) editor.setEditable(!disabled, false);
  }, [disabled, editor]);

  useImperativeHandle(ref, () => ({
    focus: (position = "end") => editor?.commands.focus(position),
    editor,
  }), [editor]);

  return <EditorContent editor={editor} className={`qn-editor-wrap min-h-0 overflow-y-auto ${className}`} />;
});
