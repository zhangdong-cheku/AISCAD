import { reportFrontendCrashLog } from './desktopHost';

type EmergencySaveHandler = () => void;

let emergencySaveHandler: EmergencySaveHandler | null = null;

export function registerEmergencyAutosave(handler: EmergencySaveHandler | null): void {
  emergencySaveHandler = handler;
}

export function triggerEmergencyAutosave(): boolean {
  if (!emergencySaveHandler) return false;
  try {
    emergencySaveHandler();
    return true;
  } catch (err) {
    reportFrontendCrashLog(
      `EmergencyAutosaveError: ${err instanceof Error ? err.stack || err.message : String(err)}`
    );
    return false;
  }
}
