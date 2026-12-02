import type { NoteSession, Problem } from "../lib/noteSession";
import { AlertIcon } from "./Icons";

interface Props {
  problem: Problem;
  session: NoteSession;
  /** The note was deleted elsewhere: save this text as a new note. */
  onKeepAsNew: () => void;
  /** The note was deleted elsewhere: let this text go. */
  onClose: () => void;
  className?: string;
}

/** Says why a note isn't being saved, and offers the ways out. */
export function SessionProblem({ problem, session, onKeepAsNew, onClose, className = "" }: Props) {
  const button = (label: string, run: () => void) => (
    <button type="button" className="focus-ring shrink-0 rounded font-semibold underline underline-offset-2" onClick={run}>
      {label}
    </button>
  );
  return (
    <div role="alert" className={`flex items-start gap-2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/50 dark:text-red-300 ${className}`}>
      <AlertIcon width={14} height={14} className="mt-px shrink-0" />
      <div className="flex min-w-0 flex-1 flex-wrap gap-x-3 gap-y-1">
        {problem.kind === "conflict" && (
          <>
            <span>This note was also changed in another window. Nothing has been overwritten.</span>
            {button("Use the other version", () => void session.useLatest())}
            {button("Keep mine", () => void session.keepMine())}
          </>
        )}
        {problem.kind === "gone" && (
          <>
            <span>This note was deleted. Your changes aren't saved.</span>
            {button("Save as a new note", onKeepAsNew)}
            {button("Discard changes", onClose)}
          </>
        )}
        {problem.kind === "empty" && (
          <>
            <span>A note can't be empty, so its last saved version was kept.</span>
            {button("Revert changes", () => session.revert())}
          </>
        )}
        {problem.kind === "error" && (
          <>
            <span>Could not save: {problem.message} Your changes are still here.</span>
            {button("Try again", () => void session.flush())}
          </>
        )}
      </div>
    </div>
  );
}
