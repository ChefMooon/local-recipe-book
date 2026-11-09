import type { ChangelogNotes } from "@shared/changelog-notes.mjs";

import { Button } from "@/components/ui/button";
import { ModalShell } from "@/components/ui/ModalShell";

import styles from "./WhatsNewDialog.module.css";

export type WhatsNewDialogProps = {
  open: boolean;
  onClose: () => void;
  version: string;
  notes: ChangelogNotes | null;
  source: "update" | "launch";
  changelogUrl: string;
};

export function WhatsNewDialog({
  open,
  onClose,
  version,
  notes,
  source,
  changelogUrl,
}: WhatsNewDialogProps) {
  const sections = notes?.sections ?? [];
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
      {sections.length > 0 ? (
        <div className={styles.sections}>
          {sections.map((section, index) => (
            <section className={styles.section} key={`${section.heading ?? "notes"}-${index}`}>
              {section.heading ? (
                <h3 className={styles.heading}>{section.heading}</h3>
              ) : null}
              <ul className={styles.items}>
                {section.items.map((item, itemIndex) => (
                  <li key={`${item}-${itemIndex}`}>{item}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <p className={styles.unavailable}>
          Release notes are not available for this update.
        </p>
      )}
      <p className={styles.changelogLink}>
        <a href={changelogUrl} rel="noopener noreferrer" target="_blank">
          Read the full changelog on GitHub
        </a>
      </p>
    </ModalShell>
  );
}
