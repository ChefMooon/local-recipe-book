# Local Recipe Book

Local Recipe Book is a local-first meal-planning Electron app with an embedded Hono API server and SQLite storage. The renderer can also run as a standalone browser client for trusted LAN devices.

> **AI disclosure:** This software was built with AI assistance under human design and review. Found a problem? Please report it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/images/home-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="./docs/images/home-light.png">
  <img src="./docs/images/home-light.png" alt="Local Recipe Book home">
</picture>

## Download

**[Download the latest Windows installer](https://github.com/ChefMooon/local-recipe-book/releases/latest)** (`Local-Recipe-Book-<version>-Setup-x64.exe`)

- Windows is the only published platform.
- The installer is unsigned, so Windows SmartScreen may show a warning.

## Getting started

**To launch:** Run the Windows installer from Download.

**Optional setup:** Configure [LAN or browser access](docs/lan-browser-access.md), or use a remote server via **Settings → Connection** by enabling remote mode and entering the server URL and token.

## Features

- **Meal plan** — day, week, and month calendar views with drag-and-drop rescheduling, repeating meals (new or duplicated) on a schedule, and undo/redo
- **Grocery list** — categorized checklist with completion progress tracking
- **Recipe book** — search, filter, import, and view full recipe details
- **Pantry** — track ingredients and household supplies, stock levels, dated lots, package sizes, and daily-usage forecasts
- **Stats dashboard** — meal heatmap, cuisine and meal-type breakdowns, weekly trends
- **Settings** — dietary preferences, household defaults, LAN/browser access, and remote server connection
- **LAN/browser access** — expose the API and browser UI to trusted devices with a machine token

## Architecture

```
src/main/       Electron main process — window, tray, embedded Hono server, IPC handlers
src/preload/    contextBridge surface exposed to renderer as window.api
src/renderer/   Vite + React UI — pages, components, routing, API client
src/shared/     Shared types, config schemas, API path constants
prisma/         Prisma schema for SQLite data stored in {userData}/data/
```

The Hono API server runs in the Electron main process. The renderer talks to it over HTTP. When LAN access is enabled, the API binds to the configured LAN host and a separate static web process serves the browser build for trusted devices.

See [docs/architecture.md](docs/architecture.md) for full details.

## Development

### Prerequisites

- Node.js 20+
- npm 10+

### Setup

Set `LOCAL_RECIPE_BOOK_DATABASE_URL` in your environment or a `.env` file before running the Prisma database commands; see the [configuration guide](docs/local-recipe-book-config.md). The seed command populates the database selected by that URL.

```bash
npm install
npm run db:push
npm run db:generate
npm run db:seed
```

| Command             | Purpose                |
| ------------------- | ---------------------- |
| `npm run dev`       | Start Electron         |
| `npm run typecheck` | Check types            |
| `npm run lint`      | Run ESLint             |
| `npm run test`      | Run Vitest             |
| `npm run build`     | Build web and Electron |
| `npm run build:win` | Package for Windows    |

Other commands: `npm run build:web`, `npm run dev:web`, `npm run build:linux`, `npm run build:unpack`, `npm run format`, and `npm run analyze:bundle`. See the [developer guide](docs/developer-guide.md) and [package scripts](package.json) for details.

`npm run dev:web` starts the browser renderer without Electron. Connect it to a running API from the connection page. `npm run build:web` creates the standalone browser build in `out/web/`.

For database schema changes, run `npm run db:push` and then `npm run db:generate`. On Windows, stop the Electron process first if Prisma reports that its query engine is locked.

## Configuration

App settings are stored in `{userData}/settings.json`.

Key settings:

| Key                          | Default                | Purpose                                                             |
| ---------------------------- | ---------------------- | ------------------------------------------------------------------- |
| `server_mode`                | `"local"`              | Use the embedded server or a remote server                          |
| `server_port`                | `3001`                 | Local API port                                                      |
| `remote_server_url`          | —                      | Remote API URL when `server_mode = "remote"`                        |
| `remote_api_key`             | —                      | Remote API bearer token                                             |
| `app_close_to_tray`          | `true`                 | Hide to tray on close                                               |
| `app_remember_window_state`  | `false`                | Restore the last desktop window position, size, and maximized state |
| `lan_enabled`                | `false`                | Enables LAN API binding                                             |
| `lan_web_enabled`            | `false`                | Enables the static browser UI server                                |
| `lan_web_port`               | `4173`                 | Port for the static browser UI                                      |
| `lan_api_port`               | inherits `server_port` | API port when LAN is active                                         |
| `lan_advertised_host`        | auto-detected          | Optional advertised LAN host override                               |
| `lan_allowed_origins`        | `[]`                   | Extra approved CORS origins                                         |
| `machine_api_key`            | generated on demand    | Persistent bearer token for browser/LAN clients                     |
| `machine_api_key_updated_at` | —                      | ISO timestamp of the last token change                              |

To use a remote server, go to **Settings → Connection**, enable remote mode, and enter the server URL and token.

## Database

By default, the app initializes its SQLite database at `{userData}/data/local-recipe-book.db` at runtime. A configured `LOCAL_RECIPE_BOOK_DATABASE_URL` can select a different database.

Development mode seeds sample data by default; production builds do not unless explicitly enabled. The seed data includes sample meals, preferences, grocery lists, and recipes.

Data archives use the `.lrb` format and are exported, validated, previewed, and imported through the app. See [Data Management](docs/data-management.md) for archive scopes, limits, merge behavior, and recovery details.

Pantry is available from the main navigation. It supports always-available items, quantity tracking, replenishment targets, separate storage locations, package purchases, expiration warnings, and optional daily-usage forecasts. Pantry-aware grocery generation subtracts only safely comparable stock and does not mutate inventory; review proposed additions after completing a grocery list. See [Pantry](docs/pantry.md) for the complete workflow and compatibility rules.

Tests use [Vitest](https://vitest.dev).

## Documentation

- [Architecture](docs/architecture.md) — runtime model, auth, updates, SQLite
- [Developer Guide](docs/developer-guide.md) — setup, feature workflow, testing, releases
- [Configuration](docs/local-recipe-book-config.md) — settings, environment variables, and preference contracts
- [Data Management](docs/data-management.md) — `.lrb` archives, validation, import, export, and recovery
- [Pantry](docs/pantry.md) — inventory, grocery integration, stock warnings, forecasts, and migration behavior
- [LAN and Browser Access](docs/lan-browser-access.md) — token flow and trusted-device access
- [IPC Channels](docs/ipc-channels.md) — Electron request-response and push channel contracts
- [Testing](docs/TEST.md) — automated test coverage and known gaps
- [Release Guide](docs/release-guide.md) — packaging and release workflow
- [Documentation Structure](docs/STRUCTURE.md) — current source-of-truth docs and archive policy

## License

[MIT](LICENSE)
