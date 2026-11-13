import type { ReactNode } from "react";
import { Link } from "react-router";

import { useOfflineLock } from "@/lib/offline/use-offline";
import { getPlatform } from "@/lib/platform";

import styles from "./needs-connection-state.module.css";

export type NeedsConnectionVariant = "needs-connection" | "no-snapshot";

type NeedsConnectionStateProps = {
  variant: NeedsConnectionVariant;
  title?: string;
  description?: string;
};

const copy: Record<
  NeedsConnectionVariant,
  { title: string; description: string }
> = {
  "needs-connection": {
    title: "This page needs a connection",
    description:
      "Available offline: Grocery Lists, Recipes, Meal Plan and Prep Lists.",
  },
  "no-snapshot": {
    title: "Not available offline yet",
    description: "Connect to your server once to save this for offline use.",
  },
};

export function NeedsConnectionState({
  variant,
  title,
  description,
}: NeedsConnectionStateProps) {
  const content = copy[variant];
  const isBrowser = getPlatform().runtime === "browser";
  return (
    <section aria-labelledby="needs-connection-title" className={styles.state}>
      <h1 id="needs-connection-title" className={styles.title}>
        {title ?? content.title}
      </h1>
      <p className={styles.description}>{description ?? content.description}</p>
      {variant === "needs-connection" ? (
        <nav aria-label="Available offline pages" className={styles.links}>
          <Link to="/grocery-list">Grocery Lists</Link>
          <Link to="/recipes">Recipes</Link>
          <Link to="/meal-plan">Meal Plan</Link>
          <Link to="/prep-lists">Prep Lists</Link>
          {isBrowser && <Link to="/connect">Connection settings</Link>}
        </nav>
      ) : isBrowser ? (
        <Link className={styles.connectLink} to="/connect">
          Connect
        </Link>
      ) : null}
    </section>
  );
}

export function RequiresConnection({ children }: { children: ReactNode }) {
  const { offline } = useOfflineLock();
  return offline ? <NeedsConnectionState variant="needs-connection" /> : children;
}
