---
name: release-update
description: 'Prepare and ship a Local Recipe Book release: changelog entry, version bump, checks, tag, CI build, draft verification, and an optional confirmed publish. Use when asked to release, cut a version, tag a release, or publish an update. Requires a version such as 1.2.0 or 1.2.0-beta.1, or major, minor or patch to increment the current version.'
argument-hint: 'Version (1.2.0, 1.2.0-beta.1) or major, minor, patch'
user-invocable: true
---

# Release update (Local Recipe Book)

Normalized release workflow for this Electron app. Generated from the `release-skill-maintenance` template; run its audit to detect drift instead of editing the shared steps by hand. Project-specific values live in `release.config.json`, not in this file.

The release ends as a **verified draft** with a link. Publishing is a separate confirmed step. Nothing is published without an explicit yes.

## Inputs

- `version`: `X.Y.Z` or `X.Y.Z-beta.N` (semver, optional leading `v`), or one of `major`, `minor`, `patch`. If missing, ask (see Asking; header `version`). The resolved version must be strictly greater than the version in `package.json`; re-ask until it is.
- **Bump keywords.** Resolve `major`, `minor` or `patch` once, before any other step, from the current version in `package.json` using standard semver: `patch` 1.2.3 -> 1.2.4, `minor` 1.2.3 -> 1.3.0, `major` 1.2.3 -> 2.0.0. From a prerelease current version (for example 1.2.3-beta.2), `patch` gives 1.2.3, `minor` gives 1.3.0 and `major` gives 2.0.0, as semver defines. If the project has `scripts/bump-version.mjs`, cross-check with `npm run bump-version -- <keyword> --dry-run` and stop if the two differ. State the resolved `X.Y.Z` and the current version in one line and continue without a prompt: step 2 shows the version again for confirmation before anything is committed, tagged or pushed. Stop and ask instead (header `version`) when the `bump-version.mjs` cross-check differs, when the current version is a prerelease, or when the resolved version is not strictly greater than the one in `package.json`. Use that explicit `X.Y.Z` for every later step (changelog, bump, tag). A keyword never produces a prerelease: a `-beta.N` release needs an explicit version.
- **Asking.** Answers given in the task spec win and are never re-asked. If one is missing, ask the user with your harness question tool when you have one, otherwise ask your coordinator (`orca orchestration ask`) when dispatched, otherwise ask in chat and wait.
- The tag is always `vX.Y.Z[-pre.N]`. Prerelease versions create a prerelease draft.

Read `release.config.json` first. It defines the stack, the release branch, the version files, the checks, the platforms, and the expected assets. Stop and report any config problem; do not guess values.

## Hard rules

- Never force-push, delete, move or recreate a tag or release. Retry a failed build with `gh workflow run release.yml --repo OWNER/REPO --ref vX.Y.Z`.
- Never publish without an explicit "publish" answer in this run.
- Run every mutating `git` and `gh` command as its own command and check the exit code before the next one. A failed command is a hard stop until state is inspected.
- Never print, write or commit secrets or key material.
- Keep output small. Never run `gh run view --log` on a whole run (it can be tens of megabytes). For a failed run use `gh run view <id> --json jobs` to find the failing step, then `gh run view <id> --log-failed` piped through `tail -n 80`. When the notes in a draft look wrong, first compare `gh release view vX.Y.Z --repo OWNER/REPO --json body,isDraft,url` with the changelog entry (`verify-release-draft.mjs --notes` already does this). When the user says a link shows the wrong page, first check that the link given was `links.release` from step 10. Wait for CI with the one `wait-for-run.mjs` command in step 8 and do not poll around it.
- Release metadata files (`release.config.json` `versionFiles`, `CHANGELOG.md`, and `STRATEGY.md` when its refresh is approved in step 2) may be dirty during preflight; any other change stops the release.
- The `STRATEGY.md` refresh and the agreement check are reads and updates of existing files only. Never create `STRATEGY.md` or `CHANGELOG.md`.

## Procedure

1. **Preflight.**
   - `git status --short --branch`; the branch must equal `releaseBranch` from the config, and the only changes allowed are the version files, the changelog and `STRATEGY.md`. Ask before proceeding on any other branch or change.
   - Confirm `origin` is a GitHub remote; normalize it once to `OWNER/REPO` and use that slug for every `gh` call and URL.
   - `gh auth status` must pass.
   - `git fetch origin`; the local branch must not be behind `origin/<releaseBranch>`.
   - The tag must not exist locally (`git tag -l`) or remotely (`git ls-remote --tags origin`), and no release may already exist for it (`gh release view vX.Y.Z --repo OWNER/REPO` must fail).
   - Other unpublished drafts (a warning only, never a blocker): `node scripts/list-open-drafts.mjs --repo OWNER/REPO --tag vX.Y.Z`. If `others` is not empty, print one line and continue, for example "2 stale duplicate drafts of published releases: v1.6.1, v1.5.2; 1 other unpublished draft: v1.6.0 (not blocking)". `stale` means a published release with the same tag exists, so the draft is a leftover duplicate; the skill never deletes either kind, and the user can remove them on the releases page. If the command exits non-zero, say the drafts could not be checked and continue.

2. **Changelog.** Run `node scripts/check-changelog.mjs --version X`.
   - Exit 0: continue.
   - Exit 3 (the entry exists but its heading says `Unreleased`): do not regenerate. Show the entry, ask the user to confirm using today's date (see Asking; header `date`), change only that heading to `## [X.Y.Z] - YYYY-MM-DD`, and re-run the check.
   - Exit 2 (no entry) or 1 (violations): run `/update-changelog` for the version (`style` from the config, `format` `release-notes-md-v1`). It shows the generated entry and asks you to confirm or edit it; do not add a second prompt. Then re-run the check. If it still fails, feed the printed `CHANGELOG.md:<line>: <message>` lines back to `/update-changelog` once more; after two failed attempts, show the violations and ask the user how to proceed.
   - If the user declines the entry, stop without changing anything else.
   - **Strategy refresh.** If `STRATEGY.md` exists in the repo root, run `/project-strategy` in refresh mode (from `VISION.md`, recent commits and the backlog) and show the proposed change. Write nothing without the owner's approval; a declined or ignored proposal never blocks the release. If `STRATEGY.md` is missing, skip this silently: a missing file is never a finding, question or blocker. If `VISION.md` is missing, `/project-strategy` stops; report that in one line and continue.
3. **Bump versions.** `node scripts/check-version-consistency.mjs --version X --write`, then run it again without `--write`; it must exit 0. Review `git diff --stat`; only version files, the changelog and an approved `STRATEGY.md` refresh may differ.
   - **Agreement check.** Run `node scripts/check-changelog.mjs --version X --top` and `node scripts/check-version-consistency.mjs --version X` (the second is the check above). The `CHANGELOG.md` top entry, every version file (package, lock, `Cargo.toml`, `Cargo.lock`, `tauri.conf.json`, as listed in `versionFiles`) and the release version X must all agree; stop on any mismatch and report the printed lines. If `CHANGELOG.md` does not exist, skip the changelog half silently. Read-only: never create a file.
4. **Local checks.** Run each command in the config's `verify` list, one at a time, from the repo root. Stop on the first failure and report the command and the relevant output. Do not commit, tag or push after a failure.
5. **Commit.** Stage only the version files, `CHANGELOG.md` and (only when its refresh was approved) `STRATEGY.md` by name, then commit with exactly `chore(release): vX.Y.Z`. If the metadata is already committed on the release branch, do not create an empty commit.
6. **Push the branch.** `git push origin <releaseBranch>`. Verify `git ls-remote origin refs/heads/<releaseBranch>` equals `git rev-parse HEAD`. Save that full SHA.
7. **Tag.** `git tag -a vX.Y.Z -m "Release vX.Y.Z"` at that SHA, then `git push origin vX.Y.Z`. Verify the remote peeled tag (`git ls-remote origin "refs/tags/vX.Y.Z^{}"`) equals the saved SHA. Record a UTC timestamp just before the push (`since`).
8. **CI build.** The tag push starts `.github/workflows/release.yml`. In one non-interactive command wait for it:
   `node scripts/wait-for-run.mjs --repo OWNER/REPO --workflow release.yml --sha FULL_SHA --tag vX.Y.Z --event push --since SINCE_UTC`
   It prints one JSON line. Success requires `status` `completed` and `conclusion` `success` for the matching SHA and tag. Do not poll in chat. On failure, cancellation, ambiguity or timeout: stop, report the run URL and what failed, and say the draft remains for a retry (`gh workflow run release.yml --repo OWNER/REPO --ref vX.Y.Z`, then wait again with `--event workflow_dispatch`).
   **All-local repos (no enabled platform has `"build": "ci"`, and there is no `release.yml`):** skip the wait. Instead, after the tag push, run `node scripts/release-prepare.mjs --tag vX.Y.Z --repo OWNER/REPO` once. It performs the same gate the CI prepare job does (tag matches the version files, the entry is valid, the tagged commit is on `origin/<releaseBranch>`, at most one release) and finds or creates the single draft the local scripts upload into. Stop on any non-zero exit.
9. **Local platforms.** For each platform in the config with `"build": "local"`, run its `script` with the tag, and re-run step 10 afterwards. The script uploads into the existing draft (it never creates one), records `git rev-parse HEAD` before building, and refuses to upload if `HEAD` changed. Step 10 verifies every enabled platform (the default `--platforms all`).
10. **Verify the draft.** `node scripts/verify-release-draft.mjs --repo OWNER/REPO --tag vX.Y.Z --expect draft --notes`. It must exit 0: exactly one release, still a draft, exact title, prerelease flag correct, every expected asset present once and uploaded with a size above zero, no unknown assets, and the changelog entry present exactly once in the notes. On failure report each `FAIL` line and stop.
11. **Hand off.** Show `links.release` from the step 10 output as the draft link: it is the URL GitHub itself reports for the draft (`https://github.com/OWNER/REPO/releases/tag/untagged-<hash>`), so an `untagged-*` URL is expected here, and it is the only link that opens this exact draft. Also show `links.releases` (`https://github.com/OWNER/REPO/releases`, where the draft is listed first for people with write access) as the fallback; if `links.release` is `null`, show only the fallback and say why. Never build a link from the tag: `/releases/edit/vX.Y.Z` resolves the already pushed git tag, not the draft, and opens a different page. Say plainly that the release is an unpublished draft and is only visible when signed in to GitHub with write access. If the preflight found other unpublished drafts, repeat that one-line warning here with their `url` values, since the releases page lists them together.
12. **Publish (optional).** Ask (see Asking; header `publish`): `Publish now` or `Leave as draft`. `publish` defaults to "Leave as draft" unless the task spec or owner says "Publish now". Only on `Publish now`: `gh release edit vX.Y.Z --repo OWNER/REPO --draft=false` (do not change the prerelease flag), then re-run step 10 with `--expect published`. Report `links.release` from that run (the published `.../releases/tag/vX.Y.Z` page).
13. **Post-release.** Suggest installing the build and launching it, checking the update path, and, for a published stable release, that existing installs see the update.

## Resume

If the run is interrupted, resume from the first incomplete step after inspecting real state (local and remote commits, tag, release, workflow run). Keep these checkpoint values in the summary: repo slug, tag, release SHA, run ID and URL, release ID, completed step, next step. Never recreate a release or tag and never select a run by recency.

## Completion criteria

- Every version file, the changelog top entry and the tag agree; the changelog entry is valid.
- The workflow run for the tagged SHA succeeded.
- The draft verifies (or the published release verifies, when published).
- The user has the draft link, and has chosen to publish or to leave it.
## Electron notes

- electron-builder must keep `releaseType: draft` in `package.json` `build.publish`, so it uploads into the draft the workflow's prepare job created.
- Installer names come from `build.win.artifactName`; the config's `assets` patterns must match them exactly (`{productName}-{version}-Setup-x64.exe`, its `.blockmap`, and `latest.yml`).
- Notes reach the draft body from the prepare job; in-app "What's new" uses the bundled `CHANGELOG.md`, so the format check protects both.
## Files this skill depends on

- `release.config.json`, `.github/workflows/release.yml`
- `scripts/`: `release-lib.mjs`, `release-notes-markdown.mjs`, `check-changelog.mjs`, `extract-release-notes.mjs`, `check-version-consistency.mjs`, `release-prepare.mjs`, `verify-release-draft.mjs`, `list-open-drafts.mjs`, `wait-for-run.mjs` (identical in every project; do not edit per project)
- `/update-changelog` (step 2): it must follow the Asking rule too.
- `/project-strategy` (step 2, only when `STRATEGY.md` exists): it must follow the Asking rule too.
