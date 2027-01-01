# تقرير المرحلة 2: الوقت، وترقيم الفواتير، وسجل تدقيق مانع للتلاعب

**التاريخ:** 2027-01-01  
**النطاق:** 2.1 توقيت القاهرة + 2.2 سجل تدقيق مانع للتلاعب + 2.3 كشف التلاعب بساعة الجهاز + 2.4 ترتيب القوائم والفهارس

## 1. الملفات التي تم تعديلها / إضافتها
- **ملفات جديدة:**
  - `electron/util/cairo.ts` — دوال `cairoDayKey`, `cairoNowIso`, `cairoDisplay`, `cairoDayStartIso`, `parseUtcDate` باستخدام `Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' })`.
  - `electron/services/clock.service.ts` — فحص `max_seen_utc` (رجوع > 5 دقائق أو قفزة > 12 ساعة)، تعليق البيع بـ `clock_flag = 1`، وتأكيد المالك `confirmClockByOwner`.
  - `docs/DATA-NOTES.md` — نتيجة فحص الفجوات/التكرار في البيانات القديمة (0 تكرار).
- **ميجريشنات:**
  - `electron/db/migrations/009_phase2_cairo_day_sequences.sql` — عمود `orders.day_key` + جدول `invoice_sequences` + فهرس `idx_orders_day_key` + تعبئة JS بتوقيت القاهرة داخل `electron/db/migrations.ts`.
  - `electron/db/migrations/010_phase2_audit_chain.sql` — أعمدة `seq`, `prev_hash`, `row_hash`, `device_id`, `severity` على `audit_log` + Triggers `audit_no_update` و`audit_no_delete`.
  - `electron/db/migrations/011_phase2_clock_and_indexes.sql` — جدول `app_state` + الفهارس المساندة (`orders(created_at, id)`, `shifts(opened_at, id)`, `expenses(created_at, id)`, `payments(shift_id, method)`, `customers(phone)`).
- **الخدمات وIPC والواجهة:**
  - `electron/db/connection.ts` — تفعيل `PRAGMA synchronous = FULL` وفحص `PRAGMA integrity_check` عند البدء.
  - `electron/services/audit.service.ts` & `electron/ipc/audit.ipc.ts` — سلسلة SHA-256 بدون `try/catch` صامت، `verifyAuditChain()`، و`audit:exportCsv()` بصلاحية المالك.
  - `electron/services/order.service.ts` — استبدال `getNextDailyNumber` بـ `allocateDailyNumber(dayKey)` داخل `transaction` الأوردر، فحص `ClockService.isClockFlagged()` عند الإنشاء، وتحديث ترتيب القوائم لـ `ORDER BY created_at DESC, id DESC`.
  - `electron/services/report.service.ts`, `electron/services/finance.service.ts`, `electron/services/shift.service.ts` — إضافة `id DESC` كفاصل تعادل في الترتيب.
  - `electron/main.ts`, `electron/ipc/app.ipc.ts`, `electron/preload.ts`, `src/types/api.ts`, `src/App.tsx` — فحص السلسلة والساعة عند البدء وكل 60 ثانية، وعرض بانر أحمر ثابت مع زر «تأكيد الساعة» للمالك.
- **الاختبارات:**
  - `tests/phase2TimeAuditClock.test.ts`

## 2. أرقام الميجريشن
- `009_phase2_cairo_day_sequences.sql`
- `010_phase2_audit_chain.sql`
- `011_phase2_clock_and_indexes.sql`
- تم اختبارها على نسخة من قاعدة البيانات الحقيقية (`%APPDATA%\agina-pos\agina-pos.db`) واجتازت `PRAGMA foreign_key_check` (`[]`) و`PRAGMA integrity_check` (`ok`).

## 3. ما يجرّبه المالك بيده (الاختبار اليدوي)
1. عمل أوردر الساعة 11:50 بالليل وأوردر 12:10 بعد منتصف الليل بتوقيت القاهرة: الثاني يأخذ رقم 1 في اليوم الجديد والأول يفضل في يومه.
2. تجربة تغيير ساعة الويندوز للخلف ساعة: البيع يتوقف برسالة «ساعة الجهاز غير سليمة. نادي المالك» لحد ما المالك يضغط «تأكيد الساعة» ويكتب السبب.
