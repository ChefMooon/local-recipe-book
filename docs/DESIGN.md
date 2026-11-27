# Design Guide

This guide records the existing visual foundations used by the event canvas and the proposed checklist ergonomics planned for it. Existing tokens and components are grounded in the referenced source files; proposed behavior is labeled explicitly and should be implemented consistently with this guide.

## Design Intent

The event canvas is a local-first planning surface used in the Electron app and in the standalone browser client. Its cards, ports, arrows, and controls should remain readable in both themes and at browser and canvas zoom levels. Reuse semantic theme tokens and shared controls so status, focus, and interaction remain clear without relying on color alone.

## Color Roles & Themes

Use semantic custom properties from `src/renderer/globals.css`; do not add one-off colors for event-canvas UI. These are the light theme values (also the base `:root` values):

| Role | Token | Light value |
|---|---|---|
| Page background | `--background` | `#f5f0e8` |
| Main text | `--foreground` | `#2c2416` |
| Card | `--card` | `#fffdf8` |
| Card text | `--card-foreground` | `#2c2416` |
| Elevated card | `--card-elevated` | `#fffdf8` |
| Primary action/status | `--primary` | `#3b5e45` |
| Primary foreground | `--primary-foreground` | `#fffdf8` |
| Secondary surface | `--secondary` | `#d4e4d8` |
| Secondary foreground | `--secondary-foreground` | `#3b5e45` |
| Muted surface | `--muted` | `#ede6d6` |
| Muted foreground | `--muted-foreground` | `#7a6a58` |
| Accent | `--accent` | `#c5622a` |
| Accent foreground | `--accent-foreground` | `#fffdf8` |
| Destructive action | `--destructive` | `#b42318` |
| Borders and inputs | `--border`, `--input` | `#ede6d6` |
| Focus ring | `--ring` | `#3b5e45` |
| Overlay | `--overlay` | `rgb(44 36 22 / 0.45)` |
| Default radius | `--radius` | `10px` |
| Shadows | `--shadow`, `--shadow-lg` | Defined in `globals.css` |

Dark theme values are declared under `:root[data-theme="dark"]`:

| Role | Token | Dark value |
|---|---|---|
| Page background | `--background` | `#0d1410` |
| Main text | `--foreground` | `#f1f7f1` |
| Card | `--card` | `#18241d` |
| Card text | `--card-foreground` | `#f1f7f1` |
| Elevated card | `--card-elevated` | `#22352a` |
| Primary action/status | `--primary` | `#a5d8b3` |
| Primary foreground | `--primary-foreground` | `#101613` |
| Secondary surface | `--secondary` | `#21352c` |
| Secondary foreground | `--secondary-foreground` | `#f1f7f1` |
| Muted surface | `--muted` | `#233329` |
| Muted foreground | `--muted-foreground` | `#edf4ee` |
| Accent | `--accent` | `#e29a68` |
| Accent foreground | `--accent-foreground` | `#101613` |
| Destructive action | `--destructive` | `#ff7b72` |
| Borders and inputs | `--border`, `--input` | `#607568` |
| Focus ring | `--ring` | `#b4e4c0` |
| Overlay | `--overlay` | `rgb(0 0 0 / 0.62)` |
| Default radius | `--radius` | `10px` |
| Shadows | `--shadow`, `--shadow-lg` | Defined in `globals.css` |

The event stylesheet defines `--event-arrow-pending` locally: it uses `var(--text-muted)` by default, `var(--border)` in dark theme, and a supported dark-theme `color-mix()` of `--border` (72%) and `--text-muted`. Use this role for pending connection arrows and step ports; satisfied connections use `--primary`.

## Typography

- Body and canvas interface text use `system-ui, sans-serif`.
- Display headings use `var(--font-lora), Georgia, serif` where shown in the event stylesheet.
- Progress counters use `font-variant-numeric: tabular-nums` to keep digits aligned as counts change.
- Follow nearby event component sizing and weight rather than introducing a new type scale.

## Spacing & Radii

Existing event surfaces use a `16px` card radius, `12px` connect-radio radius, `10px` header badge/default token radius, `8px` row radius, `999px` pill/circular-track radius, and `50%` circular port radius. The canvas dish slot is `280px` wide with `0.8rem 0.9rem` card padding. Keep these established shapes and spacing relationships when adding controls.

## Layout & Responsive Breakpoints

The shared AppShell uses separate header and page breakpoints. At **1024px and
below**, the header replaces desktop navigation and its Settings icon with the
hamburger menu; `APP_SHELL_HEADER_MEDIA_QUERY` in
`src/renderer/lib/use-media-query.ts` matches the header rules in
`src/renderer/components/layout/app-shell.module.css`. At **768px and below**,
page and phone padding changes; `APP_SHELL_MOBILE_MEDIA_QUERY` matches the page
rules in the same stylesheet. CSS/JavaScript parity tests cover both queries.

The header uses a three-track grid, keeping the desktop navigation centered
when it fits. The 1200px rule changes only the logo size and no longer
repositions the navigation. Keep both shared-shell thresholds distinct from
the event-canvas breakpoints below, including its separate 1023/1024px toolbar
queries.

- Desktop toolbar: `>= 1024px`.
- Compact toolbar: `601–1023px`; the query is `(max-width: 1023px)` in `MealEventPlanOverlay.tsx`.
- Phone layout: `<= 600px`; the query is `(max-width: 600px)` in `src/renderer/lib/use-media-query.ts`.
- The minimum supported viewport width for the proposed changes is `320px`.
- Event canvas dish cards remain `280px` wide; responsive changes affect toolbar access and phone map interactions, not card width.

## Components & States

### Established shared components

- `Button` in `src/renderer/components/ui/button.tsx` supplies shared default, accent, danger, outline, and ghost variants and default, small, large, and icon sizes.
- `Tooltip`, `TooltipTrigger`, `TooltipContent`, and `TooltipProvider` in `src/renderer/components/ui/tooltip.tsx` use Radix UI primitives. Tooltips should label icon-only actions and work on pointer hover and keyboard focus.
- `VisualIcon` in `src/renderer/components/ui/icon.tsx` renders registered Phosphor icons.
- Event-canvas menus use `PopoverMenu` and `MenuItem` from `src/renderer/components/meal-plan/event/DishChecklist.tsx`; the overlay provides its `ToolbarIconButton` control.
- Event card and toolbar styles, including focus, hover, selected, completed, pending, disabled, and forced-colors states, live in `src/renderer/components/meal-plan/event/event-plan.module.css`.

### Proposals: checklist ergonomics

These are proposals for the planned event-canvas changes, not claims about controls already present in the code:

- **Card collapse placement and spacing:** Put the per-card collapse icon first in Row 2 `.nodeHeaderControls`, alongside the existing card actions. The dish header port occupies the right edge of Row 1 with a `32px` pointer target, so a control there could overlap it. Keep icon targets `32×32px`; proposed compact gaps are `0.125rem` for `.nodeHeaderControls`, `0.35rem` for `.nodeHeaderActions`, and `0.3rem` for `.nodeProgress`. Let `.nodeProgressTrack` flex with `flex: 0 1 2.25rem; min-width: 1.5rem` to fit the controls inside the card. Alternative considered: reduce controls to `28×28px`; rejected to preserve target size.
- **Collapsed header divider:** When a card is collapsed and has no details panel or lock notice below its header, remove the header actions’ bottom padding and divider. This keeps the collapsed card visually balanced and avoids leaving a dangling line at the bottom. The alternative is to keep the divider visible in every state.
- **Per-card icons:** Proposed registry entries are `collapse: CaretUp` and `expand: CaretDown`, with accessible names and tooltips `Collapse steps` and `Expand steps`. The alternative `CaretDown`/`CaretRight` could read as navigation rather than a card action.
- **Toolbar icons:** Proposed registry entries are `collapse-all: ArrowsInLineVertical` and `expand-all: ArrowsOutLineVertical`. This distinguishes board-wide controls from per-card carets and the existing fit icon. `CaretDoubleUp`/`CaretDoubleDown` were considered as an alternative.
- **Step text clamp:** On canvas cards only, clamp verbose step text to two lines and show an inline `More`/`Less` button only when it overflows. This limits card height while keeping verbose instructions available on demand. Keep the button a sibling of the checkbox label, never nested inside it, so activating it cannot toggle the checkbox. Use `aria-expanded`, `aria-controls`, and accessible names `More — <step text>` / `Less — <step text>` so names remain distinct from the card’s overflow menu. `DishSheet` and `EventNowList` stay unclamped. The alternative is to leave all canvas step text fully expanded, which allows long instructions to make cards taller.
- **Inline toggle styling:** Proposed `More`/`Less` text uses `--primary`, 0.75rem bold type, and a minimum 24px height (32px on phone), with a visible focus ring. This makes the action legible and distinct from step text while preserving a touch target on phones. Align it with step text rather than the checkbox. The alternative is muted `--text-muted` text, which has less visual affordance for an interactive control.

Per-card controls remain available in read-only/offline mode. Proposed collapse state starts expanded and is stored locally per event; it does not represent a server edit. Dishes with no steps do not receive a collapse control. When a dish is collapsed, optional details and lock notices remain visible.

## Iconography

Use `@phosphor-icons/react` through `VisualIcon` and the relevant registry in `src/renderer/lib/icon-registry.ts`. Reuse existing registry icons when possible; the collapse and expand entries above are proposals to add, not current entries. Avoid introducing another icon package.

## Motion & Reduced Motion

Event controls use short, named-property transitions (for example background, border, color, and arrow stroke); avoid `transition: all`. Restrict pointer hover effects to `@media (hover: hover)`. Keep collapse and text expansion feedback immediate. Honor `prefers-reduced-motion: reduce` by removing or near-instantly shortening transitions and animations; do not make state comprehension depend on motion.

## Voice & Microcopy

Use concise action labels: `Collapse steps`, `Expand steps`, `Collapse all`, `Expand all`, `More`, and `Less`. Icon-only actions need matching accessible labels and tooltips. Keep the visible `More`/`Less` wording at the start of its accessible name.

## Accessibility

Target WCAG 2.2 AA. Use semantic buttons, keyboard-operable actions, visible `:focus-visible` indicators, and accessible state labels. Proposed card and inline toggles expose `aria-expanded`; step toggles also expose `aria-controls`. The accessible name for the inline toggle starts with its visible label to support WCAG 2.5.3 Label in Name. Tooltips must be available on keyboard focus as well as pointer hover.

Do not encode pending, satisfied, collapsed, or selected state by color alone. Pair color with icon direction, text, shape, or ARIA state. Preserve contrast and control boundaries in light and dark themes. Honor `@media (forced-colors: active)` with system colors such as `CanvasText`, `Canvas`, `Highlight`, and `LinkText` where appropriate. Verify the full keyboard path through toolbar actions, card controls, step checkboxes, inline expansion buttons, and step options. The planned canvas should remain usable at browser zoom and canvas zoom from `0.4x` to `2x`.
