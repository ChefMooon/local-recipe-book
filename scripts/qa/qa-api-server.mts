/**
 * Isolated API server for the page QA harness (`npm run qa:pages`).
 *
 * Runs the real Hono app against a throwaway SQLite DB under os.tmpdir(),
 * without Electron. Configured entirely through QA_* environment variables.
 */
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";

function fail(message: string): never {
  console.error(`[qa-api-server] ${message}`);
  process.exit(1);
}

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) fail(`Missing required environment variable ${name}.`);
  return value;
}

function isUnder(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
}

const port = Number(requireEnv("QA_API_PORT"));
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  fail("QA_API_PORT must be an integer between 0 and 65535.");
}
const webOrigin = requireEnv("QA_WEB_ORIGIN");
const token = requireEnv("QA_TOKEN");
const dbUrl = requireEnv("QA_DB_URL");
const userData = requireEnv("QA_USER_DATA");
const seed = process.env["QA_SEED"]?.trim() === "1";

// TZ is inherited from the environment (set by the harness) and read by node itself.

// Safety: only ever operate on temp locations.
const tempRoot = tmpdir();
if (!dbUrl.startsWith("file:")) {
  fail("QA_DB_URL must start with file:.");
}
const dbPath = dbUrl.slice("file:".length).split("?")[0] ?? "";
if (!isAbsolute(dbPath) || !isUnder(tempRoot, dbPath)) {
  fail(`QA_DB_URL must be file: plus an absolute path under ${tempRoot}.`);
}
if (!isAbsolute(userData) || !isUnder(tempRoot, userData)) {
  fail(`QA_USER_DATA must be an absolute path under ${tempRoot}.`);
}

process.env["LOCAL_RECIPE_BOOK_DATABASE_URL"] = dbUrl;
process.env["LOCAL_RECIPE_BOOK_SEED_DATABASE"] = seed ? "1" : "0";
process.env["PA_MACHINE_AUTH_TOKEN"] = "";
process.env["PA_MACHINE_AUTH_TOKENS"] = "";
process.env["PA_MACHINE_AUTH_ENABLED"] = "";

// Electron stub: server modules import { app } from "electron", which is not
// usable under plain node. Patch Module._load before any server import.
type ModuleLoad = (request: string, parent: unknown, isMain: boolean) => unknown;
const nodeRequire = createRequire(import.meta.url);
const NodeModule = nodeRequire("node:module") as { _load: ModuleLoad };
const originalLoad = NodeModule._load;
const electronStub = {
  app: {
    isPackaged: false,
    getPath: () => userData,
    getVersion: () => "qa",
  },
};
NodeModule._load = function patchedLoad(request, parent, isMain) {
  if (request === "electron") return electronStub;
  return originalLoad.call(this, request, parent, isMain);
};

const [{ bootstrapDatabase }, { createApp }, { serve }, { prisma }] = await Promise.all([
  import("../../src/main/server/lib/bootstrap"),
  import("../../src/main/server/app"),
  import("@hono/node-server"),
  import("../../src/main/server/lib/prisma"),
]);

await bootstrapDatabase();

const origins = new Set<string>([webOrigin]);
try {
  const parsed = new URL(webOrigin);
  if (parsed.hostname === "127.0.0.1") parsed.hostname = "localhost";
  else if (parsed.hostname === "localhost") parsed.hostname = "127.0.0.1";
  origins.add(parsed.origin);
} catch {
  fail(`QA_WEB_ORIGIN is not a valid URL: ${webOrigin}`);
}

const host = "127.0.0.1";
const config = {
  server: { port, host, logLevel: "warn" as const },
  database: { url: dbUrl },
  auth: { tokens: [token] },
  updates: { feedUrl: "", checkOnStartup: false },
  cors: { origins: [...origins] },
};

const honoApp = createApp(config);
const server = serve({ fetch: honoApp.fetch, port, hostname: host }, (info) => {
  console.log(`QA_API_READY ${info.port}`);
});

server.on("error", (error: NodeJS.ErrnoException) => {
  console.error(`[qa-api-server] ${error.message}`);
  process.exit(1);
});

let shuttingDown = false;
async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    await new Promise<void>((done) => {
      server.close(() => done());
      (server as { closeAllConnections?: () => void }).closeAllConnections?.();
    });
    await prisma.$disconnect();
  } finally {
    process.exit(0);
  }
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
