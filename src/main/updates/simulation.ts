import { app, ipcMain, type BrowserWindow } from "electron";
import type { UpdateInfo, UpdateState } from "../../shared/ipc";

export type UpdateSimulation = {
  update: "available" | "downloaded" | null;
  lastSeen: string | null;
};

export function resolveUpdateSimulation(
  env: NodeJS.ProcessEnv,
  isPackaged: boolean
): UpdateSimulation | null {
  if (isPackaged) return null;

  const update =
    env.LRB_SIMULATE_UPDATE === "available" ||
    env.LRB_SIMULATE_UPDATE === "downloaded"
      ? env.LRB_SIMULATE_UPDATE
      : null;
  const lastSeen =
    typeof env.LRB_SIMULATE_LAST_SEEN === "string" &&
    /^\d+\.\d+\.\d+$/.test(env.LRB_SIMULATE_LAST_SEEN)
      ? env.LRB_SIMULATE_LAST_SEEN
      : null;

  return update || lastSeen ? { update, lastSeen } : null;
}

const activeSimulation = resolveUpdateSimulation(process.env, app.isPackaged);

export function getActiveUpdateSimulation(): UpdateSimulation | null {
  return activeSimulation;
}

export function setupSimulatedUpdates(
  windowRef: () => BrowserWindow | null,
  simulation: UpdateSimulation
): void {
  if (app.isPackaged) return;

  const info: UpdateInfo = {
    version: "99.0.0",
    releaseDate: new Date().toISOString(),
    releaseNotes: [
      "### Added",
      "",
      "The simulated update includes formatted notes.",
      "",
      "- Added **bold**, *italic*, and `code` formatting.",
      "  - Read the [release guide](https://example.com/release-guide).",
      "",
      "### Fixed",
      "",
      "- Improved the simulated update flow.",
    ].join("\n"),
  };
  let state: UpdateState = simulation.update
    ? { status: simulation.update, info }
    : { status: "idle" };

  ipcMain.handle("updates:check", () => {
    if (state.status !== "available" && state.status !== "downloaded") {
      return null;
    }
    return { updateInfo: state.info };
  });
  ipcMain.handle("updates:download", () => {
    state = { status: "downloaded", info };
    const window = windowRef();
    if (window && !window.isDestroyed()) {
      window.webContents.send("updates:downloaded", info);
    }
    return state;
  });
  ipcMain.handle("updates:get-state", () => state);
  ipcMain.handle("updates:install", () => {
    console.info("[updates] simulated install");
  });
}
