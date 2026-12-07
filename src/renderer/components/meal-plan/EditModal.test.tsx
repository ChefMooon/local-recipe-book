// @vitest-environment jsdom

import { cleanup, fireEvent, render as testingRender, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { EditableMeal } from "@/lib/calendar";
import type { RecipePayload } from "@/lib/api";
import type { MealTypeProfilePayload } from "@shared/types";
import { TooltipProvider } from "@/components/ui/tooltip";

import { EditModal } from "./EditModal";
import styles from "./meal-plan.module.css";
import { readFileSync } from "node:fs";
import { getRunScopeCounts } from "@/lib/api";

vi.mock("@/lib/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api")>()),
  getRunScopeCounts: vi.fn(async () => ({ all: 1, following: 1, after: 0 })),
}));

function render(ui: Parameters<typeof testingRender>[0]) {
  return testingRender(
    <TooltipProvider delayDuration={0}>{ui}</TooltipProvider>
  );
}

const recipeForLink: RecipePayload = {
  id: "recipe-link-1",
  title: "Linked Pasta",
  description: "A linked recipe",
  servings: 2,
  prepTime: 10,
  cookTime: 20,
  difficulty: null,
  cuisine: "italian",
  instructions: ["Cook"],
  sourceUrl: null,
  sourceLabel: null,
  origin: "manual",
  favourite: false,
  rating: null,
  cookNotes: null,
  lastMadeAt: null,
  tags: [],
  linkedSubRecipes: [],
  ingredients: [
    {
      id: "ingredient-link-1",
      name: "Pasta",
      quantity: 1,
      unit: "cup",
      packageSizeLabel: null,
      parsedWeightGrams: null,
      userWeightGrams: null,
      group: null,
      notes: null,
      order: 0,
      quantityNumerator: null,
      quantityDenominator: null,
      parseConfidence: null,
      parseRaw: null,
    },
  ],
};

vi.mock("./RecipeSearchModal", () => ({
  RecipeSearchModal: ({
    open,
    errorMessage,
    onClose,
    onSelectRecipe,
  }: {
    open: boolean;
    errorMessage?: string | null;
    onClose: () => void;
    onSelectRecipe: (
      recipe: RecipePayload,
      servings: number,
      personalNote: string
    ) => Promise<void>;
  }) =>
    open ? (
      <div>
        {errorMessage ? <p>{errorMessage}</p> : null}
        <button
          onClick={() => {
            void onSelectRecipe(recipeForLink, 2, "");
          }}
          type="button"
        >
          Confirm Link
        </button>
        <button onClick={onClose} type="button">
          Close Search
        </button>
      </div>
    ) : null,
}));

const monday = new Date(2026, 4, 18);

const mealTypeProfiles: MealTypeProfilePayload[] = [
  {
    id: "profile-default",
    name: "Default",
    description: null,
    color: "#3b5e45",
    isDefault: true,
    priority: 0,
    startDate: null,
    endDate: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    mealTypes: [
      {
        id: "dinner",
        profileId: "profile-default",
        slug: "DINNER",
        name: "Dinner",
        color: "#22c55e",
        enabled: true,
        sortOrder: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    ],
  },
];

const linkedMeal: EditableMeal = {
  id: "meal-1",
  name: "Weeknight Pasta",
  date: monday,
  type: "DINNER",
  sortOrder: 10,
  mealTypeDefinitionId: "dinner",
  mealTypeDefinition: mealTypeProfiles[0].mealTypes[0],
  mealSubTypeDefinitionId: null,
  mealSubTypeDefinition: null,
  notes: "Extra basil",
  ingredients: [],
  description: "Simple dinner",
  cuisine: "italian",
  instructions: ["Boil pasta", "Make sauce"],
  servings: 2,
  prepTime: 10,
  cookTime: 20,
  servingsOverride: null,
  recipeId: "recipe-123",
  linkedRecipe: {
    id: "recipe-123",
    title: "Weeknight Pasta",
    description: "Fast and cozy.",
    instructions: ["Boil pasta", "Make sauce"],
    cookNotes: null,
    servings: 2,
    prepTime: 10,
    cookTime: 20,
    cuisine: "italian",
    ingredients: [],
  },
};

const editableMeal: EditableMeal = {
  ...linkedMeal,
  recipeId: null,
  linkedRecipe: null,
};

const newMeal: EditableMeal = {
  ...editableMeal,
  id: "",
  name: "",
  type: "",
  mealTypeDefinitionId: null,
  mealTypeDefinition: null,
};

afterEach(() => {
  cleanup();
});

describe("EditModal", () => {
  it("keeps the linked meal form inside the scrollable modal body", () => {
    const style = document.createElement("style");
    const rules = ["modalShellBody", "modalBody"].map((name) => {
      const match = readFileSync("src/renderer/components/meal-plan/meal-plan.module.css", "utf8").match(new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`));
      if (!match) throw new Error(`Missing ${name} rule`);
      return `.${styles[name]} { ${match[1]} }`;
    });
    style.textContent = rules.join("\n");
    document.head.appendChild(style);
    try {
      render(<EditModal meal={linkedMeal} mealSubTypes={[]} mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()} onDelete={vi.fn(async () => undefined)} onSave={vi.fn(async () => undefined)} />);
      const dialog = screen.getByRole("dialog", { name: "Edit meal" });
      const fieldset = dialog.querySelector("fieldset");
      expect(fieldset).not.toBeNull();
      const scrollBody = fieldset!.parentElement!;
      expect(scrollBody).toHaveClass(styles.modalShellBody);
      expect(getComputedStyle(scrollBody).overflowY).toBe("auto");
      expect(getComputedStyle(fieldset!).overflowY).not.toBe("auto");
    } finally {
      style.remove();
    }
  });

  it("disables save and name input when readOnly but keeps Close enabled", () => {
    render(
      <EditModal
        meal={editableMeal}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        readOnly
        onClose={vi.fn()}
        onDelete={vi.fn(async () => undefined)}
        onSave={vi.fn(async () => undefined)}
      />
    );

    expect(screen.getByRole("button", { name: /^save/i })).toBeDisabled();
    expect(screen.getByLabelText("Meal Name")).toBeDisabled();
    const close = screen.getAllByRole("button", { name: /close|cancel/i });
    expect(close.some((button) => !(button as HTMLButtonElement).disabled)).toBe(true);
  });

  it("focuses meal name when opening a global add modal", async () => {
    render(
      <EditModal
        meal={newMeal}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()}
        onDelete={vi.fn(async () => undefined)}
        onSave={vi.fn(async () => undefined)}
      />
    );

    expect(await screen.findByLabelText("Meal Name")).toHaveFocus();
  });

  it("hides meal type and day for a calendar-slot add", async () => {
    render(
      <EditModal
        addContext="calendar-slot"
        meal={{ ...newMeal, type: "DINNER", mealTypeDefinition: mealTypeProfiles[0].mealTypes[0] }}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()}
        onDelete={vi.fn(async () => undefined)}
        onSave={vi.fn(async () => undefined)}
      />
    );

    expect(await screen.findByLabelText("Meal Name")).toHaveFocus();
    expect(screen.queryByLabelText("Meal Type")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Day")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Sub-type")).toBeInTheDocument();
  });

  it("renders the associated meal type color below the modal header", () => {
    render(
      <EditModal
        meal={editableMeal}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()}
        onDelete={vi.fn(async () => undefined)}
        onSave={vi.fn(async () => undefined)}
      />
    );

    const modal = screen.getByRole("dialog");
    const colorBar = screen.getByTestId("meal-type-color-bar");
    const mealType = screen.getByLabelText("Meal Type");

    expect(colorBar).toBeInTheDocument();
    expect(colorBar).toHaveAttribute("aria-hidden", "true");
    expect(colorBar).toHaveStyle({ "--meal-type-color": "#22c55e" });
    expect(
      modal.querySelector("header")?.compareDocumentPosition(colorBar as Node)
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect((colorBar as Node).compareDocumentPosition(mealType)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it("omits the meal type color bar until a global meal has a type", () => {
    render(
      <EditModal
        meal={newMeal}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()}
        onDelete={vi.fn(async () => undefined)}
        onSave={vi.fn(async () => undefined)}
      />
    );

    expect(screen.queryByTestId("meal-type-color-bar")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Meal Type"), {
      target: { value: "DINNER" },
    });

    expect(screen.getByTestId("meal-type-color-bar")).toHaveStyle({
      "--meal-type-color": "#22c55e",
    });
  });

  it("requires a meal type before saving a global add", async () => {
    const onSave = vi.fn(async () => undefined);

    render(
      <EditModal
        meal={newMeal}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()}
        onDelete={vi.fn(async () => undefined)}
        onSave={onSave}
      />
    );

    expect(await screen.findByRole("option", { name: "Select meal type" })).toBeInTheDocument();
    const saveButton = screen.getByRole("button", { name: "Save Changes" });
    expect(saveButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Meal Name"), {
      target: { value: "New dinner" },
    });
    fireEvent.change(screen.getByLabelText("Meal Type"), {
      target: { value: "DINNER" },
    });

    expect(saveButton).toBeEnabled();
    fireEvent.click(saveButton);
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: "New dinner", type: "DINNER" })
    );
  });

  it("shows Repeat only for new meals and confirms runs larger than 25 inline", async () => {
    const onCreateRun = vi.fn(async () => undefined);
    render(<EditModal meal={newMeal} mealSubTypes={[]} mealTypeProfiles={mealTypeProfiles}
      onClose={vi.fn()} onDelete={vi.fn()} onSave={vi.fn()} onCreateRun={onCreateRun} />);
    fireEvent.change(screen.getByLabelText("Meal Name"), { target: { value: "Breakfast" } });
    fireEvent.change(screen.getByLabelText("Meal Type"), { target: { value: "DINNER" } });
    fireEvent.click(screen.getByRole("button", { name: /^repeats*(show|hide)/i }));
    expect(screen.getByRole("status")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /after/i }));
    const repeatCount = document.querySelector<HTMLInputElement>("#repeat-section-controls input[type=number]:nth-of-type(2)");
    fireEvent.change(repeatCount!, { target: { value: "26" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Create 26 meals" })[0]);
    expect(await screen.findByText(/This adds 26 meals/)).toBeInTheDocument();
    expect(onCreateRun).not.toHaveBeenCalled();
    expect(screen.getAllByRole("button", { name: "Create 26 meals" })[0]).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("button", { name: /^repeats*(show|hide)/i })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Create 26 meals" }));
    expect(await screen.findByText(/This adds 26 meals/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Create 26 meals" })[1]);
    await waitFor(() => expect(onCreateRun).toHaveBeenCalledTimes(1));
  });

  it("offers run delete scopes in the delete modal for a tagged meal", async () => {
    vi.mocked(getRunScopeCounts).mockResolvedValue({ all: 8, following: 5, after: 4 });
    const onDeleteRun = vi.fn(async () => undefined);
    const onDelete = vi.fn(async () => undefined);
    render(<EditModal meal={{ ...editableMeal, recurrenceRunId: "run-1" }} mealSubTypes={[]}
      mealTypeProfiles={mealTypeProfiles} onClose={vi.fn()} onDelete={onDelete} onSave={vi.fn()}
      onDeleteRun={onDeleteRun} />);
    expect(screen.getByText("Repeat run")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByRole("radio", { name: /Only this meal/ })).toBeChecked();
    expect(screen.getByRole("radio", { name: /This and all following meals/ })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Only the following meals/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Every meal in this run/ }));
    fireEvent.click(screen.getByRole("button", { name: "Delete 8 meals" }));
    await waitFor(() => expect(onDeleteRun).toHaveBeenCalledWith(expect.objectContaining({ id: editableMeal.id }), "all"));
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("deletes only this meal by default for a tagged meal", async () => {
    vi.mocked(getRunScopeCounts).mockResolvedValue({ all: 3, following: 2, after: 1 });
    const onDeleteRun = vi.fn(async () => undefined);
    const onDelete = vi.fn(async () => undefined);
    render(<EditModal meal={{ ...editableMeal, recurrenceRunId: "run-1" }} mealSubTypes={[]}
      mealTypeProfiles={mealTypeProfiles} onClose={vi.fn()} onDelete={onDelete} onSave={vi.fn()}
      onDeleteRun={onDeleteRun} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByRole("radio", { name: /Only this meal/ });
    fireEvent.click(screen.getByRole("button", { name: "Delete Meal" }));
    await waitFor(() => expect(onDelete).toHaveBeenCalledWith(editableMeal.id));
    expect(onDeleteRun).not.toHaveBeenCalled();
  });

  it("shows the plain delete confirmation for an untagged or read-only meal", () => {
    render(<EditModal meal={editableMeal} mealSubTypes={[]} mealTypeProfiles={mealTypeProfiles}
      onClose={vi.fn()} onDelete={vi.fn()} onSave={vi.fn()} onDeleteRun={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("disables Repeat when read-only", () => {
    render(<EditModal meal={newMeal} mealSubTypes={[]} mealTypeProfiles={mealTypeProfiles}
      readOnly onClose={vi.fn()} onDelete={vi.fn()} onSave={vi.fn()} onCreateRun={vi.fn()} />);
    expect(screen.getByRole("button", { name: /^repeats*(show|hide)/i })).toBeDisabled();
  });

  it("places meal context and photo after description in standalone mode", async () => {
    render(
      <EditModal
        meal={newMeal}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()}
        onDelete={vi.fn(async () => undefined)}
        onSave={vi.fn(async () => undefined)}
      />
    );

    const mealName = await screen.findByLabelText("Meal Name");
    const description = screen.getByLabelText("Description");
    const mealType = screen.getByLabelText("Meal Type");
    const mealPhoto = screen.getByRole("button", { name: /meal photo/i });
    const cuisine = screen.getByLabelText("Cuisine");

    expect(mealName.compareDocumentPosition(description)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(description.compareDocumentPosition(mealType)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(mealType.compareDocumentPosition(mealPhoto)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(mealPhoto.compareDocumentPosition(cuisine)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it("navigates to the linked recipe detail path when View Recipe is clicked", () => {
    const navigate = vi.fn();

    render(
      <EditModal
        meal={linkedMeal}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()}
        onDelete={vi.fn(async () => undefined)}
        onSave={vi.fn(async () => undefined)}
        onUnlinkRecipe={vi.fn(async () => undefined)}
        onViewLinkedRecipe={(recipeId) => {
          navigate(`/recipes/${recipeId}`);
        }}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /view recipe/i }));

    expect(navigate).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledWith("/recipes/recipe-123");
  });

  it("keeps recipe search open and shows an error when linking save fails", async () => {
    const closeModal = vi.fn();

    render(
      <EditModal
        meal={editableMeal}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        onClose={closeModal}
        onDelete={vi.fn(async () => undefined)}
        onSave={vi.fn(async () => {
          throw new Error("Unable to link recipe");
        })}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Link Recipe" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Link" }));

    expect((await screen.findAllByText("Unable to link recipe")).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Confirm Link" })).toBeInTheDocument();
    expect(closeModal).not.toHaveBeenCalled();
  });

  it("links a recipe using its title when the new meal has no name", async () => {
    const save = vi.fn(async () => undefined);
    render(
      <EditModal meal={{ ...newMeal, type: "DINNER" }} mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles} onClose={vi.fn()} onDelete={vi.fn()}
        onSave={save} />
    );

    fireEvent.click(screen.getByRole("button", { name: "Link Recipe" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Link" }));

    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
      name: "Linked Pasta", type: "DINNER", recipeId: "recipe-link-1",
    })));
  });

  it("retains the selected recipe until a new meal type is chosen", async () => {
    const save = vi.fn(async () => undefined);
    render(
      <EditModal meal={newMeal} mealSubTypes={[]} mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()} onDelete={vi.fn()} onSave={save} />
    );

    fireEvent.click(screen.getByRole("button", { name: "Link Recipe" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm Link" }));

    expect(save).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /save/i })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Meal Type"), { target: { value: "DINNER" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
      name: "Linked Pasta", type: "DINNER", recipeId: "recipe-link-1",
    })));
  });

  it("keeps the meal photo section collapsed by default", () => {
    render(
      <EditModal
        meal={editableMeal}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()}
        onDelete={vi.fn(async () => undefined)}
        onSave={vi.fn(async () => undefined)}
      />
    );

    const toggle = screen.getByRole("button", { name: /meal photo/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByLabelText("Meal Photo")).not.toBeInTheDocument();

    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText("Meal Photo")).toBeInTheDocument();
  });

  it("names ingredient and instruction icon actions independently of their glyphs", () => {
    render(
      <EditModal
        meal={{
          ...editableMeal,
          ingredients: [
            {
              name: "Pasta",
              quantity: "1",
              unit: "cup",
              group: null,
              notes: null,
              order: 0,
            },
          ],
        }}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()}
        onDelete={vi.fn(async () => undefined)}
        onSave={vi.fn(async () => undefined)}
      />
    );

    expect(screen.getByRole("button", { name: "Remove ingredient 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Move instruction 1 up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move instruction 2 up" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Move instruction 1 down" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Remove instruction 2" })).toBeInTheDocument();
  });

  it("renders secondary footer actions as named icon-only controls", () => {
    render(
      <EditModal
        meal={editableMeal}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()}
        onDelete={vi.fn(async () => undefined)}
        onSave={vi.fn(async () => undefined)}
        onSaveAsRecipe={vi.fn()}
      />
    );

    const saveAsRecipe = screen.getByRole("button", { name: "Save as Recipe" });
    const deleteButton = screen.getByRole("button", { name: "Delete" });
    const linkRecipe = screen.getByRole("button", { name: "Link Recipe" });

    expect(saveAsRecipe).toHaveAttribute("title", "Save as Recipe");
    expect(deleteButton).toHaveAttribute("title", "Delete");
    expect(linkRecipe).toHaveAttribute("title", "Link Recipe");
    expect(saveAsRecipe.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(deleteButton.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(linkRecipe.querySelector("svg")).toHaveAttribute("aria-hidden", "true");

    const cancel = screen.getByRole("button", { name: "Cancel" });
    const saveChanges = screen.getByRole("button", { name: "Save Changes" });
    expect(saveAsRecipe.compareDocumentPosition(cancel)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
    expect(cancel.compareDocumentPosition(saveChanges)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it("does not render stray disabled text in the modal body", () => {
    const { container } = render(
      <EditModal
        meal={editableMeal}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()}
        onDelete={vi.fn(async () => undefined)}
        onSave={vi.fn(async () => undefined)}
      />
    );

    expect(screen.getByLabelText(/edit meal/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/meal type/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/sub-type/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/day/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /meal photo/i })).toBeInTheDocument();
    const mealTypeBadge = screen.getByText("Dinner", { selector: "span" });

    expect(mealTypeBadge).toBeInTheDocument();
    expect((mealTypeBadge as HTMLElement).style.color).toBe("");
    expect(container).not.toHaveTextContent("disabled=");
  });

  it("allows spaces while typing ingredient quantity and notes and trims on save", async () => {
    const onSave = vi.fn(async () => undefined);
    render(
      <EditModal
        meal={{
          ...editableMeal,
          ingredients: [
            {
              name: "Flour",
              quantity: "1",
              unit: "cup",
              group: null,
              notes: "",
              order: 0,
            },
          ],
        }}
        mealSubTypes={[]}
        mealTypeProfiles={mealTypeProfiles}
        onClose={vi.fn()}
        onDelete={vi.fn(async () => undefined)}
        onSave={onSave}
      />
    );

    const qtyInput = screen.getByPlaceholderText("1") as HTMLInputElement;
    const notesInput = screen.getByPlaceholderText("optional") as HTMLInputElement;

    fireEvent.change(qtyInput, { target: { value: "1 " } });
    expect(qtyInput.value).toBe("1 ");
    fireEvent.change(qtyInput, { target: { value: "1 1/2 " } });
    expect(qtyInput.value).toBe("1 1/2 ");

    fireEvent.change(notesInput, { target: { value: "finely " } });
    expect(notesInput.value).toBe("finely ");
    fireEvent.change(notesInput, { target: { value: " finely chopped " } });
    expect(notesInput.value).toBe(" finely chopped ");

    fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          ingredients: [
            expect.objectContaining({
              name: "Flour",
              quantity: "1 1/2",
              notes: "finely chopped",
            }),
          ],
        })
      )
    );
  });
});
