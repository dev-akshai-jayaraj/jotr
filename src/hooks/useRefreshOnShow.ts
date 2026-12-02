import { useEffect, useRef } from "react";

/**
 * Calls `refresh` when the window is shown again or gets focus. Changes made in the other
 * window are also announced by events; this keeps a page current even if one was missed.
 */
export function useRefreshOnShow(refresh: () => void) {
  const ref = useRef(refresh);
  ref.current = refresh;
  useEffect(() => {
    let last = 0;
    const run = () => {
      // Showing a window both focuses it and makes it visible: refresh once.
      if (document.visibilityState !== "visible" || Date.now() - last < 300) return;
      last = Date.now();
      ref.current();
    };
    window.addEventListener("focus", run);
    document.addEventListener("visibilitychange", run);
    return () => {
      window.removeEventListener("focus", run);
      document.removeEventListener("visibilitychange", run);
    };
  }, []);
}
