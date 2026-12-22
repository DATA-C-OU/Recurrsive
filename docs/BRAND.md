# Recurrsive brand identity guidelines

**Version:** 1.0 foundation  
**Applies to:** the existing Recurrsive software-analyzer product UI, website, documentation, CLI, API references, MCP, reports, release notes and repository assets.

This document defines how the existing Recurrsive software-analyzer product looks, sounds and identifies itself. The shared design tokens in packages/brand/tokens.css are the implementation source of truth for that product's interface values.

**Portfolio scope (2026-12-22):** Neursive is the working name of the suite of four standalone product families, superseding the earlier choice of Recurrsive for the suite. This guide remains the brand contract for the existing Recurrsive software-analyzer product; it is not the completed Neursive suite identity system or a brand specification for Connectors, Brains and Rhythms. Product-specific experience and brand expressions must preserve shared standards without cloning this product's screens or assuming its capabilities. See [docs/PORTFOLIO.md](PORTFOLIO.md). Public Neursive suite-brand rollout is pending trademark clearance and owner registration of Neursive.com. This decision does not authorize replacing the existing Analyzer identity, mark, website or technical identifiers.

## 1. Brand core

**Positioning:** an evidence-led engineering workbench that helps software teams understand what to fix first, why it matters, and what a later analysis detects.

**Primary line:** Know what to fix next, and check what the next analysis detects.

**Brand idea:** a continuous engineering feedback loop:

**Inspect → understand → decide → change → re-analyze → learn.**

The mark represents that loop. Its center point represents the evidence that makes a decision accountable.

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

The symbol is the two-direction feedback loop and its central evidence point. The violet arc represents the primary action/inspection side; the cyan arc represents the supporting feedback side. The dot is the stable reference point between them.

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
- At small sizes, keep the complete silhouette and central dot visible. Never crop or animate away either arc.
- The symbol may be used on the approved graphite surface or a plain, high-contrast neutral. Do not put it over busy photos, patterned textures or colored gradients.

### Logo misuse

Never stretch, skew, rotate, outline, bevel, add a drop shadow, change the arc colors, use a gradient, animate it continuously, add a robot/brain/sparkle, or place the mark inside an unapproved badge. Never create a local one-off recreation.

## 3. Color system

The exact values live in packages/brand/tokens.css. The table describes the semantic job; app code must consume the semantic token instead of repeating a hex value.

| Role | Token | Value | Use |
|---|---|---|---|
| Canvas | --rc-bg-canvas | #0b0f15 | Main page background |
| Sidebar | --rc-bg-sidebar | #0e141d | Persistent navigation |
| Surface | --rc-bg-surface | #131b26 | Cards and primary panels |
| Raised | --rc-bg-raised | #192433 | Hover, selected or nested surface |
| Primary text | --rc-text-primary | #f2f5f9 | Main reading text |
| Secondary text | --rc-text-secondary | #b0bdcc | Supporting information |
| Tertiary text | --rc-text-tertiary | #8797aa | Lower emphasis, still readable |
| Disabled text | --rc-text-disabled | #8190a4 | Disabled controls and content |
| Brand violet | --rc-brand | #a99bff | Primary actions, focus and active state |
| Brand cyan | --rc-brand-secondary | #70d4da | Secondary highlights and relationships |

### Color hierarchy

1. Neutral graphite surfaces and text should occupy most of the interface.
2. Violet is the primary brand/action color. Use it for primary actions, active navigation, text links where a link needs emphasis, and focus.
3. Cyan is supporting, not a second primary action color. Use it sparingly for relationships and secondary highlights.
4. Semantic state colors communicate success, warning, danger and information.
5. Severity colors identify finding severity only.

Do not use category colors to imply urgency. Categories remain neutral labels. Do not use severity colors for confidence, rank, effort, health, analysis status or workflow outcome. Do not use green as a generic positive decoration.

State must be identified by text or a meaningful icon as well as color. Never make color the only way a user can distinguish a status.

### Contrast and themes

Core text and brand-action colors must meet at least 4.5:1 against the main canvas and surface backgrounds. The conformance test checks the shared core token pairs. Component-level combinations still require their own contrast review.

The current product foundation is dark-first. Do not display a theme selector or imply a light theme exists until a complete, tested light token set is implemented across the website and dashboard.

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

- Use the existing shared primitives first: Page, Section, Stat, buttonClass, inputClass, DataView, LoadingState, ErrorState, EmptyState, NoAnalysisState, CategoryBadge, SeverityBadge and the typed opportunity status badge.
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
| Website | Wordmark and symbol, accurate product promise, real product screenshots, clear limitations and installation routes |
| Dashboard | Shared tokens and components, explicit workspace/project scope, evidence-first hierarchy |
| CLI | Plain-text Recurrsive identity; consistent object names and status words; no decorative color required for correctness |
| GitHub Action | Clear pass/fail result, changed/fixed/suppressed distinction and links to the same evidence |
| API and MCP | Canonical schema and status words; no brand styling may change the meaning of machine output |
| Reports | The same wordmark, object names, formulas, provenance, uncertainty and source commit as the dashboard |
| Documentation | Real instructions, current release/version references and the same vocabulary |
| Repository and release notes | Straightforward changelog, reproducible claims and links to the actual implementation |

A surface may adapt its layout, but it may not create a different Recurrsive identity or a different product truth.

## 11. Governance

- packages/brand/tokens.css is the canonical interface token source.
- packages/brand/mark.svg is the canonical symbol source.
- Dashboard and website app icons must match the canonical mark asset exactly.
- New components must consume semantic tokens, not introduce raw brand colors.
- A visual change is not complete until the relevant component states, mobile behavior, keyboard access and contrast are checked.
- Marketing screenshots and claims must come from a verified product build.
- The brand guide changes when the system changes; do not let the guide and implementation drift.
