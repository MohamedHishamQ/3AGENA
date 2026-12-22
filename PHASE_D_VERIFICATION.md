# وثيقة اعتماد وتوثيق المرحلة D — عجينة (Agina) POS
# Phase D Verification & Authentication Record

- **اسم المشروع:** عجينة (Agina) POS — تطبيق الكاشير المكتبي
- **المرحلة المعتمدة:** Phase D: POS & Orders Core (شاشة نقطة البيع، محرك الإجماليات، السداد، التعليق/الاستئناف، الحفظ من انقطاع التيار)
- **تاريخ الاعتماد:** 2026-10-21
- **الحالة:** معتمدة ومكتملة (Verified & Approved)

---

## 1. عناصر المرحلة D المنجزة (Features Implemented)

1. **شاشة نقطة البيع الرئيسية (POS Screen)** — `src/features/pos/PosScreen.tsx`:
   - أقسام القائمة كتTabs أعلى الشبكة + صف "الأكثر طلباً ⭐" + تاب "عروض 🎁" للكومبو.
   - شبكة أصناف كبيرة (بطاقات ≥ 112px) مع حجم/سعر، تعطيل الأصناف غير المتاحة اليوم (86).
   - بحث عربي ذكي يتجاهل الشكل (التشكيل) ويوحد أ/إ/آ→ا وى→ي وة→ه.
   - لوحة الطلب ثابتة على الجهة البدئية (يمين في RTL): أسطر الطلب مع +/- للكمية، ملاحظة كل صنف، إزالة، ملاحظة عامة، خصم، الإجماليات، زر "دفع" كبير (64px).

2. **اختيار نوع الطلب**:
   - صالة 🍽️ (اختيار طاولة من نافذة الطاولات مع حالات خالية/مشغولة)، تيك أواي 🥡، دليفري 🛵 (نموذج بيانات توصيل كامل: اسم، هاتف، منطقة تحدد الرسوم تلقائياً، عنوان، رسوم قابلة للتعديل).
   - الإكمال التلقائي للعملاء: البحث المباشر من رقم الهاتف/الاسم وإرجاع العناوين المحفوظة.

3. **محرك الإجماليات (Single Source of Truth)** — `electron/services/order.service.ts`:
   - الحساب فقط في طبقة الخدمات: المجموع الفرعي، الخصم (نسبة/ثابت مع تحديد أقصى)، رسوم الخدمة (صالة فقط عند التفعيل)، الضريبة (ضمناً/خارجياً)، رسوم التوصيل، التقريب (0.5/1 ج.م أو بدون).
   - الإعدادات (ضريبة/خدمة/تقريب) تقرأ من جدول settings داخل الخدمة لا من الواجهة.

4. **حفظ الطلب باللقطة (Snapshots)**: أسطر الطلب تحفظ الاسم والسعر وقت البيع + خيارات الإضافات، فلا تتغير طلبات سابقة بتعديل القائمة.

5. **السداد والدفع المجزأ**: نقدية (استلام + بالضبط + 50/100/200/500 + الباقي)، فيزا، محفظة/انستاباي، دفع مجزأ نقدي+بطاقة.

6. **التعليق/الاستئناف (Hold/Resume)** + ترقيم يومي `#001` يتصفر كل يوم + حرق مسودة من انقطاع التيار (حفظ تلقائي في قاعدة البيانات كل 600ms واستعادته عند التشغيل).

7. **خصم بصلاحيات**: كاشير حتى حد `max_discount_percent`، وما فوقه يتطلب رقم سري لمدير/مالك داخل النافذة (يتحقق في العملية الرئيسية).

8. **العمليات الخلفية الجديدة**: جداول الطاولات (مشغولة/متاحة تلقائي حسب الطلب)، المناطق والتوصيل (zones + drivers)، العملاء (حفظ تلقائي من طلبات التوصيل مع عداد الطلبات وتاريخ آخر طلب)، هجرة 002 لحقول اسم/هاتف العميل على الطلب.

9. **اختصارات لوحة المفاتيح**: F1 طلب جديد، F2 بحث، F4 دفع، F5 تعليق، F8 المعلقة، Esc تفريغ البحث.

---

## 2. نتائج الفحص الآلي المباشر (Automated Test Proof)

```
✓ tests/phaseA.test.ts (3 passed)
✓ tests/phaseB.test.ts (9 passed)
✓ tests/phaseC.test.ts (8 passed)
✓ tests/phaseD.test.ts (18 passed)
  Totals Engine (9):
    - (unit + modifiers) * qty
    - percent/fixed discount + cap at subtotal
    - exclusive tax 14% on net
    - inclusive tax (total unchanged, tax extracted)
    - service charge dine-in only
    - delivery fee
    - rounding nearest 0.5 / 1 EGP
    - pricing defaults from settings
  Order Persistence (5):
    - snapshots + daily numbers increment (#1, #2)
    - table occupied on create, freed on pay
    - reject double payment
    - full held lifecycle: hold → list → resume → update → pay
    - updateOrder reapplies tax settings
  Delivery & Customers (2):
    - auto customer creation + order_count = 1 + zone fee
    - phone autofill + default addresses (no duplicate address)
  Arabic Search (2):
    - normalization (tashkeel, hamza, ة→ه, ى→ي)
    - fuzzy matching

Total Test Files: 4 passed (4)
Total Unit Tests: 38 passed (38)
TypeScript: 0 errors (renderer + electron)
Production Build: ✓ (dist + dist-electron)
```

---

## 3. كيفية التشغيل والاختبار اليدوي

```powershell
npm run dev   # شاشة POS كاملة مع قاعدة بيانات حقيقية
npx vitest    # اختبارات وحدة 38 ✓
```

سيناريو اختبار يدوي (دقيقة واحدة): فتح وردية → تاب فطير حلو → فطير عسل وقشطة → دفع (كاش 100) → الباقي يظهر → طلب جديد.

---

## 4. فجوات معروفة (Known Gaps — تُغطى في مراحل لاحقة)

- الطباعة (إيصال/تذكير مطبخ/وصل توصيل) — **المرحلة E**.
- لوحة الطلبات النشطة (حالات المطبخ) وسجل الطلبات والإلغاء/الاسترداد ووصف التحرك — **المرحلة F**.
- المخزون والتوصيف الوظيفي للوحات (إدارة) — **المرحلتان F2/F**.
