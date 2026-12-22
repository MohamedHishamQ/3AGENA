# وثيقة اعتماد وتوثيق المرحلة F3 — عجينة (Agina) POS
# Phase F3 Verification & Authentication Record: Finance & Money In/Out Tracking

- **اسم المشروع:** عجينة (Agina) POS — تطبيق الكاشير المكتبي
- **المرحلة المعتمدة:** Phase F3: Finance & Money In/Out Tracking (حسابات النقدية، تسجيل المصروفات، حد مصروف الدرج، الإيرادات الأخرى، وتحويلات الخزنة Safe Drops)
- **تاريخ الاعتماد:** 2026-10-22
- **الحالة:** معتمدة ومكتملة بنسبة 100% (Verified & Approved)

---

## 1. عناصر المرحلة F3 المنجزة (Features Implemented)

1. **محرك الحسابات المالية (Finance Service)** — `electron/services/finance.service.ts`:
   - حساب جميع المعاملات بالقروش (Integer Piasters) لضمان دقة 100% بدون أي فاقد بالفاصلة العائمة.
   - **الحسابات الأساسية للنظام (`accounts`)**:
     - درج الكاشير (`acct_drawer`)
     - الخزنة الرئيسية (`acct_safe`)
     - الحساب البنكي (`acct_bank`)
     - المحفظة الذكية / انستاباي (`acct_wallet`)
   - **دفتر قيود الحسابات (`account_transactions`)**: حركة مالية داخلة/خارجة لكل مصروف، إيراد، أو تحويل.
   - **تسجيل المصروفات (`recordExpense`)**:
     - تسجيل بند المصروف وتصنيفه والجهة المستلمة والملاحظات.
     - مراقبة سقف مصروف الدرج (`max_drawer_expense`) للالتزام بالسياسة المالية للنظام.
     - الخصم اللحظي من رصيد الحساب المالي المحدد.
   - **تسجيل الإيرادات الأخرى (`recordIncome`)**:
     - تسجيل الإيرادات الإضافية غير الناتجة عن مبيعات الوجبات العادية (حفلات خارجية، خردة، إيداع رأس مال، إلخ).
   - **التحويلات بين الحسابات وتنزيل الكاش (`recordTransfer` / Safe Drop)**:
     - تنزيل السيولة الفائضة من درج الكاشير إلى الخزنة مع قيد مزدوج متزامن (Out من الدرج و In في الخزنة).

2. **قنوات IPC الآمنة** — `electron/ipc/finance.ipc.ts`:
   - قنوات: `finance:listAccounts`، `finance:listExpenseCategories`، `finance:recordExpense`، `finance:recordIncome`، `finance:recordTransfer`، `finance:listExpenses`.

---

## 2. نتائج الفحص الآلي المباشر (Automated Test Proof)

```
✓ tests/phaseF3.test.ts (8 passed)
  - Accounts initialization (drawer, safe, bank, wallet)
  - Standard expense categories loading
  - Expense recording with balance update and ledger entry
  - Rejection of invalid non-positive expense amounts
  - Other income recording with balance increment
  - Internal account transfers (Safe Drops) with dual ledger entries
  - Rejection of transfer to same account
  - Expenses listing with full joins (category, account, user)
```
