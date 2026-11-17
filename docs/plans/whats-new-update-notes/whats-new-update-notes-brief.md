---
title: "What's new release notes around updates - Scope Brief"
status: BRIEF_READY_FOR_PLANNING
created: 2026-11-09
source: "Ported from a feature built and verified in the sibling project personal-news"
---

# Scope Brief: What's new release notes around app updates

This is a **scope brief, not a plan**. It is meant to be handed to a planning step (for example `/pace-helm` for a Helm plan, or `/pace-orchestrate`, or plan mode) in a session opened in this repository. Nothing here is authorized for implementation until a plan is approved. Do not commit or push as part of planning.

## How to use this brief

1. Open a session in this repo and point it at this file.
2. Confirm the "Defaults to confirm" decisions below with the user (they were settled for the sibling project, not yet for this one).
3. Investigate the "Unknowns for planning" items, then plan.

## Goal

- **Intended outcome:** When Local Recipe Book updates (for example to 1.3.3), the user sees only that version's CHANGELOG entry, with a link to the full changelog on GitHub, **before** they commit to the update and **once** on the first launch of the new version.
- **Affected users:** Desktop (Electron) users on the auto-update path. Browser/LAN clients have no updater and are out of scope.
- **Why it matters:** Users restart into a new version without being told what changed. Part of the "before" experience already exists (see below); the "after" experience does not.

## What already exists (confirmed in this repo)

- **Updater service** `src/main/updates/service.ts`: `electron-updater`, `autoDownload = false`, `autoInstallOnAppQuit = false`. States `idle/checking/available/downloading/downloaded/deferred/error`. IPC `updates:check`, `updates:download`, `updates:is-supported`, `updates:get-state`, `updates:install`; push events `updates:available|downloaded|progress|not-available|error`. Contracts in `src/shared/ipc.ts` (`UpdateInfo.releaseNotes?: string | Array<{version?, note?}> | null`) and documented in `docs/ipc-channels.md` (there is a drift check: `npm run docs:check:ipc`).
- **Renderer update state** `src/renderer/components/providers/update-provider.tsx`: toasts "Update available" (action "Open Settings", description already says "Review the release notes before downloading") and "Update ready" (action "Install & Restart"); exposes `changelogUrl` (https://github.com/ChefMooon/local-recipe-book/blob/main/CHANGELOG.md) and `normalizeReleaseNotes()` (tested in `update-provider.test.ts`), which strips tags/links/heading markers and flattens bullets to `•` plain text.
- **Settings > General > Updates** `src/renderer/components/settings/categories/GeneralSettings.tsx`: "View release notes" button opens a `ModalShell` titled "What's new in {version}" that renders `normalizeReleaseNotes(updateInfo.releaseNotes)` in a `white-space: pre-wrap` block, plus a "Local Recipe Book changelog" link. Defer logic uses the `updates_deferred_version` setting.
- **Release notes source for the updater:** `package.json` `build.releaseInfo.releaseNotesFile = "release-notes-windows.md"`. `scripts/check-release-notes.mjs --prepare` generates that file from the version's `CHANGELOG.md` section (CI step "Generate release notes from changelog" in `.github/workflows/release-client.yml`), and `--artifact` (`npm run check:release-metadata`) verifies `dist/latest.yml` carries exactly that text as `releaseNotes`. **So the pre-update notes arrive as the changelog's markdown, not HTML** (see "Likely, verify"). One markdown parser can therefore serve both the pre-update and post-update paths.
- **Release skill** `.github/skills/publish-release/SKILL.md` (Copilot-shaped): steps 5-6 already require an exact `## [VERSION] - YYYY-MM-DD` heading and "meaningful" notes, and offer an `/update-changelog` skill when the entry is missing.
- **CHANGELOG.md format:** Keep a Changelog style, `## [x.y.z] - date`, `### Added|Changed|Fixed` headings, plain `- ` bullets (1.3.0-1.3.2 observed to be plain text with no inline formatting).
- **Previous plan:** `docs/plans/auto-update-ux-plan/auto-update-ux-plan.md` explicitly listed "bundling the complete changelog offline" as out of scope; this brief deliberately revisits that. (Its front matter still says `READY_FOR_IMPLEMENTATION / NOT_STARTED` although the behavior appears shipped in 1.2.7; flag it, do not fix it here.)

## Gaps this brief closes

1. **After the update there is nothing**: no first-launch notice for the new version.
2. **The notes view is flattened plain text** (`pre-wrap`, `•`), losing the Added/Changed/Fixed structure.
3. **The "available" toast only opens Settings**, so the notes take an extra hop to reach; there is no notes entry point on the "ready" toast.
4. **The changelog format is only loosely validated** (needs a date and non-heading content), so a malformed entry reaches users unnoticed.

## In scope (defaults to confirm)

These were settled for the sibling project and are proposed here as defaults. **Confirm each with the user at the start of planning.**

- **D1. Surfaces:** before (available/downloaded toasts and the existing Settings "View release notes") and after (first-launch dialog). Reuse **one** shared "What's new" modal component for all of them, built on the existing `ModalShell` and following `docs/STYLE-GUIDE.md`.
- **D2. Only the new version's entry** is shown (no multi-version digest when versions were skipped). The GitHub changelog link covers the rest.
- **D3. First-launch rule:** a missing/empty/unparsable last-seen value is **seeded silently with the current version and shows no dialog**. A newer app version than the stored value shows the dialog once. Same version or a downgrade shows nothing. No attempt is made to detect "fresh install" separately (there is no reliable signal; both cases behave the same). Consequence: the first release containing this feature shows no dialog to existing users; the dialog first appears on the following update.
- **D4. Post-update source:** the CHANGELOG section for the running version, **bundled into the build** (works offline, covers manual installs). The updater-supplied notes are used only for the pre-update path.
- **D5. Rendering:** a small built-in parser for `### Heading` and plain-text `- bullet` lines produces a structure `{sections: [{heading|null, items[]}]}`; the renderer renders text nodes only (no `dangerouslySetInnerHTML`, no markdown library, no new dependency). This replaces the flattened-text rendering in the existing Settings modal. `normalizeReleaseNotes` keeps a tolerant fallback for array/odd inputs so the existing unit tests' intent is preserved.
- **D6. Supported changelog subset** (enforced at release time): `### ` headings and single-level plain-text `- ` bullets only. No inline code, bold/italic, links, bare URLs, HTML, nested/numbered lists, other heading levels, wrapped continuation lines; every heading has at least one bullet. `snake_case` words are fine.
- **D7. Last-seen storage:** one new setting registered the same way as `updates_deferred_version` (key lists, defaults and value-type map in `src/shared/config/settings.ts`, normalization in `src/main/settings/store.ts`, and documented in `docs/local-recipe-book-config.md`). The value is a plain `x.y.z` string; it is written only when the user **dismisses** the first-launch dialog (or on the silent seed).
- **D8. Release tooling:** add a subset validation (a `--check`-style mode in `scripts/check-release-notes.mjs`, or equivalent) run by the `publish-release` skill **before** the release-prep commit (alongside its existing step 5 checks), and make the existing CI "prepare release notes" path fail on a malformed entry. Line numbers in violations must be **CHANGELOG.md file lines**, not section-relative. Keep the skill Copilot-shaped.
- **D9. Desktop only:** gate on the same capability as the updater (`getUpdatesSupported`); browser/LAN mode shows nothing and must not call `window.api` directly (`getPlatform()` only, per `.github/copilot-instructions.md`).
- **D10. Repeatable testing** for the whole flow, including a dev/test way to simulate "update available/downloaded" and "first launch after update" (see "Verification routes").

## Out of scope

Showing all skipped versions' entries; a banner or Settings-only variant; a fresh-install welcome or onboarding; a markdown library or any new dependency; changes to the download/defer/install flow; non-Windows update behavior; inline formatting in changelog bullets; changing the release publishing mechanics beyond the validation above; fixing the stale auto-update-ux-plan status.

## Lessons from the reference implementation (apply these)

The same feature was built and independently verified in `personal-news` (local branch `feat/whats-new-update-notes`, commit `29d1c25`, **not pushed**; path `C:\Users\justi\Documents\Git\general-dev\personal-news\personal-news`). If the planning session can read that folder, these files are worth reading: `src/shared/changelog-notes.mjs` (extract/validate/parse), `src/main/updates/whats-new.ts` (mode gating and the seed/show/none decision), `src/main/updates/release-notes.ts` (`decideWhatsNew`), `src/renderer/src/components/WhatsNewDialog.tsx`, `src/renderer/src/App.tsx` (mount effect, acknowledge-on-dismiss), and the tests next to each. Do not copy blindly: this repo's boundaries (platform layer, `ModalShell`, settings schema) differ. Pitfalls found in review there:

- **Acknowledge on dismiss, not on show**, via every close route (button, Escape, overlay, X), once, idempotent, and only for the running version. A crash while the dialog is open should re-show it.
- **One dialog state, with an `open` flag kept separate from content** (so it can animate out without a render-time ref). A toast action must never replace an *open* first-launch dialog, or that entry is never acknowledged and reappears every launch.
- **Reset a Settings-held "open" flag when the dialog's data disappears** (status leaving "downloaded"), or the dialog pops open unprompted later.
- **Validator line numbers must be file-relative.** A section-relative "line 3" for a bullet on file line 11 sent the maintainer to the wrong line.
- **Bundling a markdown file into the main bundle** worked with electron-vite via a `?raw` import (needs a `*.md?raw` module declaration for the node tsconfig). The text is only included if something in the main entry graph imports the module (tree-shaking). Add a **packaged-build check** that the entry for the running version is present and parseable, so a release cannot ship without it.
- **Keep test-only hooks unreachable in production**: if a simulate-update hook is added, register it only under an explicit test/dev gate, keep the preload allowlist consistent with that gate, and add a test so the gating cannot be hoisted or dropped.
- **Notes arrive at runtime as data, never as HTML into the DOM.** Parse to a plain structure; render text nodes; test with an XSS-shaped note.
- **Test the decision table**, not just the happy path: no stored value, existing profile without a value, same version, newer, skipped versions, downgrade, garbage stored value, missing changelog section.

## Repository context for planning

- **Confirmed:** everything in "What already exists". Renderer must use `getPlatform()` (`src/renderer/lib/platform/`, with `electron.ts` and `browser.ts` implementations and `types.ts` contract) instead of `window.api`. Run `npm run db:*` only for schema changes (none expected). Lint `npm run lint`, test `npm run test` (Vitest, node env with `src/renderer/test/setup-tests.ts`; component tests exist, e.g. `ModalShell.test.tsx`), build `npm run build`, Windows packaging `npm run build:win`, IPC doc drift `npm run docs:check:ipc`.
- **Likely, verify:** electron-updater's GitHub provider uses `latest.yml`'s `releaseNotes` when present (falling back to the releases Atom feed HTML otherwise). If true, the pre-update notes are markdown here (unlike personal-news, where they were Atom-feed HTML). Verify against the installed `electron-updater` (^6.6.2) source and, ideally, a real `dist/latest.yml`. Keep the tolerant fallback either way.
- **Unknowns for planning:**
  - The exact `electron-vite` version and whether the `?raw` bundling approach works in its main build here; the alternative is `extraResources` (already used for prisma and resources).
  - Whether a packaged-build smoke/verification step exists to extend (see `scripts/check-data-management-build.mjs --package`, `npm run build:unpack`); otherwise a bundle-content check in a build script.
  - How the renderer learns the running app version (existing platform call vs. a new one) and where the first-launch dialog should mount in the provider tree.
  - Whether the settings store is local to the Electron client in remote mode (so a client's last-seen version is per machine) and how generic settings IPC validates new keys.
  - Whether the dev environment can simulate update states (updater is likely disabled unless packaged) and what harness exists for Electron-level checks; `docs/archive/plans/browser-qa/` (archived; superseded by `npm run qa:pages`) and `dev:web` are the nearest precedents and may not cover Electron-only flows.
  - Whether `docs/STRUCTURE.md`, `docs/ipc-channels.md`, `docs/local-recipe-book-config.md`, `docs/release-guide.md` and the `publish-release` skill need updates (very likely yes; list them in the plan).

## Verification routes (to be planned)

- Unit tests (Vitest): extraction, subset validation (each rejection, and that the real current-version section passes), markdown-to-structure parsing, the first-launch decision table, and the existing `normalizeReleaseNotes` behavior.
- Component/renderer tests for the shared dialog and for each entry point (available toast, ready toast, Settings button, first-launch), including dismiss-once and the "toast must not replace an open first-launch dialog" case.
- A repeatable way to simulate "update downloaded" and "first launch after update" in dev and, if feasible, an Electron-level check; document it.
- Release-side: the new check fails on a missing/empty/inline-formatted section and passes for a good one, with correct file line numbers; the packaged build proves the bundled entry is present.
- Regression: existing update tests, `npm run lint`, `npm run test`, `npm run build`, `npm run docs:check:ipc`.

## Acceptance criteria (observable)

- With an update available or downloaded, the user can open that version's notes from the toast and from Settings, rendered with Added/Changed/Fixed structure and a working link to the full changelog on GitHub.
- First launch of a newer version shows the dialog once, with only that version's entry; dismissing it by any route means it never reappears for that version.
- A fresh install, a relaunch of the same version, and an existing user's first run of the first release containing this feature show no dialog and no error.
- A missing, empty, malformed or inline-formatted changelog entry is caught by the release flow before the release-prep commit, with file-accurate line numbers; a packaged build without the entry fails verification.
- Notes are rendered as plain text; no HTML reaches the DOM; no new dependency; CSP and renderer/main boundaries unchanged.
- Browser/LAN mode is unaffected.
- Tests above exist and pass, along with lint and build.

## Recommended planner

`/pace-helm` (this repo is built with Copilot: `.github/copilot-instructions.md`, `.github/skills/`) or `/pace-orchestrate` with sonnet at high effort. Signals: several areas (main, shared contracts, settings schema, renderer providers and settings UI, release scripts, skill and docs), a build-packaging uncertainty, and a new persisted setting. No security, data-migration or public-API/schema signal, so opus is not warranted.

## Authorization and handoff

- No implementation, commit or push is authorized by this brief. The first step is confirming D1-D10, then planning.
- Ready for planning: **yes**. The "Unknowns for planning" are investigation items for the planner, not blockers.
