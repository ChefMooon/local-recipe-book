# Release Guide

This guide describes the Local Recipe Book release flow. The `/release-update` skill is the procedure of record; use it to prepare, build, verify, and hand off a release.

## Release flow

Releases start when an annotated `vX.Y.Z` or `vX.Y.Z-beta.N` tag is pushed. The tag must point to a commit on `origin/main`. The workflow's `prepare` job validates the tag, version files, changelog entry, and release branch, then creates the single GitHub Release draft with the validated changelog notes. The Windows build uploads its installer and updater metadata to that draft. A final verification job checks the draft and assets. The workflow leaves the release unpublished.

The skill performs local preflight and configured checks before committing and pushing release metadata, then creates and pushes the tag. After CI succeeds, it verifies the draft and provides its review link. Publishing is a separate step: the skill asks for explicit confirmation before publishing.

## Configuration

`release.config.json` is the source of truth for the release branch, version files, changelog settings, local checks, enabled platforms, and expected asset names. Keep its asset patterns aligned with the actual artifacts produced by the build. `release.config.example.json` shows the full supported Electron configuration with macOS and Linux disabled.

Changelog entries use `release-notes-md-v1`. The shared checker validates the entry, and the workflow extracts the same entry for the GitHub draft and the Windows updater metadata. The Electron Builder configuration keeps `releaseType: "draft"`; the build uploads into the draft created by `prepare`.

To enable macOS or Linux later, follow the **Add macOS or Linux later** checklist in `C:\Users\justi\.claude\skills\release-skill-maintenance\references\release.config.md`. Update the platform's enabled state and asset patterns in `release.config.json`, configure the corresponding build target and workflow job (including verification dependencies), then run the release audit and verify the resulting draft contains the expected assets before publishing.

## Retry a failed workflow

After inspecting the existing draft and confirming its tag and assets are still valid, retry the same tag with:

```powershell
gh workflow run release.yml --repo OWNER/REPO --ref v1.2.0
```

Replace `OWNER/REPO` and the tag with the verified repository slug and exact release tag. The retry builds into the existing draft; it does not create or publish a release. Follow the skill's run-matching and draft-verification steps after dispatch.

## Review the draft

Check the authenticated draft editor at `https://github.com/OWNER/REPO/releases/edit/TAG`, using the verified repository slug and exact tag. The skill also provides the releases page as a navigation fallback. Confirm the draft is still unpublished, the changelog notes appear once, and the expected Windows installer, matching `.blockmap`, and `latest.yml` are present and valid. The updater reads release notes from `latest.yml`.

For a release that changes application identity, existing installs do not retain update continuity. Before upgrading, export an `all` `.lrb` archive, install the new build as a new application identity, and re-import the archive into its fresh database. The archive restores supported content and allowlisted preferences, not raw settings, tokens, secrets, or device configuration.

After installation, check startup and settings persistence, confirm browser assets are available, and verify the updater flow when it is part of the release. Older releases may lack updater notes; this process applies to releases prepared after the rollout.
