/**
 * Captures README screenshots of Local Recipe Book in light mode using the
 * isolated QA API server, synthetic fixtures, and the Vite web client
 * (no Electron window, no real user database, no external network).
 *
 *   npm run capture:readme-screenshots
 *
 * Pass `--candidates` to also save candidate screens into the OS temp folder
 * for comparison before updating docs/images/.
 *
 * Output: docs/images/home-light.png (or the screens listed in README_SCREENS)
 * Edit README_SCREENS below to change what the README screenshot shows.
 */
const TZ = "UTC";
process.env["TZ"] = TZ;

import { mkdir, mkdtemp, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { createServer } from "vite";
import {
  anchorFor,
  createFixtures,
  type Anchor,
  type FetchLike,
  type FixtureIds,
} from "./qa/qa-fixtures.mjs";
import {
  API_TOKEN_KEY,
  API_URL_KEY,
  buildInitScript,
  CAL_VIEW_KEY,
  THEME_KEY,
} from "./qa/qa-probe.mjs";
import { QA_TOKEN } from "./qa/qa-routes.mjs";
import {
  killTree,
  pickFreePorts,
  removeTempDir,
  spawnChild,
  waitForHttp,
  waitForPortsClosed,
  type ManagedChild,
} from "./qa/qa-session.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT_DIR = path.join(REPO_ROOT, "docs", "images");
const VIEWPORT = { width: 1440, height: 900 };

interface ScreenSpec {
  name: string;
  route: (ids: FixtureIds) => string;
  heading: string | RegExp;
  minMainChars: number;
}

const README_SCREENS: readonly ScreenSpec[] = [
  {
    name: "home",
    route: () => "/",
    heading: /, Chef!$/,
    minMainChars: 80,
  },
];

const CANDIDATE_SCREENS: readonly ScreenSpec[] = [
  ...README_SCREENS,
  {
    name: "recipes",
    route: () => "/recipes",
    heading: "Your Recipes",
    minMainChars: 40,
  },
  {
    name: "recipe-detail",
    route: (ids) => `/recipes/${encodeURIComponent(ids.recipeId)}`,
    heading: /.+/,
    minMainChars: 80,
  },
  {
    name: "meal-plan",
    route: () => "/meal-plan",
    heading: "Weekly Meal Plan",
    minMainChars: 80,
  },
];

function isStrictlyUnder(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function assertTempPath(targetPath: string, label: string): void {
  const tempRoot = os.tmpdir();
  if (!path.isAbsolute(targetPath) || !isStrictlyUnder(tempRoot, targetPath)) {
    throw new Error(`Refusing ${label} outside OS temp directory (${tempRoot}): ${targetPath}`);
  }
}

async function waitForPageReady(
  page: Page,
  screen: ScreenSpec,
  apiOrigin: string,
): Promise<void> {
  const tracked = new Set<unknown>();
  const isApi = (url: string) =>
    url.startsWith(apiOrigin) && !/\/events(\?|$)/.test(url) && !/\/api\/sync\/revision/.test(url);
  const onReq = (req: { url: () => string }) => {
    if (isApi(req.url())) tracked.add(req);
  };
  const onDone = (req: unknown) => {
    tracked.delete(req);
  };
  page.on("request", onReq);
  page.on("requestfinished", onDone);
  page.on("requestfailed", onDone);

  try {
    await page.getByRole("heading", { level: 1, name: screen.heading }).first().waitFor({ timeout: 15_000 });
    await page.waitForFunction(
      (minChars: number) => {
        const main = document.querySelector("main");
        return Boolean(main && main.innerText.trim().length >= minChars);
      },
      screen.minMainChars,
      { timeout: 15_000 },
    );
    await page.evaluate(() => document.fonts.ready);

    // Wait briefly for any initial loading indicators to clear.
    await page
      .waitForFunction(
        () => !document.querySelector('[aria-busy="true"], [role="progressbar"], .animate-pulse'),
        undefined,
        { timeout: 5_000 },
      )
      .catch(() => {});

    // Wait for non-streaming API requests to settle using Node-side timers.
    const idleStart = Date.now();
    let quietSince = Date.now();
    while (Date.now() - idleStart < 5_000) {
      if (tracked.size > 0) quietSince = Date.now();
      else if (Date.now() - quietSince >= 300) break;
      await new Promise((r) => setTimeout(r, 50));
    }

    // Dismiss any unexpected modal dialog or toast if present.
    const dialogDismiss = page
      .locator(
        '[role="dialog"] button[aria-label*="close" i], [role="dialog"] button:has-text("Close"), [role="dialog"] button:has-text("Dismiss")',
      )
      .first();
    if (await dialogDismiss.isVisible().catch(() => false)) {
      await dialogDismiss.click().catch(() => {});
    }

    // Hide any dev-only overlays if present.
    await page.addStyleTag({
      content: "[data-tanstack-router-devtools], #react-query-devtools { display: none !important; }",
    });

    await new Promise((r) => setTimeout(r, 250));
  } finally {
    page.off("request", onReq);
    page.off("requestfinished", onDone);
    page.off("requestfailed", onDone);
  }
}

async function fetchSeedIds(apiUrl: string, token: string): Promise<FixtureIds> {
  const firstId = async (endpoint: string): Promise<string> => {
    const res = await fetch(`${apiUrl}${endpoint}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return "";
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    return typeof json.data?.[0]?.id === "string" ? json.data[0].id : "";
  };
  return {
    recipeId: await firstId("/api/recipes"),
    groceryListId: await firstId("/api/grocery-lists"),
    longGroceryListId: "",
    prepListId: await firstId("/api/prep-lists"),
    longRecipeId: "",
  };
}

async function assertNoQaItemsInApi(apiUrl: string, token: string): Promise<void> {
  const endpoints: Array<{ path: string; field: "name" | "title"; label: string }> = [
    { path: "/api/meals", field: "name", label: "meal" },
    { path: "/api/recipes", field: "title", label: "recipe" },
    { path: "/api/pantry", field: "name", label: "pantry item" },
    { path: "/api/grocery-lists", field: "name", label: "grocery list" },
  ];
  for (const { path: ep, field, label } of endpoints) {
    const res = await fetch(`${apiUrl}${ep}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) continue;
    const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
    for (const item of json.data ?? []) {
      const value = item[field];
      if (typeof value === "string" && value.trim().startsWith("QA")) {
        throw new Error(`Unexpected QA ${label} in seed-only capture: "${value}"`);
      }
    }
  }
}

async function captureScreen(
  page: Page,
  webUrl: string,
  apiUrl: string,
  screen: ScreenSpec,
  ids: FixtureIds,
  outFile: string,
  checkNoQaText: boolean,
): Promise<{ width: number; height: number; bytes: number }> {
  const url = `${webUrl}${screen.route(ids)}`;
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await waitForPageReady(page, screen, apiUrl);

  const theme = await page.evaluate(() => document.documentElement.dataset.theme ?? null);
  if (theme !== "light") {
    throw new Error(`Expected light theme on ${screen.name}, got ${theme ?? "none"}`);
  }

  if (checkNoQaText) {
    const qaLines = await page.evaluate(() => {
      const main = document.querySelector("main");
      const text = main?.innerText ?? "";
      return text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.startsWith("QA"));
    });
    if (qaLines.length > 0) {
      throw new Error(`Captured page ${screen.name} contains QA text: ${qaLines.join(", ")}`);
    }
  }

  await mkdir(path.dirname(outFile), { recursive: true });
  await page.screenshot({ path: outFile, fullPage: false });
  const info = await stat(outFile);
  return { width: VIEWPORT.width, height: VIEWPORT.height, bytes: info.size };
}

async function main(): Promise<void> {
  const captureCandidates = process.argv.includes("--candidates");
  const useQaFixtures = process.argv.includes("--qa-fixtures");
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "lrb-readme-"));
  const dbPath = path.join(tempDir, "db", "readme.db");
  const userDataDir = path.join(tempDir, "userData");
  const candidatesDir = path.join(tempDir, "candidates");

  assertTempPath(dbPath, "database path");
  assertTempPath(userDataDir, "userData path");

  await mkdir(path.dirname(dbPath), { recursive: true });
  await mkdir(userDataDir, { recursive: true });

  const webServer = await createServer({
    configFile: path.join(REPO_ROOT, "vite.web.config.mts"),
    logLevel: "error",
    server: { host: "127.0.0.1", port: 0, strictPort: true },
  });

  let apiChild: ManagedChild | undefined;
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  let apiPort: number | undefined;
  let webPort: number | undefined;
  const keepTemp = captureCandidates;

  try {
    await webServer.listen();
    const address = webServer.httpServer?.address();
    if (!address || typeof address === "string") {
      throw new Error("Could not determine Vite dev server port");
    }
    webPort = address.port;
    const webUrl = `http://127.0.0.1:${webPort}`;

    [apiPort] = await pickFreePorts(1);
    const apiUrl = `http://127.0.0.1:${apiPort}`;

    apiChild = spawnChild("api server", ["--import", "tsx", "scripts/qa/qa-api-server.mts"], {
      cwd: REPO_ROOT,
      env: {
        TSX_TSCONFIG_PATH: "tsconfig.node.json",
        QA_API_PORT: String(apiPort),
        QA_WEB_ORIGIN: webUrl,
        QA_TOKEN,
        QA_DB_URL: `file:${dbPath.replace(/\\/g, "/")}`,
        QA_USER_DATA: userDataDir,
        QA_SEED: "1",
        TZ,
      },
    });

    await waitForHttp(`${apiUrl}/api/health`, {
      timeout: 90_000,
      headers: { Authorization: `Bearer ${QA_TOKEN}` },
    });

    let anchor: Anchor;
    let ids: FixtureIds;
    if (useQaFixtures) {
      const fixtures = await createFixtures({
        fetch: fetch as unknown as FetchLike,
        apiUrl,
        token: QA_TOKEN,
        empty: false,
        tz: TZ,
      });
      anchor = fixtures.anchor;
      ids = fixtures.ids;
    } else {
      anchor = anchorFor(new Date(), TZ);
      ids = await fetchSeedIds(apiUrl, QA_TOKEN);
      await assertNoQaItemsInApi(apiUrl, QA_TOKEN);
    }

    browser = await chromium.launch({ headless: true, channel: "msedge" });
    context = await browser.newContext({
      colorScheme: "light",
      viewport: VIEWPORT,
      reducedMotion: "reduce",
      timezoneId: TZ,
      locale: "en-US",
    });

    await context.route("**/*", (route) => {
      const reqUrl = route.request().url();
      if (
        reqUrl.startsWith(webUrl) ||
        reqUrl.startsWith(apiUrl) ||
        reqUrl.startsWith("data:") ||
        reqUrl.startsWith("blob:") ||
        reqUrl === "about:blank"
      ) {
        return route.continue();
      }
      return route.abort();
    });

    const storageEntries: Array<[string, string]> = [
      [API_URL_KEY, apiUrl],
      [API_TOKEN_KEY, QA_TOKEN],
      [THEME_KEY, JSON.stringify("light")],
      [CAL_VIEW_KEY, "week"],
    ];

    await context.addInitScript(buildInitScript());
    await context.addInitScript((entries: Array<[string, string]>) => {
      for (const [key, value] of entries) {
        localStorage.setItem(key, value);
      }
    }, storageEntries);

    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    await page.clock.setFixedTime(new Date(anchor.capturedAt));

    if (captureCandidates) {
      for (const screen of CANDIDATE_SCREENS) {
        const outFile = path.join(candidatesDir, `${screen.name}-light.png`);
        const meta = await captureScreen(page, webUrl, apiUrl, screen, ids, outFile, !useQaFixtures);
        console.log(`Candidate: ${outFile} (${meta.width}x${meta.height}, ${meta.bytes} bytes)`);
      }
    } else {
      for (const screen of README_SCREENS) {
        const outFile = path.join(OUTPUT_DIR, `${screen.name}-light.png`);
        const meta = await captureScreen(page, webUrl, apiUrl, screen, ids, outFile, !useQaFixtures);
        console.log(`Saved ${path.relative(REPO_ROOT, outFile)} (${meta.width}x${meta.height}, ${meta.bytes} bytes)`);
      }
    }

    if (errors.length > 0) {
      throw new Error(`Page errors during capture: ${errors.join("; ")}`);
    }
  } finally {
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
    await webServer.close().catch(() => {});
    if (apiChild && !apiChild.exited()) {
      await killTree(apiChild.pid);
    }
    const portsToCheck = [apiPort, webPort].filter((p): p is number => typeof p === "number");
    if (portsToCheck.length > 0) {
      const lingering = await waitForPortsClosed(portsToCheck, 5_000);
      if (lingering.length > 0) {
        console.warn(`[capture] warning: ${lingering.join("; ")}`);
      }
    }
    if (!keepTemp) {
      try {
        await removeTempDir(tempDir);
      } catch (error) {
        console.warn(
          `[capture] could not remove temp dir ${tempDir}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    } else {
      console.log(`[capture] kept candidates in ${candidatesDir}`);
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
