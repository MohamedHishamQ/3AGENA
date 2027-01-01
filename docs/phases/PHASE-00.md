# تقرير المرحلة 0: الأساس (Phase 0 Baseline)

**التاريخ:** 2027-01-01  
**المرجع:** `3AGENA` (`main` @ `3117583`)

## 1. الملفات التي تم تعديلها / إضافتها / حذفها
- **إضافة:** `scripts/backup-before-phase.mjs` — سكريبت أخذ نسخة احتياطية قبل أي مرحلة لملفات `agina-pos.db` و`agina-pos.db-wal` و`agina-pos.db-shm` داخل `backups/pre-phase-XX-<timestamp>/` مع فشل صريح عند نقص أي ملف.
- **إضافة:** `tests/backupScript.test.ts` — اختبارات وحدة لسكريبت النسخ الاحتياطي (النسخ الكامل + الفشل عند غياب `-wal`).
- **إضافة:** `src/utils/bridge.ts` — دالة `requireBridge()` ورسالة عربية واضحة عند فتح الواجهة خارج Electron.
- **إضافة:** `package-lock.json` — قفل إصدارات الاعتماديات لضمان تكرار البناء عبر `npm ci`.
- **إضافة:** `build/icon.ico` — أيقونة المثبّت المولدة من `assets/images/logo.jpg` عبر `scripts/make-icons.ps1`.
- **تعديل:** `electron/main.ts` — تفعيل `app.requestSingleInstanceLock()` ومنع تشغيل نسختين على نفس قاعدة البيانات.
- **تعديل:** `src/main.tsx`, `src/App.tsx`, `src/features/auth/LoginScreen.tsx` — إزالة الاعتماد على `browserApiFallback` وعرض شاشة عربية واضحة عند غياب `window.api`.
- **حذف:** `src/utils/browserApiFallback.ts` — إزالة الـ API الوهمي بالكامل من الحزمة.
- **تعديل:** `package.json` — إضافة `"engines": { "node": ">=20" }`.
- **تعديل:** `README.md` — تحديث خطوات التثبيت والتشغيل إلى `npm ci` و`npm run dev:electron` وNode >= 20.
- **تعديل:** `ASSUMPTIONS.md` — تصحيح بند Electron Security إلى `sandbox: true` (حيث `better-sqlite3` يعمل في الـ main process فقط).
- **تعديل:** `.gitignore` — إضافة `backups/` حتى لا تُرفع النسخ الاحتياطية المحلية لـ git.

## 2. أرقام الميجريشن
- لا توجد ميجريشنات جديدة في المرحلة 0 (الميجريشنات الحالية: `001` إلى `005`).

## 3. الاختبارات والبناء (خط الأساس)
- `npm test`: **16 ملف اختبار، 123 اختبار ناجح (Passed)** (يتضمن 2 اختبار جديد في `tests/backupScript.test.ts`).
- `npm run build`: ناجح بدون أخطاء.
- فحص `dist/` و`dist-electron/`: خالٍ تماماً من `browserApiFallback`.
- `npm run package`: يولّد `release/Agina-POS-Setup-1.0.0.exe`.

## 4. القرارات
- الحفاظ على `scripts/backup-before-phase.mjs` يدعم `AGINA_DB_DIR` / `AGINA_USER_DATA` للاختبار بالإضافة لمسار `%APPDATA%\agina-pos` الافتراضي.
- الإبقاء على `backups/` مستبعداً في `.gitignore` لتجنب رفع قواعد بيانات محلية إلى المستودع.

## 5. ما يجرّبه المالك بيده (الاختبار اليدوي)
1. تشغيل التطبيق مرتين من أيقونة سطح المكتب: النسخة الثانية تقفل نفسها فوراً والأولى ترجع للواجهة (لا تظهر نسختان).
2. فتح `npm run dev` لوحده في المتصفح: تظهر رسالة عربية واضحة («الواجهة محتاجة تشتغل جوه التطبيق. شغّل npm run electron:dev») بدلاً من بيانات بيع وهمية.
3. تشغيل `node scripts/backup-before-phase.mjs 01` (عند وجود قاعدة بيانات شغالة في `%APPDATA%\agina-pos`) والتأكد من وجود الثلاث ملفات (`agina-pos.db`, `agina-pos.db-wal`, `agina-pos.db-shm`) داخل `backups/pre-phase-01-...`.
