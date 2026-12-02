import { Fragment, useState, type ReactNode } from "react";
import { imageMenu } from "../lib/copyImage";
import { nesting, parseBlocks, type Align, type Block, type Run } from "../lib/export/model";
import { isSafeLink, openLink, resolveImageSrc } from "../lib/images";
import { showMenu } from "./Overlays";

/**
 * Renders note Markdown safely as React elements (never HTML strings).
 * Shares its parser with the exporters, so what you see is what you export.
 */

interface Props {
  text: string;
  /** When provided, checklist boxes are clickable and report their line index. */
  onToggleTask?: (lineIndex: number) => void;
  compact?: boolean;
  className?: string;
}

function NoteImage({ src, alt, compact, inline }: { src: string; alt: string; compact?: boolean; inline?: boolean }) {
  const [failed, setFailed] = useState(false);
  const url = resolveImageSrc(src);
  if (!url || failed) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-dashed border-ink-300 px-2 py-0.5 text-xs text-ink-500 dark:border-ink-600">
        🖼 {alt || "Image unavailable"}
      </span>
    );
  }
  return (
    <img
      src={url}
      alt={alt}
      title={alt || undefined}
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
      onContextMenu={(e) => {
        e.preventDefault();
        showMenu({ x: e.clientX, y: e.clientY, groups: [imageMenu(src)] });
      }}
      className={
        inline
          ? "inline-block max-h-[1.6em] rounded align-text-bottom"
          : `my-1.5 block max-w-full rounded-lg border border-ink-200/70 object-contain shadow-sm dark:border-ink-700 ${compact ? "max-h-40" : "max-h-80"}`
      }
    />
  );
}

/** Text with its line breaks. */
const withBreaks = (text: string): ReactNode =>
  text.includes("\n")
    ? text.split("\n").map((line, i) => (
        <Fragment key={i}>
          {i > 0 && <br />}
          {line}
        </Fragment>
      ))
    : text;

function renderRuns(runs: Run[], key: string): ReactNode[] {
  return runs.map((r, i) => {
    const k = `${key}-${i}`;
    if (r.image) return <NoteImage key={k} src={r.image} alt={r.text} inline />;
    let node: ReactNode = r.code ? (
      <code className="rounded bg-ink-100 px-1 py-px font-mono text-[0.85em] text-accent-800 dark:bg-ink-800 dark:text-accent-300">
        {r.text}
      </code>
    ) : (
      withBreaks(r.text)
    );
    if (r.italic) node = <em>{node}</em>;
    if (r.bold) node = <strong className="font-semibold">{node}</strong>;
    if (r.strike) node = <del className="text-ink-500">{node}</del>;
    if (r.link && isSafeLink(r.link)) {
      const url = r.link;
      node = (
        <a
          href={url}
          title={url}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            void openLink(url);
          }}
          className="cursor-pointer text-accent-700 underline decoration-accent-300 underline-offset-2 hover:decoration-accent-600 dark:text-accent-300"
        >
          {node}
        </a>
      );
    }
    return <span key={k}>{node}</span>;
  });
}

const alignClass: Record<Align, string> = { left: "text-left", center: "text-center", right: "text-right" };

const indentStyle = (n: number) => ({ paddingLeft: `${n * 1.1}rem` });

function renderBlock(b: Block, i: number, props: Props): ReactNode {
  const node = renderContent(b, `b${i}`, props);
  // A block inside a list item lines up with the item's text.
  return "depth" in b && b.depth ? (
    <div key={`d${i}`} style={indentStyle(nesting(b))}>
      {node}
    </div>
  ) : (
    node
  );
}

function renderContent(b: Block, key: string, props: Props): ReactNode {
  switch (b.type) {
    case "code":
      return (
        <pre key={key} className="my-1 overflow-x-auto rounded-md bg-ink-100 px-3 py-2 font-mono text-[0.85em] dark:bg-ink-800">
          {b.lines.join("\n")}
        </pre>
      );
    case "heading": {
      const size = props.compact
        ? "text-[1.05em] font-semibold"
        : b.level === 1 ? "text-lg font-bold" : b.level === 2 ? "text-base font-semibold" : "font-semibold";
      return (
        <div key={key} role="heading" aria-level={b.level} className={`${size} mt-1 mb-0.5`}>
          {renderRuns(b.runs, key)}
        </div>
      );
    }
    case "task":
      return (
        <label key={key} className="flex items-start gap-2" style={indentStyle(b.indent)} onClick={(e) => e.stopPropagation()}>
          <input
            type="checkbox"
            checked={b.done}
            disabled={!props.onToggleTask}
            onChange={() => props.onToggleTask?.(b.line)}
            className="mt-[0.3em] h-3.5 w-3.5 shrink-0 accent-accent-500"
          />
          <span className={b.done ? "text-ink-400 line-through" : ""}>{renderRuns(b.runs, key)}</span>
        </label>
      );
    case "bullet":
      return (
        <div key={key} className="flex gap-2" style={indentStyle(b.indent)}>
          <span className="shrink-0 text-ink-400" aria-hidden>•</span>
          <span className="min-w-0">{renderRuns(b.runs, key)}</span>
        </div>
      );
    case "numbered":
      return (
        <div key={key} className="flex gap-2" style={indentStyle(b.indent)}>
          <span className="shrink-0 text-ink-500 tabular-nums">{b.number}.</span>
          <span className="min-w-0">{renderRuns(b.runs, key)}</span>
        </div>
      );
    case "quote":
      return (
        <div key={key} className="border-l-2 border-ink-300 pl-3 text-ink-600 italic dark:border-ink-600 dark:text-ink-300">
          {b.blocks.map((inner, n) => renderBlock(inner, n, props))}
        </div>
      );
    case "image":
      return <NoteImage key={key} src={b.src} alt={b.alt} compact={props.compact} />;
    case "table":
      return (
        <div key={key} className="my-1.5 overflow-x-auto rounded-lg border border-ink-200 dark:border-ink-700">
          <table className={`w-full border-collapse ${props.compact ? "text-xs" : "text-sm"}`}>
            <thead className="bg-ink-100 dark:bg-ink-800">
              <tr>
                {b.header.map((cell, c) => (
                  <th key={c} className={`border-b border-ink-200 px-2.5 py-1.5 font-semibold dark:border-ink-700 ${alignClass[b.align[c]]}`}>
                    {renderRuns(cell, `${key}h${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row, r) => (
                <tr key={r} className="even:bg-ink-100/40 dark:even:bg-ink-800/40">
                  {row.map((cell, c) => (
                    <td key={c} className={`border-t border-ink-200/70 px-2.5 py-1.5 align-top dark:border-ink-700/70 ${alignClass[b.align[c]]}`}>
                      {renderRuns(cell, `${key}r${r}c${c}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "hr":
      return <hr key={key} className="my-3 border-0 border-t border-ink-200 dark:border-ink-700" />;
    case "blank":
      return <div key={key} className={props.compact ? "h-1.5" : "h-3"} />;
    case "paragraph":
      return <p key={key}>{renderRuns(b.runs, key)}</p>;
  }
}

export function MarkdownView(props: Props) {
  const { text, compact, className = "" } = props;
  return (
    <div className={`break-words ${compact ? "text-sm leading-relaxed" : "text-[15px] leading-relaxed"} ${className}`}>
      {parseBlocks(text).map((b, i) => renderBlock(b, i, props))}
    </div>
  );
}
