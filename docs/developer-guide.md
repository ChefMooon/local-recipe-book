# Local Recipe Book — Developer Guide

## 1. Prerequisites

| Tool    | Version | Install            |
| ------- | ------- | ------------------ |
| Node.js | >= 20.x | https://nodejs.org |
| npm     | >= 10.x | Ships with Node.js |

---

## 2. Repository Structure

```
local-recipe-book/
├── src/main/      Electron main process, IPC, embedded Hono server
│   └── server/
│       ├── static-web.ts    Static web process — serves browser renderer build
│       └── lib/
│           ├── lan.ts        LAN settings resolution, IPv4 detection
│           └── machine-token.ts  Machine token lifecycle (generate/rotate/clear)
├── src/preload/   Electron contextBridge surface
├── src/renderer/  React UI
│   └── lib/
│       └── platform/        Runtime platform abstraction (Electron vs browser adapters)
├── src/shared/    Shared types, config schemas, API constants
├── prisma/        Prisma schema
├── resources/     Icons and packaged app resources
├── docs/
│   ├── architecture.md                 How the system works
│   ├── developer-guide.md              This file
│   └── data-management.md              Archive format, restore, limits, and fixtures
└── .github/workflows/                  CI + release pipelines
```

---

## 3. First-Time Setup

```bash
# 1. Clone and install all workspace dependencies
git clone https://github.com/ChefMooon/local-recipe-book.git
cd local-recipe-book
npm install

# 2. Apply the Prisma schema to create the SQLite database
npm run db:push

# 3. Regenerate the Prisma client
npm run db:generate

# 4. Seed sample data
npm run db:seed
```

> **Note**: The Electron app creates its SQLite database under the app user data directory at runtime. The Prisma schema still lives in `prisma/schema.prisma`.

---

## 4. Running in Development

### Start the Electron app

```bash
npm run dev
```

This starts the Electron main process, preload bundle, and renderer with `electron-vite` hot reload. The renderer dev server uses port `5317`, or the next free port if that one is taken; the API allows whichever origin it receives.

### Meal repeat runs

Repeating meals creates ordinary meals grouped by a nullable `recurrenceRunId`. The renderer expands the recurrence rule into explicit calendar dates, then sends those dates to the server. Month intervals preserve the original day where possible and clamp to the last day of shorter months (for example, January 31 → February 28/29 → March 31). Weekly weekday selection is based on Monday-starting weeks. Occupied date-and-meal-type slots are counted in the preview but are not skipped; repeated meals can share a slot with an existing meal.

The HTTP API provides batch operations and two helpers for runs. Each successful write operation applies its database changes in one transaction and publishes one bulk meal change event after commit:

| Method and path | Request | Response data | Behavior |
| --- | --- | --- | --- |
| `POST /api/meals/batch` | `{ meals: MealInput[], runId?: string, tagMealId?: string }` | `{ runId, meals, taggedMeal, sourceTagChanged }` | Creates all meals in one run. The server generates `runId` when omitted. With `tagMealId`, an untagged source meal joins the run; an already-tagged source keeps its existing run, which the new meals join. |
| `POST /api/meals/batch-delete` | `{ ids: string[], untagMealId?: string }` | `{ ids: string[], deleted: number }` | Deletes the specified meals and optionally clears the run tag from a source meal. |
| `POST /api/meals/runs/:runId/remove-after` | `{ mealId: string }` | `{ meals, ids, deleted }` | Deletes dated meals in that run whose dates are later than the anchor. The anchor must exist, belong to the run, and have a date; a missing anchor returns 404, while an invalid anchor returns 400. |
| `POST /api/meals/runs/:runId/remove` | `{ mealId: string, scope: "all" \| "following" \| "after" }` | `{ meals, ids, deleted }` | Deletes run meals relative to the anchor meal: `all` removes the whole run (including unscheduled meals), `following` removes the anchor and later-dated meals, `after` removes only later-dated meals. `following` and `after` require a dated anchor. Same 404/400 rules as `remove-after`. |
| `GET /api/meals/runs/:runId/counts?mealId=` | none | `{ all, following, after }` | Returns how many meals each scope above would delete, used to label the delete dialog options. Read-only; no change event. |

Repeat is available when creating a meal and in the Duplicate meal dialog. In Duplicate, the original meal joins the run as described above. Copies do not include photos. Copies of a run show a repeat badge on meal cards, and the Edit dialog shows a "Repeat run" pill. Deleting a tagged meal opens a scoped delete dialog (`DeleteConfirmationModal`) offering only this meal, this and all following, only the following, or every meal in the run, with counts from the `counts` endpoint. Run-wide scopes delete later-dated meals even if they have since been edited or moved, and `remove-after` is the `after` scope. Each batch create or removal is one undo-stack action. Undoing creation deletes its copies and removes the original's run tag only when that action added the tag. Undoing removal restores the deleted meal snapshots, including their run tags.

Repeat creation, its controls in Duplicate, and run-wide removal are unavailable while writes are offline-locked. Repeats are not queued for later synchronization. Editing or moving a copy does not alter run membership.

When changing the run field, keep these three schema representations synchronized: Prisma's `Meal` model in `prisma/schema.prisma`, SQLite bootstrap and rebuild SQL in `src/main/server/lib/schema.ts`, and the archive meal schema in `src/shared/schemas/data-management-schemas.ts`. The archive field is nullable and optional on import for compatibility, while exports include it. This feature adds HTTP routes only; it does not add or change Electron IPC channels.

### Build a production bundle

```bash
npm run build
```

### Build a Windows installer

```bash
npm run build:win
```

The build runs the archive runtime check. `npm run build:unpack` is the faster packaged-artifact check when an installer is not required; both commands inspect `app.asar` for the built main entry and the production `fflate` dependency.

### Lint and format

```bash
npm run lint
npm run format
```

### Build the browser UI

```bash
npm run build:web
```

Produces a standalone browser-ready build in `out/web/`. Used by the static web process when LAN mode is enabled and included in packaged builds.

The web build also runs the `swPrecachePlugin` (`vite-plugins/sw-precache.mts`), which prepends `self.__LRB_PRECACHE__ = {buildId, urls};` to `out/web/sw.js` so the installed PWA can launch offline. In dev the service worker stays pass-through.

Type-check: `npm run typecheck` (or `typecheck:web` / `typecheck:node` for one project). Both currently report pre-existing errors (web 72, node 51), so compare against that baseline rather than expecting zero. See `docs/TEST.md` for the validation baseline.

### Browser UI dev server

```bash
npm run dev:web
```

Starts a Vite dev server for the browser renderer only (no Electron) on port `5318`, or the next free port. Useful for rapid browser UI iteration. Connect to a running local API via the connection page.

For page-level screenshot checks across routes and sizes, use `npm run qa:pages` (quick preset: `npm run qa:pages -- --preset quick`). It needs the global `playwright-cli` and Chrome or Edge. Do not run it while Electron dev is serving the browser build. Details are in `docs/TEST.md` under "Page QA".

### Recipe presentation exports

The Recipe Detail `Print / Export` workflow creates a presentation document for
one recipe in the `basic-recipe` layout. It supports Print, PDF, HTML,
Markdown, and CSV output, with PDF selected by default. Print remains available
as the browser print-preview action. The Advanced section controls grouped optional
content and metadata; its defaults are restored each time the workflow opens
and are not persisted.

Presentation exports use the currently visible serving count and unit mode.
Instructions are the raw ordered recipe steps, and selected sections with no
usable data are omitted. Source URLs become links only when their scheme is
`http:` or `https:`. CSV uses the stable columns
`section,type,key,value,group,quantity,unit,notes,order`; metadata, ingredient,
and instruction rows populate only their defined columns.

This workflow is separate from the typed recipe JSON compatibility export and
import used for backups, and from the data-management `.lrb` archive used for
broader application data. Those existing contracts remain unchanged. Browser
Print opens a standalone document and downloads HTML when a popup is blocked;
Electron PDF uses the existing `menu:exportPdf` save capability.

### Data-management build checks

```bash
npm run check:data-management:runtime
npm run check:data-management:build
npm run check:data-management:package
```

The runtime check is used by `npm run dev` and confirms that the pure-JS archive dependency is installed as a production dependency. The build check confirms that electron-vite produced a main-process bundle containing or referencing the archive runtime. The package check requires a fresh `app.asar`, checks `out/main/index.js` and `node_modules/fflate/package.json`, and can inspect a specific artifact through `DATA_MANAGEMENT_PACKAGE_PATH`.

### What's-new build checks

```bash
npm run check:whats-new:build
npm run check:whats-new:package
```

The build check confirms that the running version's CHANGELOG entry is present and parseable in the main-process bundle. The package check performs the same check in a packaged `app.asar`; `npm run build` and the packaging commands run their corresponding checks automatically.

### Simulating update notes in development

Set `LRB_SIMULATE_UPDATE` to `available` or `downloaded` to simulate an update state. Set `LRB_SIMULATE_LAST_SEEN` to a prior `x.y.z` version to simulate first-launch release notes. The hook works only in unpackaged builds, and a simulated last-seen version is never written to settings.

The What's New dialog renders the parsed release notes tree through `ReleaseNotesView`. Invalid entries fall back to plain text. The canonical release-notes parser and fixtures in `src/shared/` define the format; do not edit or reformat those files. The simulated changelog entry exercises every supported block and inline construct.

```powershell
$env:LRB_SIMULATE_UPDATE = "downloaded"
$env:LRB_SIMULATE_LAST_SEEN = "1.3.1"
npm run dev
```

See [data-management.md](data-management.md) for archive scopes, validation limits, secret exclusion, merge decisions, replace recovery, browser limitations, and focused fixtures.

See [pantry.md](pantry.md) for the Pantry domain contract, user workflows, grocery calculation rules, daily-usage forecasts, and legacy pantry-staple migration behavior.

---

## 5. Configuration

The canonical settings and environment reference is maintained in `docs/local-recipe-book-config.md`.

Use this guide for development workflow and command usage, and use the config reference for:

- App settings keys/defaults and semantics
- Environment variable overrides
- LAN and browser access setting details

Use `docs/lan-browser-access.md` for LAN/browser onboarding flow, token lifecycle, and troubleshooting.

---

## 6. Adding Features

The general workflow for any new feature:

```
schema change → service method → server route → client page/component
```

### New database model

1. Add model to `prisma/schema.prisma`
2. Run `npm run db:push` (applies schema to SQLite)
3. Run `npm run db:generate` (regenerates Prisma client)
4. Create or update a service in `src/main/server/services/`
5. Export it from `src/main/server/services.ts` if needed

**Current service boundary**:

Services are constructed from `src/main/server/services.ts` and use the shared database/bootstrap infrastructure. Database readiness is currently handled by the idempotent logic in `src/main/server/lib/bootstrap.ts`; do not add feature-specific schema repair, seed, or duplicate bootstrap behavior in a new service. The architecture improvement plan proposes making this dependency explicit at the runtime boundary.

```ts
async getItems(): Promise<Item[]> {
  const rows = await prisma.item.findMany();
  return rows.map(serialize);
}
```

### New API route

Create `src/main/server/routes/<resource>.ts`:

```ts
import { Hono } from "hono";
import { myService } from "../services";

export const myRoutes = new Hono();

myRoutes.get("/my-resource", async (c) => {
  const data = await myService.getAll();
  return c.json(data);
});
```

Register it in `src/main/server/app.ts`:

```ts
import { myRoutes } from "./routes/my-resource.js";
app.route("/api", myRoutes);
```

### New IPC channel

1. Add `ipcMain.handle(channel, handler)` in `src/main/ipc/index.ts`
2. Expose/update bridge behavior in `src/preload/index.ts` when needed
3. Add usage in `src/renderer/lib/platform/electron.ts`
4. Update `src/renderer/vite-env.d.ts` if the renderer API surface changed
5. Document channel changes in `docs/ipc-channels.md`

### New client page

1. Create `src/renderer/pages/my-page.tsx`
2. Add a route in `src/renderer/router.tsx`
3. Add navigation in `src/renderer/components/layout/`

```tsx
// pages/my-page.tsx
import { useQuery } from "@tanstack/react-query";
import { getMyResource } from "@/lib/api";

export default function MyPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["my-resource"],
    queryFn: getMyResource,
  });
  // ...
}
```

### Frontend implementation note

For any frontend or UI behavior changes, align with `docs/STYLE-GUIDE.md` before implementation.

For Pantry changes, also preserve the service-owned calculation boundary and typed contracts described in [pantry.md](pantry.md). Attention is presentation state: it must not replace raw status, forecast data, quantities, inventory events, or the reviewed Pantry completion path. Pantry-to-grocery associations use exact IDs, and checking a grocery item is not proof of purchase. Renderer code uses the typed HTTP API client and platform boundary; it must not call `window.api` directly. Update [data-management.md](data-management.md) when Pantry archive behavior changes.

---

## 7. Testing

```bash
# Run all tests
npm run test

# Single test file
npx vitest run src/shared/config/__tests__/loader.test.ts

# Archive, import, route, and schema suites
npx vitest run src/main/server/lib/data-archive.test.ts src/main/server/services/data-management-service.test.ts src/main/server/services/data-management-import.test.ts src/main/server/routes/data-management.test.ts src/shared/schemas/data-management-schemas.test.ts
```

Tests use [Vitest](https://vitest.dev). Tests are distributed across `src/main/`, `src/shared/`, and `src/renderer/`; see `docs/TEST.md` for the current snapshot and coverage gaps.

---

## 8. Database Changes

```bash
# After editing prisma/schema.prisma:
npm run db:push       # apply schema change to SQLite (no migration files)
npm run db:generate   # regenerate Prisma client
```

> **Never skip `db:generate` after `db:push` during normal development.** Stale Prisma clients produce runtime type errors that look like import errors. On Windows, an active Electron process can lock the Prisma engine DLL. Stop the dev process and retry generation. If only client/types need updating, use `npm run db:push -- --skip-generate` followed by `npx prisma generate --no-engine`.

If you need to reset a local dev database, remove the SQLite file from the app data directory or point `LOCAL_RECIPE_BOOK_DATABASE_URL` at a fresh file and rerun setup.

---

## 9. Building

```bash
npm run build
npm run build:win
```

Packaged Windows artifacts are emitted by Electron Builder under the build output directory used during packaging.

`npm run build` includes the electron-vite archive runtime check. `npm run build:win` includes the packaged `app.asar` check after Electron Builder completes. Do not treat an old `dist/` directory as evidence; the package check must run against the artifact produced by the current build.

## 10. Debugging

### Server logs

The embedded Hono server runs inside the Electron main process. Start with `npm run dev` and watch the Electron terminal output.

```
[local-recipe-book] server started on http://localhost:3001
GET /api/health  200  4ms
POST /api/meals  200  24ms
```

The `[local-recipe-book]` log prefix identifies the Local Recipe Book runtime.

### Electron DevTools

Press `F12` in the Electron window during development to open Chromium DevTools. The Network tab shows renderer requests to the embedded server.

### SQLite lock issues

If the server fails to start with `SQLITE_BUSY` or lock errors:

- Ensure no other process is holding the app database file open.
- Check any custom `LOCAL_RECIPE_BOOK_DATABASE_URL` override you are using.
- Let the Electron app own the SQLite connection; the renderer should never touch the database directly.

## 11. Release Process

Use the `/release-update` skill for release preparation, tagging, CI, and draft verification. The release workflow and maintainer-facing steps are documented in [Release Guide](release-guide.md); the skill's settings and expected assets are in `release.config.json`.

### Compatibility identifiers

Routine releases must not rename compatibility identifiers or dependency names. The Local Recipe Book naming-break release is an explicit settled exception for the package, app, storage, configuration, browser, and protocol identifiers: those identifiers intentionally use the Local Recipe Book names, and old identifiers are unsupported. Existing installs do not retain update continuity across the app identity change. Users should export an `all` `.lrb` archive before upgrading, install the new identity, and re-import the archive. The archive restores supported content and allowlisted preferences, not raw settings, tokens, secrets, or device configuration.
