import type { Editor } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import { forwardRef, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import { imageFiles, saveImage } from "../lib/images";
import { errorMessage } from "../services/settingsService";

export interface RichToolbarHandle {
  /** Opens the link box (Ctrl+K). */
  openLink: () => void;
}

interface Props {
  editor: Editor | null;
  onError?: (message: string) => void;
  className?: string;
}

const svg = (d: ReactNode) => (
  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);
const LinkGlyph = svg(
  <>
    <path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
    <path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
  </>,
);
const TableGlyph = svg(
  <>
    <rect x="3" y="4" width="18" height="16" rx="2" />
    <path d="M3 10h18M9 4v16" />
  </>,
);
const ImageGlyph = svg(
  <>
    <rect x="3" y="3" width="18" height="18" rx="2" />
    <circle cx="9" cy="9" r="2" />
    <path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21" />
  </>,
);

const btn =
  "flex h-6 min-w-6 items-center justify-center rounded px-1 text-xs transition-colors disabled:opacity-35 text-ink-600 hover:bg-ink-200/60 hover:text-ink-900 dark:text-ink-300 dark:hover:bg-ink-800 dark:hover:text-white";
const on = "bg-accent-100 text-accent-800! dark:bg-accent-500/20 dark:text-accent-200!";

/** Toolbar for RichEditor. Buttons light up for the formatting at the cursor. */
export const RichToolbar = forwardRef<RichToolbarHandle, Props>(function RichToolbar({ editor, onError, className = "" }, ref) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [href, setHref] = useState("");

  const state = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e
        ? {
            bold: e.isActive("bold"),
            italic: e.isActive("italic"),
            strike: e.isActive("strike"),
            code: e.isActive("code"),
            heading: e.isActive("heading"),
            bullet: e.isActive("bulletList"),
            ordered: e.isActive("orderedList"),
            task: e.isActive("taskList"),
            quote: e.isActive("blockquote"),
            link: e.isActive("link"),
            table: e.isActive("table"),
            editable: e.isEditable,
          }
        : null,
  });

  const openLinkBox = () => {
    if (!editor) return;
    setHref((editor.getAttributes("link").href as string | undefined) ?? "https://");
    setLinkOpen(true);
  };
  useImperativeHandle(ref, () => ({ openLink: openLinkBox }));

  const applyLink = () => {
    if (!editor) return;
    const url = href.trim();
    const chain = editor.chain().focus().extendMarkRange("link");
    if (!url || url === "https://") chain.unsetLink().run();
    else {
      const full = /^(https?:\/\/|mailto:)/i.test(url) ? url : `https://${url}`;
      if (editor.state.selection.empty && !editor.isActive("link")) {
        editor.chain().focus().insertContent({ type: "text", text: full, marks: [{ type: "link", attrs: { href: full } }] }).run();
      } else chain.setLink({ href: full }).run();
    }
    setLinkOpen(false);
  };

  const b = (label: ReactNode, title: string, active: boolean | undefined, run: () => void, extra = "") => (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={!state?.editable}
      tabIndex={-1}
      onMouseDown={(e) => e.preventDefault()}
      onClick={run}
      className={`${btn} ${active ? on : ""} ${extra}`}
    >
      {label}
    </button>
  );
  const c = () => editor!.chain().focus();
  const sep = <span className="mx-0.5 h-4 w-px bg-ink-200 dark:bg-ink-700" aria-hidden />;

  return (
    <div className={`relative flex flex-wrap items-center gap-0.5 ${className}`} role="toolbar" aria-label="Formatting">
      {b("B", "Bold (Ctrl+B)", state?.bold, () => c().toggleBold().run(), "font-bold")}
      {b("I", "Italic (Ctrl+I)", state?.italic, () => c().toggleItalic().run(), "italic font-serif")}
      {b("S", "Strikethrough (Ctrl+Shift+X)", state?.strike, () => c().toggleStrike().run(), "line-through")}
      {b("</>", "Inline code (Ctrl+E)", state?.code, () => c().toggleCode().run(), "font-mono text-[10px]")}
      {sep}
      {b("H", "Heading (Ctrl+Shift+H)", state?.heading, () => {
        const e = editor!;
        if (e.isActive("heading", { level: 1 })) c().setHeading({ level: 2 }).run();
        else if (e.isActive("heading", { level: 2 })) c().setHeading({ level: 3 }).run();
        else if (e.isActive("heading", { level: 3 })) c().setParagraph().run();
        else c().setHeading({ level: 1 }).run();
      }, "font-bold")}
      {b("•", "Bulleted list (Ctrl+Shift+8)", state?.bullet, () => c().toggleBulletList().run(), "text-base leading-none")}
      {b("1.", "Numbered list (Ctrl+Shift+7)", state?.ordered, () => c().toggleOrderedList().run(), "text-[11px]")}
      {b("☐", "Checklist (Ctrl+Shift+9)", state?.task, () => c().toggleTaskList().run())}
      {b("❝", "Quote (Ctrl+Shift+.)", state?.quote, () => c().toggleBlockquote().run())}
      {sep}
      {b(LinkGlyph, "Link (Ctrl+K)", state?.link || linkOpen, openLinkBox)}
      {b(TableGlyph, "Insert table", state?.table, () => c().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run())}
      {b(ImageGlyph, "Image (or paste / drag one in)", false, () => fileInput.current?.click())}

      {state?.table && (
        <span className="anim-fade-in ml-1 flex items-center gap-0.5 rounded-md bg-ink-200/50 px-1 dark:bg-ink-800">
          <span className="px-1 text-[10px] font-medium text-ink-500">Table</span>
          {b("+row", "Add row below", false, () => c().addRowAfter().run(), "text-[10px]")}
          {b("+col", "Add column right", false, () => c().addColumnAfter().run(), "text-[10px]")}
          {b("−row", "Delete row", false, () => c().deleteRow().run(), "text-[10px]")}
          {b("−col", "Delete column", false, () => c().deleteColumn().run(), "text-[10px]")}
          {b("✕", "Delete table", false, () => c().deleteTable().run(), "text-[10px] hover:text-red-600!")}
        </span>
      )}

      {linkOpen && (
        <div
          className="anim-scale-in absolute top-full left-0 z-40 mt-1 flex w-80 items-center gap-1.5 rounded-lg border border-ink-200 bg-ink-50 p-1.5 shadow-lg dark:border-ink-700 dark:bg-ink-850"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setLinkOpen(false);
              editor?.commands.focus();
            }
          }}
        >
          <input
            autoFocus
            value={href}
            onChange={(e) => setHref(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                applyLink();
              }
            }}
            onFocus={(e) => e.target.select()}
            placeholder="https://…"
            aria-label="Link address"
            className="input min-w-0 flex-1 py-1 text-xs"
          />
          <button type="button" className="btn-primary py-1! text-xs!" onClick={applyLink}>
            Apply
          </button>
          {state?.link && (
            <button type="button" className="btn-ghost py-1! text-xs!" onClick={() => { c().extendMarkRange("link").unsetLink().run(); setLinkOpen(false); }}>
              Remove
            </button>
          )}
        </div>
      )}

      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        multiple
        hidden
        onChange={async (e) => {
          const files = imageFiles(e.target.files);
          e.target.value = "";
          for (const file of files) {
            try {
              const src = await saveImage(file);
              editor?.chain().focus().setImage({ src, alt: "" }).run();
            } catch (err) {
              onError?.(`Couldn't add ${file.name}: ${errorMessage(err)}`);
            }
          }
        }}
      />
    </div>
  );
});
