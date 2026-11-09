// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ToastProvider, useToast } from "./toast-provider";

afterEach(cleanup);

function ToastTrigger({
  action,
  secondaryAction,
}: {
  action?: { label: string; onClick: () => void };
  secondaryAction?: { label: string; onClick: () => void };
}) {
  const { toast } = useToast();
  return (
    <button
      type="button"
      onClick={() =>
        toast({
          title: "Update ready",
          duration: 0,
          action,
          secondaryAction,
        })
      }
    >
      Show toast
    </button>
  );
}

describe("ToastProvider secondary actions", () => {
  it("keeps a single action toast to one action button", () => {
    const onClick = vi.fn();
    render(
      <ToastProvider>
        <ToastTrigger action={{ label: "Install", onClick }} />
      </ToastProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Show toast" }));

    expect(screen.getByRole("button", { name: "Install" })).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(3);
  });

  it("renders two toast actions and each handler dismisses the toast", () => {
    const onAction = vi.fn();
    const onSecondaryAction = vi.fn();
    const { rerender } = render(
      <ToastProvider>
        <ToastTrigger
          action={{ label: "Install", onClick: onAction }}
          secondaryAction={{ label: "View notes", onClick: onSecondaryAction }}
        />
      </ToastProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Show toast" }));
    expect(screen.getByRole("button", { name: "Install" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "View notes" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    expect(onAction).toHaveBeenCalledOnce();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    rerender(
      <ToastProvider>
        <ToastTrigger
          action={{ label: "Install", onClick: onAction }}
          secondaryAction={{ label: "View notes", onClick: onSecondaryAction }}
        />
      </ToastProvider>
    );
    fireEvent.click(screen.getByRole("button", { name: "Show toast" }));
    fireEvent.click(screen.getByRole("button", { name: "View notes" }));

    expect(onSecondaryAction).toHaveBeenCalledOnce();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
