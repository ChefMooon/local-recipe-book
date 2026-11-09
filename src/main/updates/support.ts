import { app } from "electron";
import { getActiveUpdateSimulation } from "./simulation";

export function isUpdatesSupported(): boolean {
  return (
    (app.isPackaged && process.platform === "win32") ||
    getActiveUpdateSimulation() !== null
  );
}
