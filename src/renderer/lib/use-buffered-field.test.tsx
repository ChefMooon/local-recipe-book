// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BufferedInput } from "@/components/ui/buffered-input";

function insertAtCaret(input: HTMLInputElement, text: string, position: number) {
  input.focus();
  input.setSelectionRange(position, position);
  const next =
    input.value.slice(0, position) + text + input.value.slice(position);
  fireEvent.change(input, { target: { value: next } });
  // Simulate browser advancing caret after synchronous controlled update:
  // If React snapped input.value back and re-wrote it asynchronously, jsdom
  // resets selectionStart to input.value.length on the async reassignment.
  input.setSelectionRange(position + text.length, position + text.length);
}

describe("useBufferedField / BufferedInput", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("preserves caret position when parent updates serverValue asynchronously", () => {
    vi.useFakeTimers();
    const commits: string[] = [];

    function AsyncParent() {
      const [serverValue, setServerValue] = useState("Chicken");
      return (
        <BufferedInput
          aria-label="Item name"
          debounceMs={300}
          entityKey="item-1:name"
          onCommit={(next) => {
            commits.push(next);
            // Simulate TanStack Query v5 notifyManager (setTimeout 0) + network roundtrip.
            setTimeout(() => setServerValue(next), 50);
          }}
          serverValue={serverValue}
        />
      );
    }

    render(<AsyncParent />);
    const input = screen.getByLabelText("Item name") as HTMLInputElement;

    insertAtCaret(input, "x", 2);
    expect(input.value).toBe("Chxicken");
    expect(input.selectionStart).toBe(3);

    // Advance partway through debounce and type another character at caret 3.
    act(() => {
      vi.advanceTimersByTime(100);
    });
    insertAtCaret(input, "y", 3);
    expect(input.value).toBe("Chxyicken");
    expect(input.selectionStart).toBe(4);
    expect(commits).toEqual([]);

    // Debounce fires once with the coalesced value; async server update arrives while focused.
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(commits).toEqual(["Chxyicken"]);

    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(input.value).toBe("Chxyicken");
    expect(input.selectionStart).toBe(4);
  });

  it("shields active edits from external live-sync updates and reflects them when idle", () => {
    const onCommit = vi.fn();
    const { rerender } = render(
      <BufferedInput
        aria-label="Item name"
        debounceMs={450}
        entityKey="item-1:name"
        onCommit={onCommit}
        serverValue="Milk"
      />
    );
    const input = screen.getByLabelText("Item name") as HTMLInputElement;

    // When idle, external server updates appear immediately.
    rerender(
      <BufferedInput
        aria-label="Item name"
        debounceMs={450}
        entityKey="item-1:name"
        onCommit={onCommit}
        serverValue="Whole Milk"
      />
    );
    expect(input.value).toBe("Whole Milk");

    // While focused and editing, external updates must not clobber the draft.
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Oat Milk" } });
    rerender(
      <BufferedInput
        aria-label="Item name"
        debounceMs={450}
        entityKey="item-1:name"
        onCommit={onCommit}
        serverValue="Skim Milk"
      />
    );
    expect(input.value).toBe("Oat Milk");
  });

  it("flushes on blur and Enter, cancels on Escape, and reverts blank required fields", () => {
    vi.useFakeTimers();
    const onCommit = vi.fn();
    render(
      <BufferedInput
        allowEmpty={false}
        aria-label="Item name"
        commitOnEnter
        debounceMs={450}
        entityKey="item-1:name"
        onCommit={onCommit}
        serverValue="Apples"
        trimOnCommit
      />
    );
    const input = screen.getByLabelText("Item name") as HTMLInputElement;

    // Blank required value does not auto-commit on debounce and reverts on blur.
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "   " } });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(input.value).toBe("Apples");

    // Escape cancels uncommitted edits without committing.
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Bananas" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("Apples");
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onCommit).not.toHaveBeenCalled();

    // Enter commits immediately and trims.
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "  Pears  " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith("Pears");
  });

  it("does not drop newer edits when an older in-flight save settles", async () => {
    vi.useFakeTimers();
    const resolvers: Array<() => void> = [];
    const onCommit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvers.push(resolve);
        })
    );

    const { rerender } = render(
      <BufferedInput
        aria-label="Notes"
        debounceMs={200}
        entityKey="item-1:notes"
        onCommit={onCommit}
        serverValue="Initial"
      />
    );
    const input = screen.getByLabelText("Notes") as HTMLInputElement;

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "First edit" } });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(onCommit).toHaveBeenCalledWith("First edit");

    // User types more while the first request is still in flight.
    fireEvent.change(input, { target: { value: "Second edit" } });

    // First request resolves and server echoes "First edit".
    await act(async () => {
      resolvers[0]?.();
      await Promise.resolve();
    });
    rerender(
      <BufferedInput
        aria-label="Notes"
        debounceMs={200}
        entityKey="item-1:notes"
        onCommit={onCommit}
        serverValue="First edit"
      />
    );
    expect(input.value).toBe("Second edit");

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(onCommit).toHaveBeenCalledWith("Second edit");
  });

  it("flushes pending edits to the original entity on entityKey switch and respects unmount guard", () => {
    vi.useFakeTimers();
    const commitA = vi.fn();
    const commitB = vi.fn();

    const { rerender, unmount } = render(
      <BufferedInput
        aria-label="List name"
        debounceMs={450}
        entityKey="list-a:name"
        onCommit={commitA}
        serverValue="List A"
      />
    );
    const input = screen.getByLabelText("List name") as HTMLInputElement;

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "List A Renamed" } });

    // Switching entityKey flushes List A's draft using List A's commit callback, not List B's.
    rerender(
      <BufferedInput
        aria-label="List name"
        debounceMs={450}
        entityKey="list-b:name"
        onCommit={commitB}
        serverValue="List B"
      />
    );
    expect(commitA).toHaveBeenCalledWith("List A Renamed");
    expect(commitB).not.toHaveBeenCalled();
    expect(input.value).toBe("List B");

    // Suppressing unmount flush (e.g. deleted row) prevents spurious commits.
    let deleted = false;
    rerender(
      <BufferedInput
        aria-label="List name"
        debounceMs={450}
        entityKey="list-b:name"
        onCommit={commitB}
        serverValue="List B"
        shouldFlushOnUnmount={() => !deleted}
      />
    );
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "About to delete" } });
    deleted = true;
    unmount();
    expect(commitB).not.toHaveBeenCalled();
  });

  it("cancels pending debounced commits when disabled flips to true and reverts on commit rejection", async () => {
    vi.useFakeTimers();
    const onCommit = vi.fn();
    const { rerender } = render(
      <BufferedInput
        aria-label="Item name"
        debounceMs={450}
        disabled={false}
        entityKey="item-1:name"
        onCommit={onCommit}
        serverValue="Bread"
      />
    );
    const input = screen.getByLabelText("Item name") as HTMLInputElement;

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Sourdough" } });
    rerender(
      <BufferedInput
        aria-label="Item name"
        debounceMs={450}
        disabled
        entityKey="item-1:name"
        onCommit={onCommit}
        serverValue="Bread"
      />
    );
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onCommit).not.toHaveBeenCalled();
    expect(input.value).toBe("Bread");

    // Rejected commit reverts blurred input back to serverValue.
    const failingCommit = vi.fn().mockRejectedValue(new Error("network down"));
    rerender(
      <BufferedInput
        aria-label="Item name"
        debounceMs={450}
        disabled={false}
        entityKey="item-1:name"
        onCommit={failingCommit}
        serverValue="Bread"
      />
    );
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: "Rye" } });
    await act(async () => {
      fireEvent.blur(input);
      await Promise.resolve();
    });
    expect(failingCommit).toHaveBeenCalledWith("Rye");
    expect(input.value).toBe("Bread");
  });
});
