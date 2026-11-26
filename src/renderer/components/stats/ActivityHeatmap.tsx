"use client";

import { useMemo, useState } from "react";

import { AccessibleHeatmapCell } from "@/components/ui/accessible-heatmap-cell";

import styles from "./ActivityHeatmap.module.css";

type HeatmapCell = { date: string; meals: number; isFuture: boolean };

type Props = {
  weeks: HeatmapCell[][];
  monthStarts: Record<string, number>;
};

function getHeatColor(meals: number, isFuture: boolean) {
  if (isFuture) return "var(--heatmap-future)";
  if (meals === 0) return "var(--heatmap-empty)";
  if (meals === 1) return "var(--heatmap-low)";
  if (meals === 2) return "var(--heatmap-medium)";
  return "var(--heatmap-high)";
}

export function ActivityHeatmap({ weeks, monthStarts }: Props) {
  const [tooltip, setTooltip] = useState<{
    x: number;
    y: number;
    text: string;
  } | null>(null);
  const [focusedCellText, setFocusedCellText] = useState<string | null>(null);
  const [selectedCellText, setSelectedCellText] = useState<string | null>(null);
  const inspectedCellText = focusedCellText ?? selectedCellText;

  const monthLabels = useMemo(() => {
    const entries = Object.entries(monthStarts).sort((left, right) => left[1] - right[1]);
    const labels: Record<number, { label: string; fullName: string }> = {};
    let prevShownIndex = -Infinity;
    for (let entryIndex = 0; entryIndex < entries.length; entryIndex += 1) {
      const [month, index] = entries[entryIndex];
      const nextIndex = entries[entryIndex + 1]?.[1];
      if (
        (entryIndex === 0 && nextIndex !== undefined && nextIndex - index < 3) ||
        index - prevShownIndex < 3
      ) {
        continue;
      }
      labels[index] = { label: month, fullName: month };
      prevShownIndex = index;
    }
    return labels;
  }, [monthStarts]);

  return (
    <div className={styles.container}>
      <div className={styles.wrap}>
        <div className={styles.inner}>
          <div className={styles.monthRow}>
            <div />
            {weeks.map((_, weekIndex) => (
              <div className={styles.monthCell} key={weekIndex}>
                {monthLabels[weekIndex] ? (
                  <span aria-label={monthLabels[weekIndex].fullName}>
                    {monthLabels[weekIndex].label}
                  </span>
                ) : null}
              </div>
            ))}
          </div>

          <div className={styles.grid}>
            {["M", "", "W", "", "F", "", ""].map((label, dayIndex) => (
              <div
                className={styles.dayLabel}
                key={`label-${dayIndex}`}
                style={{ gridColumn: 1, gridRow: dayIndex + 1 }}
              >
                {label}
              </div>
            ))}

            {weeks.map((week, weekIndex) =>
              week.map((cell, dayIndex) => {
                return (
                  <AccessibleHeatmapCell
                    cell={cell}
                    className={styles.square}
                    key={`${weekIndex}-${dayIndex}`}
                    onBlurCell={() => setFocusedCellText(null)}
                    onClickCell={(tooltipText) => setSelectedCellText(tooltipText)}
                    onFocusCell={(tooltipText) => setFocusedCellText(tooltipText)}
                    onMouseEnterTooltip={(event, tooltipText) =>
                      setTooltip({
                        x: event.clientX,
                        y: event.clientY,
                        text: tooltipText,
                      })
                    }
                    onMouseLeaveTooltip={() => setTooltip(null)}
                    style={{
                      gridColumn: weekIndex + 2,
                      gridRow: dayIndex + 1,
                      background: getHeatColor(cell.meals, cell.isFuture),
                    }}
                  />
                );
              })
            )}
          </div>

          <div className={styles.legend}>
            <span className={styles.legendLabel}>Less</span>
            {["var(--heatmap-empty)", "var(--heatmap-low)", "var(--heatmap-medium)", "var(--heatmap-high)"].map((color) => (
              <div
                className={styles.legendSquare}
                key={color}
                style={{ background: color }}
              />
            ))}
            <span className={styles.legendLabel}>More</span>
          </div>
        </div>
      </div>

      <div aria-live="polite" className={styles.readout} role="status">
        {inspectedCellText ?? ""}
      </div>

      {tooltip ? (
        <div
          className={styles.tooltip}
          style={{ left: tooltip.x, top: tooltip.y }}
        >
          {tooltip.text}
        </div>
      ) : null}
    </div>
  );
}
