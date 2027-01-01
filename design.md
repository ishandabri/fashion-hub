# Design System

## Direction

Inventory History is an oldest-recorded-first timeline. Archive and restore appear as timestamp-only entries; current cards do not retain a stale sale date after reversal.

Dashboard chart direction: calm, exact, and practical, grounded in paper-ledger bookkeeping with restrained ink and red for losses. The 12-month P&L chart is the primary visual moment; its rupee figures use tabular numerals at 12px with at least 8px clearance from bars and 14px clearance below negative bars. Keep the existing 176px chart height and 16px card padding so the figures remain readable on phones without expanding the dashboard.

Minimal, light, neutral, content-first, and editorial. Use whitespace, subtle grey borders, clean cards, minimal shadows, neutral text, and one restrained primary accent. Do not use gradients, glassmorphism, or decorative clutter.

Dashboard visual rule: right-align the compact month control in the title row, then use two summary KPI cards, a compact four-cell inventory-ageing value strip (0–90, 91–180, 181–270, 271+ days), and a fixed-height vertical bar chart for the 12-month net-operating-profit trend. Reuse semantic financial tokens for chart states and keep all visualizations compact on mobile.

Dashboard amount display uses whole rupees through ₹1,000 and two-decimal Indian compact units above ₹1,000; the ageing strip uses neutral, warning, and negative semantic bars by age.

Inventory-code normalization repairs legacy collisions by suffixing later-created records (`-2`, `-3`, and so on) while preserving the original item record and history.

## Foundation

Authentication uses an opaque server-side session with a one-year absolute lifetime. The session cookie is HTTP-only and the paired CSRF cookie remains available to the client for request protection; production cookies are Secure and SameSite=Lax.

Push reminders use the restrained top-bar bell beside Wi-Fi status; no separate settings page is added for this opt-in control.

Inventory correction history uses the existing edit dialog. Sales and expense edit dialogs use the same History replacement pattern with field-level audit changes. Every expense is entered manually with date, description, and amount; categories and recurring expenses are not supported. A compact History action replaces the dialog body with a read-only timeline of purchases, sales, sale-date corrections, and reversals; corrections show previous and new dates and preserve the original records. History APIs return recorded timestamps as explicit UTC values, and both history views render those timestamps in Asia/Kolkata. Saving changed purchase or sale details is one atomic edit with a clear inline historical-report warning. Inventory archival, sales deletion, and expense deletion are confirmed inline in their existing edit modal. Modal dismissal uses only the top-right X; Back to edit is in-modal navigation.

Mark sold uses independent per-item five-second inline confirmation timers with a draining progress bar and 300 ms repeat-tap guard; expiry cancels without a request. Sell and Reverse sale requests carry the item's `expected_version`; the backend conditionally updates the active item's status/version and writes the corresponding event in one transaction. Stale requests return HTTP 409 without an event. The retained legacy sale-date correction endpoint requires explicit confirmation and optimistic concurrency. Successful inventory update and action responses include the corrected effective `sale_date`.

- Component system: shadcn/ui only.
- Icons: shadcn-compatible icons only.
- Typography: clean system font or Inter.
- Product form: mobile-first progressive web app.
- Mobile form controls: render interactive inputs, selects, and textareas at a minimum of 16 CSS pixels; labels may use the compact body scale.
- Financial figures: tabular numerals.
- Inventory entry uses a rapid keyboard loop: item code Next focuses purchase price, and purchase price Done/Enter submits. Purchase price is a positive whole-rupee numeric field; paise are never entered in the UI.
- Item codes have no whitespace and are case-insensitive. Remove all whitespace before validation and preserve only the whitespace-free code; case-folded values drive duplicate and anywhere-in-code search matching.
- Wider-screen report filters use fixed contextual widths rather than stretching across the records panel; mobile filters remain full-width or equal-column controls for touch usability.

## Semantic tokens

Define all colors through CSS variables and Tailwind theme tokens. Required tokens include `background`, `foreground`, `card`, `card-foreground`, `popover`, `popover-foreground`, `primary`, `primary-foreground`, `secondary`, `secondary-foreground`, `muted`, `muted-foreground`, `accent`, `accent-foreground`, `destructive`, `border`, `input`, `ring`, `chart-1` through `chart-5`, and `radius`.

Financial tokens: `financial-positive`, `financial-negative`, `financial-warning`, and `financial-neutral`.

Never hardcode component-level hex colors.

## Layout tokens

- `page-container`: max-width 1280px, centered.
- `form-container`: max-width 560px.
- `dialog-container`: responsive, max-width 480px.
- `table-container`: full available width.
- Mobile content padding: 16px.
- Desktop content padding: 24px.
- Section gap: 24px.
- Card gap: 16px.

## Type scale

- Page title: 24px semibold.
- Section title: 18px semibold.
- Card title: 14px medium.
- KPI value: 24–30px semibold.
- Body: 14px.
- Helper text: 12px.
- Table values: 14px.

## Shared components

Build and reuse `AppLayout`, `PageHeader`, `PageContainer`, `FormField`, `CurrencyInput`, `DateField`, `SearchField`, `ConfirmDialog`, `KpiCard`, `CurrencyDisplay`, `MonthSelector`, `EmptyState`, `LoadingState`, `ErrorState`, `StatusBadge`, `ResponsiveDataTable`, and `InventoryAgeBadge`.

Use shadcn primitives such as Button, Card, Input, Label, Select, Tabs, Dialog, AlertDialog, Sheet, Popover, Calendar, Table, Badge, Separator, Skeleton, Sonner, DropdownMenu, Tooltip, and Chart where appropriate.

## Release diagnostics

Build metadata is not shown in the primary UI. An authenticated, unlinked diagnostics route may show the current frontend/API release version, Git revision, UTC build time, and service-worker state for support.

Archived inventory uses the existing quiet filter and History modal pattern; Restore is the only state-changing action and is confirmed inline.
Use the existing Status control for Archived rather than adding a second View selector; sold records have no Archive action. Sold-only date range fields filter effective sale dates and are cleared when leaving Sold.


## PWA release and recovery behavior

Service workers use a cache unique to each built release and complete the full asset download before activation. A failed download is discarded while the active cache remains available. Once a replacement activates, it claims open clients and removes older release caches and the legacy `fashion-hub-static-v1` cache. Navigations, including `/dashboard`, use the verified active app shell offline. Financial API requests are network-only.

Automatic update checks run at launch and once on foreground resume. The worker activates a fully installed update automatically, and one controller-change handler reloads the page. Startup script failures and app-level import/render errors receive one automatic recovery reload per session. A repeated failure presents a Retry action. Update failures remain invisible to the user and use the existing authenticated diagnostic event endpoint.
