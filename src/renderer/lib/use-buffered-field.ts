import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FocusEvent,
  type KeyboardEvent,
} from "react";

export const DEFAULT_BUFFERED_DEBOUNCE_MS = 450;

export type UseBufferedFieldOptions = {
  /** Stable identifier for the entity/field (e.g. `${itemId}:name`). Prevents cross-entity leaks when props switch. */
  entityKey: string;
  /** Latest committed/server value from props or React Query cache. */
  serverValue: string;
  /** Commit callback invoked when the normalized value changes. */
  onCommit: (nextValue: string) => void | Promise<void>;
  /** Debounce delay in ms while typing. Pass `null` or `0` to commit only on blur/Enter. Defaults to 450ms. */
  debounceMs?: number | null;
  /** Disables local edits and cancels any pending debounced commit when true. */
  disabled?: boolean;
  /** Trim whitespace before committing. Defaults to false. */
  trimOnCommit?: boolean;
  /** When false, blank/whitespace-only values are skipped on debounce and revert to serverValue on blur. Defaults to true. */
  allowEmpty?: boolean;
  /** When true, pressing Enter commits immediately and blurs the field. Defaults to false. */
  commitOnEnter?: boolean;
  /** When true, pressing Escape cancels pending edits and reverts to serverValue. Defaults to true. */
  cancelOnEscape?: boolean;
  /** Optional guard evaluated before flushing on unmount/entityKey change (e.g. return false if the item was deleted). */
  shouldFlushOnUnmount?: () => boolean;
  /** Optional callback fired when Escape cancels an edit. */
  onCancel?: () => void;
  /** Optional callback fired when Enter commits an edit (even if unchanged). */
  onEnterCommit?: () => void;
};

type DraftState = {
  entityKey: string;
  value: string;
  settled: boolean;
  serverValueAtSettle: string;
};

type PendingCommit = {
  entityKey: string;
  rawValue: string;
  baselineValue: string;
  commitFn: (nextValue: string) => void | Promise<void>;
  trimOnCommit: boolean;
  allowEmpty: boolean;
  revision: number;
};

export type UseBufferedFieldResult = {
  value: string;
  isDirty: boolean;
  setValue: (nextValue: string) => void;
  flush: () => void;
  cancel: () => void;
  inputProps: {
    value: string;
    disabled: boolean;
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
    onFocus: (event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
    onBlur: (event: FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
    onKeyDown: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => void;
  };
};

/**
 * Buffers text edits in synchronous local React state while syncing safely with
 * an asynchronous server/cache value (e.g. React Query + live sync + offline queue).
 *
 * Uses an "overlay draft" (`draft === null` when idle) so external updates appear
 * immediately without `useEffect` prop-mirroring, while active edits and in-flight
 * saves are shielded from cursor-jumping cache overwrites.
 */
export function useBufferedField({
  entityKey,
  serverValue,
  onCommit,
  debounceMs = DEFAULT_BUFFERED_DEBOUNCE_MS,
  disabled = false,
  trimOnCommit = false,
  allowEmpty = true,
  commitOnEnter = false,
  cancelOnEscape = true,
  shouldFlushOnUnmount,
  onCancel,
  onEnterCommit,
}: UseBufferedFieldOptions): UseBufferedFieldResult {
  const [draft, setDraftState] = useState<DraftState | null>(null);

  const draftRef = useRef<DraftState | null>(null);
  const focusedRef = useRef(false);
  const revisionRef = useRef(0);
  const inFlightRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<PendingCommit | null>(null);
  const lastCommittedRef = useRef<{ entityKey: string; value: string } | null>(null);
  const prevServerRef = useRef<{ entityKey: string; value: string }>({
    entityKey,
    value: serverValue,
  });

  const serverValueRef = useRef(serverValue);
  const entityKeyRef = useRef(entityKey);
  const onCommitRef = useRef(onCommit);
  const disabledRef = useRef(disabled);
  const trimOnCommitRef = useRef(trimOnCommit);
  const allowEmptyRef = useRef(allowEmpty);
  const debounceMsRef = useRef(debounceMs);
  const shouldFlushOnUnmountRef = useRef(shouldFlushOnUnmount);
  const onCancelRef = useRef(onCancel);
  const onEnterCommitRef = useRef(onEnterCommit);
  const mountedRef = useRef(true);

  serverValueRef.current = serverValue;
  entityKeyRef.current = entityKey;
  onCommitRef.current = onCommit;
  disabledRef.current = disabled;
  trimOnCommitRef.current = trimOnCommit;
  allowEmptyRef.current = allowEmpty;
  debounceMsRef.current = debounceMs;
  shouldFlushOnUnmountRef.current = shouldFlushOnUnmount;
  onCancelRef.current = onCancel;
  onEnterCommitRef.current = onEnterCommit;

  // Keep lastCommitted baseline aligned when an external server update arrives while idle.
  if (
    prevServerRef.current.entityKey !== entityKey ||
    prevServerRef.current.value !== serverValue
  ) {
    const entityChanged = prevServerRef.current.entityKey !== entityKey;
    prevServerRef.current = { entityKey, value: serverValue };
    if (entityChanged || (!pendingRef.current && inFlightRef.current === 0)) {
      lastCommittedRef.current = { entityKey, value: serverValue };
    }
  }

  const updateDraft = useCallback((next: DraftState | null) => {
    draftRef.current = next;
    setDraftState(next);
  }, []);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const executeCommit = useCallback(
    (pending: PendingCommit, options?: { fromBlur?: boolean; isUnmount?: boolean }) => {
      const normalized = pending.trimOnCommit
        ? pending.rawValue.trim()
        : pending.rawValue;
      const isEmptyInvalid = !pending.allowEmpty && pending.rawValue.trim().length === 0;

      if (isEmptyInvalid) {
        if (options?.fromBlur && mountedRef.current && entityKeyRef.current === pending.entityKey) {
          updateDraft(null);
        }
        return;
      }

      if (normalized === pending.baselineValue) {
        if (
          !options?.isUnmount &&
          mountedRef.current &&
          entityKeyRef.current === pending.entityKey &&
          pending.revision === revisionRef.current &&
          !focusedRef.current &&
          inFlightRef.current === 0
        ) {
          updateDraft(null);
        }
        return;
      }

      lastCommittedRef.current = { entityKey: pending.entityKey, value: normalized };
      if (options?.isUnmount) {
        try {
          const result = pending.commitFn(normalized);
          if (result && typeof (result as Promise<void>).catch === "function") {
            void (result as Promise<void>).catch(() => {
              // Error reporting/rollback is owned by the caller.
            });
          }
        } catch {
          // Error reporting/rollback is owned by the caller.
        }
        return;
      }

      inFlightRef.current += 1;
      const settleSuccess = () => {
        inFlightRef.current = Math.max(0, inFlightRef.current - 1);
        if (
          !mountedRef.current ||
          entityKeyRef.current !== pending.entityKey ||
          pending.revision !== revisionRef.current
        ) {
          return;
        }
        const currentServer = serverValueRef.current;
        if (!focusedRef.current && currentServer === normalized) {
          updateDraft(null);
        } else {
          updateDraft({
            entityKey: pending.entityKey,
            value: normalized,
            settled: true,
            serverValueAtSettle: currentServer,
          });
        }
      };

      const settleError = () => {
        inFlightRef.current = Math.max(0, inFlightRef.current - 1);
        if (lastCommittedRef.current?.entityKey === pending.entityKey) {
          lastCommittedRef.current = {
            entityKey: pending.entityKey,
            value: serverValueRef.current,
          };
        }
        if (
          !mountedRef.current ||
          entityKeyRef.current !== pending.entityKey ||
          pending.revision !== revisionRef.current
        ) {
          return;
        }
        if (!focusedRef.current) {
          updateDraft(null);
        }
      };

      try {
        const result = pending.commitFn(normalized);
        if (result && typeof (result as Promise<void>).then === "function") {
          void (result as Promise<void>).then(settleSuccess, settleError);
        } else {
          settleSuccess();
        }
      } catch {
        settleError();
      }
    },
    [updateDraft]
  );

  const flushPending = useCallback(
    (options?: { fromBlur?: boolean; isUnmount?: boolean }) => {
      clearTimer();
      const pending = pendingRef.current;
      pendingRef.current = null;
      if (!pending) {
        if (options?.fromBlur) {
          const currentDraft = draftRef.current;
          if (
            currentDraft &&
            currentDraft.entityKey === entityKeyRef.current &&
            inFlightRef.current === 0
          ) {
            const currentServer = serverValueRef.current;
            const isEmptyInvalid =
              !allowEmptyRef.current && currentDraft.value.trim().length === 0;
            if (
              isEmptyInvalid ||
              currentDraft.value === currentServer ||
              (currentDraft.settled && currentServer !== currentDraft.serverValueAtSettle)
            ) {
              updateDraft(null);
            }
          }
        }
        return;
      }
      if (disabledRef.current) {
        if (!options?.isUnmount && mountedRef.current) {
          updateDraft(null);
        }
        return;
      }
      executeCommit(pending, options);
    },
    [clearTimer, executeCommit, updateDraft]
  );

  const setValue = useCallback(
    (nextValue: string) => {
      if (disabledRef.current) return;
      const key = entityKeyRef.current;
      revisionRef.current += 1;
      const revision = revisionRef.current;

      updateDraft({
        entityKey: key,
        value: nextValue,
        settled: false,
        serverValueAtSettle: "",
      });

      const baselineValue =
        lastCommittedRef.current?.entityKey === key
          ? lastCommittedRef.current.value
          : serverValueRef.current;

      const pending: PendingCommit = {
        entityKey: key,
        rawValue: nextValue,
        baselineValue,
        commitFn: onCommitRef.current,
        trimOnCommit: trimOnCommitRef.current,
        allowEmpty: allowEmptyRef.current,
        revision,
      };
      pendingRef.current = pending;

      clearTimer();
      const delay = debounceMsRef.current;
      if (delay !== null && delay > 0) {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          const active = pendingRef.current;
          if (!active || active.revision !== revision || disabledRef.current) {
            return;
          }
          // Skip debounced auto-commit of blank required values until blur or non-empty input.
          if (!active.allowEmpty && active.rawValue.trim().length === 0) {
            return;
          }
          pendingRef.current = null;
          executeCommit(active);
        }, delay);
      }
    },
    [clearTimer, executeCommit, updateDraft]
  );

  const cancel = useCallback(() => {
    clearTimer();
    pendingRef.current = null;
    revisionRef.current += 1;
    updateDraft(null);
    onCancelRef.current?.();
  }, [clearTimer, updateDraft]);

  const flush = useCallback(() => {
    flushPending({ fromBlur: !focusedRef.current });
  }, [flushPending]);

  // Drop pending edits if the field becomes disabled (e.g. offline read-only lock).
  useEffect(() => {
    if (!disabled) return;
    clearTimer();
    pendingRef.current = null;
    revisionRef.current += 1;
    if (inFlightRef.current === 0) {
      updateDraft(null);
    }
  }, [clearTimer, disabled, updateDraft]);

  // Flush pending edits when switching entityKey or unmounting, unless suppressed (e.g. row deleted).
  useEffect(() => {
    mountedRef.current = true;
    const activeKey = entityKey;
    return () => {
      clearTimer();
      const pending = pendingRef.current;
      if (pending && pending.entityKey === activeKey) {
        pendingRef.current = null;
        if (!disabledRef.current && (shouldFlushOnUnmountRef.current?.() ?? true)) {
          executeCommit(pending, { isUnmount: true });
        }
      }
    };
  }, [clearTimer, entityKey, executeCommit]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const hasActiveDraft =
    draft !== null &&
    draft.entityKey === entityKey &&
    !(
      draft.settled &&
      !focusedRef.current &&
      (serverValue === draft.value || serverValue !== draft.serverValueAtSettle)
    );

  const value = hasActiveDraft ? draft.value : serverValue;
  const isDirty = hasActiveDraft && !draft.settled;

  const onChange = useCallback(
    (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setValue(event.target.value);
    },
    [setValue]
  );

  const onFocus = useCallback(() => {
    focusedRef.current = true;
  }, []);

  const onBlur = useCallback(() => {
    focusedRef.current = false;
    flushPending({ fromBlur: true });
  }, [flushPending]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (cancelOnEscape && event.key === "Escape") {
        event.preventDefault();
        cancel();
        event.currentTarget.blur();
        return;
      }
      if (commitOnEnter && event.key === "Enter") {
        event.preventDefault();
        flushPending({ fromBlur: true });
        onEnterCommitRef.current?.();
        event.currentTarget.blur();
      }
    },
    [cancel, cancelOnEscape, commitOnEnter, flushPending]
  );

  return {
    value,
    isDirty,
    setValue,
    flush,
    cancel,
    inputProps: {
      value,
      disabled,
      onChange,
      onFocus,
      onBlur,
      onKeyDown,
    },
  };
}
