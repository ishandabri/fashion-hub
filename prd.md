# Product Requirements Document

## Product

**Fashion Hub / Store Manager** is a mobile-first PWA for a small Indian clothing retail store. It records daily sales, tracks individual clothing inventory, calculates P&L, and explains inventory health. It is not a full ERP, POS, or billing system.

## Primary users and outcome

The primary user is a nontechnical shop owner using one secure shared shop login across multiple devices. The app must make daily entry take seconds while preserving accurate historical accounting.

## Scope

### Primary pages

1. **Dashboard** — current-month P&L, trends, comparisons, and inventory ageing.
2. **Entries** — Sales and Expenses tabs.
3. **Inventory** — item-level stock, sale-date corrections, sale-reversal events, and ageing.

Secondary settings, profile, and administration may use dialogs, drawers, or secondary routes.

### Daily sales

One total revenue amount per date. Fields: date and amount. Allow explicit zero-sales days, editing, viewing, correction, and confirmed deletion. Daily sales are independent revenue inputs and must never be generated from inventory sale events.

### Expenses

Record each expense when it occurs with date, description, and amount on an accrual basis. There are no recurring-expense rules or expense categories in the app; the shop owner enters every expense manually. Support edit, delete with confirmation, and monthly totals.

### Inventory

Every physical item has a unique item code containing no whitespace, purchase date, and purchase cost. Item codes are case-insensitive: whitespace is removed before validation, storage, uniqueness checks, and search so speech-to-text or pasted spaces cannot create a different code. Do not add notes, quantity, selling price, product metadata, or categories in v1.

During normalization migration, legacy collisions are repaired without merging records: the earliest-created item keeps the normalized base code and later items receive deterministic `-2`, `-3`, and higher suffixes. Item IDs, events, purchase revisions, and prices remain unchanged, and each rename is audited.

Statuses are `IN_STOCK` and `SOLD`, backed by an immutable event history. Inventory actions use `PURCHASED`, `SOLD`, `SALE_REVERSED`, `CORRECTION`, and `SALE_DATE_CORRECTION`.

Mark sold requires a per-item inline confirmation: the first tap arms a five-second success-colored button with a draining progress bar, the next tap after a 300 ms guard confirms, and expiry cancels without saving. Confirmations run independently per item and clear on filter/search changes or offline state. Saving disables sale buttons; success refreshes inventory and reports, while failure leaves the item retryable. The single Reverse sale action requires a reason, validates chronology, restores stock, reverses COGS in the reversal month, and preserves the original sale event. Daily sales are never changed automatically; any revenue correction is entered separately in Daily Sales.

Sell and Reverse sale API requests require the item's current `expected_version`. Each action changes item state and appends its event atomically; stale or competing requests return HTTP 409 without adding an event. The legacy sale-date correction endpoint remains supported, requires `expected_version` and explicit `confirm_historical_correction: true`, and preserves the original sale event. Successful inventory action responses include the effective current `sale_date`. History APIs serialize recorded timestamps as UTC; history views display them in Asia/Kolkata, including timestamps read from legacy SQLite rows.

New inventory is entered manually.

Inventory purchase date, cost, and current sale-date corrections require explicit confirmation. The original purchase and sale values remain immutable in revision and event history, and confirmed corrections intentionally restate affected historical reports. Existing items receive a baseline revision from their current stored values during migration. The existing inventory edit dialog provides a read-only full History view.

Inventory entries can be archived from the existing edit dialog. Archival removes the item from active inventory and reports while preserving the item, event history, purchase revisions, and audit record. Sales and expenses use the same single-modal edit workflow; destructive confirmations remain inline rather than opening a second confirmation modal.

Manual inventory entry is optimized for repeated batch entry using the existing fields: item-code Next moves to purchase price, and price Done/Enter submits the item. The purchase date remains after save while code and price clear and focus returns to item code. Manual purchase prices are positive whole rupees only; paise remain an internal integer-paise representation.

Sales and expenses expose field-level audit History from their edit dialogs and provide Active/Archived list filters. Archived entries remain excluded from active reports and open as read-only History views.

Inventory listing supports debounced server-side partial search by normalized item code: the query matches anywhere in the code, including a suffix such as the last four digits. The backend uses cursor-based continuation internally; the UI has no page controls and appends results as the user approaches the end of the list.

## Accounting rules

All money is INR. Store monetary values as integer paise. Use backend-derived reports as the authority; never store calculated monthly profit as authoritative.

- Monthly sales = daily sales totals in the month.
- Monthly purchases = purchase costs for items purchased in the month.
- Monthly COGS = item costs sold in the month minus item costs reversed in the month.
- Gross profit = sales − COGS.
- Operating expenses = manually entered expenses.
- Net operating profit = gross profit − operating expenses.
- Gross margin = gross profit / sales × 100.
- Operating margin = net operating profit / sales × 100.
- Closing inventory = purchase cost of items owned and unsold at month end, based on historical state.
- Reconciliation: opening inventory + purchases − COGS = closing inventory, with warnings for exceptions.

Purchase and valuation reports read the latest immutable purchase revision for each item. Corrected purchase dates are used as the effective purchase date for historical stock valuation. Reversed inventory affects the reversal period. A February sale and March reversal produce positive February COGS and negative March COGS; March closing inventory increases. Revenue refunds remain a separate daily-sales correction because inventory has no selling price or item-level revenue link.

## Dashboard requirements

Default to the current calendar month in Asia/Kolkata with month/year selection in the Dashboard header, right-aligned beside the page title. The minimal dashboard summary shows Sales and Net Operating Profit KPI cards, followed by a compact visual of inventory-ageing values in four buckets: 0–90, 91–180, 181–270, and 271+ days. Do not show an unsold-item KPI or a separate ageing attention panel.

Also show a monthly P&L statement, a provisional indicator for the current month, and expandable detailed reports. The 12-month P&L report uses a compact vertical net-operating-profit bar chart; expense breakdown and reconciliation remain below it. Inventory ageing is shown once above the P&L statement. Explicit zero-sales entries remain available when the shop owner knows a day had no sales; unrecorded dates are not treated as zero.

## INR formatting

Dashboard amounts use a dashboard-only compact display rule: whole rupees at or below ₹1,000, and exactly two decimal places with Indian units above ₹1,000 (for example, ₹1,010 displays as ₹1.01K). Inputs remain whole rupees; paise are only an internal representation.

Create shared exact-value utilities: `formatINR`, `formatCompactINR`, `formatPercentage`, and `formatIndianNumber`. Display with `Intl.NumberFormat("en-IN")`, rupee symbol, Indian digit grouping, and zero decimal places. Compact units are K, L, and Cr only, with safe boundary promotion and correct handling of zero, negatives, nulls, invalid values, and large amounts.

## Technical architecture

Frontend: React, strict TypeScript, Vite, Tailwind CSS, shadcn/ui, React Router, TanStack Query, React Hook Form, Zod, Recharts with shadcn chart components, date-fns, and vite-plugin-pwa.

Backend: Python 3.12+, FastAPI, Pydantic v2, SQLAlchemy 2, Alembic, SQLite, Uvicorn, and integer paise storage.

Infrastructure: Docker, Docker Compose, ARM64-compatible images, one API container and one frontend/reverse-proxy container where practical, persistent database storage, HTTPS-capable reverse proxy, health checks, environment configuration, and Raspberry Pi 4 / 4GB RAM compatibility.

## Data model

Use UUID-backed tables for `users`, `daily_sales`, `inventory_items`, inventory events, manually entered expenses, and audit logs. Expenses have no category field or category table. Recurring-expense tables and APIs are removed; no recurring-expense data is part of the product. Enforce foreign keys, WAL mode, busy timeout, indexes, transactional writes, normalized case-insensitive item codes, versioning, and complete audit history. Store UTC timestamps and separate ISO business dates.

## API surface

Prefix REST endpoints with `/api/v1`. Include secure auth endpoints, CRUD for sales and manually entered expenses, inventory CRUD and event actions, and report endpoints. Do not expose recurring-expense or inventory/P&L export endpoints. Use Pydantic schemas, pagination, filtering, sorting, structured errors, status codes, backend validation, and optimistic concurrency.

## Security

### Reminders

The authenticated PWA may opt each device into web push from the top-bar bell. Enabled devices receive a reminder after 21:00 on non-Sundays when no daily-sales record exists (including an explicit zero), and a monthly-expense reminder at 20:00 on the last Monday. The Raspberry Pi dispatcher catches up after downtime and records delivery idempotently.

Use Argon2id or equivalent password hashing, secure HTTP-only SameSite cookies, CSRF protection, login rate limiting, HTTPS in production, strict CORS, security headers, one-year absolute server-side session expiry, logout, safe upload validation and size limits, parameterized queries, environment secrets, no frontend secrets, no debug endpoints, and safe errors without stack traces. Never expose SQLite directly.

## PWA and offline behavior

Use vite-plugin-pwa with Store Manager / Store naming, standalone display, theme/background colors, 192×192, 512×512, and maskable icons. Cache static assets only. Financial APIs remain online-only in v1. When offline, show a text-only warning, disable writes, never fake success, and retry reads after reconnection. On touch/mobile browsers, interactive form controls render at a minimum of 16 CSS pixels to prevent focus zoom; native date/month controls must remain within their containing sections. The PWA performs one service-worker update check on page load/app open and once when a suspended installed PWA returns to the foreground. A ready update activates and reloads immediately; no periodic polling or manual cache-clearing is required. Releases use annotated SemVer Git tags and expose the running frontend/API version, Git revision, and UTC build time through authenticated diagnostics. Codex manages tags for authorized deployments. PWA update failures are logged silently through the authenticated API and retained in rotated container logs without financial or form data.

## Deployment and recovery

Provide backend and frontend Dockerfiles, `docker-compose.yml`, `.env.example`, `.dockerignore`, and README instructions. Target Raspberry Pi 4 ARM64, nonroot containers where practical, restart policies, health checks, structured logs, persistent storage, LAN access, and secure remote access through an existing VPN or tunnel.

SQLite is the system of record. Implement safe daily online backups, retain 30 days, store outside the active database directory, support NAS/external storage, log outcomes, verify integrity, document restore, and test restoration.

## Testing and acceptance

Use pytest/FastAPI TestClient/database integration tests, Vitest/React Testing Library, and Playwright. Cover purchases, sales, reversals, backdating, expense versions, historical valuation/ageing, zero sales, negative profit, duplicate codes/events, chronology, reconciliation, currency boundaries, concurrency, imports, corrections, mobile navigation, validation, loading/empty/error states, responsive layouts, and keyboard accessibility.

The product is complete only when daily sales take seconds, inventory and events are accurate, historical reports remain correct, INR formatting is exact, the PWA installs on supported mobile devices, the app runs in Docker on Raspberry Pi ARM64, financial data is protected, backups work, and setup/deployment/restore documentation is complete.

## Change log

- Product specification incorporated from the clothing-store P&L and inventory PWA brief.
- Final icon decision: shadcn-compatible icons only.
- Inventory archived items now have an Archived filter and reversible restore flow.
- Inventory Status includes Archived; sold items cannot be archived.
- Inventory cards show only the current sale date for sold items. Inventory History is oldest recorded first and includes archive and restore actions with recorded timestamps.


### PWA updates and recovery

Each frontend release is precached in a release-specific cache. A worker activates only after every precache asset downloads successfully, so failed or interrupted installs leave the active worker and its assets in place. The new worker claims clients only after readiness, then removes obsolete app caches, including the legacy `fashion-hub-static-v1` cache. Navigations are served from the active release's cached app shell, including direct routes such as `/dashboard` while offline. Financial API requests remain network-only and writes remain unavailable offline.

The app checks for updates on launch and once when a suspended app returns to the foreground. A fully installed update activates automatically and a single controller-change handler reloads clients. Update registration, check, and activation failures continue to be reported silently through the authenticated client-events endpoint using its existing event types and sanitized messages. Initial script, lazy import, and rendering failures show a startup fallback. A likely app-file loading failure triggers at most one automatic reload per session. If it persists, the fallback offers Retry without looping.
