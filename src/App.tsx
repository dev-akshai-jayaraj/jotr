import { getCurrentWindow } from "@tauri-apps/api/window";
import { Dashboard } from "./pages/Dashboard";
import { QuickCapture } from "./pages/QuickCapture";

/** Both windows load the same bundle; the window label picks the UI. */
export default function App() {
  const label = getCurrentWindow().label;
  return label === "capture" ? <QuickCapture /> : <Dashboard />;
}
