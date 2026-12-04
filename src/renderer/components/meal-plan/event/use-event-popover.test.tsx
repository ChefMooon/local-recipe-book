// @vitest-environment jsdom
import { useRef, useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useEventPopover } from "./use-event-popover";

afterEach(cleanup);

function Example({ onClose }: { onClose: (restore?: boolean) => void }) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [, setPosition] = useState<{ top: number; left: number } | null>({
    top: 0,
    left: 0,
  });
  useEventPopover({
    shown: true,
    active: true,
    triggerRef,
    panelRef,
    onClose,
    setPosition,
  });
  return (
    <>
      <button ref={triggerRef}>Trigger</button>
      <div ref={panelRef}>Panel</div>
      <div>Outside</div>
    </>
  );
}

it("ignores inside pointer presses and closes for outside presses and resize", () => {
  const onClose = vi.fn();
  render(<Example onClose={onClose} />);
  fireEvent.pointerDown(screen.getByText("Trigger"));
  fireEvent.pointerDown(screen.getByText("Panel"));
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.pointerDown(screen.getByText("Outside"));
  expect(onClose).toHaveBeenLastCalledWith(false);
  fireEvent.resize(window);
  expect(onClose).toHaveBeenCalledTimes(2);
  expect(onClose).toHaveBeenLastCalledWith(false);
});
