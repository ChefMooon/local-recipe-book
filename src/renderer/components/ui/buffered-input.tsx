import * as React from "react";
import {
  useBufferedField,
  type UseBufferedFieldOptions,
} from "@/lib/use-buffered-field";

type BufferedFieldProps = Omit<UseBufferedFieldOptions, "disabled">;

export type BufferedInputProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "value" | "defaultValue" | "onChange"
> &
  BufferedFieldProps;

/**
 * Controlled `<input>` backed by `useBufferedField`.
 * Always updates synchronously on keystrokes (preserving caret & IME state)
 * while debouncing/flushing commits to asynchronous server/cache state.
 */
export const BufferedInput = React.forwardRef<HTMLInputElement, BufferedInputProps>(
  function BufferedInput(
    {
      entityKey,
      serverValue,
      onCommit,
      debounceMs,
      trimOnCommit,
      allowEmpty,
      commitOnEnter = true,
      cancelOnEscape = true,
      shouldFlushOnUnmount,
      onCancel,
      onEnterCommit,
      disabled = false,
      onFocus,
      onBlur,
      onKeyDown,
      ...rest
    },
    ref
  ) {
    const field = useBufferedField({
      entityKey,
      serverValue,
      onCommit,
      debounceMs,
      disabled,
      trimOnCommit,
      allowEmpty,
      commitOnEnter,
      cancelOnEscape,
      shouldFlushOnUnmount,
      onCancel,
      onEnterCommit,
    });

    return (
      <input
        {...rest}
        ref={ref}
        disabled={field.inputProps.disabled}
        onBlur={(event) => {
          field.inputProps.onBlur(event);
          onBlur?.(event);
        }}
        onChange={field.inputProps.onChange}
        onFocus={(event) => {
          field.inputProps.onFocus(event);
          onFocus?.(event);
        }}
        onKeyDown={(event) => {
          field.inputProps.onKeyDown(event);
          onKeyDown?.(event);
        }}
        value={field.inputProps.value}
      />
    );
  }
);

export type BufferedTextareaProps = Omit<
  React.TextareaHTMLAttributes<HTMLTextAreaElement>,
  "value" | "defaultValue" | "onChange"
> &
  BufferedFieldProps;

/**
 * Controlled `<textarea>` backed by `useBufferedField`.
 * Always updates synchronously on keystrokes (preserving caret & IME state)
 * while debouncing/flushing commits to asynchronous server/cache state.
 */
export const BufferedTextarea = React.forwardRef<
  HTMLTextAreaElement,
  BufferedTextareaProps
>(function BufferedTextarea(
  {
    entityKey,
    serverValue,
    onCommit,
    debounceMs,
    trimOnCommit,
    allowEmpty,
    commitOnEnter = false,
    cancelOnEscape = true,
    shouldFlushOnUnmount,
    onCancel,
    onEnterCommit,
    disabled = false,
    onFocus,
    onBlur,
    onKeyDown,
    ...rest
  },
  ref
) {
  const field = useBufferedField({
    entityKey,
    serverValue,
    onCommit,
    debounceMs,
    disabled,
    trimOnCommit,
    allowEmpty,
    commitOnEnter,
    cancelOnEscape,
    shouldFlushOnUnmount,
    onCancel,
    onEnterCommit,
  });

  return (
    <textarea
      {...rest}
      ref={ref}
      disabled={field.inputProps.disabled}
      onBlur={(event) => {
        field.inputProps.onBlur(event);
        onBlur?.(event);
      }}
      onChange={field.inputProps.onChange}
      onFocus={(event) => {
        field.inputProps.onFocus(event);
        onFocus?.(event);
      }}
      onKeyDown={(event) => {
        field.inputProps.onKeyDown(event);
        onKeyDown?.(event);
      }}
      value={field.inputProps.value}
    />
  );
});
