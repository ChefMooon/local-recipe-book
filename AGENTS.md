# Local Recipe Book Agent Instructions
<!-- baseline: omit README sections Contributing; owner choice 2026-12-01 -->

Local Recipe Book is a local-first Electron meal planner with an embedded Hono API, SQLite storage and a browser client for trusted devices.

## Project boundaries

- `src/main/` owns Electron lifecycle, IPC, settings and server; `src/preload/` exposes the bridge; `src/renderer/` holds React UI and platform adapters; `src/shared/` holds contracts and schemas without Electron runtime dependencies. `prisma/` holds the schema; `scripts/` holds tooling; tests are colocated.
- Preserve context isolation and disabled Node integration. Renderer code must use `getPlatform()` from `src/renderer/lib/platform/`, not call `window.api.invoke` directly outside `src/renderer/lib/platform/electron.ts`: browser mode has no `window.api`.
- Keep shared IPC contracts, preload and main handlers aligned. `app:settings:set` accepts one `{ key, value }` payload. Update the IPC documentation with channel changes.
- Remote mode skips the local server, and changing modes requires restart. Closing the window hides it; the tray Quit path triggers shutdown.
- `Meal.ingredientsJson` is a SQLite JSON string; use existing parse/stringify helpers. After schema changes run `npm run db:push` then `npm run db:generate` against the intended database; stop Electron first if its engine is locked. Never seed or change an unintended database.
- Packaged Prisma requires the `.prisma` and `@prisma/engines` resources in the builder configuration. Legacy identifiers are intentionally unsupported; supported content can be recovered through an `all` `.lrb` export and re-import.
- Follow nearby TypeScript, React, schema, service and test patterns. Consult the style guide for UI work, retain security and data boundaries, and update affected documentation.
- Do not create a worktree unless asked or granted permission.

## Commands and validation

Use the [developer guide](docs/developer-guide.md) and [README development commands](README.md) for setup and details. Commands below are package scripts.

- `npm run dev` starts Electron; `npm run dev:web` starts the browser renderer.
- `npm run build` builds web and Electron; `npm run build:web` builds the browser client. `npm run build:win`, `npm run build:linux` and `npm run build:unpack` package builds.
- `npm run test` runs Vitest; `npm run typecheck` checks TypeScript; `npm run lint` runs ESLint. `npm run docs:check:ipc` checks IPC documentation drift.
- `npm run capture:readme-screenshots` regenerates the light and dark image pair used by the README picture block; run it after a visible UI change.
- Select relevant tests, run appropriate type, lint and build checks, and report checks not run. Validate browser and Electron boundaries when affected. For release work use the repository `/release-update` skill and keep the release guide aligned.

## Documentation index

- [README](README.md): overview, setup and development commands.
- [Architecture](docs/architecture.md): process boundaries, runtime modes, data flow and authentication.
- [Developer guide](docs/developer-guide.md): setup, feature workflow and commands.
- [Design](docs/DESIGN.md) and [style guide](docs/STYLE-GUIDE.md): design and frontend standards before UI changes.
- [Configuration](docs/local-recipe-book-config.md): settings, environment variables and preference contracts.
- [IPC channels](docs/ipc-channels.md): request and event contracts when changing IPC.
- [LAN access](docs/lan-browser-access.md) and [Tailscale HTTPS](docs/tailscale-https-setup.md): trusted device access and tokens; the HTTPS setup is turned off.
- [Data management](docs/data-management.md): archives, validation and restore boundaries.
- [Pantry](docs/pantry.md): inventory behavior and data boundaries.
- [Tests](docs/TEST.md) and [recipe ingestion tests](docs/recipe-ingestion-test-guide.md): coverage and ingestion verification.
- [Release guide](docs/release-guide.md): packaging and release workflow.
- [Documentation structure](docs/STRUCTURE.md): documentation ownership and historical material.
- [Changelog](CHANGELOG.md): release history and changes.
