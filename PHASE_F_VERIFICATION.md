# Phase F Verification — Orders Board, History, Void & Refund, Customers, Audit

Date: 2026-10-21
Scope: SOP Section 12 (management plumbing screens between sale and reports).

## What was built

### Backend (`electron/services/order.service.ts`)
| Method | Behavior |
| --- | --- |
| `getActiveOrders()` | All `open`+`held` orders with lines count, table, cashier, customer — excludes paid/voided |
| `listOrderHistory({date?, shiftId?, limit?})` | Paid/refunded/partially-refunded history with refund counters + paid_at filter |
| `getOrderDetails(orderId)` | Full order + lines (modifier arrays) + payments + refunds; `null` if deleted |
| `voidOrder(userId, orderId, reason, approvedBy?)` | Open/held only (paid → "use refund"), reason required; **cashier requires authenticated owner/manager approver**; frees the table if no other active order occupies it; audit-logged `order_voided` |
| `refundOrder(userId, orderId, amount, reason, approvedBy?)` | Paid/partially-refunded only; amount must be > 0 and cumulative refunds ≤ total; inserts `refunds` row (user_id = approver when cashier action); flips status to `refunded` / `partially_refunded`; audit-logged `order_refunded` |

### IPC (`orders.ipc.ts`)
`orders:listActive`, `orders:listHistory`, `orders:getDetails`, `orders:void`, `orders:refund` (+ preload bridge & typed api).

### Frontend (`src/features/orders/OrdersScreen.tsx`)
Full-screen overlay opened from a new POS panel button «🗂️ الطلبات»:
- **الطلبات الجارية**: live board (auto-refresh 15 s), resume held orders straight into the POS panel (reuses `handleResumeOrder`), void with reason.
- **سجل الطلبات**: today/any-day filter with daily total; click → details modal (lines, modifiers snapshot, payment methods, refund rows); buttons for **إعادة طباعة** (queues reprint job) and **استرداد**.
- **العملاء**: search/list directory with order counts.
- **🛡️ سجل النظام** (owner/manager only): last 200 audit entries with Arabic action labels + actor names (`audit.service.getRecent` now joins `users`).

### Permission UX
Cashiers (and only cashiers) see an in-modal manager-approval panel (select approver + PIN, verified via `users.authenticate` in the renderer) — same pattern as the Phase D discount-over-limit flow. The **server still enforces** role checks in `voidOrder` / `refundOrder`, so UI bypass is not possible.

## Test results
- `npx vitest run` — **6 files, 67/67 passing**, including `tests/phaseF.test.ts` (14 tests): board filtering, history date filter + refund counters, details payload, void rules (reason, paid-block, table freeing, cashier approval incl. invalid approver), refund rules (full/partial/over-refund/invalid amounts/approval), audit integration.
- `npx tsc --noEmit` (renderer) and `tsc -p tsconfig.electron.json` — clean.
- `npm run build` — success.

## Known gaps / next steps
1. Void of a dine-in order currently frees the table; void of a **delivery** order does not auto-adjust vendor stats (fine at this stage).
2. Refund does not restore stock (stock-aware refunds are already planned with Phase F2 when stock ledger exists).
3. Kitchen-status board (new/preparing/ready/delivered) is planned for the kitchen display work (F4); the board shows restaurant state but not kitchen_status actions.
4. Customers tab is read-only (edit exists in `customers:update` IPC; full customer-management screen can follow in Phase G).
