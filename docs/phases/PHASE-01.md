# تقرير المرحلة 1: الثقوب الثلاثة (Phase 1 Security & Integrity)

**التاريخ:** 2027-01-01  
**النطاق:** 1.1 العد الأعمى (Blind Count) + 1.2 حد الخصم في الـ backend + 1.3 فتح الدرج بدون بيع

## 1. الملفات التي تم تعديلها / إضافتها
- **ميجريشنات:**
  - `electron/db/migrations/006_phase1_blind_count.sql` — جدول `shift_cash_counts` وأعمدة `opening_counted_total`, `closing_counted_total`, `handover_difference`, `reopen_count` على `shifts`.
  - `electron/db/migrations/007_phase1_print_jobs_rebuild.sql` — إعادة بناء `print_jobs` لإضافة أنواع المستندات الجديدة (`drawer_slip`, `expense_voucher`, `safe_drop_slip`, `cancel_slip`, `edit_slip`, `partner_statement`, `courier_report`).
  - `electron/db/migrations/008_phase1_discount_columns.sql` — أعمدة `discount_percent_bp`, `discount_value_piasters`, `discount_approved_by` على `orders` وتعبئتها من البيانات التاريخية.
- **الـ Backend / IPC:**
  - `electron/services/shift.service.ts` — عدّ الفئات والتحقق منها على السيرفر، حساب `handover_difference`، `getCashierView`، منع إقفال الوردية بوجود أوردرات `open` (مع السماح بـ `held`)، و`reopenShift` للمالك (حد 3 مرات + سبب).
  - `electron/ipc/shifts.ipc.ts` — إجبار الفئات في `shifts:open` و`shifts:close`، حجب أي أرقام متوقعة أو فروق عن رد `shifts:close`، قصر `shifts:getSummary` و`shifts:reopen` على `requireOwner()`، وإضافة `shifts:getCashierView` و`shifts:getLastClosedHandover`.
  - `electron/services/order.service.ts` & `electron/ipc/orders.ipc.ts` — دالة `validateDiscount` واحدة تحكم الخصم في `createOrder` و`updateOrder`، التحقق من `approvalToken` ومنع موافقة الشخص لنفسه، التسجيل في الأعمدة الجديدة وعدم الكتابة على `discount_value` القديم، وتسجيل صف تدقيق `applied_discount`.
  - `electron/ipc/print.ipc.ts`, `electron/printing/templates.ts`, `electron/printing/print.service.ts` — `print:openCashDrawer(reason, approvalToken?)` للمالك أو بتصريح مالك فقط + سبب إجباري (5+ حروف) + بون `drawer_slip` + تدقيق `drawer_no_sale` مع `severity: 'high'` بعد 3 فتحات في نفس الوردية؛ وتقييد `print:enqueueShiftReport` بـ `requireOwner()`.
  - `electron/ipc/reports.ipc.ts` — إضافة `reports:printShiftReport(shiftId)` بصلاحية `requireOwner()`.
- **الواجهة (Frontend) & الجسر:**
  - `src/components/DenominationCounter.tsx` — مكوّن عدّ الفئات (200، 100، 50، 20، 10، 5، 1، 0.5، 0.25 ج).
  - `src/features/shifts/OpenShiftModal.tsx` & `src/features/shifts/CloseShiftModal.tsx` — عدّ الفئات واقتراح الاستلام والعدّ الأعمى بدون أي أرقام متوقعة أو طباعة Z عند الإقفال.
  - `src/features/pos/DiscountModal.tsx` & `src/features/pos/PosScreen.tsx` — تمرير `approvalToken` وسبب الخصم (5+ حروف) للـ backend.
  - `src/features/reports/ReportsScreen.tsx` — زر طباعة تقرير Z من شاشة المالك.
  - `src/features/settings/SettingsScreen.tsx`, `electron/preload.ts`, `src/types/api.ts`, `src/App.tsx`.
- **الاختبارات:**
  - `tests/phase1BlindDiscountDrawer.test.ts` — اختبارات شاملة لجميع معايير قبول 1.1 و1.2 و1.3.

## 2. أرقام الميجريشن
- `006_phase1_blind_count.sql`
- `007_phase1_print_jobs_rebuild.sql`
- `008_phase1_discount_columns.sql`
- تم اختبارها على نسخة من قاعدة البيانات الحقيقية (`%APPDATA%\agina-pos\agina-pos.db`) واجتازت `PRAGMA foreign_key_check` (`[]`) و`PRAGMA integrity_check` (`ok`).

## 3. القرارات
- الحفاظ على التوافق المرجعي في استدعاءات `ShiftService.openShift/closeShift` المباشرة بالاختبارات القديمة مع فرض عدّ الفئات بصرامة على طبقة IPC (`shifts:open`, `shifts:close`).
- قصر `print:enqueueShiftReport` و`reports:printShiftReport` على `requireOwner()` لمنع طباعة تقرير Z من جلسة كاشير.

## 4. ما يجرّبه المالك بيده (الاختبار اليدوي)
1. **العد الأعمى:** كاشير يقفل وردية بعدّ 3×200 + 4×50 = 800 جنيه؛ المالك يفتح سجل الورديات في التقارير ويشوف المعدود 800 والفرق، والكاشير لا يرى أي رقم متوقع قبل أو بعد الإقفال.
2. **حد الخصم:** كاشير يحاول خصم 30% وحدّه 10%؛ الشاشة تطلب موافقة، وبدون توكن يُرفض الطلب من الـ backend.
3. **فتح الدرج بدون بيع:** فتح الدرج ككاشير بدون سبب أو بتوكن مدير يُرفض، وبموافقة المالك وسبب «تجهيز فكة» يفتح الدرج ويُطبع `drawer_slip` ويظهر في سجل التدقيق.
