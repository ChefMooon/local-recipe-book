// @vitest-environment jsdom
import { useRef } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { useEventFocusTrap } from "./use-event-focus-trap";

afterEach(cleanup);

function Example({ empty = false }: { empty?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEventFocusTrap({
    rootRef,
    initialFocusRef: rootRef,
    selector: "button",
    onClose: () => {},
    capture: true,
    focusRootWhenEmpty: true,
  });
  return (
    <>
      <button>Outside</button>
      <div ref={rootRef} tabIndex={-1} data-testid="root">
        {!empty && (
          <>
            <button>First</button>
            <button>Last</button>
          </>
        )}
      </div>
    </>
  );
}

it("focuses the root when no element is focusable", () => {
  render(<Example empty />);
  screen.getByText("Outside").focus();
  fireEvent.keyDown(window, { key: "Tab" });
  expect(document.activeElement).toBe(screen.getByTestId("root"));
});

it("brings outside focus inside and wraps Tab in capture phase", () => {
  render(<Example />);
  const first = screen.getByText("First");
  const last = screen.getByText("Last");
  screen.getByText("Outside").focus();
  fireEvent.keyDown(window, { key: "Tab" });
  expect(document.activeElement).toBe(first);
  fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(last);
  fireEvent.keyDown(last, { key: "Tab" });
  expect(document.activeElement).toBe(first);
});
