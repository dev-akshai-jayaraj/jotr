import { getCurrentWindow } from "@tauri-apps/api/window";
import { Overlays } from "./components/Overlays";
import { useTauriEvent } from "./hooks/useTauriEvent";
import { readyToExit } from "./lib/exitGuard";
import { Dashboard } from "./pages/Dashboard";
import { QuickCapture } from "./pages/QuickCapture";
import { windowService } from "./services/settingsService";

/** Both windows load the same bundle; the window label picks the UI. */
export default function App() {
  const label = getCurrentWindow().label;
  useTauriEvent("app:exit-requested", () => void readyToExit().then(windowService.exitReady));
  return (
    <>
      {label === "capture" ? <QuickCapture /> : <Dashboard />}
      <Overlays />
    </>
  );
}
