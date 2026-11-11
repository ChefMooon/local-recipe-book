import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const mealPlanDirectory = dirname(fileURLToPath(import.meta.url));
const rendererDirectory = resolve(mealPlanDirectory, "../..");
const css = readFileSync(join(mealPlanDirectory, "meal-plan.module.css"), "utf8");
const componentSources = readdirSync(mealPlanDirectory)
  .filter((name) => /\.(?:ts|tsx)$/.test(name) && !/\.test\.(?:ts|tsx)$/.test(name))
  .map((name) => readFileSync(join(mealPlanDirectory, name), "utf8"));
const pageSource = readFileSync(join(rendererDirectory, "pages", "meal-plan.tsx"), "utf8");
const referencedClasses = new Set(
  [...componentSources, pageSource].flatMap((source) =>
    Array.from(source.matchAll(/styles\.([A-Za-z0-9_]+)/g), (match) => match[1])
  )
);
const missingClasses = Array.from(referencedClasses).filter((name) => {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return !new RegExp(`\\.${escapedName}(?![A-Za-z0-9_-])`).test(css);
});

describe("meal plan CSS classes", () => {
  it("defines a selector for every referenced CSS module class", () => {
    expect(missingClasses, `Missing CSS selectors: ${missingClasses.join(", ")}`).toEqual([]);
  });
});
