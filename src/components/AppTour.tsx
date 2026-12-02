import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTauriEvent } from "../hooks/useTauriEvent";
import { JOTR_TAGLINE, JotrMark } from "./JotrMark";
import { displayShortcut } from "../lib/format";
import type { Settings } from "../types";
import { CheckIcon, NotesIcon, PinIcon, SearchIcon, TagIcon } from "./Icons";

interface Props {
  settings: Settings;
  /**
   * Called when the tour ends. `tryIt` = user chose "Start capturing".
   * `autostart` = the user's answer on the last step, or null if they skipped before reaching it.
   */
  onFinish: (tryIt: boolean, autostart: boolean | null) => void;
}

/** First-run walkthrough. ←/→ or Enter to move, Esc to skip. */
export function AppTour({ settings, onFinish }: Props) {
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState<"left" | "right">("right");
  const [triedShortcut, setTriedShortcut] = useState(false);
  // Launch at startup needs the user's consent (Microsoft Store policy 10.2.8).
  // Suggested on in release builds; dev builds shouldn't register themselves.
  const [autostart, setAutostart] = useState(settings.autostart || import.meta.env.PROD);
  const nextRef = useRef<HTMLButtonElement>(null);

  const shortcut = displayShortcut(settings.activeShortcut);
  useTauriEvent("capture:opened", () => setTriedShortcut(true));

  const steps: { title: string; body: ReactNode; art: ReactNode }[] = [
    {
      title: "Welcome to Jotr",
      body: (
        <>
          <p>Capture a thought in seconds, from any app, without breaking your flow.</p>
          <p className="mt-3">This quick tour shows you the essentials. It takes about a minute.</p>
        </>
      ),
      art: <WelcomeArt />,
    },
    {
      title: "One shortcut, anywhere",
      body: (
        <>
          <p>
            Press <Kbd>{shortcut}</Kbd> in any app to open the capture popup. Press it again or hit <Kbd>Esc</Kbd> to close it.
          </p>
          {settings.usingFallback && (
            <p className="mt-3 rounded-lg bg-ink-100 px-3 py-2 text-xs text-ink-700 dark:bg-ink-800 dark:text-ink-200">
              Another app on this PC already uses {displayShortcut(settings.shortcut)}, so Jotr uses {shortcut} instead.
              You can change it in Settings.
            </p>
          )}
          <div
            className={`mt-4 flex items-center gap-2.5 rounded-xl border px-3.5 py-3 text-sm transition-colors duration-300 ${
              triedShortcut
                ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200"
                : "border-dashed border-ink-300 text-ink-600 dark:border-ink-600 dark:text-ink-300"
            }`}
            role="status"
          >
            {triedShortcut ? (
              <>
                <span className="anim-pop flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white">
                  <CheckIcon width={12} height={12} strokeWidth={3} />
                </span>
                Nice, that's all it takes.
              </>
            ) : (
              <>
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent-400 opacity-60" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-accent-500" />
                </span>
                Try it now: press <Kbd>{shortcut}</Kbd>
              </>
            )}
          </div>
        </>
      ),
      art: <ShortcutArt shortcut={shortcut} pressed={triedShortcut} />,
    },
    {
      title: "Write, tag, save",
      body: (
        <>
          <p>Type your note, give it a name if you like, and pick tags.</p>
          <ul className="mt-3 space-y-1.5 text-sm">
            <Hint keys={["Ctrl", "Enter"]}>Save the note</Hint>
            <Hint keys={["Alt", "1–9"]}>Toggle a tag</Hint>
            <Hint keys={["Esc"]}>Close. Unsaved text is never lost</Hint>
          </ul>
        </>
      ),
      art: <CaptureArt />,
    },
    {
      title: "Format as you type",
      body: (
        <>
          <p>Use the toolbar or shortcuts for bold text, lists and checklists. Enter continues a list automatically.</p>
          <ul className="mt-3 space-y-1.5 text-sm">
            <Hint keys={["Ctrl", "B"]}>Bold, <Kbd>Ctrl</Kbd>+<Kbd>I</Kbd> italic</Hint>
            <Hint keys={["Ctrl", "Shift", "8"]}>Bulleted list</Hint>
            <Hint keys={["Ctrl", "Shift", "9"]}>Checklist</Hint>
            <Hint keys={["Ctrl", "Shift", "."]}>Quote the selected text</Hint>
          </ul>
        </>
      ),
      art: <FormatArt />,
    },
    {
      title: "Flip through past notes",
      body: (
        <>
          <p>Without leaving the popup, swipe sideways with two fingers on the touchpad to move between notes.</p>
          <ul className="mt-3 space-y-1.5 text-sm">
            <Hint keys={["Alt", "←"]}>Older note, <Kbd>Alt</Kbd>+<Kbd>→</Kbd> newer</Hint>
            <Hint keys={["Ctrl", "L"]}>Search the list of notes</Hint>
            <Hint keys={["Ctrl", "N"]}>Start a new note</Hint>
          </ul>
        </>
      ),
      art: <SwipeArt />,
    },
    {
      title: "Organize in the dashboard",
      body: (
        <>
          <p>
            Search everything, filter by tags, pin what matters and tick off checklist items. Create your own colored tags
            under <b>Tags</b>.
          </p>
          <p className="mt-3 text-sm text-ink-500">Open the dashboard any time from the tray icon.</p>
        </>
      ),
      art: <DashboardArt />,
    },
    {
      title: "Always ready, always private",
      body: (
        <>
          <p>Jotr lives in the system tray, so it's ready whenever you are.</p>
          <p className="mt-3">
            Your notes stay on this computer, with backups you control in <b>Settings</b>. No account, no cloud.
          </p>
          <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-xl border border-ink-200 px-3.5 py-3 text-sm dark:border-ink-700">
            <input
              type="checkbox"
              checked={autostart}
              onChange={(e) => setAutostart(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-accent-500"
            />
            <span>
              <span className="font-medium text-ink-900 dark:text-ink-100">Start Jotr when Windows starts</span>
              <span className="block text-ink-500">So your shortcut works right after you sign in. You can change this in Settings.</span>
            </span>
          </label>
        </>
      ),
      art: <PrivateArt autostart={autostart} />,
    },
  ];

  const last = step === steps.length - 1;
  const go = (to: number) => {
    if (to < 0 || to >= steps.length) return;
    setDir(to > step ? "right" : "left");
    setStep(to);
  };

  useEffect(() => {
    nextRef.current?.focus();
  }, [step]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight" || (e.key === "Enter" && !(e.target instanceof HTMLButtonElement))) {
        e.preventDefault();
        if (last) onFinish(false, autostart);
        else go(step + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        go(step - 1);
      } else if (e.key === "Escape") {
        e.preventDefault();
        onFinish(false, last ? autostart : null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const s = steps[step];

  return (
    <div className="anim-fade-in fixed inset-0 z-[60] flex items-center justify-center bg-ink-950/55 p-6 backdrop-blur-md">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`App tour, step ${step + 1} of ${steps.length}: ${s.title}`}
        className="anim-scale-in flex h-[min(480px,90vh)] w-full max-w-3xl overflow-hidden rounded-3xl bg-ink-50 shadow-[0_40px_100px_-30px_rgb(20_10_20/0.8)] dark:bg-ink-850"
      >
        {/* Illustration */}
        <div className="on-plum relative hidden w-[46%] shrink-0 items-center justify-center overflow-hidden sm:flex">
          <div aria-hidden className="absolute -top-24 -right-24 h-64 w-64 rounded-full bg-accent-500/25 blur-3xl" />
          <div aria-hidden className="absolute -bottom-28 -left-20 h-64 w-64 rounded-full bg-ivory/10 blur-3xl" />
          <div key={step} className={`relative ${dir === "right" ? "anim-slide-right" : "anim-slide-left"}`}>
            {s.art}
          </div>
        </div>

        {/* Content */}
        <div className="flex min-w-0 flex-1 flex-col p-8">
          <div className="mb-6 flex items-center gap-1.5" aria-hidden>
            {steps.map((_, i) => (
              <button
                key={i}
                type="button"
                tabIndex={-1}
                onClick={() => go(i)}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  i === step ? "w-6 bg-accent-500" : i < step ? "w-3 bg-ink-400" : "w-3 bg-ink-200 dark:bg-ink-700"
                }`}
              />
            ))}
            <span className="ml-auto text-xs text-ink-500 tabular-nums">
              {step + 1} / {steps.length}
            </span>
          </div>

          <div key={step} className={`min-h-0 flex-1 overflow-y-auto ${dir === "right" ? "anim-slide-right" : "anim-slide-left"}`}>
            <h2 className="mb-3 text-2xl font-semibold tracking-tight">{s.title}</h2>
            <div className="text-[15px] leading-relaxed text-ink-700 dark:text-ink-200">{s.body}</div>
          </div>

          <div className="mt-6 flex items-center gap-2">
            {!last && (
              <button type="button" className="btn-ghost -ml-2 text-ink-500!" onClick={() => onFinish(false, null)} title="You can replay the tour from Settings">
                Skip tour
              </button>
            )}
            <div className="ml-auto flex gap-2">
              {step > 0 && (
                <button type="button" className="btn-secondary" onClick={() => go(step - 1)}>
                  Back
                </button>
              )}
              {last ? (
                <>
                  <button type="button" className="btn-secondary" onClick={() => onFinish(false, autostart)}>
                    Go to dashboard
                  </button>
                  <button ref={nextRef} type="button" className="btn-primary" onClick={() => onFinish(true, autostart)}>
                    Start capturing
                  </button>
                </>
              ) : (
                <button ref={nextRef} type="button" className="btn-primary" onClick={() => go(step + 1)}>
                  {step === 0 ? "Show me" : "Next"}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- small building blocks ---------- */

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd text-[11px]">{children}</kbd>;
}

function Hint({ keys, children }: { keys: string[]; children: ReactNode }) {
  return (
    <li className="flex items-center gap-3">
      <span className="flex w-28 shrink-0 items-center gap-0.5">
        {keys.map((k, i) => (
          <span key={k} className="flex items-center gap-0.5">
            {i > 0 && <span className="text-ink-400">+</span>}
            <Kbd>{k}</Kbd>
          </span>
        ))}
      </span>
      <span className="text-ink-600 dark:text-ink-300">{children}</span>
    </li>
  );
}

/** Reveals text character by character, then holds and repeats. */
function useTypewriter(text: string, speed = 55, hold = 1800) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setTimeout(() => setN((v) => (v >= text.length ? 0 : v + 1)), n >= text.length ? hold : speed);
    return () => clearTimeout(t);
  }, [n, text, speed, hold]);
  return text.slice(0, n);
}

/** Miniature capture popup used by several illustrations. */
function MiniPopup({ children, header }: { children: ReactNode; header?: ReactNode }) {
  return (
    <div className="w-64 overflow-hidden rounded-xl bg-ivory text-ink-900 shadow-[0_24px_48px_-16px_rgb(0_0_0/0.6)]">
      <div className="flex h-7 items-center gap-1.5 bg-ink-900 px-2.5">
        <span className="h-2 w-2 rounded-sm bg-accent-500" />
        <span className="text-[10px] text-ivory/80">{header ?? "New note"}</span>
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

const TAGS = [
  { name: "Work", color: "#3B82F6" },
  { name: "Ideas", color: "#A855F7" },
  { name: "Urgent", color: "#EF4444" },
];

/* ---------- illustrations ---------- */

function WelcomeArt() {
  return (
    <div className="flex flex-col items-center text-center">
      <JotrMark size={96} className="anim-float drop-shadow-[0_24px_32px_rgb(0_0_0/0.5)]" />
      <p className="mt-6 text-2xl font-semibold tracking-tight text-ivory">Jotr</p>
      <p className="mt-1 text-sm text-ivory/70">{JOTR_TAGLINE}</p>
    </div>
  );
}

function ShortcutArt({ shortcut, pressed }: { shortcut: string; pressed: boolean }) {
  const keys = shortcut.split(" + ");
  return (
    <div className="flex flex-col items-center">
      <div className="flex items-center gap-2">
        {keys.map((k, i) => (
          <span key={k} className="flex items-center gap-2">
            {i > 0 && <span className="text-xl text-ivory/40">+</span>}
            <span
              className="tour-key flex h-14 min-w-14 items-center justify-center rounded-xl border border-white/20 bg-white/10 px-4 text-lg font-semibold text-ivory shadow-[0_4px_0_rgb(0_0_0/0.35)]"
              style={{ animationDelay: `${i * 120}ms` }}
            >
              {k}
            </span>
          </span>
        ))}
      </div>
      <div className={`mt-8 transition-all duration-500 ${pressed ? "scale-100 opacity-100" : "scale-95 opacity-50"}`}>
        <MiniPopup>
          <div className="h-2 w-24 rounded bg-ink-300/70" />
          <div className="mt-2 h-2 w-40 rounded bg-ink-200" />
          <div className="mt-1.5 h-2 w-32 rounded bg-ink-200" />
        </MiniPopup>
      </div>
    </div>
  );
}

function CaptureArt() {
  const text = useTypewriter("Call Sam about the launch plan");
  return (
    <MiniPopup>
      <p className="text-[11px] font-semibold">Launch</p>
      <p className="mt-1.5 min-h-9 text-[11px] leading-snug">
        {text}
        <span className="tour-caret ml-px inline-block h-3 w-px translate-y-0.5 bg-accent-500" />
      </p>
      <div className="mt-2 flex gap-1">
        {TAGS.map((t, i) => (
          <span
            key={t.name}
            className={`rounded-full border px-1.5 py-px text-[9px] ${i === 0 ? "tour-tag-on" : "border-ink-300"}`}
            style={i === 0 ? { borderColor: t.color, backgroundColor: `${t.color}26` } : undefined}
          >
            {t.name}
          </span>
        ))}
      </div>
      <div className="mt-3 flex justify-end">
        <span className="tour-save rounded-md bg-(--color-accent-btn) px-2 py-0.5 text-[9px] font-medium text-(--color-on-accent)">Save</span>
      </div>
    </MiniPopup>
  );
}

function FormatArt() {
  return (
    <MiniPopup>
      <div className="mb-2 flex gap-1 border-b border-ink-200 pb-1.5 text-[9px] text-ink-600">
        {["B", "I", "S", "H", "•", "☐"].map((b, i) => (
          <span key={b} className={`flex h-4 w-4 items-center justify-center rounded ${i === 0 ? "tour-btn-flash" : ""}`}>
            {b}
          </span>
        ))}
      </div>
      <p className="text-[11px] font-semibold">Weekend</p>
      <p className="mt-1 text-[11px]">
        Pack for the <b className="tour-bold">mountains</b>
      </p>
      <div className="mt-1.5 space-y-1 text-[11px]">
        {["Boots", "Rain jacket", "Snacks"].map((item, i) => (
          <label key={item} className="flex items-center gap-1.5">
            <span
              className={`flex h-3 w-3 items-center justify-center rounded-sm border ${
                i === 0 ? "tour-check border-accent-500 bg-(--color-accent-btn) text-(--color-on-accent)" : "border-ink-400"
              }`}
            >
              {i === 0 && <CheckIcon width={8} height={8} strokeWidth={4} />}
            </span>
            <span className={i === 0 ? "text-ink-400 line-through" : ""}>{item}</span>
          </label>
        ))}
      </div>
    </MiniPopup>
  );
}

function SwipeArt() {
  return (
    <div className="flex flex-col items-center">
      <div className="relative h-36 w-64">
        {["Groceries", "Launch plan", "Book ideas"].map((title, i) => (
          <div key={title} className="tour-deck absolute inset-0" style={{ animationDelay: `${i * -2}s` }}>
            <MiniPopup header={`${i + 1} of 3`}>
              <p className="text-[11px] font-semibold">{title}</p>
              <div className="mt-2 h-2 w-40 rounded bg-ink-200" />
              <div className="mt-1.5 h-2 w-28 rounded bg-ink-200" />
            </MiniPopup>
          </div>
        ))}
      </div>
      {/* touchpad with two fingers swiping */}
      <div className="relative mt-8 h-16 w-28 rounded-xl border border-white/20 bg-white/5">
        <div className="tour-fingers absolute top-1/2 left-1/2 flex -translate-y-1/2 gap-1.5">
          <span className="h-4 w-4 rounded-full bg-ivory/80 shadow" />
          <span className="h-4 w-4 rounded-full bg-ivory/80 shadow" />
        </div>
      </div>
    </div>
  );
}

function DashboardArt() {
  return (
    <div className="w-72 overflow-hidden rounded-xl bg-ivory p-3 text-ink-900 shadow-[0_24px_48px_-16px_rgb(0_0_0/0.6)]">
      <div className="mb-2 flex items-center gap-1.5 rounded-md border border-ink-200 bg-ink-50 px-2 py-1 text-[10px] text-ink-400">
        <SearchIcon width={10} height={10} /> <span className="tour-type-search">launch</span>
      </div>
      <div className="mb-2 flex gap-1">
        {TAGS.map((t) => (
          <span key={t.name} className="flex items-center gap-1 rounded-full border border-ink-200 px-1.5 py-px text-[9px]">
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: t.color }} />
            {t.name}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="anim-card-in rounded-lg border border-ink-200 bg-ink-50 p-1.5"
            style={{ animationDelay: `${150 + i * 90}ms`, borderColor: i === 0 ? "var(--color-accent-300)" : undefined }}
          >
            <div className="flex items-center justify-between">
              <div className="h-1.5 w-12 rounded bg-ink-300" />
              {i === 0 && <PinIcon width={8} height={8} className="text-accent-500" fill="currentColor" />}
            </div>
            <div className="mt-1 h-1 w-full rounded bg-ink-200" />
            <div className="mt-0.5 h-1 w-2/3 rounded bg-ink-200" />
            <span className="mt-1 inline-block h-1.5 w-1.5 rounded-full" style={{ backgroundColor: TAGS[i % 3].color }} />
          </div>
        ))}
      </div>
    </div>
  );
}

function PrivateArt({ autostart }: { autostart: boolean }) {
  return (
    <div className="flex flex-col items-center">
      {/* taskbar with tray icon */}
      <div className="flex h-10 w-64 items-center justify-end gap-2 rounded-lg bg-black/30 px-3">
        <span className="h-1.5 w-1.5 rounded-full bg-ivory/30" />
        <span className="h-1.5 w-1.5 rounded-full bg-ivory/30" />
        <span className="tour-tray relative flex h-6 w-6 items-center justify-center rounded-md bg-ivory text-ink-900">
          <NotesIcon width={13} height={13} />
        </span>
        <span className="text-[10px] text-ivory/60 tabular-nums">9:41</span>
      </div>
      <div className="mt-8 flex items-center gap-3">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/15 bg-white/5 text-ivory">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
            <rect x="3" y="4" width="18" height="12" rx="2" />
            <path d="M8 20h8M12 16v4" />
          </svg>
        </div>
        <div className="text-left">
          <p className="text-sm font-semibold text-ivory">Stored on this PC</p>
          <p className="text-xs text-ivory/60">No account · works offline</p>
        </div>
      </div>
      <div className="mt-5 flex gap-2">
        <span className="flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] text-ivory/80">
          <TagIcon width={10} height={10} /> Backups
        </span>
        {autostart && (
          <span className="flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] text-ivory/80">
            <CheckIcon width={10} height={10} /> Starts with Windows
          </span>
        )}
      </div>
    </div>
  );
}
