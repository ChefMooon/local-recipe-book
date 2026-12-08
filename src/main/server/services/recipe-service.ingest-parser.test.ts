import { describe, expect, it } from "vitest";

import {
  buildRecipeIngestionReport,
  parseCookNotesFromHtml,
  parseIngredientLinesFromHtml,
} from "./recipe-service";

describe("parseIngredientLinesFromHtml", () => {
  it("parses recipe-card ingredient rows using ordered spans and keeps notes", () => {
    const html = `
      <article>
        <h3>Ingredients</h3>
        <ul>
          <li>
            <span><input type="checkbox" /></span>
            <span><span>1 1/4</span> <span>cup</span></span>
            <span>(<span>250</span> <span>g</span>)</span>
            <span>brown sugar</span>
            <span>firmly packed (see note)</span>
          </li>
          <li>
            <span><input type="checkbox" /></span>
            <span><span>2</span> <span>large eggs + 1 egg yolk</span></span>
            <span>eggs + 1 egg yolk</span>
          </li>
          <li>
            <span><input type="checkbox" /></span>
            <span><span>2</span> <span>teaspoons</span></span>
            <span><a href="/vanilla">vanilla extract</a></span>
          </li>
        </ul>
      </article>
    `;

    const lines = parseIngredientLinesFromHtml(html);

    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe("1 1/4 cup brown sugar firmly packed (see note)");
    expect(lines[1]).toBe("2 large eggs + 1 egg yolk eggs + 1 egg yolk");
    expect(lines[2]).toBe("2 teaspoons vanilla extract");
  });

  it("chooses measured ingredient list over narrative bullet list when multiple ingredient headings exist", () => {
    const html = `
      <section>
        <h3>Ingredients</h3>
        <ul>
          <li>Butter is important for chewy texture.</li>
          <li>Sugar adds sweetness and moisture.</li>
          <li>Use quality vanilla for best flavor.</li>
        </ul>
      </section>

      <section>
        <h3>Recipe Ingredients</h3>
        <ul>
          <li>
            <span><input type="checkbox" /></span>
            <span><span>1</span> <span>cup</span></span>
            <span>unsalted butter</span>
            <span>melted</span>
          </li>
          <li>
            <span><input type="checkbox" /></span>
            <span><span>1/2</span> <span>cup</span></span>
            <span>granulated sugar</span>
          </li>
        </ul>
      </section>
    `;

    const lines = parseIngredientLinesFromHtml(html);

    expect(lines).toEqual([
      "1 cup unsalted butter melted",
      "1/2 cup granulated sugar",
    ]);
  });
});

describe("parseCookNotesFromHtml", () => {
  it("extracts notes from dedicated recipe notes container", () => {
    const html = `
      <section>
        <div class="wprm-recipe-notes-container">
          <h4>Brown sugar</h4>
          <p>Use half dark and half light brown sugar for best flavor.</p>
          <h4>Pan note</h4>
          <p>Metal baking pans bake more evenly than glass.</p>
        </div>
      </section>
    `;

    const notes = parseCookNotesFromHtml(html);

    expect(notes).toContain("Brown sugar");
    expect(notes).toContain("Use half dark and half light brown sugar for best flavor.");
    expect(notes).toContain("Pan note");
  });

  it("extracts notes from a Notes heading fallback region", () => {
    const html = `
      <section>
        <h3>Notes</h3>
        <h4>Add-ins</h4>
        <p>Swap walnuts with pecans or chocolate chips.</p>
        <h4>Storing</h4>
        <p>Store covered at room temperature for up to 4 days.</p>
      </section>
    `;

    const notes = parseCookNotesFromHtml(html);

    expect(notes).toContain("Add-ins");
    expect(notes).toContain("Swap walnuts with pecans or chocolate chips.");
    expect(notes).toContain("Storing");
  });

  it("formats inline bullet symbols as one bullet per line", () => {
    const html = `
      <section>
        <div class="wprm-recipe-notes-container">
          <p>Use dark brown sugar for flavor. • Do not overbake. • Cool fully before slicing.</p>
        </div>
      </section>
    `;

    const notes = parseCookNotesFromHtml(html);

    expect(notes).toContain("- Use dark brown sugar for flavor.");
    expect(notes).toContain("- Do not overbake.");
    expect(notes).toContain("- Cool fully before slicing.");
  });

  it("splits hyphen-delimited note prose into one bullet per line without duplication", () => {
    const html = `
      <section>
        <div class="wprm-recipe-notes">
          <div class="wprm-recipe-notes-container">
            <p>Use half dark and half light brown sugar. - If you do not have both, use light brown sugar. - Add-ins can be swapped freely. - Store tightly covered.</p>
          </div>
        </div>
      </section>
    `;

    const notes = parseCookNotesFromHtml(html);

    expect(notes).toContain("- Use half dark and half light brown sugar.");
    expect(notes).toContain("- If you do not have both, use light brown sugar.");
    expect(notes).toContain("- Add-ins can be swapped freely.");
    expect(notes).toContain("- Store tightly covered.");
    expect(notes).not.toContain("\n\n- Use half dark and half light brown sugar.\n- If you do not have both, use light brown sugar.\n- Add-ins can be swapped freely.\n- Store tightly covered.\n\n- Use half dark and half light brown sugar.");
  });

  it("splits a single li blob into separate bullet lines", () => {
    const html = `
      <section>
        <div class="wprm-recipe-notes-container">
          <ul>
            <li>- NotesBrown sugar I like to use half dark and half light brown sugar in this recipe. - If you do not have both, use just light brown sugar. - Pan note A metal baking pan is recommended.</li>
          </ul>
        </div>
      </section>
    `;

    const notes = parseCookNotesFromHtml(html);

    expect(notes).toContain("- Brown sugar I like to use half dark and half light brown sugar in this recipe.");
    expect(notes).toContain("- If you do not have both, use just light brown sugar.");
    expect(notes).toContain("- Pan note A metal baking pan is recommended.");
    expect(notes).toContain("\n- If you do not have both, use just light brown sugar.\n");
  });

  it("splits Unicode dash-delimited note prose and removes merged Notes prefix", () => {
    const html = `
      <section>
        <div class="wprm-recipe-notes-container">
          <p>NotesBrown sugar gives depth \u2013 If you do not have both, use just light brown sugar. \u2013 Pan note A metal baking pan is recommended.</p>
        </div>
      </section>
    `;

    const notes = parseCookNotesFromHtml(html.replace(/\\u2013/g, "\u2013"));

    expect(notes).toContain("- Brown sugar gives depth");
    expect(notes).toContain("- If you do not have both, use just light brown sugar.");
    expect(notes).toContain("- Pan note A metal baking pan is recommended.");
  });
});

describe("buildRecipeIngestionReport ingredient extraction", () => {
  it("keeps package units, package weights, and parenthetical notes", () => {
    const ingredients = [
      "1/2 cup peanut butter (smooth)",
      "1/4 cup butter",
      "1 package (10 oz) butterscotch chips",
      "1 bag (10 oz size) miniature marshmallows (colored variety)",
    ];
    const report = buildRecipeIngestionReport({
      markdown: "",
      html: `<script type="application/ld+json">${JSON.stringify({ "@type": "Recipe", recipeIngredient: ingredients })}</script>`,
      title: "Butterscotch Confetti Squares",
    });

    expect(report.finalRecipe.ingredients).toMatchObject([
      { unit: "cup", notes: "(smooth)", packageSizeLabel: null, parsedWeightGrams: null },
      { unit: "cup", notes: null, packageSizeLabel: null, parsedWeightGrams: null },
      { unit: "package", packageSizeLabel: "10 oz", parsedWeightGrams: 283.495 },
      { unit: "bag", packageSizeLabel: "10 oz", parsedWeightGrams: 283.495, notes: "(colored variety)" },
    ]);
  });

  it("prefers JSON-LD ingredients over FAQ prose and keeps instructions separately", () => {
    const ingredients = [
      "1 cup cauliflower",
      "2 teaspoons garlic powder",
      "3 tablespoons olive oil",
      "4 ounces cheddar cheese",
      "5 grams salt",
      "6 cloves garlic",
      "7 cups breadcrumbs",
      "8 tablespoons water",
      "9 ounces yogurt",
      "10 teaspoons paprika",
    ];
    const html = `
      <script type="application/ld+json">${JSON.stringify({
        "@context": "https://schema.org",
        "@type": "Recipe",
        recipeIngredient: ingredients,
      })}</script>
      <section>
        <h2>Ingredients</h2>
        <ul>
          <li>What can I use instead of cauliflower?</li>
          <li>Can this be made ahead?</li>
        </ul>
      </section>
      <section><h2>Frequently Asked Questions</h2><p>Can I freeze leftovers?</p></section>
    `;
    const markdown = `## Instructions\n1. Mix everything.\n2. Bake until tender.\n3. Cool briefly.\n4. Add the sauce.\n5. Serve warm.`;

    const report = buildRecipeIngestionReport({
      markdown,
      html,
      title: "Cauliflower Wings",
    });

    expect(report.ingredientExtraction.source).toBe("jsonld");
    expect(report.ingredientExtraction.rawCandidates).toEqual(ingredients);
    expect(report.ingredientExtraction.rawCandidates).toHaveLength(10);
    expect(report.ingredientExtraction.rawCandidates.join(" ")).not.toContain(
      "What can I use"
    );
    expect(report.instructions.raw).toHaveLength(5);
  });

  it("finds Recipe ingredients in array roots and nested @graph objects", () => {
    const html = `
      <script type="application/ld+json">${JSON.stringify([
        {
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": ["Thing", "https://schema.org/Recipe"],
              recipeIngredient: ["2 cups rolled oats", ["1 tablespoon honey"]],
            },
          ],
        },
      ])}</script>
    `;

    const report = buildRecipeIngestionReport({
      markdown: "",
      html,
      title: "Oat Mix",
    });

    expect(report.ingredientExtraction.source).toBe("jsonld");
    expect(report.ingredientExtraction.rawCandidates).toEqual([
      "2 cups rolled oats",
      "1 tablespoon honey",
    ]);
  });

  it("falls back to measured HTML ingredients when JSON-LD is malformed", () => {
    const html = `
      <script type="application/ld+json">{not valid JSON}</script>
      <section>
        <h2>Ingredients</h2>
        <ul><li>2 cups flour</li><li>1 teaspoon salt</li></ul>
      </section>
    `;

    const report = buildRecipeIngestionReport({
      markdown: "",
      html,
      title: "Simple Dough",
    });

    expect(report.ingredientExtraction.source).toBe("html");
    expect(report.ingredientExtraction.rawCandidates).toEqual([
      "2 cups flour",
      "1 teaspoon salt",
    ]);
  });

  it("rejects prose-only HTML lists and warns when candidates are all low confidence", () => {
    const html = `
      <section>
        <h2>Ingredients</h2>
        <ul>
          <li>Butter is important for a soft texture.</li>
          <li>Sugar gives the recipe a gentle sweetness.</li>
        </ul>
      </section>
    `;

    const report = buildRecipeIngestionReport({ markdown: "", html, title: "Cake" });

    expect(report.ingredientExtraction.source).toBe("fallback");
    expect(report.ingredientExtraction.rawCandidates).toEqual([]);
    expect(report.validation.passed).toBe(false);
    expect(report.validation.warnings).toContain(
      "No ingredient section found in source content."
    );

    const markdownReport = buildRecipeIngestionReport({
      markdown: "## Ingredients\nButter is important for a soft texture.\nSugar gives the recipe a gentle sweetness.",
      html: "",
      title: "Cake",
    });
    expect(markdownReport.ingredientExtraction.source).toBe("markdown");
    expect(markdownReport.validation.warnings).toContain(
      "All extracted ingredient candidates have low parse confidence; review them before saving."
    );
  });
});

describe("buildRecipeIngestionReport recipe metadata", () => {
  const reportFor = (metadata: Record<string, unknown>) =>
    buildRecipeIngestionReport({
      markdown: "",
      html: `<script type="application/ld+json">${JSON.stringify({
        "@type": "Recipe",
        recipeIngredient: ["1 cup flour"],
        ...metadata,
      })}</script>`,
      title: "Metadata",
    }).finalRecipe;

  it("reads servings, times and cuisine from JSON-LD", () => {
    expect(
      reportFor({
        recipeYield: ["16"],
        prepTime: "PT15M",
        cookTime: "P0DT1H30M",
        recipeCuisine: ["American", "Middle Eastern"],
      })
    ).toMatchObject({
      servings: 16,
      prepTime: 15,
      cookTime: 90,
      cuisine: "middle-eastern",
    });
  });

  it.each([
    [8, 8],
    ["Serves 4", 4],
    ["4-6 servings", 4],
    [["1 9x13 pan", "12 servings"], 12],
    ["3 loaves", 2],
    ["1 9x13 pan", 2],
    ["0", 2],
  ])("reads servings from recipeYield %j as %i", (recipeYield, servings) => {
    expect(reportFor({ recipeYield }).servings).toBe(servings);
  });

  it("keeps defaults for missing, invalid or unsupported metadata", () => {
    expect(
      reportFor({ prepTime: "15 minutes", cookTime: "PT", recipeCuisine: "American" })
    ).toMatchObject({
      servings: 2,
      prepTime: null,
      cookTime: null,
      cuisine: null,
    });
  });
});

describe("buildRecipeIngestionReport when the HTML fetch is blocked", () => {
  const schemaOrgData = [
    { "@type": "Article" },
    {
      "@type": "Recipe",
      recipeIngredient: ["1 cup flour (spooned &amp; leveled)", "optional: confectioners&#8217; sugar"],
      recipeYield: ["15", "15 bars"],
      prepTime: "PT15M",
      cookTime: "PT25M",
    },
  ];

  it("reads the recipe from the converter's schema.org data and decodes entities", () => {
    const report = buildRecipeIngestionReport({ markdown: "", html: "", schemaOrgData, title: "Bars" });

    expect(report.ingredientExtraction.source).toBe("jsonld");
    expect(report.ingredientExtraction.rawCandidates).toEqual([
      "1 cup flour (spooned & leveled)",
      "optional: confectioners’ sugar",
    ]);
    expect(report.finalRecipe).toMatchObject({ servings: 15, prepTime: 15, cookTime: 25 });
  });

  it("prefers JSON-LD from the fetched HTML over the converter's data", () => {
    const html = `<script type="application/ld+json">${JSON.stringify({ "@type": "Recipe", recipeIngredient: ["2 cups oats"] })}</script>`;

    const report = buildRecipeIngestionReport({ markdown: "", html, schemaOrgData, title: "Oats" });

    expect(report.ingredientExtraction.rawCandidates).toEqual(["2 cups oats"]);
  });
});

describe("buildRecipeIngestionReport markdown fallback", () => {
  it("prefers the Ingredients heading over a prose section that mentions ingredients", () => {
    const markdown = "## Blondie Ingredients\nButter is the key.\n## Recipe\n### Ingredients\n- 1 cup butter";

    const report = buildRecipeIngestionReport({ markdown, html: "", title: "Blondies" });

    expect(report.ingredientExtraction.rawCandidates).toEqual(["1 cup butter"]);
  });

  it("removes markdown syntax, images and rules from ingredients and steps", () => {
    const markdown = [
      "### Ingredients",
      "- 1/4 teaspoon **salt**",
      "- 2 cups [flour](https://example.com/flour) \\*",
      "---",
      "### Instructions",
      "1. Pour into an **ungreased** [tube pan](https://example.com/pan).",
      "![](https://www.youtube.com/watch?v=abc)",
    ].join("\n");

    const report = buildRecipeIngestionReport({ markdown, html: "", title: "Cake" });

    expect(report.ingredientExtraction.rawCandidates).toEqual(["1/4 teaspoon salt", "2 cups flour *"]);
    expect(report.finalRecipe.instructions).toEqual(["Pour into an ungreased tube pan."]);
  });
});

describe("buildRecipeIngestionReport markdown subsections", () => {
  it("keeps grouped ingredients and steps under deeper subheadings", () => {
    const markdown = [
      "### Ingredients",
      "- 8 oz macaroni",
      "#### Dressing",
      "- 1 cup mayonnaise",
      "### Instructions",
      "- Cook the macaroni.",
      "#### For the dressing",
      "- Whisk the dressing.",
      "### Notes",
      "- Keeps for a day.",
    ].join("\n");

    const report = buildRecipeIngestionReport({ markdown, html: "", title: "Salad" });

    expect(report.ingredientExtraction.rawCandidates).toEqual(["8 oz macaroni", "1 cup mayonnaise"]);
    expect(report.finalRecipe.instructions).toEqual(["Cook the macaroni.", "Whisk the dressing."]);
  });
});

describe("buildRecipeIngestionReport structured instructions", () => {
  const reportFor = (recipeInstructions: unknown, markdown = "## Instructions\n- From markdown.") =>
    buildRecipeIngestionReport({
      markdown,
      html: "",
      schemaOrgData: { "@type": "Recipe", recipeInstructions },
      title: "Steps",
    });

  it("reads steps and sections from JSON-LD ahead of markdown", () => {
    const report = reportFor([
      { "@type": "HowToStep", text: "Dust with confectioners&#8217; sugar." },
      {
        "@type": "HowToSection",
        name: "For the dressing",
        itemListElement: [{ "@type": "HowToStep", text: "<p>Whisk <strong>well</strong>.</p>" }],
      },
      "Serve.",
    ]);

    expect(report.instructions.source).toBe("jsonld");
    expect(report.finalRecipe.instructions).toEqual([
      "Dust with confectioners’ sugar.",
      "Whisk well.",
      "Serve.",
    ]);
  });

  it("splits a single instruction string on line breaks", () => {
    expect(reportFor("Mix.\nBake.").finalRecipe.instructions).toEqual(["Mix.", "Bake."]);
  });

  it("falls back to markdown when JSON-LD has no usable steps", () => {
    const report = reportFor([{ "@type": "HowToStep", name: "Title only" }]);

    expect(report.instructions.source).toBe("markdown");
    expect(report.finalRecipe.instructions).toEqual(["From markdown."]);
  });

  it("prefixes structured step titles without duplicating text or section names", () => {
    const report = reportFor([
      { "@type": "HowToStep", name: "Sauté &amp; stir", text: "Cook the onion." },
      { "@type": "HowToStep", name: "Prep", text: "<strong>Prep:</strong> Heat the pan." },
      { "@type": "HowToStep", name: "Cook it.", text: "Cook it." },
      { "@type": "HowToStep", name: "Mix", text: "Mixture is ready." },
      { "@type": "HowToStep", name: "Step 1", text: "Add the flour." },
      { "@type": "HowToStep", name: "Mix wel...", text: "Mix well until smooth." },
      {
        "@type": "HowToSection",
        name: "For the sauce",
        itemListElement: [{ "@type": "HowToStep", name: "Whisk", text: "Until smooth." }],
      },
      {
        "@type": "HowToStep",
        name: "Fold",
        text: "Combine ingredients.",
        itemListElement: [{ "@type": "HowToStep", text: "Gently fold." }],
      },
    ]);

    expect(report.finalRecipe.instructions).toEqual([
      "Sauté & stir: Cook the onion.",
      "Prep: Heat the pan.",
      "Cook it.",
      "Mix: Mixture is ready.",
      "Add the flour.",
      "Mix well until smooth.",
      "Whisk: Until smooth.",
      "Fold: Gently fold.",
    ]);
  });

  it("uses bold markdown lead-ins as the fallback instruction text", () => {
    const report = reportFor([{ "@type": "HowToStep", name: "Title only" }], "## Instructions\n- **Sauté the onion:** Cook the onion.");

    expect(report.instructions.source).toBe("markdown");
    expect(report.finalRecipe.instructions).toEqual(["Sauté the onion: Cook the onion."]);
  });
});

describe("buildRecipeIngestionReport gram weights from the recipe card", () => {
  const reportFor = (recipeIngredient: string[], markdownLines: string[]) =>
    buildRecipeIngestionReport({
      markdown: ["## Ingredients", ...markdownLines.map((line) => `- ${line}`)].join("\n"),
      html: "",
      schemaOrgData: { "@type": "Recipe", recipeIngredient },
      title: "Weights",
    }).finalRecipe.ingredients;

  it("adds a weight to the matching JSON-LD ingredient without changing its text", () => {
    const [butter, sugar] = reportFor(
      ["1 cup unsalted butter (melted)", "1 cup sugar"],
      ["1 cup (226 g) [unsalted butter](https://example.com), melted", "½ cup (100 g) sugar"]
    );

    expect(butter).toMatchObject({ raw: "1 cup unsalted butter (melted)", parsedWeightGrams: 226 });
    // A different quantity is a different line, so its weight is not borrowed.
    expect(sugar.parsedWeightGrams).toBeNull();
  });

  it("skips a weight when matching card lines disagree", () => {
    const [sugar] = reportFor(["1 cup sugar"], ["1 cup (200 g) sugar", "1 cup (220 g) sugar"]);

    expect(sugar.parsedWeightGrams).toBeNull();
  });
});

describe("buildRecipeIngestionReport markdown cook notes", () => {
  const markdown = [
    "## About these notes",
    "Not recipe notes.",
    "### Notes",
    "#### Brown sugar",
    "Use **light** or [dark](https://example.com) sugar.",
    "#### Storing",
    "- Keeps four days.",
    "### Nutrition",
    "Calories: 370",
  ].join("\n");
  const reportFor = (ingredient: string) =>
    buildRecipeIngestionReport({
      markdown,
      html: "",
      schemaOrgData: { "@type": "Recipe", recipeIngredient: [ingredient] },
      title: "Notes",
    });

  it("keeps the Notes section when an ingredient refers to it", () => {
    expect(reportFor("1 cup sugar (see note)").finalRecipe.cookNotes).toBe(
      "Brown sugar\nUse light or dark sugar.\n\nStoring\n- Keeps four days."
    );
  });

  it("omits notes when no ingredient refers to them", () => {
    expect(reportFor("1 cup sugar").finalRecipe.cookNotes).toBeNull();
  });
});
