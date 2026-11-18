---
name: release-update-rollout
type: orc-plan
status: IMPLEMENTING
source_brainstorm: none
planner: claude/captain-holt (written directly, not via /orc-plan)
implementer: codex gpt-6.1-terra/medium
dispatch: ctx_ed055b48cd26
created: 2026-11-17
phases: 5/9
size: L
files: 30
plan_time: n/a
plan_usage: n/a
---

# Plan: release-update-rollout


Source: main plan `C:\Users\justi\Documents\Git\squad\captain-holt\docs\plans\release-update-normalization\release-update-normalization-plan.md` (Phase 2). Written directly by the Holt session; there was no `/orc-plan` draft to save.

## Plan (approved 2026-11-17)

### Summary

Move Local Recipe Book from the dispatch-only `release-client.yml` workflow and the `publish-release` skill to the shared `release-update` process: tag push triggers CI, a `prepare` job verifies the tag and creates the single draft with the changelog body, the Windows build uploads into it, a final `verify` job checks the draft, and the skill ends at a verified draft with an optional confirmed publish. The repo's existing app-side release-notes work (renderer, updater-metadata check, What's new check) is kept.

### Overview

| id | goal | files | parallel_safe | effort | size |
|---|---|---|---|---|---|
| P0 | Gate: sources, hashes, real asset names, remote branches | 0 | no | low | S |
| P1 | Shared scripts, fixture, test wiring | 18 | no | low | M |
| P2 | `release.config.json` and example | 2 | yes (after P1) | medium | S |
| P3 | Workflow `release.yml` replaces `release-client.yml` | 2 | no | high | M |
| P4 | Skill `release-update` replaces `publish-release` | 2 | yes (after P2) | medium | M |
| P5 | Reconcile old changelog tooling | 6 | no | medium | M |
| P6 | Docs and instruction pointers | 4 | yes (after P4) | low | S |
| P7 | Whole-repo verification | 0 | no | medium | S |
| P8 | Manual verification (human) | 0 | no | n/a | S |

Size L, 9 phases, about 30 files, risk medium. Highest risk is P3 (workflow); it cannot be exercised without a real tag push.

### Ground rules (apply to every phase)

- Work on the current branch. Do not create branches or worktrees. **Do not commit or push.** Leave every change uncommitted for review.
- Never run a release: no tag creation or push, no `gh release` mutation, no `gh workflow run`, no publish.
- Never print, write or commit secrets. Secret and environment variable checks are by name only (set / not set).
- The apps are unsigned. Do not add OS code-signing checks.
- **Canonical files are copied byte for byte and never edited.** Source of truth: `C:\Users\justi\.claude\skills\release-skill-maintenance\templates\copilot`. Compare with `cmp` or `sha256sum` against the source after copying. If a canonical script seems wrong for this repo, stop and report it in the Run log; do not edit the copy.
- The four renderer-plan files already live in the app (`release-notes-markdown.mjs`, `.d.mts`, `.corpus.mjs`, `cases.json`). Leave those app-side copies exactly as they are. This plan adds a second byte-identical set for build tooling (see Design decisions 1).
- Verify every claim against the repo (`package.json`, workflow, scripts, config). Do not infer.
- Use the shared skill's reference docs while working: `C:\Users\justi\.claude\skills\release-skill-maintenance\SKILL.md`, `references\audit-checklist.md` (checks A to F), `references\release.config.md`, the example config for this stack, `templates\copilot\release-update.SKILL.md`, `templates\copilot\stack-fragments.md`, and the workflow template for this stack.

### Design decisions

1. **Two identical copies of the parser set, on purpose.** The renderer plan put the parser, declarations, corpus helper and `cases.json` under the app source tree for the renderer and its tests. The shared release scripts import `./release-notes-markdown.mjs` from `scripts/` and the shared test reads `../fixtures/release-notes-md-v1/cases.json`. Rather than edit either side, `scripts/` and `fixtures/` get their own byte-identical copies. Both are hash-checked (audit D2, D3, D5). Never edit any copy.
2. **Shared test files run under `node --test`, not the app's test runner.** `release-scripts.test.mjs` and `release-notes-markdown.test.mjs` use `node:test`. Exclude them from the app's test runner (vitest/Vite `exclude`), from lint autofix and from formatters, and add an npm script `test:release-scripts` that runs both with `node --test`.
3. **Canonical copies must not be rewritten by tooling.** Add the 12 script files and the fixture to the ESLint ignore list and the Prettier ignore list, and add an `eol=lf` rule for them in `.gitattributes` so a checkout cannot change their bytes.
4. **Changelog format is `release-notes-md-v1`** (the renderer plan is done in all four repos), so `changelog.format` is `release-notes-md-v1`. `/update-changelog` already reads `release.config.json` for `style` and `format`.
5. **Tag push is the trigger, annotated tag at the verified SHA, retry is `gh workflow run release.yml --ref vX.Y.Z`.** The skill, not the worker, ever pushes a tag.
6. **Prereleases are `-beta.N`.** Anything that still mentions `-alpha`, `-beta` channel arguments or delete-and-recreate tag steps is removed from the skill and docs.
7. **Workflow file is renamed to `.github/workflows/release.yml`** (use `git mv` from `release-client.yml`), because the shared skill and audit use `release.yml` for the retry command and `wait-for-run`.
8. **The expected commit SHA input is dropped.** The `prepare` job derives it from the tag and checks the tagged commit is an ancestor of `origin/<releaseBranch>`.
9. **Draft title stays exactly the tag**, so `releaseTitle` is `{tag}`.
10. **`electron-builder` keeps `"releaseType": "draft"`**, and keeps `releaseInfo.releaseNotesFile: "release-notes-windows.md"` so the notes reach `latest.yml` for the in-app updater. The workflow therefore writes that file from the validated entry with the shared extractor.
11. **Project-only rules leave the skill**: the Prisma engine DLL lock workaround and the naming-break exception move to `docs/developer-guide.md`.

### Decisions (resolved 2026-11-17: releaseBranch is main; the recommended option was chosen for the others)

- **`releaseBranch`.** The main plan (section 17) said Local Recipe Book would use `feat/dev` "until you change it". `origin` only has `main` and `copilot-legacy`, and the prepare job requires the tagged commit to be an ancestor of `origin/<releaseBranch>`, so `feat/dev` would fail audit B6 and the CI gate. This plan sets `releaseBranch: "main"`: you merge `feat/dev` into `main` before releasing. Change it only if you push `feat/dev` to `origin`.
- **Rehearsal.** None is part of this plan (earlier decision). The first real tag push is the first end-to-end test.

### P0: Gate (read-only, no edits)

- Confirm the canonical sources exist at `C:\Users\justi\.claude\skills\release-skill-maintenance\templates\copilot\scripts` (the 12 files above), `C:\Users\justi\.claude\skills\release-skill-maintenance\templates\copilot\fixtures\release-notes-md-v1\cases.json`, and the stack template files named in the ground rules. Stop if any is missing.
- Confirm the app-side parser copies from the renderer plan are present and match these frozen hashes:

| file | sha256 |
|---|---|
| `release-notes-markdown.mjs` | `4873c9967ed669085f3a23b33c97d877bb90489aa78a0607fbaa136b28a67c32` |
| `release-notes-markdown.d.mts` | `96b6b2be9d4384f6f8c06d5d028ecc604503f27792dc515f780eb3fa8a920f3e` |
| `release-notes-markdown.corpus.mjs` | `8c672fab613dadd85f3240183fecf9351440bae0f3eab040b68993de70a1846e` |
| `cases.json` | `dd1b53d30cb373eaf136dacd979a4d5f0ea3025087a8c38f034eb5ccd5c15ae6` |

- Run the shared self-tests from the source once: `node --test "C:\Users\justi\.claude\skills\release-skill-maintenance\templates\copilot\scripts\release-scripts.test.mjs" "C:\Users\justi\.claude\skills\release-skill-maintenance\templates\copilot\scripts\release-notes-markdown.test.mjs"` (expect 85 passing).
- Record the current branch, `git status --short` (must be clean apart from `docs/plans/`), the Node version, and `origin` remote branches (`git branch -r`).
- Read `.github/workflows/release-client.yml`, `.github/skills/publish-release/SKILL.md`, `docs/release-guide.md`, `docs/developer-guide.md`, `.github/copilot-instructions.md`, `package.json` (`build`, `scripts`, `releaseInfo`) and the scripts `check-release-notes.mjs`, `check-whats-new-build.mjs` and their tests.
- Read-only: `gh release view v1.3.2 --repo ChefMooon/local-recipe-book --json assets,name,isDraft` (or the latest release) to record the **real asset names**. The old workflow asserts `Local Recipe Book-<v>-Setup-x64.exe`; GitHub may rewrite spaces. Use the real names for the config patterns.
- `grep -rn "check:changelog\|prepare:release-notes\|check:release-metadata\|release-notes-windows" --include=*.{json,md,yml,yaml,ts,tsx,mjs,mts} . --exclude-dir=node_modules --exclude-dir=docs/plans` to list every consumer of the old scripts.
- Check the vitest config `include`/`exclude`, ESLint config ignores, Prettier ignore file, and `.gitattributes` (it has `* text=auto` and `*.js text eol=lf`).
- **Acceptance:** all checks recorded in the Run log, no edits made. If a hash mismatches or the worktree has unrelated changes, stop and set status BLOCKED.

### P1: Shared scripts, corpus fixture and test wiring

- Copy these from `C:\Users\justi\.claude\skills\release-skill-maintenance\templates\copilot`: `release-lib.mjs`, `release-notes-markdown.mjs`, `release-notes-markdown.d.mts`, `release-notes-markdown.corpus.mjs`, `check-changelog.mjs`, `extract-release-notes.mjs`, `check-version-consistency.mjs`, `release-prepare.mjs`, `verify-release-draft.mjs`, `wait-for-run.mjs`, `release-scripts.test.mjs`, `release-notes-markdown.test.mjs` (all into `scripts/`), plus `fixtures/release-notes-md-v1/cases.json` at the repo root. Create `scripts/` and `fixtures/release-notes-md-v1/` if missing. Do not reformat anything.
- Add the npm script `"test:release-scripts": "node --test scripts/release-scripts.test.mjs scripts/release-notes-markdown.test.mjs"`.
- Exclude the two shared test files from the app's test runner config, and add the 12 script files and `fixtures/release-notes-md-v1/` to the ESLint ignore list and the Prettier ignore list (create the ignore file entries only where the tool is already used).
- Add the `eol=lf` rule for those paths to `.gitattributes` (create the file if absent; keep existing rules).
- Confirm Node 20 is used by CI (the shared scripts target Node 20+); no `engines` field exists so none is added.
- **Files:** the 12 scripts, `fixtures/release-notes-md-v1/cases.json`, `package.json`, the app test runner config, the ESLint config, the Prettier ignore file, `.gitattributes`.
- **Acceptance:** `cmp` shows each copy identical to its source; `npm run test:release-scripts` passes (85 tests); the app's own test command still passes and does not pick up the node:test files; lint does not modify any canonical copy.
- **Checks:** `npm run test:release-scripts`, the app test command, the lint command (no `--fix` on canonical files), `git diff --stat` shows the canonical files only as additions.

### P2: `release.config.json` and `release.config.example.json`

- Create `release.config.json` from `C:\Users\justi\.claude\skills\release-skill-maintenance\references\release.config.example.electron.json`:
  - `schema: 1`, `stack: "electron"`, `productName: "Local Recipe Book"`, `releaseBranch: "main"`, `releaseTitle: "{tag}"`.
  - `versionFiles: ["package.json", "package-lock.json"]`.
  - `changelog: { "file": "CHANGELOG.md", "style": "user", "format": "release-notes-md-v1" }`.
  - `verify: ["npm run lint", "npm run test", "npm run build", "npm run test:release-scripts"]` (the old skill ran lint, test, build; `build` already runs the What's new and data-management build checks and `prebuild` runs `db:generate`).
  - `platforms.windows`: enabled, `build: "ci"`, `assets` from the real names found in P0 (installer, its `.blockmap`, `latest.yml`, using `{productName}` and `{version}`). `macos` and `linux` present and disabled, copied from the example.
- Create `release.config.example.json`: the full example for Electron with macOS and Linux disabled and the Windows entry matching the real config, per audit B5.
- **Files:** `release.config.json`, `release.config.example.json`.
- **Acceptance:** `validateConfig` accepts the config (run `node -e` with `loadConfig` from `scripts/release-lib.mjs`); `node scripts/check-version-consistency.mjs --version <current version>` exits 0.
- **Checks:** the two commands above; `node scripts/check-changelog.mjs --version <current version>` (exit 0).

### P3: Workflow `.github/workflows/release.yml`

- `git mv .github/workflows/release-client.yml .github/workflows/release.yml`, then rewrite from `C:\Users\justi\.claude\skills\release-skill-maintenance\templates\copilot\workflow-electron.yml`:
  - `NODE_VERSION` `20`; the template's `prepare`, `build-windows` and `verify` jobs unchanged in shape; triggers `push` tags `v*.*.*` and `workflow_dispatch` (retry only, no inputs).
  - `PRE_BUILD_STEPS` (after `npm ci`): `npm run db:generate`, then a step that writes the notes for electron-builder: `node scripts/extract-release-notes.mjs --version "${{ needs.prepare.outputs.version }}" --out release-notes-windows.md`.
  - `PACKAGE_COMMAND_WINDOWS`: `npx electron-builder --win --publish always`, then keep a final step `npm run check:release-metadata` (validates the `latest.yml` notes).
  - Keep lint, test and build in the build job (the template runs `npm run build`, `npm run lint`, `npm run test`).
- Remove the old inline `github-script` verification (SHA input, one-draft check, asset allowlist): the `prepare` and `verify` jobs replace them.
- **Files:** `.github/workflows/release.yml` (and the removal of `release-client.yml`).
- **Acceptance:** audit C1 to C6, C8, C9 pass; no job publishes; `build-windows` `needs: prepare`; `verify` `needs: [prepare, build-windows]` and runs `verify-release-draft.mjs ... --expect draft --notes --platforms ci`; actions are pinned to a major version.
- **Checks:** parse the YAML (`node -e` with `js-yaml`, already a dependency) and confirm the job graph; `git diff` review. No workflow run is possible locally.

### P4: Skill `.github/skills/release-update/SKILL.md`

- `git mv .github/skills/publish-release .github/skills/release-update`, then regenerate `SKILL.md` from `C:\Users\justi\.claude\skills\release-skill-maintenance\templates\copilot\release-update.SKILL.md`: `{{PRODUCT_NAME}}` = `Local Recipe Book`, `{{STACK_LABEL}}` = `Electron`, `{{STACK_PREFLIGHT}}` empty, `{{STACK_NOTES}}` the Electron fragment from `stack-fragments.md`. Do not paraphrase the shared steps.
- Preserve nothing else from the old skill; move the project rules per Design decision 11.
- **Files:** `.github/skills/release-update/SKILL.md`.
- **Acceptance:** audit A1 to A8 pass; the only text differing from the rendered template is the fill-ins; no `publish-release` directory remains.
- **Checks:** diff the file against the rendered template; `grep -ri "publish-release"` outside `docs/plans` returns only intentional history mentions, if any.

### P5: Reconcile old changelog tooling

- `scripts/check-release-notes.mjs` has three modes: `--check`, `--prepare` and `--artifact`. The shared `check-changelog.mjs` and `extract-release-notes.mjs` replace `--check` and `--prepare`. Reduce it to the `--artifact` mode only (validate that `dist/latest.yml` embeds the expected notes), reading the expected notes through `findVersionSection` / `parseReleaseNotes` from the app-side parser as it does now. Update `check-release-notes.d.mts` and `check-release-notes.test.ts` to match (remove tests for removed modes, keep artifact tests).
- `package.json`: remove `check:changelog` and `prepare:release-notes`; keep `check:release-metadata`. Update every consumer found in P0.
- `scripts/check-whats-new-build.mjs` and its test stay as they are unless P0 shows they call a removed mode.
- `src/shared/changelog-notes.mjs` was already reduced in the renderer commit; leave it.
- **Files:** `scripts/check-release-notes.mjs`, `scripts/check-release-notes.d.mts`, `scripts/check-release-notes.test.ts`, `package.json`, and any consumer P0 found.
- **Acceptance:** audit D4 passes (no duplicate extractor or `release:notes` style helper left); the app test suite and `npm run build` pass; the `--artifact` mode is covered by its unit tests (no local packaging run is needed).
- **Checks:** `npm run test`, `npm run lint`, `npm run build`, grep confirms no remaining reference to removed scripts.

### P6: Docs and instruction pointers

- `docs/release-guide.md`: rewrite to match the skill (steps, tag push, retry command, draft handoff, publish confirmation, `release.config.json`, how to add macOS or Linux using `C:\Users\justi\.claude\skills\release-skill-maintenance\references\release.config.md`).
- `docs/developer-guide.md`: add the Prisma DLL lock workaround and the naming-break exception moved from the old skill.
- `.github/copilot-instructions.md`: point release work at `/release-update`.
- **Files:** `docs/release-guide.md`, `docs/developer-guide.md`, `.github/copilot-instructions.md`.
- **Acceptance:** audit F1, F2 pass; no doc mentions `publish-release`, `release-client.yml`, `expected_commit_sha` or the `chore: prepare vX.Y.Z release` commit message.
- **Checks:** grep for those strings.

### P7: Whole-repo verification (worker runs; read-only except fixing its own mistakes)

- Run every command in `release.config.json` `verify`, then `npm run test:release-scripts`, `node scripts/check-version-consistency.mjs --version <package.json version>` (exit 0), and `node scripts/check-changelog.mjs --version <package.json version>` (exit 0 or a clear message if the current version has no entry; do not create one).
- Hash-compare all 12 script files and the fixture against `C:\Users\justi\.claude\skills\release-skill-maintenance\templates\copilot` and report any mismatch.
- Walk `C:\Users\justi\.claude\skills\release-skill-maintenance\references\audit-checklist.md` sections A to F against the repo and write a table (id, pass/fail/warn/n/a, file, note) into the Run log. Check C7 by name only; if `gh secret list` cannot run, record "could not verify".
- Parse the new workflow YAML and confirm `release-client.yml` and `.github/skills/publish-release` are gone.
- Run `git diff --check` and `git status --short`; list every changed path and confirm none is outside this plan's file list.
- **Acceptance:** every verify command passes, the audit table has zero fails (or each fail is listed with a reason), no canonical copy differs from the source.

### P8: Manual verification (human-run, not by an agent)

- Review the diff and the audit table.
- Decide whether to do a rehearsal release (a tag push), see Decisions. No agent pushes a tag.
- After the first real release, confirm the draft verifies and the in-app update flow shows the notes.

## Run log

### 1. Implementer started (2026-11-17)
harness=opencode model=opencode/deepseek-v4.1-flash-free (no effort), dispatch ctx_e758f971e21f, run run_fcd7857a6ac0. User chose opencode over the configured default (claude). Usage probe: opencode has no rate-limit entry (n/a).
### 2. Switched implementer to Codex (2026-11-17)
User hit the opencode usage limit; worktree had no changes from it. Stopped opencode dispatch ctx_e758f971e21f. Started harness=codex model=gpt-6.1-terra/medium, dispatch ctx_ed055b48cd26 (same run). Pre-start usage: codex session 59%, weekly 9%.
### 3. Implementer report (2026-11-17)
Question answered mid-run: P2 asset patterns use exact literal hyphenated names (Local-Recipe-Book-{version}-...), no wildcards.
STATUS: partial (dispatch outcome=failed). PHASES: P0, P2, P3, P4, P6 passed; P1 and P5 implemented but app test suite incomplete; P7 partial; P8 human. Luna subagents (low/medium) per report; actual Luna models unverified.
CHECKS: lint pass, build pass, test:release-scripts 85 pass, focused artifact tests 4 pass, version/changelog checks pass, 13 canonical hashes match, YAML graph/config checks pass, git diff --check pass, audit A-F pass or n/a. NOT PASSED: full `npm run test` stalled repeatedly (not completed).
DEVIATIONS: exact hyphenated asset names (approved); historical archive references retained. OPEN: full app suite must be run.
Coordinator check: git status shows the claimed files, no unexpected paths.
cost: stage=implement harness=codex model=gpt-6.1-terra/medium (as requested) time=~41m usage=+27% session (59->86, approximate, includes other sessions)
<!-- run-log-end -->
