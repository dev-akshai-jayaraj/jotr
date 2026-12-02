import type { Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { Placeholder } from "@tiptap/extensions";
import { EditorContent, useEditor } from "@tiptap/react";
import { forwardRef, useEffect, useImperativeHandle, useRef, type MouseEvent, type RefObject } from "react";
import { useSpelling, type DraftWords } from "../hooks/useSpelling";
import { copyImage, imageMenu } from "../lib/copyImage";
import { commandShortcuts, type EditorUi } from "../lib/editor/commands";
import { noteSchemaExtensions } from "../lib/editor/schema";
import { misspellingAt, replaceWord, Spelling } from "../lib/editor/spelling";
import { imageFiles, openLink, saveImage } from "../lib/images";
import { htmlToMarkdown, isRichHtml } from "../lib/paste";
import { looksLikeMarkdown, markdownToHtml } from "../lib/richtext";
import { docToMarkdown } from "../lib/serialize";
import { errorMessage } from "../services/settingsService";
import { spellService } from "../services/spellService";
import { showMenu, showToast, type MenuItem } from "./Overlays";

export interface RichEditorHandle {
  focus: (position?: "start" | "end") => void;
  editor: Editor | null;
}

interface Props {
  /** Stored Markdown. */
  value: string;
  onChange: (markdown: string) => void;
  /** The note being edited; null for one that isn't saved yet. */
  noteId: string | null;
  /** Ignored words of a note that isn't saved yet. */
  draftWords?: DraftWords;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  onImageError?: (message: string) => void;
  /** Ctrl+Backspace (clear the draft) — handled by the parent instead of deleting a word. */
  onClearRequest?: () => void;
  /** The toolbar, whose link box and image picker have keyboard shortcuts. */
  toolbar: RefObject<EditorUi | null>;
  /** Receives the editor instance (for the toolbar). */
  onEditor?: (editor: Editor | null) => void;
}

/** Spaces the user typed are part of the note. */
const PARSE = { preserveWhitespace: true } as const;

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

const selectedImage = (editor: Editor): string | null => {
  const { selection } = editor.state;
  return selection instanceof NodeSelection && selection.node.type.name === "image" ? String(selection.node.attrs.src ?? "") : null;
};

/** Formatted (WYSIWYG) note editor that reads and writes Markdown. */
export const RichEditor = forwardRef<RichEditorHandle, Props>(function RichEditor(
  { value, onChange, noteId, draftWords, placeholder = "What's on your mind?", disabled, className = "", onImageError, onClearRequest, toolbar, onEditor },
  ref,
) {
  const lastEmitted = useRef(value);
  const plainPaste = useRef(false);
  const browserSpelling = useRef(false);
  const editorRef = useRef<Editor | null>(null);
  // Latest callbacks for handlers created once at editor construction.
  const cb = useRef({ onChange, onImageError, onClearRequest, toolbar });
  cb.current = { onChange, onImageError, onClearRequest, toolbar };

  const shortcuts = useRef(
    commandShortcuts(
      () => ({
        openLink: () => cb.current.toolbar.current?.openLink(),
        pickImage: () => cb.current.toolbar.current?.pickImage(),
      }),
      () => ({
        "Mod-Backspace": () => {
          if (!cb.current.onClearRequest) return false;
          cb.current.onClearRequest();
          return true;
        },
      }),
    ),
  ).current;

  const editor = useEditor({
    extensions: [...noteSchemaExtensions(), Placeholder.configure({ placeholder }), Spelling.configure({ check: spellService.check }), shortcuts],
    content: markdownToHtml(value),
    parseOptions: PARSE,
    editable: !disabled,
    editorProps: {
      attributes: () => ({
        class: "qn-editor",
        spellcheck: String(browserSpelling.current),
        "aria-label": "Note content",
        role: "textbox",
        "aria-multiline": "true",
      }),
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
      handleDOMEvents: {
        // Ctrl+C on an image copies the picture. Other apps can't open the note's own reference to it.
        copy: (_view, event) => {
          const src = editorRef.current && selectedImage(editorRef.current);
          if (!src) return false;
          event.preventDefault();
          void copyImage(src);
          return true;
        },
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
      const md = docToMarkdown(editor.state.doc);
      lastEmitted.current = md;
      cb.current.onChange(md);
    },
  });

  editorRef.current = editor;

  const spelling = useSpelling(editor, noteId, draftWords);
  browserSpelling.current = spelling.useBrowser;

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
    if (docToMarkdown(editor.state.doc) !== value.trim()) {
      editor.commands.setContent(markdownToHtml(value), { emitUpdate: false, parseOptions: PARSE });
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

  /** Spelling suggestions, image options, cut and copy. */
  const onContextMenu = (e: MouseEvent) => {
    if (!editor || browserSpelling.current) return;
    e.preventDefault();
    const { view, state } = editor;
    const byKeyboard = e.button !== 2; // the Menu key or Shift+F10: use the cursor
    const caret = byKeyboard ? view.coordsAtPos(state.selection.head) : null;
    const point = caret ? { x: caret.left, y: caret.bottom } : { x: e.clientX, y: e.clientY };

    let image = byKeyboard ? selectedImage(editor) : null;
    const wrap = (e.target as HTMLElement).closest(".qn-img");
    if (!byKeyboard && wrap) image = String(state.doc.nodeAt(view.posAtDOM(wrap, 0))?.attrs.src ?? "") || null;

    const pos = byKeyboard ? state.selection.head : view.posAtCoords({ left: e.clientX, top: e.clientY })?.pos;
    const wrong = image || pos === undefined || !editor.isEditable ? null : misspellingAt(editor, pos);
    const attempt = (action: Promise<void>) => void action.catch((err) => showToast(errorMessage(err), { error: true }));

    const edit: MenuItem[] = [];
    if (!state.selection.empty && !image) {
      const run = (name: "cut" | "copy") => () => {
        view.focus();
        document.execCommand(name);
      };
      if (editor.isEditable) edit.push({ label: "Cut", run: run("cut") });
      edit.push({ label: "Copy", run: run("copy") });
    }

    const groups = (suggestions: MenuItem[]): MenuItem[][] => {
      if (image) return [imageMenu(image)];
      if (!wrong) return [edit];
      if (wrong.ignored) return [[{ label: `Stop ignoring “${wrong.word}”`, run: () => attempt(spelling.stopIgnoring(wrong.word)) }], edit];
      return [
        suggestions,
        [
          { label: "Ignore in this note", run: () => attempt(spelling.ignore(wrong.word, false)) },
          { label: "Ignore in all notes", run: () => attempt(spelling.ignore(wrong.word, true)) },
        ],
        edit,
      ];
    };

    const needsSuggestions = wrong && !wrong.ignored;
    const first = groups(needsSuggestions ? [{ label: "Looking for suggestions…", run: () => {}, disabled: true }] : []);
    if (!first.some((g) => g.length)) return;
    const setGroups = showMenu({ ...point, groups: first, onClose: () => view.focus() });
    if (needsSuggestions) {
      const none = [{ label: "No suggestions", run: () => {}, disabled: true }];
      spellService.suggest(wrong.word).then(
        (words) => setGroups(groups(words.length ? words.map((w) => ({ label: w, strong: true, run: () => void replaceWord(editor, wrong, w) })) : none)),
        () => setGroups(groups(none)),
      );
    }
  };

  return <EditorContent editor={editor} onContextMenu={onContextMenu} className={`qn-editor-wrap min-h-0 overflow-y-auto ${className}`} />;
});
