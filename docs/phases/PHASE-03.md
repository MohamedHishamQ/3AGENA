# تقرير المرحلة 3: فصل السلطات والموافقة من شخص تاني

**التاريخ:** 2027-01-01  
**النطاق:** مصفوفة الصلاحيات المركزية، الموافقة من شخص تاني وحد المدير، التحقق بـ Zod، تقوية الـ CSP، تعطيل DevTools في الإنتاج، وسياسة الدخول والـ PIN.

## 1. الملفات التي تم تعديلها / إضافتها
- **ملفات جديدة:**
  - `electron/ipc/permissions.ts` — مصفوفة `CHANNEL_ROLES` المركزية لكل قنوات IPC، دالة `guard(channel)` و`guardedHandle(...)`، ودالة `requireApprover(actorId, grant, allowedRoles)` و`getManagerApprovalLimitPiasters()` (افتراضي 500 جنيه = 50000 قرش).
  - `electron/ipc/schemas.ts` — مخططات `zod` للتحقق من مدخلات القنوات قبل الوصول للخدمات.
  - `tests/phase3PermissionsAndSecurity.test.ts` — اختبارات شاملة لكل معايير القبول.
- **مجلد `electron/ipc/`:**
  - تمرير جميع الـ 14 موديول (`app.ipc.ts`, `audit.ipc.ts`, `backup.ipc.ts`, `db.ipc.ts`, `dining.ipc.ts`, `finance.ipc.ts`, `inventory.ipc.ts`, `menu.ipc.ts`, `orders.ipc.ts`, `print.ipc.ts`, `reports.ipc.ts`, `settings.ipc.ts`, `shifts.ipc.ts`, `users.ipc.ts`) عبر `guardedHandle`.
  - قصر `reports:*`, `audit:list`, `audit:exportCsv`, `settings:set` (بعد الإعداد الأولي), `backup:*`, `menu:create/update/delete/import`, `print:setConfig/clearFailed` على `['owner']`.
  - تطبيق `requireApprover` وحد المدير (`approval_limit_manager`) على `orders:void` و`orders:refund` و`orders:collectDifference` و`orders:update`.
- **الأمان وسياسة الدخول:**
  - `index.html` — إزالة `'unsafe-inline'` من `script-src` في الـ CSP.
  - `electron/main.ts` — تعطيل `devTools` واختصارات `F12`, `Ctrl+Shift+I`, `Ctrl+R`, `F5` عند `app.isPackaged`.
  - `electron/services/user.service.ts` — تخزين قفل الـ PIN في `app_state` (يستمر بعد إعادة التشغيل) مع تنبيه `login_lockout_alert` بعد 10 محاولات، دالة `validatePinStrength` (6+ أرقام للمالك والمدير والشريك، 4+ للكاشير، رفض المتكرر والمتسلسل)، ودالة `changeOwnerPin` لتغيير PIN المالك بـ salt جديد.
  - `electron/preload.ts`, `src/types/api.ts`, `src/components/TopBar.tsx`, `src/App.tsx` — إخفاء تبويبات التقارير والإعدادات عن المدير وإضافة `users.changeOwnerPin`.

## 2. أرقام الميجريشن
- لا توجد ميجريشنات جديدة في المرحلة 3 (تم استخدام جدول `app_state` من ميجريشن `011` لحفظ أقفال الـ PIN).

## 3. ما يجرّبه المالك بيده (الاختبار اليدوي)
1. تسجيل الدخول كمدير: لا يظهر تبويب التقارير ولا الإعدادات ولا سجل التدقيق.
2. محاولة المدير إلغاء أوردر أنشأه بنفسه: يُرفض ويطلب موافقة شخص تاني.
3. محاولة الكاشير استرداد مبلغ 300 جنيه بموافقة مدير (تحت حد 500 جنيه): ينجح؛ ومبلغ 600 جنيه بموافقة مدير: يُرفض ويطلب المالك.
