# Recipe Ingestion Test Guide

## Purpose

Use the live report runner to try the actual URL ingestion path against a small list of recipe pages. The runner does not save recipes to the database. It fetches each URL through Defuddle and the HTML fallback parser, then writes diagnostic JSON that can be reviewed or handed to an agent.

Agents can run the whole test-and-fix loop with the [`recipe-ingestion` skill](../.agents/skills/recipe-ingestion/SKILL.md).

## Add URLs

Add one URL per line to [`src/main/server/services/recipe-ingestion-urls.txt`](../src/main/server/services/recipe-ingestion-urls.txt):

```text
# Comments and blank lines are ignored.
https://example.com/recipe-one
https://example.com/recipe-two
```

Use complete `http://` or `https://` URLs. Keep the list small while investigating a parser issue. The file is tracked as a template, but real URLs may be local test data and should be removed or kept private when appropriate.

## Run the reports

From the project root:

```text
npm run recipe:reports
```

Reports are written to `tmp/recipe-ingestion-reports/`, which is ignored by git. The command attempts every URL and writes one JSON file per URL. A failed URL receives a report containing the original URL and an error message; the command exits with a nonzero status after all URLs have been attempted if any URL failed.

To use a different URL list or output directory:

```text
npm run recipe:reports -- path/to/urls.txt path/to/output-directory
```

The report command runs outside Electron and does not create, update, or duplicate recipes in the application database.

## Review a report

Open the report whose filename corresponds to the URL and check:

- `source`: normalized URL, hostname, title, description, and fetched content lengths
- `ingredientExtraction.source`: whether HTML, markdown, or the fallback path supplied ingredients
- `ingredientExtraction.rawCandidates`: the ingredient lines the parser actually received
- `ingredientExtraction.normalized`: parsed names, quantities, units, notes, confidence, original `raw` line, and any extracted `packageSizeLabel` / `parsedWeightGrams`
- `ingredientExtraction.flaggedLowConfidence`: entries that need review
- `instructions`: extracted instructions and whether the default fallback was used
- `cookNotes`: notes found in the HTML recipe notes section
- `validation.warnings`: missing or fallback source information
- `finalRecipe`: the draft shape that the application would use for the imported recipe

A report is diagnostic evidence, not an expected-output test. Websites can change, block automated requests, or return different content between runs. For a parser fix, keep the report path and the relevant raw evidence in the investigation, then add a deterministic regression test at the parser or analysis boundary.

## Hand off a problem to an agent

Include the URL, report path, expected-versus-actual behavior, and the focused test command. For example:

```text
Investigate recipe ingestion for:
URL: https://example.com/recipe
Report: tmp/recipe-ingestion-reports/example-com-recipe.json
Command: npm run recipe:reports

Expected: all listed ingredients are extracted with their quantities and units.
Actual: the report has 12 visible ingredients but only 8 raw candidates; the
remaining four are missing from ingredientExtraction.rawCandidates.

Please inspect the production ingestion and parser code, identify the root cause,
add a deterministic regression test, make the smallest fix, and run:
npm run test -- --run src/main/server/services/recipe-service.ingest-parser.test.ts scripts/run-recipe-ingestion-reports.test.ts
```

Give the agent the report and the URL-list entry together. The report shows what the ingestion logic decided, while the live URL identifies the page that exposed the problem.

## Deterministic tests

The normal test suite does not fetch live websites. Focused parser and runner checks can be run with:

```text
npm run test -- --run src/main/server/services/recipe-service.ingest-parser.test.ts scripts/run-recipe-ingestion-reports.test.ts
```

The parser tests cover reusable HTML ingredient and cook-note extraction. The report-runner tests cover URL-list parsing, protocol validation, malformed URL failure reports, and per-run result handling. Add a new deterministic test when a report reveals a parser regression.

Run the complete suite before merging ingestion changes:

```text
npm run test
npm run lint
```

## Ingestion flow and code paths

The production flow is owned by `RecipeService.ingestFromUrl()`:

1. Defuddle fetches and converts the page to markdown.
2. The source HTML is fetched for recipe-card ingredient and cook-note extraction.
3. JSON-LD ingredients are preferred, then recipe-card HTML, then markdown sections. If the HTML fetch is blocked or carries no JSON-LD recipe, Defuddle's `schemaOrgData` supplies the recipe. In the markdown fallback, a heading named exactly for the section wins over one that only mentions it, and deeper subheadings stay inside the section.
4. Ingredients are normalized into names, quantities, units, notes, and confidence; original text is retained in `raw`, while package weights are extracted into `packageSizeLabel` and `parsedWeightGrams`.
5. Instructions come from the JSON-LD recipe (steps inside `HowToSection` groups are flattened), then the markdown section. For structured steps that publish a title, the title starts the imported step unless the step text already starts with it; numbered titles such as `Step 1` are skipped. Section names are not added. Gram weights missing from JSON-LD ingredients are copied from the matching markdown ingredient line. Cook notes are kept when an ingredient says "see note", from the HTML notes area or else the markdown `Notes` section. Servings, prep time, cook time and cuisine come from the page's JSON-LD recipe; missing or unrecognized values keep the defaults (2 servings, otherwise empty).
6. The shared report analysis builds the diagnostic evidence and final recipe projection.
7. The application performs its normal duplicate check and returns the draft without the report runner persisting anything.

Relevant code paths:

- `runRecipeIngestionDiagnostic()`
- `RecipeService.ingestFromUrl()`
- `buildDefuddleCommand()`
- `fetchRecipeHtml()`
- `parseIngredientLinesFromHtml()`
- `parseCookNotesFromHtml()`
- `sectionLines()`
- `normalizeIngredients()`
- `buildRecipeIngestionReport()`
- `scripts/run-recipe-ingestion-reports.mts`

Ingredient normalization preserves package units such as `bag`, `package`, `can`, `stick`, `jar`, and `bottle`. A package size written as a mass in parentheses (for example `(10 oz)` or `(10 oz size)`) or as a leading hyphenated size (`10-oz bag`) is removed from the ingredient name and stored as `packageSizeLabel` plus a line-total `parsedWeightGrams`. Package/count quantity multiplies the package weight; a mass parenthetical on a volume line, such as `1 1/4 cup (250 g) brown sugar`, is already the total line weight and does not multiply by the volume quantity. Existing mass-unit lines do not receive a second parsed weight. Non-weight parentheticals remain in `notes`. The size words `small`, `medium` and `large` are kept as a note (`2 large eggs` is `eggs` with the note `large`).

Same-family volume or weight pairs written with `+` or `plus` (for example `1 cup + 2 tablespoons flour`) are stored as one quantity in the first unit. Cross-family pairs remain uncombined.

Reference case: Butterscotch Confetti Squares publishes these lines:

```text
1/2 cup peanut butter (smooth)
1/4 cup butter
1 package (10 oz) butterscotch chips
1 bag (10 oz size) miniature marshmallows (colored variety)
```

The normalizer keeps the first two quantities and `(smooth)` note, retains `package` and `bag` as units, and records `10 oz` / approximately `283.495 g` for each package line. The weight parentheticals do not appear in `notes`; `(colored variety)` does.
