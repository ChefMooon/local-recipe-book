import { Repeat } from "@phosphor-icons/react";

import styles from "./meal-plan.module.css";

export function RunBadge() {
  return (
    <span className={styles.runBadge}>
      <Repeat aria-hidden="true" size={12} weight="regular" />
      <span className="sr-only">Part of a repeat run</span>
    </span>
  );
}
