/**
 * Page-QA route registry and planning helpers.
 *
 * The ROUTES registry below is the per-page spec for `npm run qa:pages`: every
 * page the router serves has an entry describing how to reach it, what proves
 * it finished loading, and which sizes to capture. When a route is added to
 * src/renderer/router.tsx, add a registry entry here (qa-routes.test.ts fails
 * until you do).
 */

export const QA_TOKEN = "qa-pages-test-token";

// localStorage keys (see src/renderer/lib/platform/browser.ts).
export const API_URL_KEY = "local-recipe-book.browser.api-url";
export const API_TOKEN_KEY = "local-recipe-book.browser.api-token";
// Settings are stored as JSON.stringify(value) under this prefix + setting name.
export const THEME_KEY = "local-recipe-book.browser.setting.ui_theme";
export const CAL_VIEW_KEY = "cal_view";

export type SizeName = "desktop" | "phone" | "small" | "tablet";

export interface SizeSpec {
  name: SizeName;
  width: number;
  height: number;
  /** "WxH" label used in shot keys and file names. */
  label: string;
}

export const SIZES: readonly SizeSpec[] = [
  { name: "desktop", width: 1440, height: 900, label: "1440x900" },
  { name: "phone", width: 390, height: 844, label: "390x844" },
  { name: "small", width: 360, height: 740, label: "360x740" },
  { name: "tablet", width: 768, height: 1024, label: "768x1024" },
];

/** Aliases accepted wherever sizes are; a raw `WxH` also works. */
export const SIZE_ALIASES: Readonly<Record<string, string>> = {
  desktop: "1440x900",
  phone: "390x844",
  small: "360x740",
  tablet: "768x1024",
  mobile: "390x844",
  "small-phone": "360x740",
};

export type ThemeName = "light" | "dark";
export type ThemeOption = ThemeName | "both";
export type Mode = "seeded" | "empty";

export type NeedKey =
  | "recipeId"
  | "groceryListId"
  | "longGroceryListId"
  | "prepListId"
  | "longRecipeId";

export interface Ready {
  /** Visible heading text (string = exact, RegExp = match). */
  heading?: string | RegExp;
  /** Text that must be visible. */
  text?: string | RegExp;
  /** Text that must be absent (e.g. loading placeholder). */
  notText?: string | RegExp;
  /** Minimum characters of text inside <main>. */
  minMainChars: number;
  /** Heading must equal the title of the needed recipe (recipe detail). */
  headingIsRecipeTitle?: boolean;
}

export interface RouteAction {
  /** Set the meal plan calendar view in localStorage before load. */
  calView?: "week";
  /** Accessible label of a control to click after ready. */
  click?: string;
  /** Wait for this element/state after the click (e.g. "mobileMenuOpen"). */
  waitFor?: string;
  /** Take the page offline (after ready) before capturing. */
  offline?: boolean;
}

export interface RouteSpec {
  /** Router path pattern, using the router's real param names. */
  pattern: string;
  slug: string;
  ready: Ready;
  needs?: NeedKey;
  action?: RouteAction;
  /** Restrict to these sizes (default: every selected size). */
  sizes?: SizeName[];
  /** True for extra scenario shots beyond one-per-router-path. */
  extra?: boolean;
  /** `skip` when the page cannot render without seeded data. */
  emptyMode: "run" | "skip";
}

export const ROUTES: readonly RouteSpec[] = [
  {
    pattern: "/",
    slug: "home",
    ready: { heading: /, Chef!$/, minMainChars: 80 },
    emptyMode: "run",
  },
  {
    pattern: "/meal-plan",
    slug: "meal-plan",
    ready: { heading: "Weekly Meal Plan", minMainChars: 80 },
    emptyMode: "run",
  },
  {
    pattern: "/grocery-list",
    slug: "grocery-list",
    ready: { heading: "Your Lists", minMainChars: 40 },
    emptyMode: "run",
  },
  {
    pattern: "/grocery-list/shop/:id",
    slug: "grocery-list-shop",
    ready: { text: /\d+ of \d+ collected/, minMainChars: 40 },
    needs: "groceryListId",
    emptyMode: "skip",
  },
  {
    pattern: "/prep-lists",
    slug: "prep-lists",
    ready: { heading: "Prep Workflows", minMainChars: 40 },
    emptyMode: "run",
  },
  {
    pattern: "/prep-lists/prep/:id",
    slug: "prep-lists-prep",
    ready: { text: /\d+ of \d+ finished/, minMainChars: 40 },
    needs: "prepListId",
    emptyMode: "skip",
  },
  {
    pattern: "/recipes",
    slug: "recipes",
    ready: { heading: "Your Recipes", minMainChars: 40 },
    emptyMode: "run",
  },
  {
    pattern: "/recipes/:recipeId",
    slug: "recipes-detail",
    ready: { headingIsRecipeTitle: true, minMainChars: 80 },
    needs: "recipeId",
    emptyMode: "skip",
  },
  {
    pattern: "/stats",
    slug: "stats",
    ready: { heading: "Meal Activity", minMainChars: 40 },
    emptyMode: "run",
  },
  {
    pattern: "/pantry",
    slug: "pantry",
    ready: { heading: "Pantry", minMainChars: 40 },
    emptyMode: "run",
  },
  {
    pattern: "/settings",
    slug: "settings",
    ready: {
      heading: "Household preferences",
      notText: "Loading preferences…",
      minMainChars: 80,
    },
    emptyMode: "run",
  },
  {
    pattern: "/connect",
    slug: "connect",
    ready: { heading: "Connect Local Recipe Book", minMainChars: 40 },
    emptyMode: "run",
  },
  // ---- extras ----
  {
    pattern: "/meal-plan",
    slug: "meal-plan-next",
    ready: { heading: "Weekly Meal Plan", minMainChars: 80 },
    action: { calView: "week", click: "Go to next week" },
    extra: true,
    emptyMode: "run",
  },
  {
    pattern: "/recipes/:recipeId",
    slug: "recipes-detail-long",
    ready: { headingIsRecipeTitle: true, minMainChars: 80 },
    needs: "longRecipeId",
    extra: true,
    emptyMode: "skip",
  },
  {
    pattern: "/grocery-list/shop/:id",
    slug: "grocery-list-shop-long",
    ready: { text: /\d+ of \d+ collected/, minMainChars: 40 },
    needs: "longGroceryListId",
    extra: true,
    emptyMode: "skip",
  },
  {
    pattern: "/",
    slug: "home-menu",
    ready: { heading: /, Chef!$/, minMainChars: 80 },
    action: { click: "Open navigation", waitFor: "mobileMenuOpen" },
    sizes: ["phone", "small", "tablet"],
    extra: true,
    emptyMode: "run",
  },
  {
    pattern: "/grocery-list",
    slug: "grocery-list-offline",
    ready: { heading: "Your Lists", minMainChars: 40 },
    action: { offline: true },
    sizes: ["desktop", "phone", "small"],
    extra: true,
    emptyMode: "run",
  },
];

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

export interface Options {
  routes?: string[];
  /** Normalised `WxH` labels. */
  sizes?: string[];
  preset: "quick" | "full";
  screenshot: boolean;
  theme?: ThemeOption;
  fullPage: boolean;
  dev: boolean;
  rebuild: boolean;
  empty: boolean;
  tz?: string;
  browser?: string;
  out?: string;
  keepTmp: boolean;
  serve: boolean;
  attach: boolean;
  stop: boolean;
}

const BOOLEAN_FLAGS: Record<string, keyof Options> = {
  "--no-screenshot": "screenshot",
  "--full-page": "fullPage",
  "--dev": "dev",
  "--rebuild": "rebuild",
  "--empty": "empty",
  "--keep-tmp": "keepTmp",
  "--serve": "serve",
  "--attach": "attach",
  "--stop": "stop",
};

const VALUE_FLAGS = new Set([
  "--routes",
  "--sizes",
  "--preset",
  "--theme",
  "--tz",
  "--browser",
  "--out",
]);

function findRoute(slug: string): RouteSpec | undefined {
  return ROUTES.find((route) => route.slug === slug);
}

/** Resolve an alias or raw `WxH` to a normalised `WxH` label. */
export function resolveSize(token: string): string {
  const value = token.trim().toLowerCase();
  const alias = SIZE_ALIASES[value];
  if (alias) return alias;
  const match = /^(\d{2,5})x(\d{2,5})$/.exec(value);
  if (match) return `${Number(match[1])}x${Number(match[2])}`;
  throw new UsageError(
    `Unknown size "${token}". Use ${Object.keys(SIZE_ALIASES).join(", ")} or WxH.`
  );
}

function splitList(value: string, flag: string): string[] {
  const items = value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (items.length === 0) throw new UsageError(`${flag} needs at least one value.`);
  return items;
}

export function parseArgs(argv: readonly string[]): Options {
  const options: Options = {
    preset: "full",
    screenshot: true,
    fullPage: false,
    dev: false,
    rebuild: false,
    empty: false,
    keepTmp: false,
    serve: false,
    attach: false,
    stop: false,
  };
  const mutable = options as unknown as Record<string, unknown>;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    let flag = arg;
    let inline: string | undefined;
    const eq = arg.indexOf("=");
    if (arg.startsWith("--") && eq > 0) {
      flag = arg.slice(0, eq);
      inline = arg.slice(eq + 1);
    }

    const boolKey = BOOLEAN_FLAGS[flag];
    if (boolKey) {
      if (inline !== undefined) throw new UsageError(`${flag} does not take a value.`);
      mutable[boolKey] = boolKey === "screenshot" ? false : true;
      continue;
    }
    if (!VALUE_FLAGS.has(flag)) throw new UsageError(`Unknown argument "${arg}".`);

    let value = inline;
    if (value === undefined) {
      value = argv[i + 1];
      if (value === undefined || value.startsWith("--")) {
        throw new UsageError(`${flag} needs a value.`);
      }
      i += 1;
    }

    switch (flag) {
      case "--routes": {
        const slugs = splitList(value, flag);
        for (const slug of slugs) {
          if (!findRoute(slug)) {
            throw new UsageError(
              `Unknown route "${slug}". Known: ${ROUTES.map((r) => r.slug).join(", ")}.`
            );
          }
        }
        options.routes = slugs;
        break;
      }
      case "--sizes":
        options.sizes = splitList(value, flag).map(resolveSize);
        break;
      case "--preset":
        if (value !== "quick" && value !== "full") {
          throw new UsageError(`--preset must be quick or full, got "${value}".`);
        }
        options.preset = value;
        break;
      case "--theme":
        if (value !== "light" && value !== "dark" && value !== "both") {
          throw new UsageError(`--theme must be light, dark or both, got "${value}".`);
        }
        options.theme = value;
        break;
      case "--tz":
        options.tz = value;
        break;
      case "--browser":
        options.browser = value;
        break;
      case "--out":
        options.out = value;
        break;
    }
  }

  const modes = [options.serve, options.attach, options.stop].filter(Boolean).length;
  if (modes > 1) {
    throw new UsageError("--serve, --attach and --stop are mutually exclusive.");
  }
  return options;
}

export interface Selection {
  mode: Mode;
  themes: ThemeName[];
  /** Normalised `WxH` labels. */
  sizes: string[];
  routes: RouteSpec[];
  fullPage: boolean;
  screenshot: boolean;
}

export function resolveSelection(options: Options): Selection {
  const quick = options.preset === "quick";
  const mode: Mode = options.empty ? "empty" : "seeded";

  const sizes =
    options.sizes ??
    (quick ? ["desktop", "phone"] : SIZES.map((size) => size.name)).map(resolveSize);

  let routes: RouteSpec[];
  if (options.routes) {
    routes = options.routes.map((slug) => {
      const route = findRoute(slug);
      if (!route) throw new UsageError(`Unknown route "${slug}".`);
      return route;
    });
  } else if (quick || mode === "empty") {
    routes = ROUTES.filter((route) => !route.extra);
  } else {
    routes = [...ROUTES];
  }

  const themeOption: ThemeOption = options.theme ?? "light";
  const themes: ThemeName[] = themeOption === "both" ? ["light", "dark"] : [themeOption];

  return {
    mode,
    themes,
    sizes: [...new Set(sizes)],
    routes,
    fullPage: options.fullPage,
    screenshot: options.screenshot,
  };
}

export type SeedIds = Partial<Record<NeedKey, string>>;

export interface Shot {
  /** `mode|theme|slug|size` */
  key: string;
  mode: Mode;
  theme: ThemeName;
  slug: string;
  /** `WxH` */
  size: string;
  /** Path (with params substituted) to open, relative to the app origin. */
  url: string;
  /** Screenshot path relative to the repo root (posix separators). */
  file: string;
  needs?: NeedKey;
  action?: RouteAction;
}

export interface SkippedShot {
  key: string;
  slug: string;
  theme: ThemeName;
  size: string;
  reason: string;
  /** True when the skip is by design (empty mode) rather than a failure. */
  expected: boolean;
}

export interface ShotPlan {
  shots: Shot[];
  skipped: SkippedShot[];
}

function sizeLabelsForRoute(route: RouteSpec, selected: string[]): string[] {
  if (!route.sizes) return selected;
  const allowed = new Set(route.sizes.map((name) => resolveSize(name)));
  return selected.filter((size) => allowed.has(size));
}

export function shotFileName(slug: string, size: string, theme: ThemeName): string {
  return `${slug}-${size}${theme === "dark" ? "-dark" : ""}.png`;
}

export function buildShotPlan(selection: Selection, ids: SeedIds = {}): ShotPlan {
  const shots: Shot[] = [];
  const skipped: SkippedShot[] = [];
  const dir = selection.mode === "empty" ? "screenshots/qa/empty" : "screenshots/qa";

  for (const theme of selection.themes) {
    for (const size of selection.sizes) {
      for (const route of selection.routes) {
        if (!sizeLabelsForRoute(route, [size]).length) continue;
        const key = `${selection.mode}|${theme}|${route.slug}|${size}`;
        const base = { key, slug: route.slug, theme, size };

        if (selection.mode === "empty" && route.emptyMode === "skip") {
          skipped.push({ ...base, reason: "skipped (empty mode)", expected: true });
          continue;
        }

        let url = route.pattern;
        if (route.needs) {
          const id = ids[route.needs];
          if (!id) {
            skipped.push({
              ...base,
              reason: `missing seeded id "${route.needs}"`,
              expected: false,
            });
            continue;
          }
          url = url.replace(/:[A-Za-z]+/, encodeURIComponent(id));
        }

        shots.push({
          key,
          mode: selection.mode,
          theme,
          slug: route.slug,
          size,
          url,
          file: `${dir}/${shotFileName(route.slug, size, theme)}`,
          needs: route.needs,
          action: route.action,
        });
      }
    }
  }
  return { shots, skipped };
}

/** Collect route paths from router.tsx source text. */
export function extractRouterPaths(source: string): string[] {
  const paths = new Set<string>();
  for (const match of source.matchAll(/\bpath:\s*["']([^"']*)["']/g)) {
    const value = match[1];
    paths.add(value.startsWith("/") ? value : `/${value}`);
  }
  if (/\bindex:\s*true\b/.test(source)) paths.add("/");
  return [...paths].sort();
}
