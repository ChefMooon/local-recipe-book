// @vitest-environment jsdom

import type { ComponentProps } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  RendererPlatform,
  UpdateEventHandlers,
  UpdateInfo,
  WhatsNewPayload,
} from "@/lib/platform";
import { UpdateProvider, useUpdates } from "./update-provider";

type ToastAction = {
  label: string;
  onClick: () => void | Promise<void>;
};

type ToastInput = {
  title: string;
  action?: ToastAction;
  secondaryAction?: ToastAction;
};

const mocks = vi.hoisted(() => ({
  getPlatform: vi.fn(),
  toast: vi.fn<(input: ToastInput) => void>(),
}));
const dialogHarness = vi.hoisted(() => ({
  onClose: null as null | (() => void),
}));

vi.mock("@/lib/platform", () => ({
  getPlatform: mocks.getPlatform,
}));

vi.mock("./toast-provider", () => ({
  useToast: () => ({ toast: mocks.toast }),
}));

vi.mock("@/components/whats-new/WhatsNewDialog", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/components/whats-new/WhatsNewDialog")>();
  return {
    ...actual,
    WhatsNewDialog: (props: ComponentProps<typeof actual.WhatsNewDialog>) => {
      dialogHarness.onClose = props.onClose;
      return actual.WhatsNewDialog(props);
    },
  };
});

const launchPayload: WhatsNewPayload = {
  version: "2.0.0",
  releaseDate: null,
  sections: [{ heading: "Added", blocks: [{ type: "list", items: [{ inline: [{ type: "text", value: "A new meal planner" }], children: [] }] }] }],
};

const updateInfo: UpdateInfo = {
  version: "3.0.0",
  releaseNotes: "### Added\n- A new update feature",
};

const maliciousPayload: WhatsNewPayload = {
  version: "2.0.0",
  releaseDate: null,
  sections: [],
  fallbackText: "<img src=x onerror=alert(1)>",
};

let fakePlatform: Partial<RendererPlatform>;
let updateHandlers: UpdateEventHandlers | null;

function LocationProbe() {
  const location = useLocation();
  const focus = (location.state as { focus?: string } | null)?.focus ?? "";
  return (
    <output data-testid="route-state">
      {location.pathname}|{focus}
    </output>
  );
}

function SettingsEntry() {
  const { openReleaseNotes } = useUpdates();
  return (
    <button onClick={() => openReleaseNotes(updateInfo)} type="button">
      Open notes from Settings
    </button>
  );
}

function renderProvider() {
  return render(
    <MemoryRouter>
      <UpdateProvider>
        <SettingsEntry />
        <LocationProbe />
      </UpdateProvider>
    </MemoryRouter>
  );
}

function findToast(title: string): ToastInput {
  const input = mocks.toast.mock.calls
    .map(([toast]) => toast)
    .find((toast) => toast.title === title);
  if (!input) throw new Error(`Toast "${title}" was not created.`);
  return input;
}

beforeEach(() => {
  updateHandlers = null;
  dialogHarness.onClose = null;
  mocks.toast.mockReset();

  fakePlatform = {
    getUpdatesSupported: vi.fn<RendererPlatform["getUpdatesSupported"]>().mockResolvedValue(true),
    subscribeUpdates: vi.fn<RendererPlatform["subscribeUpdates"]>((handlers) => {
      updateHandlers = handlers;
      return vi.fn();
    }),
    getUpdateState: vi.fn<RendererPlatform["getUpdateState"]>().mockResolvedValue({
      status: "idle",
    }),
    getSetting: vi.fn<RendererPlatform["getSetting"]>().mockResolvedValue(null),
    getWhatsNew: vi.fn<RendererPlatform["getWhatsNew"]>().mockResolvedValue(launchPayload),
    acknowledgeWhatsNew: vi.fn<RendererPlatform["acknowledgeWhatsNew"]>().mockResolvedValue(undefined),
    installUpdate: vi.fn<RendererPlatform["installUpdate"]>().mockResolvedValue(undefined),
    checkForUpdates: vi.fn<RendererPlatform["checkForUpdates"]>().mockResolvedValue(null),
    downloadUpdate: vi.fn<RendererPlatform["downloadUpdate"]>().mockResolvedValue({
      status: "idle",
    }),
    setSetting: vi.fn<RendererPlatform["setSetting"]>().mockResolvedValue(undefined),
  };
  mocks.getPlatform.mockReturnValue(fakePlatform as RendererPlatform);
});

afterEach(() => {
  cleanup();
  document.body.style.overflow = "";
});

describe("UpdateProvider what's-new flows", () => {
  it("opens the first-launch dialog with the returned version notes and changelog link", async () => {
    renderProvider();

    const dialog = await screen.findByRole("dialog", { name: "What's new in 2.0.0" });
    expect(dialog).toHaveTextContent("A new meal planner");
    expect(screen.getByRole("heading", { name: "Added" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Read the full changelog on GitHub" }))
      .toHaveAttribute(
        "href",
        "https://github.com/ChefMooon/local-recipe-book/blob/main/CHANGELOG.md"
      );
  });

  it.each(["Done", "X", "Escape", "overlay"])(
    "acknowledges the first-launch version once when dismissed by %s",
    async (route) => {
      renderProvider();
      await screen.findByRole("dialog", { name: "What's new in 2.0.0" });

      if (route === "Done") {
        fireEvent.click(screen.getByRole("button", { name: "Done" }));
      } else if (route === "X") {
        fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));
      } else if (route === "Escape") {
        fireEvent.keyDown(window, { key: "Escape" });
      } else {
        fireEvent.mouseDown(screen.getByRole("dialog").parentElement!);
      }

      await waitFor(() =>
        expect(fakePlatform.acknowledgeWhatsNew).toHaveBeenCalledTimes(1)
      );
      expect(fakePlatform.acknowledgeWhatsNew).toHaveBeenCalledWith("2.0.0");

      act(() => dialogHarness.onClose?.());
      expect(fakePlatform.acknowledgeWhatsNew).toHaveBeenCalledTimes(1);
    }
  );

  it("does not acknowledge the first-launch version when unmounted while open", async () => {
    const { unmount } = renderProvider();
    await screen.findByRole("dialog", { name: "What's new in 2.0.0" });

    unmount();
    expect(fakePlatform.acknowledgeWhatsNew).not.toHaveBeenCalled();
  });

  it("shows no first-launch dialog when the decision returns null", async () => {
    vi.mocked(fakePlatform.getWhatsNew!).mockResolvedValue(null);
    renderProvider();

    await waitFor(() => expect(fakePlatform.getWhatsNew).toHaveBeenCalledOnce());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does not request first-launch notes when updates are unsupported", async () => {
    vi.mocked(fakePlatform.getUpdatesSupported!).mockResolvedValue(false);
    renderProvider();

    await waitFor(() =>
      expect(fakePlatform.getUpdatesSupported).toHaveBeenCalledOnce()
    );
    expect(fakePlatform.getWhatsNew).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("does not replace or acknowledge an open first-launch dialog from an update toast", async () => {
    renderProvider();
    await screen.findByRole("dialog", { name: "What's new in 2.0.0" });

    act(() => updateHandlers?.onAvailable?.(updateInfo));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());

    await act(async () => {
      await findToast("Update available").action?.onClick();
    });

    expect(screen.getByRole("dialog", { name: "What's new in 2.0.0" }))
      .toHaveTextContent("A new meal planner");
    expect(screen.queryByText("A new update feature")).not.toBeInTheDocument();
    expect(fakePlatform.acknowledgeWhatsNew).not.toHaveBeenCalled();
  });

  it("opens update notes from the available toast and navigates from its secondary action", async () => {
    renderProvider();
    await screen.findByRole("dialog", { name: "What's new in 2.0.0" });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    vi.mocked(fakePlatform.acknowledgeWhatsNew!).mockClear();

    act(() => updateHandlers?.onAvailable?.(updateInfo));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
    const availableToast = findToast("Update available");

    await act(async () => {
      await availableToast.action?.onClick();
    });
    expect(await screen.findByRole("dialog", { name: "What's new in 3.0.0" }))
      .toHaveTextContent("A new update feature");
    expect(screen.getByRole("heading", { name: "Added" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(fakePlatform.acknowledgeWhatsNew).not.toHaveBeenCalled();

    await act(async () => {
      await availableToast.secondaryAction?.onClick();
    });
    expect(screen.getByTestId("route-state")).toHaveTextContent("/settings|updates");
  });

  it("opens update-ready notes and closes them when the update info disappears", async () => {
    renderProvider();
    await screen.findByRole("dialog", { name: "What's new in 2.0.0" });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    act(() => updateHandlers?.onDownloaded?.(updateInfo));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
    const readyToast = findToast("Update ready");
    await act(async () => {
      await readyToast.secondaryAction?.onClick();
    });
    expect(await screen.findByRole("dialog", { name: "What's new in 3.0.0" }))
      .toHaveTextContent("A new update feature");

    act(() => updateHandlers?.onNotAvailable?.());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("opens the shared dialog from the Settings entry", async () => {
    renderProvider();
    await screen.findByRole("dialog", { name: "What's new in 2.0.0" });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    vi.mocked(fakePlatform.acknowledgeWhatsNew!).mockClear();

    act(() => updateHandlers?.onAvailable?.(updateInfo));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Open notes from Settings" }));
    expect(await screen.findByRole("dialog", { name: "What's new in 3.0.0" }))
      .toHaveTextContent("A new update feature");
    expect(fakePlatform.acknowledgeWhatsNew).not.toHaveBeenCalled();
  });

  it("renders launch notes containing markup-shaped text without creating HTML elements", async () => {
    vi.mocked(fakePlatform.getWhatsNew!).mockResolvedValue(maliciousPayload);
    const { container } = renderProvider();

    expect(await screen.findByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it("passes an invalid launch payload through as fallback text", async () => {
    vi.mocked(fakePlatform.getWhatsNew!).mockResolvedValue({
      version: "2.0.0", releaseDate: null, sections: [], fallbackText: "Original updater notes",
    });
    renderProvider();
    expect(await screen.findByText("Original updater notes")).toBeInTheDocument();
  });

  it("caps an oversized launch fallback at 8000 characters", async () => {
    vi.mocked(fakePlatform.getWhatsNew!).mockResolvedValue({
      version: "2.0.0", releaseDate: null, sections: [], fallbackText: "x".repeat(20000),
    });
    renderProvider();
    const dialog = await screen.findByRole("dialog", { name: "What's new in 2.0.0" });
    const pre = dialog.querySelector("pre");
    expect(pre?.textContent).toHaveLength(8000);
  });

  it("renders HTML updater strings as safe rich notes", async () => {
    const htmlInfo: UpdateInfo = {
      version: "3.1.0",
      releaseNotes: "<h3>Added</h3><ul><li>Try <strong>bold</strong> safely</li></ul><img src=x onerror=alert(1)>",
    };
    renderProvider();
    await screen.findByRole("dialog", { name: "What's new in 2.0.0" });
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    act(() => updateHandlers?.onAvailable?.(htmlInfo));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
    await act(async () => { await findToast("Update available").action?.onClick(); });
    expect(await screen.findByText("bold")).toBeInTheDocument();
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(document.querySelector("img")).toBeNull();
  });
});
