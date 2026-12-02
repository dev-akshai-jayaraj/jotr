/**
 * Lets a window save before Jotr quits. Each editor registers a guard that saves what
 * it can and reports whether anything is still unsaved.
 */
type Guard = () => Promise<boolean>;
const guards = new Set<Guard>();

/** Returns a function that removes the guard. */
export function addExitGuard(guard: Guard): () => void {
  guards.add(guard);
  return () => void guards.delete(guard);
}

/** True if everything in this window is saved. */
export async function readyToExit(): Promise<boolean> {
  const results = await Promise.all([...guards].map((g) => g().catch(() => false)));
  return results.every(Boolean);
}
