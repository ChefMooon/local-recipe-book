import type { FieldsetHTMLAttributes, ReactNode } from "react";

import styles from "./write-lock-fieldset.module.css";

type WriteLockFieldsetProps = Omit<
  FieldsetHTMLAttributes<HTMLFieldSetElement>,
  "disabled"
> & {
  locked: boolean;
  children: ReactNode;
};

export function WriteLockFieldset({
  children,
  locked,
  className,
  ...props
}: WriteLockFieldsetProps) {
  const classes = [styles.fieldset, className].filter(Boolean).join(" ");
  return (
    <fieldset
      {...props}
      className={classes}
      disabled={locked}
      data-offline-locked={locked || undefined}
    >
      {children}
    </fieldset>
  );
}
