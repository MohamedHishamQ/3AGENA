# Assumptions — عجينة (Agina) POS

This file documents assumptions made during development where the specification was unclear or options were chosen, in accordance with Section 0, Rule 4 of the SOP.

## Phase A: Foundation

1. **Font bundling**: Cairo and Lalezar fonts are referenced locally in `assets/fonts/` for true offline-first capability. System fallbacks (`sans-serif`, Arial) are active if font files are pending download.
2. **Database location**: SQLite database is stored in Electron's standard user data directory (`app.getPath('userData')/agina-pos.db`) to ensure write permissions and smooth upgrades.
3. **Table creation sequence**: `suppliers` table is created before `materials` table in `001_init.sql` to satisfy the foreign key reference from `materials.supplier_id` to `suppliers.id`.
4. **Tailwind CSS v4 with logical properties**: Using `@tailwindcss/vite` with `@theme` token definitions (`--color-brand-yellow: #FFC20E`, `--color-brand-maroon: #B21F24`, `--color-brand-brown: #71330F`).
5. **Brand colors sampled from logo**:
   - `--brand-yellow`: `#FFC20E` (warm gold/yellow background)
   - `--brand-maroon`: `#B21F24` (deep maroon typography)
   - `--brand-brown`: `#71330F` (bracket borders and ornamentals)
   - `--cream`: `#FFF4D8` (soft surface background)
6. **Electron Security**:
   - `contextIsolation: true`
   - `nodeIntegration: false`
   - `sandbox: true` (safe because `better-sqlite3` runs only in the Electron main process, so renderer sandboxing does not affect it)
   - Preload script exposes a typed, domain-partitioned API bridge (`window.api`).

## Phase D: POS & Orders Core

1. **Pricing settings as source of truth**: Tax/VAT, service charge, and rounding are always read from the `settings` table inside the order service (`getPricingDefaults`); the UI only passes the delivery fee, discount, and lines. This guarantees the owner's settings cannot be bypassed from the cashier screen.
2. **Customer contact on orders**: Migration `002_phase_d.sql` adds `customer_name` / `customer_phone` snapshot columns to `orders` so delivery orders keep contact details even before a customer record is auto created.
3. **Chest day number**: `daily_number` is computed as `MAX(daily_number) + 1` for the current SQL date, so it resets naturally each calendar day.
4. **Combos on POS**: A combo is shown on a dedicated "عروض" tab and is added as a single line with `item_id = null` (fixed-price bundle, like the SOP's simplified model).
5. **Discount permission**: Cashiers may apply a percent discount only up to `users.max_discount_percent` (default set at user creation). Beyond the limit, the modal demands a manager/owner selection + PIN (`users.authenticate` is called in the main process so the check is enforced server-side in behavior, not only in UI).
6. **Draft persistence**: The active (unpaid) order panel state is saved to the `settings` table under `crash_draft_order` (debounced 600 ms) and restored on app start. Cleared on successful payment, hold, or explicit clear. Held orders live in the real `orders` table with status `held`.
7. **Delivery fee default**: When the cashier picks nothing, delivery fee falls back to the `default_delivery_fee` setting; picking a zone sets its fee.
8. **Late payment / open tabs**: Kitchen-status board and pay-later flows arrive in Phase F; Phase D covers pay-now, hold/resume, and re-save of held orders (including lines, table, delivery info and totals recalculation).
9. **Order updates only for open/held**: `OrderService.updateOrder` refuses to modify `paid`, `voided`, or refunded orders.


## Phase E: Printing & Receipts
1. **Printing never blocks the till (SOP 10.4)**: every print is queued in `print_jobs` and processed asynchronously by `PrintService.processQueue` (FIFO, serialized). Auto-print after payment is fire-and-forget with build failures logged and skipped.
2. **Two printing paths**: Primary = thermal raster (HTML rendered at 576px/384px width -> PNG captured via an offscreen hidden window -> ESC/POS raster through `node-thermal-printer` v4.6.1 EPSON emulation, `printer:<name>` Windows shared interface). Fallback = Windows driver (hidden window `webContents.print` silent). Chosen per `settings.print_method`; raster automatically falls back to the driver on error. `windows_driver` mode can be disabled only from settings.
3. **Receipt content**: Arabic RTL receipts with the restaurant header (name/address/phone/tax number), order snapshots (line name/price snapshots never follow later menu changes), discount label, tax/service/delivery rows, payment lines (method in Arabic: cash/card/wallet), and change. Digits default Western with the optional Arabic-Indic setting (`receipt_digits`).
4. **Kitchen tickets**: prices are never included (SOP 10.2), with a large font, duplicates, add-ons and notes, and the order type/table name.
5. **Test print**: SOP section 10.6 pattern = a sample document is sent to the selected printer by attempting to print and whether the result comes out cleanly; the app offers a `print:test` job renderer page (Clear sample lines, split letters, amounts).
6. **Migration 003**: SQLite cannot alter a CHECK constraint, so `print_jobs` is rebuilt in `003_phase_e.sql` to add `test` to the allowed job types (the original 001 CHECK was also corrected for fresh installs).
7. **Drawer pulse**: after successful cash payments when `cash_drawer_on_cash` is enabled, `ESC/POS openCashDrawer` fires on the receipt printer. Manual drawer-open handler `print:openCashDrawer` also exists for the settings screen.
8. **Z-report**: closing a shift queues a `shift_report` job printed on the receipt printer, showing counted vs expected cash and the difference sign. Z-report printing failures never block the shift close.
9. **Reprint UX**: a controlled failure is rare but can occur reliably, so a `print:failed` IPC event warns the cashier UI instantly (yellow banner in PosScreen) and Ctrl+P re-prints the last receipt; order history reprint comes with Phase F.

## Phase F: Board, History, Void & Refund
1. **Server-side role enforcement**: void/refund permissions are enforced in `OrderService` (owner/manager act directly; a cashier must pass an authenticated approver id whose role is owner/manager). The UI PIN panel (renderer `users.authenticate`) is a convenience layer on top — not the security boundary.
2. **Void vs refund boundary**: void applies only to non-paid orders (open/held); paid orders can only go through `refundOrder` with a mandatory amount + reason. `refunds.user_id` stores the approver when the actor is a cashier.
3. **Table freeing on void**: when a dine-in order is voided its table becomes free only if no other open/held order occupies it.
4. **Reprint = queue, not direct**: history reprints enqueue a `receipt` job (`type: 'reprint'` payload), so queue failure UX (Phase E banner) applies here too.

## Brand Identity Alignment (Official Restaurant Guidelines)
1. **Official Brand Palette**:
   - **Oriental Burgundy Red**: `#B21F24` (RGB: 178, 31, 36) — Primary buttons, active tabs, totals, headlines.
   - **Canary Yellow**: `#FFC20E` (RGB: 255, 194, 14) — Header bar, energy accents, highlights, badge indicators.
   - **Dough Brown**: `#71330F` — Borders, brackets, secondary typography, natural bakery craft accents.
   - **Warm Cream**: `#FFF4D8` — Core application surface background for optimal contrast and eye comfort during long cashier shifts.
2. **Typography System**:
   - Primary Arabic Heading/Brand: **Jozoor Font** (with fallback to **Lalezar**).
   - Primary Arabic Interface/Body: **DIN Next LT Arabic** (with fallback to **Cairo**).
   - English Script: **Freestyle Script** for celebratory and branding touches.
3. **Graphic Motifs**:
   - Continuous wave pattern combining Oriental Burgundy Red and Canary Yellow as signature dividers and rhythmic visual accents.
   - Hand-drawn oriental cuisine ingredient motifs (feteer, pizza, fresh dough elements).

5. **History read model**: `listOrderHistory` caps results at 500 and defaults to today (local date via `date(paid_at)` match), refund aggregates are subquery counters.

## Phase F2: Inventory & Recipes
1. **Append-Only Stock Ledger**: Every inventory change (purchase, sale, waste, adjustment) is recorded as an immutable row in `stock_movements`. `materials.current_qty` acts as a fast cached aggregate updated within the same transaction.
2. **Order Recipe Deductions**: Recipes are linked to menu items (or specific sizes/variants). Deductions occur on demand or automatically at checkout; if an item has no linked recipe, the sale completes without blocking.
3. **Low-Stock Alert Boundary**: Materials where `current_qty <= min_level` are flagged immediately for reordering.

## Phase F3: Finance & Money In/Out
1. **Four Core System Accounts**: Cash drawer (`acct_drawer`), Safe (`acct_safe`), Bank (`acct_bank`), and Digital Wallet/InstaPay (`acct_wallet`).
2. **Drawer Expense Ceiling**: Expenses paid from the cash drawer are constrained by `settings.max_drawer_expense` (default 500 EGP) to keep sufficient cash on hand for customer change.
3. **Safe Drops (Account Transfers)**: Cash transfers from the drawer to the safe are modeled as dual-entry transactions (`out` from drawer, `in` to safe) inside a single SQLite transaction.

