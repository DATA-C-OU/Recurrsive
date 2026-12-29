# Recurrsive brand identity guidelines

**Version:** 1.2: a mark of its own, and one hand for every picture  
**Applies to:** the existing Recurrsive software-analyzer product UI, website, documentation, CLI, API references, MCP, reports, release notes and repository assets.

This document defines how the existing Recurrsive software-analyzer product looks, sounds and identifies itself. The shared design tokens in packages/brand/tokens.css are the implementation source of truth for that product's interface values.

**Portfolio scope (2026-12-22):** Neursive is the working name of the suite of four standalone product families, superseding the earlier choice of Recurrsive for the suite. This guide remains the brand contract for the existing Recurrsive software-analyzer product; it is not the completed Neursive suite identity system or a brand specification for Connectors, Brains and Rhythms. Product-specific experience and brand expressions must preserve shared standards without cloning this product's screens or assuming its capabilities. See [docs/PORTFOLIO.md](PORTFOLIO.md). Public Neursive suite-brand rollout is pending trademark clearance and owner registration of Neursive.com. This decision does not authorize replacing the existing Analyzer identity, mark, website or technical identifiers. (The mark of section 2 is new since 2026-12-27 on the owner's word, for this product and not for the suite.)

## 1. Brand core

**Positioning:** an evidence-led engineering workbench that helps software teams understand what to fix first, why it matters, and what a later analysis detects.

**Primary line:** What to fix first in your code, and a check that the fix landed. (One line on every surface since 2026-12-24: the README and the CLI said this one, the website and the dashboard another. "Landed" means what the product verifies: its rule no longer finds it.)

**Brand idea:** a continuous engineering feedback loop:

**Inspect → understand → decide → change → re-analyze → learn.**

The mark is what the name says: a figure that holds itself. One rule is applied to its own result, turn after turn, and each turn is closer to the one thing in the middle.

### Character

Recurrsive is:
- **Precise:** names the commit, rule, location, calculation and limitation.
- **Calm:** helps people think clearly rather than creating urgency through decoration.
- **Rigorous:** separates deterministic facts from estimates and model-authored explanations.
- **Useful:** makes the next action understandable and connects it to a later result.
- **Transparent:** says what is known, unknown, unavailable and not measured.

Recurrsive is not:
- A futuristic AI assistant, robot, cyber-security product or autonomous software engineer.
- A source of guaranteed fixes, savings, delivery improvements or quality scores.
- An entertainment or consumer social brand.

## 2. Logo system

### Primary symbol

Four square cards, one on the other: each is turned 22 degrees further than the one under it and is 74.5% of its size. Violet, paper, violet, and in the middle the teal one. It says recursion without a word: the same step made again on what it left, until what is in the middle is what matters: the thing to do first, and the check that it is done.

It replaced two arrows around a dot on 2026-12-27. That was the drawing every product uses for "refresh"; on a dark page its dark tile could not be seen, and at 16 pixels the arrows were a smudge. Some twenty others were set beside it at the sizes a mark is used in, in both themes; an R was among them and was left out: the name stands beside the mark already.

Canonical source asset: packages/brand/mark.svg.

Application icons are generated from this exact asset:
- apps/dashboard/src/app/icon.svg
- apps/website/src/app/icon.svg

These app-router copies must remain byte-for-byte identical to the canonical asset. The brand conformance test checks this. Do not redraw the mark separately in a React component, CSS, footer or report.

### Wordmark and lockup

Use the exact spelling **Recurrsive**. The primary lockup is the symbol followed by the wordmark in the product sans-serif face, medium or semibold weight. The wordmark is typeset text, not a different symbol or stylized letter.

Use:
- Symbol alone for favicon, app icon and compact navigation.
- Symbol plus wordmark in website navigation, product sign-in and report covers.
- Plain text Recurrsive in CLI output, URLs and machine-readable documentation.

Do not use a gradient letter R, a text-only substitute where the full lockup fits, or an alternate spelling/capitalization.

### Clear space and minimum size

- Keep clear space of at least one quarter of the symbol width on all sides.
- Do not place text, borders or another icon inside that clear space.
- Use the symbol at 24 CSS pixels or larger in normal product UI.
- The 64-unit source viewBox may be used down to 16 CSS pixels for a favicon; do not shrink it further for interface controls.
- At small sizes, keep all four cards.
- The symbol carries its own violet tile, so it is the same on a light and on a dark page. Do not put it over busy photos, patterned textures or colored gradients.

### Logo misuse

Never stretch, skew, rotate, outline, bevel, add a drop shadow, change the colors or the angle of the cards, use a gradient, animate it continuously, add a robot/brain/sparkle, or place the mark inside an unapproved badge. Never create a local one-off recreation.

## 3. Color system

The values live in packages/brand/tokens.css, once: each is a role with a value in each theme (`light-dark(…, …)`, in OKLCH), and a page is drawn by the names of roles alone. Nothing beside that file writes a color: not a hex value, not a class of a framework's own palette. apps/website/src/lib/brand.test.ts holds the website and the product to it, and the HTML report, which must carry its colors with it, is held to the same values (packages/presentation).

| Role | Token | Used for |
|---|---|---|
| Canvas, sidebar, surface | `--rc-bg-canvas`, `--rc-bg-sidebar`, `--rc-bg-surface` | The page, the navigation, a card |
| Raised, overlay, input | `--rc-bg-raised`, `--rc-bg-overlay`, `--rc-bg-input` | Under the pointer; what floats over the page; a field |
| Fill, strong fill | `--rc-fill`, `--rc-fill-strong` | A chip or a track; the row that is chosen |
| Lines | `--rc-border-subtle`, `--rc-border`, `--rc-border-strong` | Inside a surface; around a control; around a field (3:1, so it is found) |
| Text | `--rc-text-primary`, `-secondary`, `-tertiary`, `-disabled`, `-inverse` | Reading; supporting; least; what cannot be used; on a fill of the brand |
| Brand | `--rc-brand`, `--rc-brand-hover`, `--rc-brand-pressed` | The one thing to press, links, focus, where one is |
| State | `--rc-success`, `--rc-warning`, `--rc-danger`, `--rc-info` | What happened or needs care, always with a word or an icon |
| Severity | `--rc-severity-critical` to `-info` | What a finding would cost, and nothing else |
| Code | `--rc-code-*` | Words of code, and the mark on the lines a result points at |
| Chart | `--rc-chart-1`, `--rc-chart-2` | The first and the second series of a chart |

### Color hierarchy

1. Neutral surfaces and text are most of every page.
2. Violet is for the one thing to press here, for links, for focus and for where one is. A page has one primary button; what else can be done is drawn in neutral. A tint of violet is not a decoration.
3. Teal is supporting, never a second color for actions.
4. Colors of state say success, warning, danger and information, beside a word or an icon that says it too. The text of a notice is in the color of text: a paragraph in the color of a warning is harder to read, not more urgent.
5. Colors of severity are for the severity of a finding only.

A category is a plain word: it says nothing of urgency. A score is a number in the color of text, and its arc or bar in the brand's: a color that turned from red to green at values nobody measured would be a judgment. Do not use severity colors for confidence, rank, effort, health, analysis status or outcome, nor green as a pleasant color.

### Contrast and themes

There are two themes, and a page is complete in both:

- **Light is the default**, whatever the device prefers: the product is read beside code reviews, issues and documents, which are light, and long text is read faster dark on light.
- **Dark, or the same as the device, is a person's choice**: in the account menu of the product, in the footer of the website. It is kept in their browser, sent nowhere, holds on every page and in every open tab, and is applied before the page is drawn (packages/brand/theme.ts).
- **A report follows the device it is opened on**, because a file has no menu, and paper is always light.

In both, text is read at 4.5:1 or more on every surface, on a tint of each state, on a fill and on a marked line of code; the edge of a field and a series of a chart stand out at 3:1. The brand test computes every pair. The two series of a chart are also told apart by people with any kind of color vision. `scripts/ui-check.mjs` draws every page of the product and the website in both themes and reads each with axe, on every pull request.

## 4. Typography

### Typeface roles

- **Interface and prose:** Inter through the shared sans-serif token; system UI sans-serif is the fallback.
- **Code and machine values:** JetBrains Mono where self-hosted, otherwise the legible system monospace through the shared monospace token.
- Never use a display, handwritten, sci-fi or decorative typeface for product content.

### Hierarchy

| Role | Typical size | Weight | Usage |
|---|---:|---:|---|
| Marketing hero | 40–48 px desktop; responsive down | 600–700 | One clear promise |
| Page title | 24–30 px | 600–700 | Current page and scope |
| Section title | 16–18 px | 600 | Group of related content |
| Body | 14–16 px | 400 | Explanations and workflows |
| Data and table text | 13–14 px | 400–500 | Dense engineering information |
| Label and metadata | 11–12 px | 500 | Secondary context and state |
| Code | 12–14 px | 400 | Evidence, file paths, commits, IDs |

Use tabular numerals for metrics, counts, percentages, ranks, durations and timestamps. Keep code and prose visually distinct. Do not use low-contrast tiny text for qualifications, limitations or provenance that materially affect a decision.

## 5. Layout, surfaces and geometry

- Use the shared spacing scale. Start with consistent 4px increments.
- Use the shared radius scale. Small and medium radii are the default for controls; large radii are reserved for major panels and dialogs.
- Prefer a clear page grid and meaningful whitespace over many nested cards.
- Use a subtle border to separate neighboring surfaces. Elevation should express real hierarchy, not decorate every component.
- Keep a readable content width for long explanations; use wider layouts for tables and code evidence.
- Keep workspace and project scope visible. A user should always know which repository and branch the page describes.
- Mobile layouts preserve the next action and project context. A wide data table must become a readable card layout or a bounded, accessible horizontal region.

Avoid translucent glass, backdrop blur, glowing edges, gradients, excessive pill shapes, hover lifts, large soft glows and ornamental floating panels.

## 6. Components and iconography

- Use the existing shared primitives first: Page, Section, Stat, buttonClass, inputClass, Callout (something to know before what follows), ShownOnce (a secret or a link shown this once), Tag (a state in a word), DataView, LoadingState, ErrorState, EmptyState, NoAnalysisState, CategoryBadge, SeverityBadge and the typed opportunity status badge.
- Introduce a new primitive only when it solves a recurring interaction or semantic pattern. A one-off page should compose existing primitives rather than define its own colors, buttons, states or cards.
- Buttons have a clear hierarchy: primary, secondary and destructive. Use one primary action in a local context; destructive actions are visibly distinct.
- Fields always have visible labels, instructions where needed, validation and error association.
- Use Lucide outline icons consistently. Icon-only controls need accessible names and visible focus.
- Do not use emoji as status, navigation or severity icons in the core product.
- Empty, loading, failed, partial, stale, offline, forbidden and no-analysis states must be deliberately distinct. Zero is not a substitute for unavailable data.

### Data visualization

Every chart needs a title or accessible name, units, time window, source and a useful empty/error state. Use the same colors for the same semantic roles across charts. Do not use charts as decoration, 3D effects, unlabeled axes or invented trends. Tables remain available where exact values matter.

## 7. Motion and interaction

- Motion explains state change, focus or navigation; it is never a continuous ornament.
- Use shared duration and easing tokens.
- Respect prefers-reduced-motion.
- No autoplaying loops, bouncing buttons, animated logos or pulsing glows.
- Keep hover and focus distinct. Keyboard focus is visible and is not represented only by hover styling.
- Use a minimum 44px touch target for primary mobile interactions where layout permits; compact controls must retain enough surrounding hit area.
- Dialogs return focus to the triggering control. Escape closes dismissible dialogs and menus. No keyboard traps.

## 8. Imagery and illustration

Recurrsive is a technical instrument. The preferred visual content is:
- Real product screenshots from a verified build.
- Small, precise diagrams of the analysis and evidence lifecycle.
- Source excerpts and actual report examples with safe, synthetic or public sample data.
- Architecture diagrams where they clarify actual system boundaries.

What a page shows comes from one of three hands, and it is always plain which:

- **The product, as it is.** Taken by `apps/website/scripts/screens.mjs` from the running build with a public training project in it, wide and as a phone shows it, in both themes. The numbers on a picture are placed where the script found the words they point at.
- **Figures, drawn in code from what the product said.** `apps/website/src/components/Figures.tsx`: a square for each thing counted, a box for each thing to do, a formula with its numbers large, steps at cards that turn as the mark's do. A figure draws no number that is not in `src/data`, and the words beside it say all it shows. Shares differ by how full a square is and not by color alone.
- **Illustrations, of the idea and never of the product.** One family: folded paper in daylight, off-white with the brand's violet and teal, cut out so that it stands on either theme; `apps/website/public/art`. Made with an image model from one description of the material and light, and looked at beside the others before it is taken. They have no words, no numbers, no screens and no people, and a screen reader is not told of them, because the text beside them says it. One to a section at most. The mark itself in paper (`packages/brand/mark-in-paper.jpg`) stands behind the first thing seen and on the picture a link is shown with.

Do not draw a page as a row of cards each with an icon in a tinted box: it says nothing of what is in them and is the first thing a page made by a machine is known by. An index is a list; a comparison is a table; a way in opens with a line of its own (`recurrsive analyze`, `what_next`).

Do not use generic AI stock imagery, robot heads, brains, glowing circuits, abstract purple gradients, fake terminal screenshots or fabricated analytics. Never show a UI capability or metric in marketing artwork that is not available in the released product.

## 9. Brand voice and writing

Write with clarity, specificity and restraint. Put the result first, then show the evidence and qualification.

Prefer:
- “Analyzed commit abc1234” over “Your codebase is fully understood.”
- “12 findings across 4 files” over “Multiple issues found.”
- “Impact not quantified — runtime evidence is not connected” over a blank or fabricated metric.
- “The rule no longer detects this pattern” over “The issue is fixed.”
- “Model explanation” over “AI insight.”
- “Detection basis: author estimate” over an unexplained confidence percentage.

Use the canonical product terms in docs/PRODUCT-EXPERIENCE.md. Keep the spelling US English. Avoid hype, absolutes, inflated numbers, false urgency and claims unsupported by reproducible measurement.

## 10. Brand application by surface

| Surface | Brand application |
|---|---|
| Website | Wordmark and symbol, one picture for each shared link, accurate product promise, real product screenshots, clear limitations and installation routes |
| Dashboard | Shared tokens and components, explicit workspace/project scope, evidence-first hierarchy |
| CLI | Plain-text Recurrsive identity; consistent object names and status words; no decorative color required for correctness |
| GitHub Action | Clear pass/fail result, changed/fixed/suppressed distinction and links to the same evidence |
| API and MCP | Canonical schema and status words; no brand styling may change the meaning of machine output |
| Reports | The same wordmark, object names, formulas, provenance, uncertainty and source commit as the dashboard |
| Documentation | Real instructions, current release/version references and the same vocabulary |
| Repository and release notes | Straightforward changelog, reproducible claims and links to the actual implementation |

A surface may adapt its layout, but it may not create a different Recurrsive identity or a different product truth.

## 11. Governance

- The name is written once, in packages/core/src/product.ts, and read from there by every surface, message, setting and test ("Another name", below).
- packages/brand/tokens.css is the canonical interface token source.
- packages/brand/mark.svg is the canonical symbol source.
- Dashboard and website app icons must match the canonical mark asset exactly.
- New components must consume semantic tokens, not introduce raw brand colors.
- A visual change is not complete until the relevant component states, mobile behavior, keyboard access and contrast are checked.
- Marketing screenshots and claims must come from a verified product build.
- The brand guide changes when the system changes; do not let the guide and implementation drift.

## 12. Another name

The name may change. It is said once, with the company, the domain and the
repository (packages/core/src/product.ts), and the rest follows from it: the
command, the folder in a project, the ignore file and its comment, the
packages, the start of every setting and header, the addresses an agent
reads. Code reads it from there, and a test refuses it written anywhere else.
A package of the workspace is imported by a neutral name (`#core`), and the
manifest's `imports` says once which package that is. What cannot read the
name (documents, manifests, workflows, compose files) is rewritten by one
command:

```bash
node scripts/rename.mjs --name "Another Name" --domain another.com --repository owner/another
pnpm install && pnpm turbo run build typecheck lint test
```

`--company` and `--id` (the one word it goes by; the name in small letters
unless said) are optional, `--dry` only counts, and what is not said stays as
it is. For a name that is a word of the language (Compass), say an `--id` that
is not (`compasshq`): the word stands in other sentences too. The changelog, the roadmap and dated reviews keep the name they were
written with.

What a command in the repository cannot do, in this order:

1. **The mark**: it says what the name says (section 1). Decide whether it
   still does; `packages/brand/mark.svg` is the one source.
2. **Outside**: the domain and its DNS, the GitHub repository, the npm
   organization and the image registry, the project on EasyPanel, the
   trademark check. An address people have should lead to the new one.
3. **Settings of a server that runs**: those that start with the name have
   the new start. Give the server both before the new image, and take the old
   ones away after it.
4. **What a server keeps** is never named after the product, so its database,
   graphs and backups are read as they are. With compose.yaml, the project's
   name is part of the volumes': go on with
   `docker compose --project-name <the name it had>`.
5. **What people keep**: the folder in their repositories, its ignore file
   and comments, and the sign-in at home have the new name. While nobody
   outside uses the product, nothing reads the old one; from the first user
   on, a rename needs both read for a time, built first.
6. **Pictures** that show the product: `node apps/website/scripts/screens.mjs`,
   after the dashboard has the name.
