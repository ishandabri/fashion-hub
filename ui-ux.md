# UI/UX Guidelines

## Experience goal

Inventory cards always show purchase date and cost; only sold cards show a sale date. History states “Oldest recorded first” and includes Archived and Restored entries with recorded times.

Make daily work fast and obvious for a nontechnical shop owner. The interface should feel calm, lightweight, and trustworthy while making financial state and inventory health easy to understand.

Dashboard hierarchy: keep the month control right-aligned in the Dashboard title row; show only Sales and Operating profit KPI cards, followed by inventory ageing (0–90, 91–180, 181–270, and 271+ days) and the 12-month P&L chart. Keep the Monthly P&L table, expense breakdown, and reconciliation behind the existing detailed-reports disclosure. Do not show an unsold-items KPI or a separate ageing attention panel.

Dashboard currency display is whole rupees through ₹1,000, then two-decimal Indian compact notation (K, L, Cr); the current-month Operating profit card also shows operating margin and provisional status.

Legacy inventory-code collisions are repaired deterministically during migration; the original item remains the same record, while later duplicates receive a numeric suffix that may differ from the physical label.

## Navigation

The shop login persists for one year per device unless the owner logs out or the server session is revoked. Financial API responses remain online-only; persistence is provided by the secure session cookie, not browser storage.

- Mobile: fixed bottom navigation with Dashboard, Entries, and Inventory.
- Desktop: compact sidebar or top navigation.
- Use icon plus label, visible active state, safe-area padding, and minimum 44px touch targets.
- Keep content clear of the fixed mobile navigation.
- Settings, profile, and administration belong in secondary routes, dialogs, drawers, or a settings menu.

## Core flows

- Daily sales: date and total amount; default to today in Asia/Kolkata; one record per date; edit existing dates instead of duplicating.
- Inventory: rapid three-field item entry; preserve the last purchase date after save; never repeat purchase price automatically. Item codes contain no whitespace and are case-insensitive; remove whitespace from speech or pasted input before validation. Use the keyboard loop `item code → Next → whole-rupee price → Done/Enter`; save without requiring the user to tap the Add item button, then clear code and price and focus item code again.
- Inventory search: place an item-code search field at the top of the page, search as typed with a short debounce, show anywhere-in-code matches from the server (including suffixes such as the last four digits), and append additional records automatically as the user scrolls. Use loading, empty, no-match, and error states.
- Inventory toolbar: keep Search and Status together in one desktop row. When Sold is selected, show optional inclusive Sold from and To date fields; clear them when leaving Sold.
- Mark sold: first tap arms that item?s success-colored Confirm sale button with a five-second draining progress bar; a second tap after 300 ms confirms. Expiry cancels without saving. Other items count down independently. Filter/search changes or offline state cancel pending confirmations. Show Saving while the request is pending, then remove the sold row from In stock or update its Sold status under All. Errors leave the row retryable. Never create revenue automatically.
- Edit inventory: keep the existing modal and add a History action. History replaces the modal body and returns to the draft. Changing purchase date, cost, or the current sale date requires a compact inline confirmation warning because it can restate an earlier report; the original record remains visible in History. Archive is confirmed inline and preserves the item history.
- Inventory action requests use the displayed item version so stale edits can be explained and retried. Keep the explicit confirmation step for every historical sale-date correction, including the retained legacy API flow. Display recorded times in Asia/Kolkata in both inventory history and sales/expense audit history; dates remain business dates.
- Edit sales and expenses: use one focused edit modal. Delete confirmations stay inside that modal instead of opening a second dialog.
- Entry History: Sales and expenses show field-level audit changes in a read-only History view. Archived entries are available through an Archived filter and open directly in read-only History.
- Reverse sale: use one confirmed action for sold items, require a reason, restore the item to stock, update COGS for the reversal date, and explain that Daily Sales revenue must be corrected separately when applicable.
- Expenses: use tabs for Sales and Expenses. Each expense is entered manually with date, description, and amount; categories and recurring-expense setup do not exist.
- Entries responsive layout: reuse the Inventory workspace pattern. Below 521px, stack the entry form and records; between 521px and 899px, compact the form into a responsive grid (including landscape); from 900px upward, use a two-column workspace with a readable sticky entry form and flexible records/results column. Sales report month is independent from the date currently being entered.

## Responsive behavior

- Design and validate mobile first, then enhance for desktop.
- Use compact item cards or responsive tables on mobile; avoid horizontal scrolling.
- Keep desktop forms readable with a shared form max width of 560px.
- Preserve content hierarchy when grids and tables collapse.
- Keep the 12-month P&L chart at a compact fixed height with abbreviated month labels and exact values available on interaction; it must not require horizontal scrolling.
- Respect iOS safe areas, viewport behavior, touch targets, keyboard navigation, and visible focus.
- Keep interactive form controls at least 16 CSS pixels on touch/mobile browsers to prevent focus zoom; keep native date/month controls inside their cards and dialogs.

## PWA behavior

The top bar includes a notification bell. It requests notification permission and toggles push for the current device; supported/denied states are explained inline. Reminder taps open Entries on the relevant tab.

- Installable manifest with Store Manager / Store naming, standalone display, theme and background colors, 192px, 512px, and maskable icons.
- Cache static application assets where appropriate.
- Do not cache authenticated financial API responses for offline use.
- Show a text-only offline warning; disable writes offline and never claim a save succeeded.
- Retry reads when connectivity returns.

On each page load or installed-PWA launch, and once when a suspended installed PWA returns to the foreground, check for a new service-worker release and automatically reload when one is ready. Do not poll periodically or require the shop owner to clear site data. Keep release details out of the primary UI; provide them only through the authenticated, unlinked diagnostics route.

PWA registration, update-check, and activation failures must not be shown to the shop owner. Report only sanitized release/build diagnostics to the authenticated logging endpoint; discard telemetry failures silently.

## States and accessibility

Every data-driven view needs loading, empty, error, success, and provisional-data states. Destructive actions require confirmation. Warnings must be non-blocking unless the action is unsafe. Use accessible labels, semantic controls, keyboard support, clear validation, and color-independent status communication.

Modal dialogs use the top-right X as their only dismissal control; never add a redundant footer Cancel button. Keep meaningful actions such as Save, Delete, Retry, and Back to edit visible. Inventory History is a read-only timeline showing purchase, sale, sale-date correction, and reversal events; corrections show previous and new dates and have no notes field. Recorded event and audit times are shown in Asia/Kolkata.

Inventory View offers Active and Archived. Archived items open directly in read-only History; Restore is confirmed inline and returns the item to active inventory and reports.
Inventory uses one Status selector with In stock, All, Sold, and Archived options. Sold records cannot be archived.

### PWA loading and offline recovery

An installed release opens its cached app shell for direct navigations, including `/dashboard`, even without a connection. The offline warning explains that financial data and writes need connectivity. App updates download into a separate release cache and become active only when complete, preserving the previous app if an install is interrupted. When the new worker activates, it removes prior release caches, including the existing shared cache. The app checks on launch and once on foreground return, applies ready updates automatically, and reloads once on controller change.

If startup scripts or a lazy page fail, show a clear recovery screen. Attempt one automatic reload for a likely update-related loading failure per session. If that attempt does not resolve the issue, show Retry and avoid another automatic loop. Update failure reporting remains silent and excludes financial and form data.
