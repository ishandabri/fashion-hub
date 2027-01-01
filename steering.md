# Steering

This document records project-wide decisions. Update it when a decision changes.

Inventory cards show only the current sale date for sold items. History is oldest recorded first and includes Archived and Restored audit actions.

| Area | Decision |
| --- | --- |
| Product | A simple clothing-store P&L and inventory manager; not a POS, ERP, or billing system |
| Primary navigation | Exactly Dashboard, Entries, and Inventory |
| Product form | Mobile-first progressive web app, enhanced for desktop |
| Mobile form controls | Interactive inputs, selects, and textareas use at least 16 CSS pixels on touch/mobile browsers; native date/month controls remain contained within their layout |
| UI system | shadcn/ui only, with reusable primitives and semantic tokens |
| Icons | shadcn-compatible icons only; no alternate icon library |
| Theme | Minimal light theme using a neutral shadcn palette and one restrained accent |
| Financial precision | Store money as integer paise; use exact calculations throughout |
| Inventory codes | Codes contain no whitespace and are case-insensitive; remove all whitespace before storage, uniqueness checks, and anywhere-match search to accommodate speech input and suffix lookups |
| Inventory code migration | Legacy normalized-code collisions keep the earliest-created item as the base code; later records receive deterministic numeric suffixes and an audit entry, never merge or delete history |
| Rapid inventory entry | Existing fields support code Next → whole-rupee price Done/Enter → save; retain date, clear code/price, and refocus code after success |
| Business timezone | Asia/Kolkata dates; UTC timestamps |
| Backend | FastAPI, Pydantic v2, SQLAlchemy 2, Alembic, SQLite, Uvicorn |
| Frontend | React, strict TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, React Hook Form, Zod, Recharts, date-fns, vite-plugin-pwa |
| Deployment | Docker and Docker Compose on Raspberry Pi 4 ARM64; persistent SQLite volume or bind mount |
| Authentication | One shared shop account for v1 with secure HTTP-only session cookies and a one-year absolute server-side session lifetime |
| Offline mode | Cache static assets only; financial data entry is online-only in v1 |
| PWA updates | Check once on page load/app open and once on suspended-app resume; automatically activate and reload a ready release; no periodic polling |
| Release identity | Annotated SemVer Git tags; build metadata includes version, Git revision, and UTC build time |
| Release ownership | Codex selects, creates, pushes, and deploys tags only for authorized releases; major bumps require user confirmation |
| Deployment rollback | Build failures leave running containers untouched; automatic code rollback is allowed only when no migration files changed; no pre-migration backup is taken |
| Client diagnostics logging | PWA update failures are silently logged through the authenticated API to rotated container stdout logs; no financial data is accepted |
| Diagnostics | Authenticated, unlinked `/diagnostics` route for frontend/API build identity and service-worker state |
| Python environment | Use local `venv` for Python development; do not nest it in production containers by default |
| Documentation | Keep PRD, UX, design, steering, and agent guidance current as the app evolves |
| Dashboard hierarchy | Right-aligned month control in the title row; minimal summary with Sales and Operating profit cards, one inventory-ageing visual using 0–90, 91–180, 181–270, and 271+ day buckets, the 12-month chart, and expandable detailed reports; no unsold-item KPI or ageing attention panel |
| Dashboard currency display | Dashboard amounts at or below ₹1,000 show whole rupees; amounts above ₹1,000 show two decimals with Indian K/L/Cr units, while chart axes remain compact |
| Expense entry | Entries has only Sales and Expenses tabs; every expense is entered manually with date, description, and amount. Expense categories and recurring expenses are removed from the product and API. |
| Inventory corrections | Purchase date/cost/sale-date corrections require confirmation, append immutable purchase/event history, restate affected reports, save together with other inventory edits, and are viewed through History in the existing edit dialog |
| Inventory sale confirmation | Each item has an independent five-second inline Mark sold confirmation with a draining progress bar and 300 ms repeat-tap guard; expiry cancels without saving. Filter/search changes and offline state clear pending confirmations. |
| Inventory action concurrency | Sell and Reverse sale require `expected_version`; state changes and events commit atomically, and stale actions return HTTP 409 without history entries. Legacy sale-date corrections require explicit confirmation and a current version. |
| History timestamps | APIs serialize recorded timestamps with an explicit UTC offset, including legacy SQLite values; inventory and entry history display Asia/Kolkata local time. |
| Inventory sale reversal | Inventory has one Reverse sale action with a required reason; it restores stock and reverses COGS in the reversal month. Daily sales revenue remains a separate manual correction. |
| Edit modal workflow | Inventory, sales, and expenses use one focused edit modal. Historical, archive, and delete confirmations stay inline; no stacked confirmation modal is opened |
| Entry history | Sales and expense edit modals expose field-level audit History and Archived filters. Archived entries are read-only History views |
| Modal dismissal | The top-right X is the only modal dismissal control; do not add redundant Cancel buttons. Back to edit is allowed only as in-modal navigation. |
| Inventory restore | Archived inventory is read-only; inline restore preserves history and reactivates reports |
| Inventory archival safety | Archived is a Status filter; only in-stock inventory can be archived, while sold entries remain active for financial history |
| Reminders | Opt-in web push via the top-bar bell; all enabled devices receive a 21:00 non-Sunday missing-sales reminder and an always-sent 20:00 last-Monday monthly-expense reminder. Pi catch-up is idempotent after downtime. |

## Explicit non-goals

- No manual monthly purchase or closing-stock entry.
- No item-level selling price or quantity field.
- No product category, size, colour, brand, supplier, or selling-price fields in v1.
- No Redis, Celery, PostgreSQL, external authentication service, microservices, or paid dependency.
- No complex offline synchronization.

| PWA release cache | Each worker fully downloads its immutable release asset set before activation; failed installs preserve the current release. Navigations use that release's cached app shell, APIs are network-only, and old caches are removed after activation, including `fashion-hub-static-v1`. |
| PWA recovery | One controller-change reload follows automatic activation. Startup and render/import failures get one automatic reload per session, then a visible Retry action. Silent authenticated update-failure logging keeps the existing event types. |
