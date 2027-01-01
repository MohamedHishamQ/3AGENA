# عجينة (Agina) POS — تطبيق الكاشير المكتبي

تطبيق كاشير سريع وموثوق وسهل الاستخدام لمطعم **عجينة** (فطير وبيتزا)، يعمل محلياً بالكامل دون الحاجة لاتصال إنترنت (Offline-first).

---

## متطلبات التشغيل والتطوير (Prerequisites)

- **نظام التشغيل**: Windows 10 أو 11 (64-bit)
- **Node.js**: الإصدار 20 أو أحدث

---

## التثبيت والتشغيل في وضع التطوير (Development)

```powershell
# الانتقال لمجلد المشروع
cd d:\3AGENA

# تثبيت الحزم بدقة من package-lock.json
npm ci

# تشغيل بيئة التطوير (Vite + Electron)
npm run dev:electron
```

---

## بناء التطبيق للإنتاج (Production Build)

```powershell
# بناء الواجهة وملفات Electron
npm run build

# حزم البرنامج وتوليد ملف التثبيت (.exe عبر NSIS)
npm run package
```

### المخرجات (Outputs)

```
release\
├── Agina-POS-Setup-1.0.0.exe   # مثبت NSIS — ثبّته بالنقر المزدوج (يختار المستخدم مسار التثبيت)
└── win-unpacked\                # نسخة محمولة (Portable) جاهزة للتشغيل المباشر
```

### ملاحظات الحزم (Packaging Notes)

- **الأيقونة**: تُولَّد تلقائياً من `assets/images/logo.jpg` عبر `scripts/make-icons.ps1` (ينتج `assets/icon.png` للموقع و`build/icon.ico` للمثبت) — شغّلها مرة فقط بعد تغيير الشعار:
  `powershell -ExecutionPolicy Bypass -File scripts\make-icons.ps1`
- **الأيقونة داخل التشغيل**: عند الحزم تُقرأ من `resources/icon.png` (extraResources) وليس داخل `app.asar`.
- **`electronDist`**: مضبوط على `node_modules/electron/dist` لأن استخراج zip الخاص بـ Electron يفشل على هذا الجهاز بخطأ `EPERM` عند إعادة تسمية المجلد المؤقت — هذه تهيئة مدعومة رسمياً من electron-builder وتُسرّع الحزم أيضاً.
- **better-sqlite3**: يُعاد بناؤه تلقائياً لإصدار Electron أثناء الحزم (`@electron/rebuild`) ومنشور خارج `app.asar` عبر `asarUnpack`.
- **الهجرات**: تُنسخ إلى `resources\migrations` (extraResources) ويُحمّلها `migrations.ts` من `process.resourcesPath`.
- **قاعدة البيانات والسجلات**: لا تُحذف عند إزالة التثبيت (`deleteAppDataOnUninstall: false`) — قاعدة البيانات في `%APPDATA%\agina-pos\aina-pos.db` والسجلات في `%APPDATA%\agina-pos\logs`.
- **التثبيت الصامت**: `Agina-POS-Setup-1.0.0.exe /S` (مثبت لكل مستخدم per-user، لا يحتاج صلاحيات مدير).
- **اختصارات**: قد لا ينشئ التثبيت الصامت اختصاراً لسطح المكتب — أنشئه يدوياً إن لزم (اسم عربي «عجينة POS» آمن للقائمة ابدأ).

---

## بنية المشروع (Architecture)

```
d:\Agina\
├── electron\             # عملية Electron الرئيسية (Main Process)
│   ├── main.ts           # نقطة البداية وإدارة النوافذ والأمان
│   ├── preload.ts        # جسر IPC الآمن المطبوع (Typed Preload Bridge)
│   ├── ipc\              # معالجات IPC مقسمة حسب النطاق (App, Settings, DB...)
│   ├── services\         # طبقة منطق الأعمال الخالص (Service Layer)
│   └── db\               # قاعدة بيانات SQLite وهجرة المخطط (Migrations)
│       ├── connection.ts # تهيئة الاتصال وتفعيل WAL Mode
│       ├── migrations.ts # نظام الهجرة التلقائي
│       └── migrations\   # ملفات SQL المرقمة (001_init.sql)
├── src\                  # واجهة المستخدم (React + TypeScript + Vite)
│   ├── App.tsx           # المكون الجذري
│   ├── main.tsx          # نقطة دخول React
│   ├── i18n\             # ملفات الترجمة (عربي افتراضي ar.json، إنجليزي en.json)
│   ├── styles\           # متغيرات الهوية البصرية وقواعد Tailwind
│   ├── components\       # المكونات المشتركة
│   ├── features\         # شاشات وميزات التطبيق
│   └── store\            # إدارة الحالة المحلية (Zustand)
├── assets\               # الخطوط وشعار المطعم
├── ASSUMPTIONS.md        # توثيق الافتراضات التقنية
└── README.md
```

> **قاعدة معمارية صارمة**: واجهة React لا تتصل أبداً بقاعدة البيانات مباشرة، بل تتواصل مع طبقة الخدمات (Service Layer) عبر IPC الآمن.
