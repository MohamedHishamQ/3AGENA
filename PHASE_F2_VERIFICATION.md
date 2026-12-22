# وثيقة اعتماد وتوثيق المرحلة F2 — عجينة (Agina) POS
# Phase F2 Verification & Authentication Record: Inventory, Recipes & Stock Tracking

- **اسم المشروع:** عجينة (Agina) POS — تطبيق الكاشير المكتبي
- **المرحلة المعتمدة:** Phase F2: Inventory, Recipes & Stock Tracking (إدارة المواد الخام، ربط وصفات الطعام، الخصم الآلي عند البيع، دفتر حركات المخزون، وتنبيهات النواقص)
- **تاريخ الاعتماد:** 2026-10-22
- **الحالة:** معتمدة ومكتملة بنسبة 100% (Verified & Approved)

---

## 1. عناصر المرحلة F2 المنجزة (Features Implemented)

1. **محرك إدارة المخزون والمواد الخام (Inventory Service)** — `electron/services/inventory.service.ts`:
   - دفتر قيود حركات المخزون غير القابل للتعديل (Append-Only Ledger في `stock_movements`) يسجل كل حركة (شراء، بيع، هالك، تسوية جردية، وجبة موظف) مع السعر والسبب والمستخدم.
   - **الرصيد اللحظي المحدث (`current_qty`)**: تحديث فوري لرصيد المادة عند كل حركة.
   - **نظام التنبيه بالنواقص (`min_level`)**: فلترة المواد التي يقل رصيدها عن الحد الأدنى لتنبيه المالك والشيف بالطلب المسبق.
   - **تسجيل الهالك (`recordWaste`)**: تسجيل أي عوادم أو تلف في المواد بالكمية والسبب لخصمها ومحاسبة التشغيل.
   - **التسويات الجردية (`recordStockAdjustment`)**: حساب الفارق بين الجرد الفعلي ورصيد السيستم وتوليد قيد تسوية آلي.

2. **منظومة وصفات الطعام والخصم الآلي (Recipes & Auto Deduction)**:
   - ربط أصناف القائمة وأحجامها بالمكونات الخام (`recipes` و `recipe_lines`).
   - دالة الخصم الآلي `deductOrderStock(orderId, userId)`: عند إتمام الفاتورة، تفكك أسطر الطلب وتقوم بخصم نسب المكونات (مثل الدقيق، السمن، الجبن، الحشوات) تلقائياً من رصيد المخزن.

3. **إدارة الموردين والأقسام**:
   - تسجيل الموردين (`suppliers`) وبيانات الاتصال والملاحظات.
   - تصنيف المواد الخام (دقيق، جبن، لحوم، خضار، زيوت، تعبئة وتغليف).

4. **شاشة إدارة المخزن والمشتريات المتكاملة (Store & Purchases Screen)** — `src/features/inventory/InventoryScreen.tsx`:
   - شاشة بصرية سهلة وعصرية بالهوية الرسمية لعجينة (أحمر بورجوندي وأصفر كاناري).
   - بطاقات إحصائية ذكية: إجمالي الأصناف، خامات قاربت على النفاد، القيمة التقديرية للمخزون، إجمالي المشتريات.
   - فلترة وتصنيف وبحث فوري في أرصدة الخامات مع علامات واضحة لنقص الرصيد.
   - نافذة تسجيل فواتير الشراء والتوريد وتحديث التكلفة والرصيد فورياً.
   - سجل مراجعة فواتير الشراء السابقة وتفاصيل الأصناف المستلمة.
   - سجل دفتر حركات المخزن والهالك والتسويات الجردية.
   - زر لتجهيز خامات المطعم الافتراضية بنقرة واحدة (دقيق، سمن، موزاريلا، رومي، سجق، لحوم، كراتين).

5. **قنوات IPC الآمنة** — `electron/ipc/inventory.ipc.ts`:
   - قنوات الاستعلام والإضافة والتعديل وتسجيل فواتير الشراء وحذف المواد وتسجيل الهالك والجرد وحفظ الوصفات وإدارة الموردين.

---

## 2. نتائج الفحص الآلي المباشر (Automated Test Proof)

```
✓ tests/phaseF2.test.ts (8 passed)
  - Materials creation with initial quantity and ledger movement
  - Low stock alerts filter (current <= min_level)
  - Waste recording with negative ledger entry
  - Stock adjustment with variance tracking
  - Recipe linking and automated order deductions
  - Suppliers creation and listing
  - Purchase invoice recording, stock increment and ledger logging
  - Default restaurant materials seeding and soft delete
```
