import type { Dispatch, RefObject, SetStateAction } from "react";
import { Button } from "@/components/ui/button";
import { VisualIcon } from "@/components/ui/icon";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SegmentedControl } from "@/components/settings/SegmentedControl";
import { MEAL_EVENT_PLAN_ICON_REGISTRY } from "@/lib/icon-registry";
import type { useAddMealEventDishes } from "@/lib/meal-events-api";
import type { MealEventGraph } from "@shared/meal-event-types";
import {
  MenuItem,
  PopoverMenu,
  trackEdit,
  type EditStatus,
} from "./DishChecklist";
import type { EventCanvasHandle } from "./EventCanvas";
import planStyles from "./event-plan.module.css";

type ToolbarProps = {
  showCanvasTools: boolean;
  toolbarDisabled: boolean;
  canvasRef: RefObject<EventCanvasHandle | null>;
  phone: boolean;
  collapsibleDishIds: string[];
  allCollapseIcon: (typeof MEAL_EVENT_PLAN_ICON_REGISTRY)[keyof typeof MEAL_EVENT_PLAN_ICON_REGISTRY];
  allCollapseLabel: string;
  toggleAllCollapsed: () => void;
  compact: boolean;
  writesDisabled: boolean;
  handleTidy: () => void;
  liveDishes: MealEventGraph["dishes"];
  setAllDetails: () => void;
  detailsIcon: (typeof MEAL_EVENT_PLAN_ICON_REGISTRY)[keyof typeof MEAL_EVENT_PLAN_ICON_REGISTRY];
  allDetailsLabel: string;
  graph: MealEventGraph | undefined;
  handleEditStatus: (status: EditStatus) => void;
  addDishes: ReturnType<typeof useAddMealEventDishes>;
  eventId: string;
  renameDone: RefObject<boolean>;
  setNameDraft: Dispatch<SetStateAction<string>>;
  setRenaming: Dispatch<SetStateAction<boolean>>;
  setConfirm: (value: { kind: "delete" }) => void;
  setChosenView: Dispatch<SetStateAction<"canvas" | "list" | null>>;
  view: "canvas" | "list";
  saving: boolean;
};

function ToolbarIconButton({
  label,
  icon,
  onClick,
  disabled,
}: {
  label: string;
  icon: (typeof MEAL_EVENT_PLAN_ICON_REGISTRY)[keyof typeof MEAL_EVENT_PLAN_ICON_REGISTRY];
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          aria-label={label}
          className={planStyles.toolbarButton}
          disabled={disabled}
          onClick={onClick}
          size="icon"
          type="button"
          variant="ghost"
        >
          <VisualIcon aria-hidden="true" icon={icon} size={20} />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

export function EventPlanToolbar({
  showCanvasTools,
  toolbarDisabled,
  canvasRef,
  phone,
  collapsibleDishIds,
  allCollapseIcon,
  allCollapseLabel,
  toggleAllCollapsed,
  compact,
  writesDisabled,
  handleTidy,
  liveDishes,
  setAllDetails,
  detailsIcon,
  allDetailsLabel,
  graph,
  handleEditStatus,
  addDishes,
  eventId,
  renameDone,
  setNameDraft,
  setRenaming,
  setConfirm,
  setChosenView,
  view,
  saving,
}: ToolbarProps) {
  return (
    <div
      aria-label="Canvas controls"
      className={planStyles.toolbar}
      role="toolbar"
    >
      {showCanvasTools ? (
        <>
          <ToolbarIconButton
            disabled={toolbarDisabled}
            icon={MEAL_EVENT_PLAN_ICON_REGISTRY["zoom-in"]}
            label="Zoom in"
            onClick={() => canvasRef.current?.zoomIn()}
          />
          <ToolbarIconButton
            disabled={toolbarDisabled}
            icon={MEAL_EVENT_PLAN_ICON_REGISTRY["zoom-out"]}
            label="Zoom out"
            onClick={() => canvasRef.current?.zoomOut()}
          />
          <ToolbarIconButton
            disabled={toolbarDisabled}
            icon={MEAL_EVENT_PLAN_ICON_REGISTRY.fit}
            label="Fit to screen"
            onClick={() => canvasRef.current?.fit()}
          />
          {phone ? (
            <ToolbarIconButton
              disabled={toolbarDisabled || collapsibleDishIds.length === 0}
              icon={allCollapseIcon}
              label={allCollapseLabel}
              onClick={toggleAllCollapsed}
            />
          ) : null}
        </>
      ) : null}
      {compact || phone || !showCanvasTools ? null : (
        <>
          <span aria-hidden="true" className={planStyles.toolbarDivider} />
          <Button
            className={planStyles.tidyButton}
            disabled={toolbarDisabled || writesDisabled}
            onClick={handleTidy}
            type="button"
            variant="ghost"
          >
            <VisualIcon
              aria-hidden="true"
              icon={MEAL_EVENT_PLAN_ICON_REGISTRY.tidy}
              size={18}
            />
            Tidy layout
          </Button>
          <Button
            className={planStyles.tidyButton}
            disabled={toolbarDisabled || writesDisabled || !liveDishes.length}
            onClick={setAllDetails}
            type="button"
            variant="ghost"
          >
            <VisualIcon aria-hidden="true" icon={detailsIcon} size={18} />
            {allDetailsLabel}
          </Button>
          <Button
            className={planStyles.tidyButton}
            disabled={toolbarDisabled || collapsibleDishIds.length === 0}
            onClick={toggleAllCollapsed}
            type="button"
            variant="ghost"
          >
            <VisualIcon aria-hidden="true" icon={allCollapseIcon} size={18} />
            {allCollapseLabel}
          </Button>
        </>
      )}
      {phone ? null : (
        <>
          {showCanvasTools ? (
            <span aria-hidden="true" className={planStyles.toolbarDivider} />
          ) : null}
          <PopoverMenu
            align="start"
            disabled={toolbarDisabled || writesDisabled}
            icon={MEAL_EVENT_PLAN_ICON_REGISTRY.add}
            label="Add dish"
            panelRole="group"
            text="Add dish"
            triggerClassName={planStyles.tidyButton}
          >
            {(close) =>
              graph && graph.availableSlotMeals.length > 0 ? (
                <ul className={planStyles.menuList}>
                  {graph.availableSlotMeals.map((meal) => (
                    <li className={planStyles.menuListRow} key={meal.id}>
                      <span className={planStyles.menuListText}>
                        {meal.name}
                      </span>
                      <Button
                        aria-label={`Add ${meal.name}`}
                        className={planStyles.tidyButton}
                        onClick={() => {
                          close();
                          trackEdit(
                            handleEditStatus,
                            addDishes.mutateAsync({
                              eventId,
                              mealIds: [meal.id],
                            })
                          );
                        }}
                        type="button"
                        variant="outline"
                      >
                        Add
                      </Button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={planStyles.menuEmpty}>
                  Add meals to this slot on the calendar first.
                </p>
              )
            }
          </PopoverMenu>
        </>
      )}
      {phone ? null : (
        <PopoverMenu
          align="start"
          disabled={
            toolbarDisabled ||
            (writesDisabled &&
              !(compact && showCanvasTools && collapsibleDishIds.length > 0))
          }
          icon={MEAL_EVENT_PLAN_ICON_REGISTRY.more}
          label="More"
          triggerClassName={planStyles.toolbarButton}
        >
          {(close) => (
            <>
              {compact && showCanvasTools ? (
                <>
                  <MenuItem
                    icon={MEAL_EVENT_PLAN_ICON_REGISTRY.tidy}
                    disabled={writesDisabled}
                    onSelect={() => {
                      close();
                      handleTidy();
                    }}
                  >
                    Tidy layout
                  </MenuItem>
                  <MenuItem
                    disabled={writesDisabled || !liveDishes.length}
                    icon={detailsIcon}
                    onSelect={() => {
                      close();
                      setAllDetails();
                    }}
                  >
                    {allDetailsLabel}
                  </MenuItem>
                  <MenuItem
                    disabled={!collapsibleDishIds.length}
                    icon={allCollapseIcon}
                    onSelect={() => {
                      close();
                      toggleAllCollapsed();
                    }}
                  >
                    {allCollapseLabel}
                  </MenuItem>
                </>
              ) : null}
              <MenuItem
                icon={MEAL_EVENT_PLAN_ICON_REGISTRY.edit}
                disabled={writesDisabled}
                onSelect={() => {
                  close(false);
                  renameDone.current = false;
                  setNameDraft(graph?.event.name ?? "");
                  setRenaming(true);
                }}
              >
                Rename event
              </MenuItem>
              <MenuItem
                danger
                disabled={writesDisabled}
                icon={MEAL_EVENT_PLAN_ICON_REGISTRY.delete}
                onSelect={() => {
                  close(false);
                  setConfirm({ kind: "delete" });
                }}
              >
                Delete event
              </MenuItem>
            </>
          )}
        </PopoverMenu>
      )}
      <span className={planStyles.toolbarSpacer} />
      <div aria-label="View" className={planStyles.viewSwitch} role="group">
        <SegmentedControl
          onChange={(next) =>
            setChosenView(next === "list" ? "list" : "canvas")
          }
          options={[
            { label: phone ? "Map" : "Canvas", value: "canvas" },
            { label: "List", value: "list" },
          ]}
          value={view}
        />
      </div>
      <span aria-live="polite" className={planStyles.status} role="status">
        {saving ? "Saving..." : ""}
      </span>
    </div>
  );
}
