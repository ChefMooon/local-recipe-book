import {
  dismissSkippedChanges,
  type SkippedChange,
} from "@/lib/offline/offline-store";
import styles from "./replay-notice.module.css";

type ReplayNoticeProps = { changes: readonly SkippedChange[] };

export function ReplayNotice({ changes }: ReplayNoticeProps) {
  if (!changes.length) return null;
  const visible = changes.slice(0, 5);

  return (
    <section
      className={styles.notice}
      role="status"
      aria-labelledby="replay-notice-title"
    >
      <div className={styles.content}>
        <h2 id="replay-notice-title" className={styles.title}>
          Some offline changes were not applied
        </h2>
        <ul className={styles.list}>
          {visible.map((change, index) => (
            <li key={`${change.label}-${index}`}>
              {change.reason
                .toLocaleLowerCase()
                .includes(change.label.toLocaleLowerCase())
                ? change.reason
                : `${change.label}: ${change.reason}`}
            </li>
          ))}
        </ul>
        {changes.length > 5 && (
          <p className={styles.more}>and {changes.length - 5} more</p>
        )}
      </div>
      <button
        className={styles.dismiss}
        type="button"
        onClick={dismissSkippedChanges}
        aria-label="Dismiss offline change notice"
      >
        Dismiss
      </button>
    </section>
  );
}
