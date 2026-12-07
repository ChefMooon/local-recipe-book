// Prints what a recipe page actually publishes, independently of the app's parser,
// so an ingestion report can be checked against it.
//
// Usage: node .agents/skills/recipe-ingestion/scripts/page-evidence.mjs <url> [<url>...]

/* global console, fetch, process */
import { load } from "cheerio";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
  "(KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36";

const CARD_SELECTOR =
  ".wprm-recipe-container, .tasty-recipes, .mv-create-card, [class*='recipe-card']";

const FIELDS = [
  "name",
  "description",
  "recipeYield",
  "prepTime",
  "cookTime",
  "totalTime",
  "recipeCategory",
  "recipeCuisine",
  "recipeIngredient",
  "recipeInstructions",
];

function findRecipes(value, found = []) {
  if (Array.isArray(value)) {
    value.forEach((entry) => findRecipes(entry, found));
  } else if (value && typeof value === "object") {
    const types = [value["@type"]].flat();
    if (types.some((type) => typeof type === "string" && /(^|[/#])recipe$/i.test(type))) {
      found.push(Object.fromEntries(FIELDS.map((field) => [field, value[field] ?? null])));
    }
    Object.values(value).forEach((entry) => findRecipes(entry, found));
  }
  return found;
}

async function collectEvidence(url) {
  const response = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  const html = await response.text();
  const $ = load(html);

  const jsonLdRecipes = [];
  let invalidJsonLdBlocks = 0;
  $("script[type='application/ld+json']").each((_, script) => {
    try {
      findRecipes(JSON.parse($(script).text()), jsonLdRecipes);
    } catch {
      invalidJsonLdBlocks += 1;
    }
  });

  $("script, style, noscript, svg").remove();
  const card = $(CARD_SELECTOR).first();
  const cardText = card
    .find("h1,h2,h3,h4,h5,h6,p,li,dt,dd")
    .toArray()
    .map((node) => $(node).text().replace(/\s+/g, " ").trim())
    .filter(Boolean);

  // Notes are often bare text in divs and spans, which the card list above misses.
  const notes = $(".wprm-recipe-notes-container, [class*='recipe-notes'], [id*='recipe-notes']")
    .first()
    .text()
    .replace(/\s+/g, " ")
    .trim();

  return {
    url,
    status: response.status,
    htmlLength: html.length,
    jsonLdRecipes,
    invalidJsonLdBlocks,
    visibleRecipeCard: cardText.length > 0 ? cardText : null,
    visibleNotes: notes || null,
  };
}

const urls = process.argv.slice(2);
if (urls.length === 0) {
  console.error("Usage: node page-evidence.mjs <url> [<url>...]");
  process.exit(1);
}

for (const url of urls) {
  try {
    console.log(JSON.stringify(await collectEvidence(url), null, 2));
  } catch (error) {
    console.error(`Failed ${url}: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }
}
