# تقرير المرحلة 4: دور الشريك وحساباته

**التاريخ:** 2027-01-01  
**النطاق:** دور `partner` في قاعدة البيانات، سحب الشريك من الدرج، أوردر على حساب الشريك، مصاريف الشريك، التسوية الشهرية، والحركة العكسية.

## 1. الملفات التي تم تعديلها / إضافتها
- **ميجريشنات:**
  - `electron/db/migrations/012_phase4_users_partner_role.sql` — إعادة بناء `users` بإجراء SQLite (`-- requires: foreign_keys_off`) لإضافة دور `'partner'`.
  - `electron/db/migrations/013_phase4_partner_ledger.sql` — جداول `partner_transactions` (بـ triggers تمنع `UPDATE` و`DELETE`) و`partner_settlements` وأعمدة `orders.on_partner_account` و`orders.partner_user_id`، بالإضافة لإعادة بناء `payments` لدعم طريقة الدفع `partner_account`.
  - `electron/db/migrations.ts` — دعم `-- requires: foreign_keys_off` وفحص `PRAGMA foreign_key_check` قبل تأكيد الميجريشن.
- **الخدمات وIPC:**
  - `electron/services/partner.service.ts` & `electron/ipc/partners.ipc.ts` — التحقق من PIN الشريك في الـ main process، السحب من الدرج داخل `transaction` واحدة (`cash_movements` + `partner_transactions` + `audit_log`)، الكشف (مع قصر الشريك على كشفه فقط)، المقارنة، التسوية الشهرية بتوقيع، والحركة العكسية.
  - `electron/services/order.service.ts` — دعم `on_partner_account` + `partner_user_id` + `partner_pin` وتسجيل `payment` بطريقة `partner_account` + صف `items` في `partner_transactions`.
  - `electron/services/report.service.ts` — استبعاد `on_partner_account = 1` من إجماليات المبيعات وتقارير الورديات.
  - `electron/ipc/permissions.ts`, `electron/ipc/index.ts`, `electron/ipc/schemas.ts`, `electron/services/user.service.ts`.
- **الواجهة والجسر:**
  - `src/features/partners/PartnersScreen.tsx`, `src/features/users/UsersScreen.tsx`, `src/features/auth/LoginScreen.tsx`, `src/components/TopBar.tsx`, `src/App.tsx`, `electron/preload.ts`, `src/types/api.ts`.
- **الاختبارات:**
  - `tests/phase4Partners.test.ts`

## 2. أرقام الميجريشن
- `012_phase4_users_partner_role.sql`
- `013_phase4_partner_ledger.sql`
- تم اختبارها على نسخة من قاعدة البيانات الحقيقية (`%APPDATA%\agina-pos\agina-pos.db`) واجتازت `PRAGMA foreign_key_check` (`[]`) و`PRAGMA integrity_check` (`ok`).

## 3. ما يجرّبه المالك بيده (الاختبار اليدوي)
1. إنشاء حساب شريك من شاشة المستخدمين، وسحب 200 جنيه من الدرج برقم الشريك السري.
2. عمل أوردر على حساب الشريك: يظهر في كشف الشريك ولا يدخل في إجمالي مبيعات اليوم.
3. تسجيل الدخول بحساب الشريك: يرى كشف حسابه فقط ولا يرى شاشة البيع أو التقارير.
