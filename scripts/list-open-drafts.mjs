#!/usr/bin/env node
// CANONICAL: list the unpublished draft releases other than the one being released (a preflight warning, never a blocker).
// Usage: node scripts/list-open-drafts.mjs --repo OWNER/REPO --tag v1.2.3
// Prints one JSON line on stdout: {"ok":true,"tag":"v1.2.3","others":[{"tag","name","url","createdAt","stale"}]}, newest first.
// Exit 0 when the list was read (even if other drafts exist), 1 when it could not be read, 2 on bad usage. Needs GH_TOKEN or an authenticated gh. Never edits anything.

import { pathToFileURL } from "node:url";
import { ghPaginate, normalizeTag, parseArgs } from "./release-lib.mjs";
import { releaseLinks } from "./verify-release-draft.mjs";

/**
 * Drafts whose tag is not `tag`, newest first, with the URL GitHub reports for each (null if unusable).
 * `stale` is true when a published release with the same tag exists: a leftover duplicate draft
 * (for example from an older process) rather than an unpublished release.
 */
export function otherDrafts({ releases, tag, repo }) {
  const published = new Set(releases.filter((release) => release && release.draft === false).map((release) => release.tag_name));
  return releases
    .filter((release) => release && release.draft === true && release.tag_name !== tag)
    .map((release) => ({
      tag: String(release.tag_name ?? ""),
      name: String(release.name ?? ""),
      url: releaseLinks(repo, release).release,
      createdAt: typeof release.created_at === "string" ? release.created_at : null,
      stale: published.has(release.tag_name),
    }))
    .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2), { values: ["repo", "tag"] });
    if (!args.repo || !args.tag) throw new Error("--repo and --tag are required.");
    if (!/^[\w.-]+\/[\w.-]+$/.test(args.repo)) throw new Error("--repo must be OWNER/REPO.");
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
  const { tag } = normalizeTag(args.tag);
  let releases;
  try {
    releases = ghPaginate(`repos/${args.repo}/releases?per_page=100`);
  } catch (error) {
    console.log(JSON.stringify({ ok: false, tag, error: String(error.message ?? error).split("\n")[0].slice(0, 200) }));
    process.exit(1);
  }
  const others = otherDrafts({ releases, tag, repo: args.repo });
  console.log(JSON.stringify({ ok: true, tag, others }));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
