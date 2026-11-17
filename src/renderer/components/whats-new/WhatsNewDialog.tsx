import type { ReleaseNotes } from "@shared/release-notes-markdown.mjs";

import { Button } from "@/components/ui/button";
import { ModalShell } from "@/components/ui/ModalShell";
import { ReleaseNotesView } from "./ReleaseNotesView";

import styles from "./WhatsNewDialog.module.css";

export type WhatsNewDialogProps = {
  open: boolean;
  onClose: () => void;
  version: string;
  notes: ReleaseNotes | null;
  fallbackText?: string | null;
  source: "update" | "launch";
  changelogUrl: string;
};

export function WhatsNewDialog({
  open,
  onClose,
  version,
  notes,
  fallbackText,
  source,
  changelogUrl,
}: WhatsNewDialogProps) {
  const subtitle =
    source === "update"
      ? "Review these release notes before downloading or installing the update."
      : `You're now running Local Recipe Book ${version}.`;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title={version ? `What's new in ${version}` : "Update details"}
      subtitle={subtitle}
      width="min(720px, calc(100vw - 2rem))"
      footerRight={
        <Button onClick={onClose} type="button" variant="outline">
          Done
        </Button>
      }
      bodyClassName={styles.body}
    >
      <ReleaseNotesView notes={notes} fallbackText={fallbackText} />
      <p className={styles.changelogLink}>
        <a href={changelogUrl} rel="noopener noreferrer" target="_blank">
          Read the full changelog on GitHub
        </a>
      </p>
    </ModalShell>
  );
}
