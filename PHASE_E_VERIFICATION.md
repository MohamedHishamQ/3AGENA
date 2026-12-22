# Phase E Verification — Printing & Receipts

Date: 2026-10-21
Scope: SOP Sections 10 (printing), plus queue/retry infrastructure and settings integration.

## What was built

### Printing stack (`electron/printing/`)
| File | Responsibility |
| --- | --- |
| `digits.ts` | `formatMoney()` piasters→EGP strings, `toArabicIndic()`, HTML `esc()`, `escMoney()` |
| `templates.ts` | HTML templates: receipt (+reprint), kitchen ticket, delivery slip, Z-report, test page. Embedded RTL CSS, restaurant header/footer, Western or Arabic-Indic digits |
| `renderer.ts` | HTML→PNG raster via offscreen hidden window (576px @80mm / 384px @58mm, inline base64 Cairo fonts), Windows driver path (`webContents.print` silent, device name), `listPrinters()` |
| `print.service.ts` | `print_jobs` queue manager: enqueue → pending → printing → done/failed with `attempts`/`last_error`; serialized FIFO `processQueue()`, `retryJob()`, ESC/POS raster + auto driver fallback, cash drawer pulse, test print, notifyRenderer('print:failed'); injectable `executeJob` for unit tests |
| `documents.ts` | DB→payload builders with line/price snapshots; `buildReceiptData/KitchenData/DeliverySlipData/ShiftReportData`; `scheduleAutoPrint()` fire-and-forget after payment |

### IPC handlers (`electron/ipc/print.ipc.ts`, registered in `electron/ipc/index.ts`)
`print:getConfig`, `print:setConfig`, `print:listPrinters`, `print:test`, `print:listJobs`, `print:failedCount`, `print:retryJob`, `print:openCashDrawer`, `print:reprintReceipt`, `print:reprintLastReceipt`, `print:enqueueShiftReport`

### Auto-print wiring
- `orders:create` / `orders:pay` (in `orders.ipc.ts`): queue receipt + kitchen ticket per `auto_print_receipt`/`auto_print_kitchen`, delivery slip for delivery orders, and drawer pulse on cash when `cash_drawer_on_cash` — never blocks the order flow.
- `CloseShiftModal`: queues the Z-report after a successful close (failure does not block closing).
- `electron/main.ts`: `processQueue()` at startup resumes jobs left pending by a crash.
- `PosScreen`: listens to `print:failed` → yellow warning banner + إعادة النسخ button; Ctrl+P reprints the last receipt.

### Settings keys consumed
`receipt_printer`, `kitchen_printer`, `paper_width`, `print_method`, `auto_print_receipt`, `auto_print_kitchen`, `cash_drawer_on_cash`, `receipt_digits` (+ restaurant header/footer, `restaurant_logo_path`).

### Migration
`003_phase_e.sql`: rebuilds `print_jobs` to add `test` to the type CHECK (SQLite cannot ALTER a CHECK). `001_init.sql` corrected for fresh installs.

## Test results

`npx vitest run` — **5 files, 53/53 passing**, including `tests/phaseE.test.ts` (15 tests):
- Digits: money formatting from piasters, Arabic-Indic conversion, HTML escaping.
- Receipt template: header/footer/lines/modifiers/notes/payment/change present, no `undefined`/`NaN`, Arabic-Indic digits, reprint label, discount row hidden when zero.
- Kitchen template: no prices at all, qty/table/note presence.
- Z-report: sales breakdown, expected vs counted cash, difference label.
- Test page template sanity.
- Queue behavior with stubbed `executeJob`: device routing (receipt vs kitchen printer), done status, fail + Arabic last_error when no printer, retry after repair, FIFO order across three jobs.
- Documents: real paid order → receipt payload with modifier/note snapshots and payment label; kitchen payload contains no money; Z-report mapping with restaurant info.

`npx tsc --noEmit` (renderer & electron) — clean.
`npm run build` — success (renderer + electron + 3 migration files copied).

## Manual print quality caveat (hardware required)

The raster and driver paths compile and enqueue correctly, but **final paper quality (Arabic shaping, logo, QR placeholder, cutter) can only be confirmed on a real receipt printer at the site**. If the thermal raster output looks bad, switch `settings.print_method` to `windows_driver` (falls back automatically even when left on raster — check logs).

## Known gaps / next steps

1. Site print hardware validation (Section 10 checklist).
2. `logo` & QR placeholder rendering: logo only when `assets/images/logo.jpg` exists or `restaurant_logo_path` is set; QR/Zatca placeholder intentionally omitted (not required by SOP for Phase 1).
3. Phase F will add reprint-per-order from the new "Orders" screen (Ctrl+P reprint-last is already wired).
