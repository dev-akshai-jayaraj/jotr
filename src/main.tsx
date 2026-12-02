import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { applyCachedTheme } from "./hooks/useSettings";
import "./index.css";

applyCachedTheme();

// Keep the browser context menu out of a desktop app, except in text fields and where
// the browser does the spell checking (its suggestions are in that menu).
document.addEventListener("contextmenu", (e) => {
  const t = e.target as HTMLElement;
  if (!t.closest('textarea, input, [spellcheck="true"]')) e.preventDefault();
});

// A desktop app shouldn't pinch-zoom (touchpad pinch arrives as Ctrl+wheel).
window.addEventListener(
  "wheel",
  (e) => {
    if (e.ctrlKey) e.preventDefault();
  },
  { passive: false },
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
