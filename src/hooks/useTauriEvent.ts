import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";

/** Subscribes to a Tauri event for the lifetime of the component. */
export function useTauriEvent<T = unknown>(event: string, handler: (payload: T) => void) {
  const ref = useRef(handler);
  ref.current = handler;

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    listen<T>(event, (e) => ref.current(e.payload)).then((u) => {
      if (cancelled) u();
      else unlisten = u;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [event]);
}
