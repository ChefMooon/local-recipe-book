import {
  app,
  shell,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  screen,
  type Rectangle,
} from "electron";
import { join, resolve } from "path";
import { electronApp, optimizer, is } from "@electron-toolkit/utils";

import { registerIpcHandlers } from "./ipc/index";
import { LocalRecipeBookRuntime } from "./runtime";
import { getSetting, setSetting, ensureSetting } from "./settings/store";
import { setupAutoUpdater } from "./updates/service";
import { getActiveUpdateSimulation, setupSimulatedUpdates } from "./updates/simulation";
import { createShutdownGate } from "./shutdown";
import {
  DEFAULT_WINDOW_STATE_OPTIONS,
  WINDOW_STATE_SETTING_KEY,
  captureWindowState,
  resolveWindowState,
} from "./window-state";

// ── Constants ────────────────────────────────────────────────
const DEFAULT_WINDOW_WIDTH = DEFAULT_WINDOW_STATE_OPTIONS.defaultWidth;
const DEFAULT_WINDOW_HEIGHT = DEFAULT_WINDOW_STATE_OPTIONS.defaultHeight;
const MIN_WINDOW_WIDTH = DEFAULT_WINDOW_STATE_OPTIONS.minWidth;
const MIN_WINDOW_HEIGHT = DEFAULT_WINDOW_STATE_OPTIONS.minHeight;

// ── Module-level refs ────────────────────────────────────────
let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
const runtime = new LocalRecipeBookRuntime();
const shutdownGate = createShutdownGate({
  requestRuntimeQuit: async () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("app:shutdown");
    }
    await runtime.requestQuit();
  },
  quit: () => app.quit(),
  onError: (error) => {
    console.error("[local-recipe-book] application shutdown failed:", error);
  },
});

// ── Resource helpers ─────────────────────────────────────────
function getResourcePath(...segments: string[]): string {
  if (app.isPackaged) {
    return join(process.resourcesPath, ...segments);
  }
  return resolve(__dirname, "../../", ...segments);
}

function getDisplayWorkAreas(): Rectangle[] {
  return screen.getAllDisplays().map((display) => display.workArea);
}

function shouldRememberWindowState(): boolean {
  return getSetting("app_remember_window_state") === true;
}

function saveWindowState(win: BrowserWindow): void {
  if (!shouldRememberWindowState()) return;
  setSetting(
    WINDOW_STATE_SETTING_KEY,
    captureWindowState(win.getNormalBounds(), win.isMaximized())
  );
}

// ── Window ───────────────────────────────────────────────────
function createWindow(): BrowserWindow {
  const windowIconPath = getResourcePath(
    "resources",
    process.platform === "win32" ? "icon.ico" : "icon.png"
  );

  const isMac = process.platform === "darwin";
  const restoredState = shouldRememberWindowState()
    ? resolveWindowState(
        getSetting(WINDOW_STATE_SETTING_KEY),
        getDisplayWorkAreas(),
        DEFAULT_WINDOW_STATE_OPTIONS
      )
    : { bounds: null, maximized: false };

  const win = new BrowserWindow({
    width: DEFAULT_WINDOW_WIDTH,
    height: DEFAULT_WINDOW_HEIGHT,
    minWidth: MIN_WINDOW_WIDTH,
    minHeight: MIN_WINDOW_HEIGHT,
    ...(restoredState.bounds ?? {}),
    show: false,
    title: "Local Recipe Book",
    icon: windowIconPath,
    frame: isMac,
    titleBarStyle: isMac ? "hiddenInset" : undefined,
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (restoredState.maximized) {
    win.maximize();
  }

  win.on("maximize", () => saveWindowState(win));
  win.on("unmaximize", () => saveWindowState(win));

  win.on("ready-to-show", () => {
    if (getSetting("app_launch_minimized") !== true) {
      win.show();
    }
  });

  // External links → system browser
  win.webContents.setWindowOpenHandler((details) => {
    try {
      const protocol = new URL(details.url).protocol;
      if (protocol === "http:" || protocol === "https:") {
        shell.openExternal(details.url);
      }
    } catch {
      // Ignore invalid URLs.
    }
    return { action: "deny" };
  });

  // Close-to-tray
  win.on("close", (e) => {
    saveWindowState(win);

    if (shutdownGate.isQuitting()) {
      return;
    }

    if (getSetting("app_close_to_tray") === true) {
      e.preventDefault();
      win.hide();
      updateTrayMenu();
      return;
    }

    e.preventDefault();
    shutdownGate.request();
  });

  // Load renderer
  if (is.dev && process.env["ELECTRON_RENDERER_URL"]) {
    win.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    win.loadFile(join(__dirname, "../renderer/index.html"));
  }

  if (is.dev && process.env["ELECTRON_OPEN_DEVTOOLS"] === "1") {
    win.webContents.openDevTools({ mode: "detach" });
  }

  return win;
}

// ── Tray ─────────────────────────────────────────────────────
function createTray(): Tray {
  const iconPath = getResourcePath("resources", "icon.png");
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  const newTray = new Tray(icon);
  newTray.setToolTip("Local Recipe Book");

  newTray.on("double-click", () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
      updateTrayMenu();
    }
  });

  updateTrayMenu(newTray);
  return newTray;
}

function updateTrayMenu(trayRef?: Tray): void {
  const t = trayRef ?? tray;
  if (!t) return;

  const visible = mainWindow?.isVisible() ?? false;
  const menu = Menu.buildFromTemplate([
    {
      label: visible ? "Hide Local Recipe Book" : "Show Local Recipe Book",
      click: () => {
        if (mainWindow?.isVisible()) {
          mainWindow.hide();
        } else {
          mainWindow?.show();
          mainWindow?.focus();
        }
        updateTrayMenu();
      },
    },
    { type: "separator" },
    {
      label: "Quit",
      click: () => {
        app.quit();
      },
    },
  ]);
  t.setContextMenu(menu);
}

// ── App lifecycle ────────────────────────────────────────────
app.whenReady().then(async () => {
  // Remove default menu bar (File/Edit/View/Window/Help)
  Menu.setApplicationMenu(null);

  // Set app user model id (Windows)
  electronApp.setAppUserModelId("com.local-recipe-book.app");

  // Dev: install devtools, optimize
  app.on("browser-window-created", (_, window) => {
    optimizer.watchWindowShortcuts(window);
  });

  // Initialize default settings
  ensureSetting("app_close_to_tray", true);
  ensureSetting("app_launch_at_login", false);
  ensureSetting("app_launch_minimized", false);
  ensureSetting("app_remember_window_state", false);
  ensureSetting("updates_check_on_startup", true);
  ensureSetting("home_upcoming_days", 7);
  ensureSetting("home_upcoming_layout", "list");
  ensureSetting("home_upcoming_detail", "standard");
  ensureSetting("home_upcoming_compact", false);
  ensureSetting("home_show_upcoming_meals", true);
  ensureSetting("home_show_meal_activity", true);
  ensureSetting("home_show_grocery_list", true);
  ensureSetting("home_show_greeting_subtitle", true);
  ensureSetting("meal_bank_sidecar_placement", "right");
  ensureSetting("meal_bank_collapsed", false);
  ensureSetting("recipe_default_sort", "updated_desc");
  ensureSetting("lan_enabled", false);
  ensureSetting("lan_api_host", "127.0.0.1");
  ensureSetting("lan_api_port", getSetting("server_port") ?? 3001);
  ensureSetting("lan_web_enabled", false);
  ensureSetting("lan_web_host", "127.0.0.1");
  ensureSetting("lan_web_port", 4173);
  ensureSetting("lan_allowed_origins", []);
  ensureSetting("lan_public_base_url", "");

  // Start in-process Hono server (unless remote mode)
  const serverMode = getSetting("server_mode") ?? "local";
  if (serverMode === "local") {
    try {
      const result = await runtime.start();
      console.info(
        `[local-recipe-book] server started on ${result.apiUrl ?? "unknown"}`
      );
      if (result.webUrl) {
        console.info(
          `[local-recipe-book] browser UI started on ${result.webUrl}`
        );
      }
    } catch (err) {
      console.error("[local-recipe-book] server startup failed:", err);
    }
  }

  // Register IPC handlers
  registerIpcHandlers();

  // Create window + tray
  mainWindow = createWindow();
  tray = createTray();

  // Auto-updater (production only)
  if (app.isPackaged) {
    setupAutoUpdater(() => mainWindow, {
      checkOnStartup: getSetting("updates_check_on_startup") !== false,
    });
  } else {
    const simulation = getActiveUpdateSimulation();
    if (simulation) setupSimulatedUpdates(() => mainWindow, simulation);
  }
});

app.on("before-quit", (event) => {
  if (shutdownGate.isFinalQuitRequested()) {
    return;
  }

  event.preventDefault();
  if (mainWindow) {
    saveWindowState(mainWindow);
  }
  shutdownGate.request();
});

app.on("window-all-closed", () => {
  // Window close is coordinated by the close handler so runtime cleanup
  // completes before Electron exits.
});

app.on("activate", () => {
  // macOS: re-create window when dock icon clicked
  if (BrowserWindow.getAllWindows().length === 0) {
    mainWindow = createWindow();
  }
});
