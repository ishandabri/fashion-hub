---
name: ui-screen-sheet
description: Create static responsive HTML screen sheets from bundled UI-flow references, preserving the current app outside the explicitly requested redesign scope.
---

# UI Screen Sheet

Use this skill when the user asks for visual UI screens, HTML screen references, responsive screen comparisons, or flow mockups before production implementation.

This skill creates reviewable HTML artifacts only. Do not edit production React, CSS, backend, API, or database files unless the user separately asks for implementation.

Use two sources of truth with a clear boundary:

- The bundled reference assets define the requested redesign region: its task hierarchy, screen sequence, state transitions, content grouping, and visual language. Treat them like a UI designer's mobile Figma flow, not merely a palette or a collection of reusable cards.
- The current application defines everything outside that requested region. Preserve the existing component, its content, styling, icons, connectivity treatment, and responsive behaviour unless the request explicitly includes it.

Do not use the reference assets as permission to redesign the whole screen. For example, a request to redesign an inventory form does not authorize changing the top bar, navigation, or another page section; reproduce those from the current app in the screen sheet.

## Reference style

Read the bundled assets when making a screen sheet:

- [inventory-correction-flow.html](assets/inventory-correction-flow.html)
- [inventory-history-screens.html](assets/inventory-history-screens.html)

Use the assets to understand the flow before designing: identify the entry state, each consequential state, the primary action, secondary/recovery actions, and the information that remains visible between states. Carry forward their visual language and flow structure, not their sample item code or amounts:

- Light neutral surfaces, quiet hairline borders, restrained black primary action, and muted secondary text
- Compact cards with nested radii, modest padding, and tabular financial figures where relevant
- Self-contained HTML with inline CSS so the artifact opens directly as a local file
- Static presentation of states; do not add application logic, persistence, API calls, or fake interactivity unless explicitly requested
- Responsive presentation: create separate desktop, tablet, and mobile HTML files by default. The tablet file contains portrait and landscape variants, and the mobile file contains portrait and landscape variants.
- Clear screen labels and short captions so a reviewer can understand the intended flow

### Scope preservation

Before composing a sheet, inspect the current page/component and its relevant styles. Divide the screen into the explicitly requested redesign region and the preserved context.

- Render preserved context as the current app shows it. Do not restyle it to make it resemble the reference asset.
- Retain current labels, iconography, navigation placement, connection-status treatment, control count, and existing product rules unless the request says to alter them.
- If an asset is silent about a region, defer to the current repository rather than inventing a new pattern.
- Keep the transition between preserved context and redesigned content visually coherent through spacing and responsive placement, without redesigning the preserved component itself.
- If the request does not identify a region clearly enough to distinguish it from surrounding UI, ask a concise clarifying question before creating artifacts.

### Reference fidelity

Match the reference assets structurally when the requested flow is a screen sheet:

- Scope styles inside a root wrapper and define the neutral surface, text, muted, border, primary, and warning variables locally.
- Use an intro/header block with a small eyebrow, a short title, and a muted subtitle when the artifact presents multiple states.
- Present states as bordered `.screen` panels with a compact top bar and padded body; use a three-column state grid on wide layouts and a single readable column on narrow layouts.
- Use the reference scale as the starting point: 11–13px metadata, 15px section headings, 22px main headings, 6–8px control radii, 8–14px cards/panels, 10–18px panel padding, and 8–16px gaps.
- Use hairline neutral borders and surface steps for depth. Warnings use the restrained amber surface/border/text treatment from the correction reference.
- Preserve the reference timeline treatment: a small solid dot, a two-column event row, a strong event label, and muted supporting metadata.
- Keep all copy and values plausible to the actual product; the reference layout is reusable, not its sample item code or amounts.

## Modal and history conventions

When the requested screens involve editing or history, preserve these conventions from the examples:

- Keep the existing edit modal as the primary state
- Make History an optional in-modal transition to a read-only timeline
- Keep the top-right X as the only modal dismissal control
- Use an inline historical-correction warning before saving a changed purchase date or cost
- Preserve original values visibly in the history state
- Do not add notes fields, stacked confirmation dialogs, or redundant footer Cancel buttons
- Separate edit, history, and confirmation states into clearly labelled panels

## Responsive translation

The supplied assets are normally mobile-first. Preserve their task order and visual intent on mobile, then adapt the same flow for larger viewports; do not simply scale a mobile panel up.

- Mobile portrait prioritizes a focused, single-column task flow with the reference's content order.
- Mobile landscape uses width to reduce avoidable vertical stacking while preserving touch targets and the same state sequence.
- Tablet portrait remains a readable progression of the mobile flow; tablet landscape may use columns where that helps scanning or comparison.
- Desktop uses the available shell and content measure intentionally, placing related information side by side only when that makes the underlying task easier to complete or review.
- Every orientation must depict the same requested flow and product rules, but its composition may differ. Do not relabel a duplicate composition as another breakpoint.

## Existing shell and Inventory rules

- Preserve the current navigation bar exactly in spirit and structure. Do not invent a replacement sidebar, top nav, or alternate navigation treatment for a screen sheet.
- Preserve the current title-bar connectivity treatment, including the Wi-Fi icon and Online/Offline status language.
- On Inventory, show one Add item action only. Do not place a second Add item button in the page title and rapid-entry form at the same time.
- The persistent rapid-entry form is the primary Add item action. It should show Item code focus, the preserved purchase date, cleared code and price fields, and the inline ready-for-next-item confirmation.
- On mobile, use the current compact layout rather than expanding the form or introducing a new mobile interaction pattern.
- Mobile portrait and landscape must be visibly different compositions: portrait keeps the current single-column compact flow; landscape uses the available width to place rapid-entry fields in one row and keeps toolbar actions grouped without increasing control count.
- Tablet portrait and landscape must also differ: portrait prioritizes vertical reading order, while landscape may place the rapid-entry form and stock list side by side.
- Keep Search, Status, Import, and Export below the rapid-entry area, using the existing compact control proportions and ordering.

## Workflow

1. Identify the requested redesign region, product task, and states the user needs to compare. Ask only if this boundary is ambiguous.
2. Inspect the bundled reference assets as a UI-flow source, then inspect the corresponding current app page/component and any relevant project design guidance.
3. Record the boundary mentally before composing: reference-led region versus current-app context. Keep the latter as-is.
4. Create three standalone files by default: `<name>-desktop.html`, `<name>-tablet.html`, and `<name>-mobile.html`. Keep each file self-contained.
5. In the tablet file, include clearly labelled portrait and landscape screen sections. In the mobile file, include clearly labelled portrait and landscape screen sections. The desktop file needs only the desktop treatment.
6. Recreate the preserved shell/context from the current app and the redesign region from the reference-led flow. Keep the current navigation and Wi-Fi connectivity treatment visible in every relevant shell unless the user explicitly scopes them into the redesign.
7. On Inventory, render one Add item action inside the persistent rapid-entry form. Do not add a duplicate page-header Add item action.
8. For repeated data-entry workflows, make the repeated action the visual priority: Item code is focused, purchase date is preserved, code and price are empty for the next item, and the inline ready-for-next-item confirmation is visible.
9. Use the responsive translation rules to make each breakpoint composition intentional. Do not duplicate a portrait section and merely relabel it as landscape.
10. Open each generated HTML file locally when browser tooling is available and visually check both orientations for tablet and mobile.
11. Report all three artifact paths, the states represented, and which surrounding app components were deliberately preserved. Stop before production implementation unless explicitly authorized.

## Quality checklist

- The file opens without a build step or network dependency
- Exactly three files are produced by default: desktop, tablet, and mobile
- The first screen makes the primary task obvious
- Existing navigation, Wi-Fi connectivity icon/status, and current shell styling are preserved
- The requested region follows the bundled reference asset's task flow, content hierarchy, and state sequence
- Components outside the requested redesign scope remain recognizable as their current-app counterparts
- Inventory has one Add item action, not two
- The rapid-entry form is the visual priority and shows the reset-after-save state
- Desktop layout is composed for a wide shell with an intentional content measure
- Tablet portrait and landscape layouts both remain readable and use the extra width meaningfully
- Mobile portrait and landscape layouts both remain readable without horizontal overflow
- Orientation changes preserve reading order, action priority, and modal clarity
- Mobile portrait and landscape are compositionally distinct, not duplicate screenshots
- Tablet portrait and landscape are compositionally distinct, not duplicate screenshots
- Controls are touch-sized and labels are visible
- State changes are represented as separate visual panels, not hidden behind JavaScript
- Colors remain neutral except for restrained semantic accents and warnings
- No gradients, glows, emoji decoration, placeholder claims, or invented product features
- Existing product rules are reflected accurately in copy and modal states
