/**
 * Agina POS - Inventory & Store Management Screen (إدارة المخزن والمشتريات والخامات)
 * 
 * Allows restaurant owners and managers to:
 * 1. Know and track all raw materials, stock units, and stock quantities
 * 2. Record purchases when buying supplies from suppliers
 * 3. Review purchase history, costs, and stock movement logs
 * 4. Record waste, spoilage, and stocktake counts
 * 5. Manage suppliers
 */

import React, { useState, useEffect, useMemo } from 'react';
import { SafeUser } from '@/types/api';

interface InventoryScreenProps {
  user: SafeUser;
  onBack: () => void;
}

interface Material {
  id: string;
  name_ar: string;
  name_en?: string;
  category_id?: string;
  category_name?: string;
  type: 'raw' | 'semi' | 'packaging' | 'resale';
  stock_unit: string;
  min_level: number;
  current_qty: number;
  avg_cost: number; // in piasters
  last_cost: number; // in piasters
  supplier_id?: string;
}

interface Category {
  id: string;
  name_ar: string;
  name_en?: string;
  sort_order: number;
}

interface Supplier {
  id: string;
  name: string;
  phone?: string;
  notes?: string;
}

interface PurchaseLine {
  id: string;
  purchase_id: string;
  material_id: string;
  material_name?: string;
  qty: number;
  unit: string;
  unit_price: number; // piasters
  line_total: number; // piasters
}

interface Purchase {
  id: string;
  supplier_id?: string;
  supplier_name?: string;
  supplier_phone?: string;
  user_name?: string;
  date: string;
  total: number; // piasters
  paid: number; // piasters
  payment_source?: string;
  notes?: string;
  created_at: string;
  lines?: PurchaseLine[];
}

interface StockMovement {
  id: string;
  material_id: string;
  material_name: string;
  stock_unit: string;
  type: string;
  qty: number;
  unit_cost: number;
  reason?: string;
  user_name?: string;
  created_at: string;
}

export function InventoryScreen({ user, onBack }: InventoryScreenProps) {
  const [activeTab, setActiveTab] = useState<'materials' | 'purchases' | 'movements' | 'suppliers'>('materials');
  const [materials, setMaterials] = useState<Material[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCatId, setSelectedCatId] = useState<string>('all');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [movementTypeFilter, setMovementTypeFilter] = useState<string>('all');

  // Modals state
  const [showAddMaterialModal, setShowAddMaterialModal] = useState(false);
  const [editingMaterial, setEditingMaterial] = useState<Material | null>(null);
  const [showPurchaseModal, setShowPurchaseModal] = useState(false);
  const [preselectedMaterialForPurchase, setPreselectedMaterialForPurchase] = useState<Material | null>(null);
  const [showAdjustmentModal, setShowAdjustmentModal] = useState(false);
  const [adjustingMaterial, setAdjustingMaterial] = useState<Material | null>(null);
  const [showWasteModal, setShowWasteModal] = useState(false);
  const [wastingMaterial, setWastingMaterial] = useState<Material | null>(null);
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [selectedPurchaseDetail, setSelectedPurchaseDetail] = useState<Purchase | null>(null);

  // Form states: Material
  const [matNameAr, setMatNameAr] = useState('');
  const [matNameEn, setMatNameEn] = useState('');
  const [matCatId, setMatCatId] = useState('');
  const [matType, setMatType] = useState<'raw' | 'packaging' | 'resale'>('raw');
  const [matUnit, setMatUnit] = useState('كجم');
  const [matMinLevel, setMatMinLevel] = useState('10');
  const [matCurrentQty, setMatCurrentQty] = useState('0');
  const [matAvgCostEgp, setMatAvgCostEgp] = useState('0');
  const [matSupplierId, setMatSupplierId] = useState('');

  // Form states: Purchase
  const [purSupplierId, setPurSupplierId] = useState('');
  const [purPaymentSource, setPurPaymentSource] = useState('safe');
  const [purNotes, setPurNotes] = useState('');
  const [purItems, setPurItems] = useState<Array<{ material_id: string; qty: string; unit_price_egp: string }>>([
    { material_id: '', qty: '1', unit_price_egp: '0' },
  ]);

  // Form states: Adjustment
  const [adjCountedQty, setAdjCountedQty] = useState('');
  const [adjReason, setAdjReason] = useState('جرد دوري للمخزن');

  // Form states: Waste
  const [wasteQty, setWasteQty] = useState('');
  const [wasteReason, setWasteReason] = useState('تلف أو انتهاء صلاحية');

  // Form states: Supplier
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supNotes, setSupNotes] = useState('');

  // Load all data
  const loadData = async () => {
    if (!window.api?.inventory) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [mats, cats, sups, purs, movs] = await Promise.all([
        window.api.inventory.listMaterials(),
        window.api.inventory.listMaterialCategories(),
        window.api.inventory.listSuppliers(),
        window.api.inventory.listPurchases(),
        window.api.inventory.listStockMovements(),
      ]);
      setMaterials(mats || []);
      setCategories(cats || []);
      setSuppliers(sups || []);
      setPurchases(purs || []);
      setMovements(movs || []);
    } catch (err: any) {
      console.error('Failed to load inventory data:', err);
      setErrorMsg(err.message || 'حدث خطأ أثناء تحميل بيانات المخزن');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const showNotification = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 4000);
  };

  // KPI Calculations
  const stats = useMemo(() => {
    const totalMaterials = materials.length;
    const lowStockCount = materials.filter((m) => m.current_qty <= m.min_level).length;
    const totalInventoryValuePiasters = materials.reduce((sum, m) => sum + (m.current_qty * (m.avg_cost || 0)), 0);
    const totalPurchasesEgp = purchases.reduce((sum, p) => sum + (p.total || 0), 0) / 100;

    return {
      totalMaterials,
      lowStockCount,
      totalInventoryValueEgp: totalInventoryValuePiasters / 100,
      totalPurchasesEgp,
    };
  }, [materials, purchases]);

  // Filtered Materials
  const filteredMaterials = useMemo(() => {
    return materials.filter((m) => {
      const matchSearch = m.name_ar.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (m.name_en && m.name_en.toLowerCase().includes(searchQuery.toLowerCase()));
      const matchCategory = selectedCatId === 'all' || m.category_id === selectedCatId;
      const matchLowStock = !lowStockOnly || m.current_qty <= m.min_level;
      return matchSearch && matchCategory && matchLowStock;
    });
  }, [materials, searchQuery, selectedCatId, lowStockOnly]);

  // Filtered Movements
  const filteredMovements = useMemo(() => {
    return movements.filter((mov) => {
      if (movementTypeFilter === 'all') return true;
      return mov.type === movementTypeFilter;
    });
  }, [movements, movementTypeFilter]);

  // Seed default materials
  const handleSeedDefaults = async () => {
    if (!window.api?.inventory) return;
    try {
      setLoading(true);
      const res = await window.api.inventory.seedDefaultMaterials(user.id);
      showNotification(res.message);
      await loadData();
    } catch (err: any) {
      setErrorMsg(err.message || 'فشل تجهيز الخامات الافتراضية');
    } finally {
      setLoading(false);
    }
  };

  // Open Add Material Modal
  const handleOpenAddMaterial = () => {
    setEditingMaterial(null);
    setMatNameAr('');
    setMatNameEn('');
    setMatCatId(categories[0]?.id || '');
    setMatType('raw');
    setMatUnit('كجم');
    setMatMinLevel('10');
    setMatCurrentQty('0');
    setMatAvgCostEgp('0');
    setMatSupplierId('');
    setShowAddMaterialModal(true);
  };

  // Open Edit Material Modal
  const handleOpenEditMaterial = (m: Material) => {
    setEditingMaterial(m);
    setMatNameAr(m.name_ar);
    setMatNameEn(m.name_en || '');
    setMatCatId(m.category_id || '');
    setMatType((m.type as any) || 'raw');
    setMatUnit(m.stock_unit || 'كجم');
    setMatMinLevel(String(m.min_level || 0));
    setMatCurrentQty(String(m.current_qty || 0));
    setMatAvgCostEgp(String((m.avg_cost || 0) / 100));
    setMatSupplierId(m.supplier_id || '');
    setShowAddMaterialModal(true);
  };

  // Save Material (Create or Update)
  const handleSaveMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.api?.inventory) return;
    if (!matNameAr.trim()) {
      alert('يرجى إدخال اسم المادة الخام');
      return;
    }

    try {
      const avgCostPiasters = Math.round(parseFloat(matAvgCostEgp || '0') * 100);
      const minLevelNum = parseFloat(matMinLevel || '0');
      const currentQtyNum = parseFloat(matCurrentQty || '0');

      if (editingMaterial) {
        await window.api.inventory.updateMaterial(editingMaterial.id, {
          name_ar: matNameAr.trim(),
          name_en: matNameEn.trim() || undefined,
          category_id: matCatId || undefined,
          type: matType,
          stock_unit: matUnit,
          min_level: minLevelNum,
          avg_cost: avgCostPiasters,
          supplier_id: matSupplierId || undefined,
        });
        showNotification(`تم تعديل بيانات "${matNameAr}" بنجاح`);
      } else {
        await window.api.inventory.createMaterial(user.id, {
          name_ar: matNameAr.trim(),
          name_en: matNameEn.trim() || undefined,
          category_id: matCatId || undefined,
          type: matType,
          stock_unit: matUnit,
          min_level: minLevelNum,
          current_qty: currentQtyNum,
          avg_cost: avgCostPiasters,
          supplier_id: matSupplierId || undefined,
        });
        showNotification(`تمت إضافة المادة الخام "${matNameAr}" بنجاح`);
      }
      setShowAddMaterialModal(false);
      await loadData();
    } catch (err: any) {
      alert(err.message || 'فشل حفظ المادة');
    }
  };

  // Delete Material
  const handleDeleteMaterial = async (m: Material) => {
    if (!window.api?.inventory) return;
    if (!confirm(`هل أنت متأكد من حذف المادة "${m.name_ar}" من المخزن؟`)) return;

    try {
      await window.api.inventory.deleteMaterial(m.id);
      showNotification(`تم حذف المادة "${m.name_ar}"`);
      await loadData();
    } catch (err: any) {
      alert(err.message || 'فشل حذف المادة');
    }
  };

  // Open Purchase Modal
  const handleOpenPurchase = (preselected?: Material) => {
    setPurSupplierId(preselected?.supplier_id || '');
    setPurPaymentSource('safe');
    setPurNotes('');
    if (preselected) {
      setPreselectedMaterialForPurchase(preselected);
      setPurItems([
        {
          material_id: preselected.id,
          qty: '10',
          unit_price_egp: String((preselected.avg_cost || 0) / 100),
        },
      ]);
    } else {
      setPreselectedMaterialForPurchase(null);
      setPurItems([
        {
          material_id: materials[0]?.id || '',
          qty: '1',
          unit_price_egp: String((materials[0]?.avg_cost || 0) / 100),
        },
      ]);
    }
    setShowPurchaseModal(true);
  };

  // Add line to purchase form
  const handleAddPurchaseLine = () => {
    setPurItems([...purItems, { material_id: materials[0]?.id || '', qty: '1', unit_price_egp: '0' }]);
  };

  // Remove line from purchase form
  const handleRemovePurchaseLine = (index: number) => {
    if (purItems.length === 1) return;
    setPurItems(purItems.filter((_, idx) => idx !== index));
  };

  // Update line in purchase form
  const handleUpdatePurchaseLine = (index: number, field: string, val: string) => {
    const updated = [...purItems];
    (updated[index] as any)[field] = val;
    if (field === 'material_id') {
      const mat = materials.find((m) => m.id === val);
      if (mat) {
        updated[index].unit_price_egp = String((mat.avg_cost || 0) / 100);
      }
    }
    setPurItems(updated);
  };

  // Purchase total preview
  const purchaseTotalEgp = useMemo(() => {
    return purItems.reduce((sum, item) => {
      const q = parseFloat(item.qty || '0');
      const p = parseFloat(item.unit_price_egp || '0');
      return sum + (q * p);
    }, 0);
  }, [purItems]);

  // Submit Purchase
  const handleSubmitPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.api?.inventory) return;

    for (const item of purItems) {
      if (!item.material_id) {
        alert('يرجى تحديد المادة لجميع بنود الفاتورة');
        return;
      }
      if (parseFloat(item.qty) <= 0) {
        alert('الكمية يجب أن تكون أكبر من صفر');
        return;
      }
    }

    try {
      const formattedItems = purItems.map((item) => {
        const mat = materials.find((m) => m.id === item.material_id);
        const qtyNum = parseFloat(item.qty);
        const unitPricePiasters = Math.round(parseFloat(item.unit_price_egp || '0') * 100);
        const lineTotalPiasters = Math.round(qtyNum * unitPricePiasters);
        return {
          material_id: item.material_id,
          qty: qtyNum,
          unit: mat?.stock_unit || 'كجم',
          unit_price: unitPricePiasters,
          line_total: lineTotalPiasters,
        };
      });

      await window.api.inventory.recordPurchase(user.id, {
        supplier_id: purSupplierId || undefined,
        payment_source: purPaymentSource,
        notes: purNotes.trim() || undefined,
        items: formattedItems,
      });

      showNotification(`تم تسجيل فاتورة المشتريات وإضافة المواد للمخزن بنجاح (${purchaseTotalEgp.toFixed(2)} ج.م)`);
      setShowPurchaseModal(false);
      await loadData();
    } catch (err: any) {
      alert(err.message || 'فشل تسجيل فاتورة المشتريات');
    }
  };

  // Open Adjustment Modal
  const handleOpenAdjustment = (m: Material) => {
    setAdjustingMaterial(m);
    setAdjCountedQty(String(m.current_qty));
    setAdjReason('تسوية جرد دوري بالمطعم');
    setShowAdjustmentModal(true);
  };

  // Submit Adjustment
  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.api?.inventory || !adjustingMaterial) return;

    const counted = parseFloat(adjCountedQty);
    if (isNaN(counted) || counted < 0) {
      alert('يرجى إدخال كمية صحيحة أكبر من أو تساوي صفر');
      return;
    }

    try {
      await window.api.inventory.recordAdjustment(
        user.id,
        adjustingMaterial.id,
        counted,
        adjReason.trim() || 'تسوية جردية'
      );
      showNotification(`تم تعديل رصيد "${adjustingMaterial.name_ar}" إلى ${counted} ${adjustingMaterial.stock_unit}`);
      setShowAdjustmentModal(false);
      await loadData();
    } catch (err: any) {
      alert(err.message || 'فشل حفظ التسوية الجردية');
    }
  };

  // Open Waste Modal
  const handleOpenWaste = (m: Material) => {
    setWastingMaterial(m);
    setWasteQty('1');
    setWasteReason('تالف أثناء التشغيل أو منتهي الصلاحية');
    setShowWasteModal(true);
  };

  // Submit Waste
  const handleSubmitWaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.api?.inventory || !wastingMaterial) return;

    const qty = parseFloat(wasteQty);
    if (isNaN(qty) || qty <= 0) {
      alert('يرجى إدخال كمية هالك أكبر من صفر');
      return;
    }

    try {
      await window.api.inventory.recordWaste(
        user.id,
        wastingMaterial.id,
        qty,
        wasteReason.trim() || 'هالك مخزن'
      );
      showNotification(`تم خصم ${qty} ${wastingMaterial.stock_unit} كهالك من "${wastingMaterial.name_ar}"`);
      setShowWasteModal(false);
      await loadData();
    } catch (err: any) {
      alert(err.message || 'فشل تسجيل الهالك');
    }
  };

  // Submit New Supplier
  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.api?.inventory) return;
    if (!supName.trim()) {
      alert('يرجى كتابة اسم المورد');
      return;
    }

    try {
      await window.api.inventory.createSupplier({
        name: supName.trim(),
        phone: supPhone.trim() || undefined,
        notes: supNotes.trim() || undefined,
      });
      showNotification(`تمت إضافة المورد "${supName}" بنجاح`);
      setShowSupplierModal(false);
      setSupName('');
      setSupPhone('');
      setSupNotes('');
      await loadData();
    } catch (err: any) {
      alert(err.message || 'فشل إضافة المورد');
    }
  };

  const getMovementTypeBadge = (type: string) => {
    switch (type) {
      case 'purchase':
        return <span className="bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded text-xs">توريد مشتريات</span>;
      case 'sale':
        return <span className="bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded text-xs">خصم مبيعات</span>;
      case 'waste':
        return <span className="bg-rose-100 text-rose-800 font-bold px-2 py-0.5 rounded text-xs">هالك وتالف</span>;
      case 'adjustment':
        return <span className="bg-blue-100 text-blue-800 font-bold px-2 py-0.5 rounded text-xs">تسوية جردية</span>;
      default:
        return <span className="bg-stone-100 text-stone-800 font-bold px-2 py-0.5 rounded text-xs">{type}</span>;
    }
  };

  return (
    <div className="min-h-screen bg-[#FFF4D8] flex flex-col font-['Cairo'] text-[#71330F] select-none" dir="rtl">
      {/* Top Header */}
      <header className="h-16 bg-[#FFC20E] border-b-2 border-[#71330F]/20 px-6 flex items-center justify-between shadow-sm z-20">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="w-10 h-10 rounded-xl bg-white/70 hover:bg-white text-[#B21F24] flex items-center justify-center font-bold text-lg border border-[#71330F]/20 transition-all cursor-pointer shadow-xs active:scale-95"
            title="العودة لنقطة البيع"
          >
            →
          </button>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xl">🏪</span>
              <h1 className="text-xl font-black text-[#B21F24]">إدارة المخزن والمشتريات والخامات</h1>
            </div>
            <p className="text-xs text-[#71330F]/80 font-bold">متابعة أرصدة المواد الخام وفواتير التوريد وتنبيهات النواقص</p>
          </div>
        </div>

        {/* Global Action Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => handleOpenPurchase()}
            className="h-10 px-4 rounded-xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-bold text-sm flex items-center gap-2 shadow-xs transition-all cursor-pointer active:scale-95"
          >
            <span>🛒</span>
            <span>فاتورة مشتريات جديدة</span>
          </button>
          <button
            type="button"
            onClick={handleOpenAddMaterial}
            className="h-10 px-4 rounded-xl bg-white hover:bg-white/90 text-[#71330F] border border-[#71330F]/30 font-bold text-sm flex items-center gap-2 shadow-xs transition-all cursor-pointer active:scale-95"
          >
            <span>➕</span>
            <span>إضافة خامة</span>
          </button>
          {materials.length === 0 && (
            <button
              type="button"
              onClick={handleSeedDefaults}
              className="h-10 px-4 rounded-xl bg-[#71330F] hover:bg-[#71330F]/90 text-[#FFF4D8] font-bold text-sm flex items-center gap-2 shadow-xs transition-all cursor-pointer active:scale-95"
              title="إضافة الخامات القياسية لمطعم الفطير والبيتزا تلقائياً"
            >
              <span>⚡</span>
              <span>تجهيز خامات المطعم الجاهزة</span>
            </button>
          )}
          <button
            type="button"
            onClick={loadData}
            className="w-10 h-10 rounded-xl bg-white/70 hover:bg-white text-[#71330F] border border-[#71330F]/20 flex items-center justify-center font-bold text-base transition-all cursor-pointer active:scale-95"
            title="تحديث البيانات"
          >
            🔄
          </button>
        </div>
      </header>

      {/* Notifications */}
      {successMsg && (
        <div className="bg-emerald-600 text-white text-sm font-bold py-2.5 px-6 shadow-md text-center flex items-center justify-center gap-2 transition-all">
          <span>✓</span>
          <span>{successMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div className="bg-rose-600 text-white text-sm font-bold py-2.5 px-6 shadow-md text-center flex items-center justify-center gap-2 transition-all">
          <span>⚠️</span>
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Container */}
      <main className="flex-1 p-6 max-w-7xl w-full mx-auto flex flex-col gap-5 overflow-hidden">
        {/* KPI Cards */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl p-4 border border-[#71330F]/15 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-[#71330F]/70">إجمالي الأصناف بالمخزن</p>
              <h3 className="text-2xl font-black text-[#71330F] mt-1">{stats.totalMaterials} خامة</h3>
            </div>
            <div className="w-12 h-12 rounded-xl bg-[#FFC20E]/30 flex items-center justify-center text-2xl">
              📦
            </div>
          </div>

          <div
            onClick={() => {
              setActiveTab('materials');
              setLowStockOnly(true);
            }}
            className={`rounded-2xl p-4 border shadow-xs flex items-center justify-between cursor-pointer transition-all ${
              stats.lowStockCount > 0
                ? 'bg-rose-50 border-rose-300 hover:bg-rose-100'
                : 'bg-white border-[#71330F]/15'
            }`}
          >
            <div>
              <p className="text-xs font-bold text-[#71330F]/70">نواقص قاربت على النفاد</p>
              <h3 className={`text-2xl font-black mt-1 ${stats.lowStockCount > 0 ? 'text-[#B21F24]' : 'text-emerald-700'}`}>
                {stats.lowStockCount} خامة
              </h3>
            </div>
            <div className="w-12 h-12 rounded-xl bg-rose-100 flex items-center justify-center text-2xl">
              ⚠️
            </div>
          </div>

          <div className="bg-white rounded-2xl p-4 border border-[#71330F]/15 shadow-xs flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-[#71330F]/70">قيمة المخزون التقديرية</p>
              <h3 className="text-2xl font-black text-[#71330F] mt-1">
                {stats.totalInventoryValueEgp.toLocaleString('ar-EG', { maximumFractionDigits: 1 })} ج.م
              </h3>
            </div>
            <div className="w-12 h-12 rounded-xl bg-emerald-100 flex items-center justify-center text-2xl">
              💰
            </div>
          </div>

          <div
            onClick={() => setActiveTab('purchases')}
            className="bg-white rounded-2xl p-4 border border-[#71330F]/15 shadow-xs flex items-center justify-between cursor-pointer hover:bg-white/80 transition-all"
          >
            <div>
              <p className="text-xs font-bold text-[#71330F]/70">إجمالي المشتريات المسجلة</p>
              <h3 className="text-2xl font-black text-[#B21F24] mt-1">
                {stats.totalPurchasesEgp.toLocaleString('ar-EG', { maximumFractionDigits: 1 })} ج.م
              </h3>
            </div>
            <div className="w-12 h-12 rounded-xl bg-blue-100 flex items-center justify-center text-2xl">
              🧾
            </div>
          </div>
        </section>

        {/* View Tabs */}
        <div className="flex items-center gap-2 bg-white/70 p-1.5 rounded-2xl border border-[#71330F]/15 shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab('materials')}
            className={`h-10 px-5 rounded-xl font-bold text-sm transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'materials'
                ? 'bg-[#B21F24] text-white shadow-xs'
                : 'text-[#71330F] hover:bg-white'
            }`}
          >
            <span>📦</span>
            <span>أرصدة الخامات والمخزون ({materials.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('purchases')}
            className={`h-10 px-5 rounded-xl font-bold text-sm transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'purchases'
                ? 'bg-[#B21F24] text-white shadow-xs'
                : 'text-[#71330F] hover:bg-white'
            }`}
          >
            <span>🧾</span>
            <span>فواتير وسجل المشتريات ({purchases.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('movements')}
            className={`h-10 px-5 rounded-xl font-bold text-sm transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'movements'
                ? 'bg-[#B21F24] text-white shadow-xs'
                : 'text-[#71330F] hover:bg-white'
            }`}
          >
            <span>📊</span>
            <span>سجل حركات المخزن والهالك ({movements.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('suppliers')}
            className={`h-10 px-5 rounded-xl font-bold text-sm transition-all cursor-pointer flex items-center gap-2 ${
              activeTab === 'suppliers'
                ? 'bg-[#B21F24] text-white shadow-xs'
                : 'text-[#71330F] hover:bg-white'
            }`}
          >
            <span>🚚</span>
            <span>دليل الموردين ({suppliers.length})</span>
          </button>
        </div>

        {/* Tab 1: Materials & Current Stock */}
        {activeTab === 'materials' && (
          <div className="flex-1 flex flex-col gap-4 bg-white rounded-3xl p-5 border border-[#71330F]/15 shadow-sm overflow-hidden">
            {/* Filter controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-1 min-w-[280px]">
                <div className="relative flex-1">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ابحث باسم الخامة (دقيق، موزاريلا، سمن...)"
                    className="w-full h-11 pr-10 pl-4 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-sm font-bold focus:outline-none focus:border-[#B21F24] focus:bg-white transition-all"
                  />
                  <span className="absolute right-3.5 top-3 text-[#71330F]/50">🔍</span>
                </div>

                <label className="flex items-center gap-2 cursor-pointer bg-[#FFF4D8]/60 px-3 h-11 rounded-xl border border-[#71330F]/20 text-xs font-bold text-[#71330F]">
                  <input
                    type="checkbox"
                    checked={lowStockOnly}
                    onChange={(e) => setLowStockOnly(e.target.checked)}
                    className="rounded text-[#B21F24] focus:ring-0"
                  />
                  <span>⚠️ النواقص فقط ({stats.lowStockCount})</span>
                </label>
              </div>

              {/* Categories Pills */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 max-w-xl">
                <button
                  type="button"
                  onClick={() => setSelectedCatId('all')}
                  className={`h-8 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer shrink-0 ${
                    selectedCatId === 'all'
                      ? 'bg-[#71330F] text-white'
                      : 'bg-[#FFF4D8] text-[#71330F] hover:bg-[#FFC20E]/40'
                  }`}
                >
                  الكل ({materials.length})
                </button>
                {categories.map((c) => {
                  const count = materials.filter((m) => m.category_id === c.id).length;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCatId(c.id)}
                      className={`h-8 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer shrink-0 ${
                        selectedCatId === c.id
                          ? 'bg-[#71330F] text-white'
                          : 'bg-[#FFF4D8] text-[#71330F] hover:bg-[#FFC20E]/40'
                      }`}
                    >
                      {c.name_ar} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Materials Table */}
            <div className="flex-1 overflow-auto border border-[#71330F]/10 rounded-2xl">
              {filteredMaterials.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-[#71330F]/60">
                  <span className="text-4xl mb-2">📦</span>
                  <p className="font-bold text-base">لا توجد خامات تطابق البحث</p>
                  {materials.length === 0 && (
                    <button
                      type="button"
                      onClick={handleSeedDefaults}
                      className="mt-3 px-4 py-2 bg-[#B21F24] text-white font-bold text-xs rounded-xl shadow-xs hover:bg-[#B21F24]/90 cursor-pointer"
                    >
                      تجهيز خامات المطعم الافتراضية الآن
                    </button>
                  )}
                </div>
              ) : (
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#FFC20E]/30 text-[#71330F] font-black border-b border-[#71330F]/15">
                      <th className="p-3.5">اسم الخامة</th>
                      <th className="p-3.5">التصنيف</th>
                      <th className="p-3.5">الرصيد الحالي بالمخزن</th>
                      <th className="p-3.5">حد الأمان</th>
                      <th className="p-3.5">متوسط التكلفة</th>
                      <th className="p-3.5">قيمة الرصيد</th>
                      <th className="p-3.5">حالة الرصيد</th>
                      <th className="p-3.5 text-center">إجراءات سريعة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#71330F]/10 font-bold">
                    {filteredMaterials.map((m) => {
                      const isLow = m.current_qty <= m.min_level;
                      const lineValueEgp = (m.current_qty * (m.avg_cost || 0)) / 100;
                      return (
                        <tr key={m.id} className={`hover:bg-[#FFF4D8]/30 transition-colors ${isLow ? 'bg-rose-50/50' : ''}`}>
                          <td className="p-3.5 font-black text-sm text-[#71330F]">
                            {m.name_ar}
                            {m.name_en && <span className="block text-[10px] text-[#71330F]/60 font-normal">{m.name_en}</span>}
                          </td>
                          <td className="p-3.5 text-[#71330F]/80">
                            {m.category_name || 'عام'}
                          </td>
                          <td className="p-3.5">
                            <span className="text-base font-black text-[#71330F]">
                              {m.current_qty.toLocaleString('ar-EG', { maximumFractionDigits: 2 })}
                            </span>{' '}
                            <span className="text-xs font-semibold text-[#71330F]/70">{m.stock_unit}</span>
                          </td>
                          <td className="p-3.5 text-[#71330F]/70">
                            {m.min_level} {m.stock_unit}
                          </td>
                          <td className="p-3.5 text-[#71330F]">
                            {((m.avg_cost || 0) / 100).toFixed(2)} ج.م / {m.stock_unit}
                          </td>
                          <td className="p-3.5 text-[#B21F24] font-black">
                            {lineValueEgp.toFixed(2)} ج.م
                          </td>
                          <td className="p-3.5">
                            {isLow ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-black bg-rose-100 text-rose-800">
                                <span className="w-2 h-2 rounded-full bg-rose-600 animate-pulse"></span>
                                ناقص / اشترِ الآن
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-black bg-emerald-100 text-emerald-800">
                                <span className="w-2 h-2 rounded-full bg-emerald-600"></span>
                                كافٍ
                              </span>
                            )}
                          </td>
                          <td className="p-3.5">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenPurchase(m)}
                                className="h-8 px-2.5 rounded-lg bg-[#B21F24] text-white hover:bg-[#B21F24]/90 font-bold text-xs flex items-center gap-1 cursor-pointer transition-all active:scale-95"
                                title="شراء وتوريد لهذه الخامة"
                              >
                                <span>🛒</span>
                                <span>شراء</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenAdjustment(m)}
                                className="h-8 px-2 rounded-lg bg-blue-100 text-blue-800 hover:bg-blue-200 font-bold text-xs flex items-center gap-1 cursor-pointer transition-all"
                                title="جرد وتعديل الرصيد الفعلي"
                              >
                                <span>⚖️</span>
                                <span>جرد</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenWaste(m)}
                                className="h-8 px-2 rounded-lg bg-amber-100 text-amber-800 hover:bg-amber-200 font-bold text-xs flex items-center gap-1 cursor-pointer transition-all"
                                title="تسجيل هالك أو تالف"
                              >
                                <span>🗑️</span>
                                <span>هالك</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenEditMaterial(m)}
                                className="h-8 w-8 rounded-lg bg-stone-100 text-[#71330F] hover:bg-stone-200 font-bold text-xs flex items-center justify-center cursor-pointer transition-all"
                                title="تعديل بيانات الخامة"
                              >
                                ✏️
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteMaterial(m)}
                                className="h-8 w-8 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 font-bold text-xs flex items-center justify-center cursor-pointer transition-all"
                                title="حذف الخامة"
                              >
                                ✕
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* Tab 2: Purchases History (سجل فواتير المشتريات ومراجعتها) */}
        {activeTab === 'purchases' && (
          <div className="flex-1 flex flex-col gap-4 bg-white rounded-3xl p-5 border border-[#71330F]/15 shadow-sm overflow-hidden">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-black text-[#B21F24]">فواتير المشتريات وتوريدات المخزن</h2>
                <p className="text-xs text-[#71330F]/70 font-semibold">مراجعة تواريخ الشراء، الموردين، الأصناف المستلمة، والمبالغ المدفوعة</p>
              </div>
              <button
                type="button"
                onClick={() => handleOpenPurchase()}
                className="h-10 px-4 rounded-xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-bold text-xs flex items-center gap-2 shadow-xs transition-all cursor-pointer"
              >
                <span>🛒</span>
                <span>تسجيل فاتورة شراء جديدة</span>
              </button>
            </div>

            <div className="flex-1 overflow-auto border border-[#71330F]/10 rounded-2xl">
              {purchases.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-[#71330F]/60">
                  <span className="text-4xl mb-2">🧾</span>
                  <p className="font-bold text-base">لا توجد فواتير مشتريات مسجلة بعد</p>
                  <p className="text-xs mt-1">سجل أول فاتورة مشتريات بالضغط على زر "تسجيل فاتورة شراء جديدة" أعلاه</p>
                </div>
              ) : (
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#FFC20E]/30 text-[#71330F] font-black border-b border-[#71330F]/15">
                      <th className="p-3.5">تاريخ الفاتورة</th>
                      <th className="p-3.5">المورد</th>
                      <th className="p-3.5">عدد البنود</th>
                      <th className="p-3.5">طريقة الدفع</th>
                      <th className="p-3.5">إجمالي الفاتورة</th>
                      <th className="p-3.5">المسؤول عن التسجيل</th>
                      <th className="p-3.5">ملاحظات</th>
                      <th className="p-3.5 text-center">تفاصيل الأصناف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#71330F]/10 font-bold">
                    {purchases.map((p) => {
                      const totalEgp = (p.total || 0) / 100;
                      return (
                        <tr key={p.id} className="hover:bg-[#FFF4D8]/30 transition-colors">
                          <td className="p-3.5 text-[#71330F]">
                            {new Date(p.created_at).toLocaleDateString('ar-EG', {
                              year: 'numeric',
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                          <td className="p-3.5 font-black text-sm text-[#71330F]">
                            {p.supplier_name || 'مشتريات سوق / نقدي'}
                            {p.supplier_phone && <span className="block text-[10px] text-[#71330F]/60">{p.supplier_phone}</span>}
                          </td>
                          <td className="p-3.5 text-[#71330F]">
                            <span className="bg-stone-100 px-2 py-0.5 rounded text-xs">
                              {p.lines?.length || 1} أصناف
                            </span>
                          </td>
                          <td className="p-3.5 text-[#71330F]/80">
                            {p.payment_source === 'drawer' && 'درج الكاشير'}
                            {p.payment_source === 'safe' && 'خزينة المحل'}
                            {p.payment_source === 'bank' && 'حساب بنكي'}
                            {p.payment_source === 'wallet' && 'محفظة إلكترونية'}
                            {p.payment_source === 'credit' && 'آجل / ذمم'}
                            {!['drawer', 'safe', 'bank', 'wallet', 'credit'].includes(p.payment_source || '') && 'نقدي'}
                          </td>
                          <td className="p-3.5 text-[#B21F24] font-black text-sm">
                            {totalEgp.toFixed(2)} ج.م
                          </td>
                          <td className="p-3.5 text-[#71330F]/70">
                            {p.user_name || 'المالك'}
                          </td>
                          <td className="p-3.5 text-[#71330F]/70">
                            {p.notes || '-'}
                          </td>
                          <td className="p-3.5 text-center">
                            <button
                              type="button"
                              onClick={() => setSelectedPurchaseDetail(p)}
                              className="h-8 px-3 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 font-bold text-xs inline-flex items-center gap-1 cursor-pointer transition-all"
                            >
                              <span>🔍</span>
                              <span>عرض الأصناف</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* Tab 3: Stock Movements History (سجل حركات المخزن والهالك) */}
        {activeTab === 'movements' && (
          <div className="flex-1 flex flex-col gap-4 bg-white rounded-3xl p-5 border border-[#71330F]/15 shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-black text-[#B21F24]">سجل الحركات الجردية وحركات المخزن</h2>
                <p className="text-xs text-[#71330F]/70 font-semibold">سجل لا يقبل التعديل يوثق كل إضافة، استهلاك مبيعات، تسوية، أو هالك</p>
              </div>

              {/* Movement Type Filter */}
              <div className="flex items-center gap-1.5 bg-[#FFF4D8] p-1 rounded-xl border border-[#71330F]/15">
                {[
                  { id: 'all', label: 'كل الحركات' },
                  { id: 'purchase', label: 'مشتريات 🟢' },
                  { id: 'sale', label: 'مبيعات 🟡' },
                  { id: 'waste', label: 'هالك 🔴' },
                  { id: 'adjustment', label: 'تسوية 🔵' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setMovementTypeFilter(t.id)}
                    className={`h-7 px-2.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      movementTypeFilter === t.id
                        ? 'bg-[#B21F24] text-white shadow-xs'
                        : 'text-[#71330F] hover:bg-white/60'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-auto border border-[#71330F]/10 rounded-2xl">
              {filteredMovements.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-[#71330F]/60">
                  <span className="text-4xl mb-2">📊</span>
                  <p className="font-bold text-base">لا توجد حركات مسجلة</p>
                </div>
              ) : (
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#FFC20E]/30 text-[#71330F] font-black border-b border-[#71330F]/15">
                      <th className="p-3.5">الوقت والتاريخ</th>
                      <th className="p-3.5">نوع الحركة</th>
                      <th className="p-3.5">اسم الخامة</th>
                      <th className="p-3.5">الكمية</th>
                      <th className="p-3.5">سعر الوحدة</th>
                      <th className="p-3.5">السبب / البيان</th>
                      <th className="p-3.5">المسؤول</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#71330F]/10 font-bold">
                    {filteredMovements.map((mov) => {
                      const isPositive = mov.qty > 0;
                      return (
                        <tr key={mov.id} className="hover:bg-[#FFF4D8]/30 transition-colors">
                          <td className="p-3.5 text-[#71330F]/80">
                            {new Date(mov.created_at).toLocaleDateString('ar-EG', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                          <td className="p-3.5">{getMovementTypeBadge(mov.type)}</td>
                          <td className="p-3.5 font-black text-sm text-[#71330F]">{mov.material_name}</td>
                          <td className="p-3.5 font-black text-sm">
                            <span className={isPositive ? 'text-emerald-700' : 'text-rose-700'}>
                              {isPositive ? `+${mov.qty}` : mov.qty} {mov.stock_unit}
                            </span>
                          </td>
                          <td className="p-3.5 text-[#71330F]/80">
                            {mov.unit_cost ? `${(mov.unit_cost / 100).toFixed(2)} ج.م` : '-'}
                          </td>
                          <td className="p-3.5 text-[#71330F]/80">{mov.reason || '-'}</td>
                          <td className="p-3.5 text-[#71330F]/60">{mov.user_name || 'النظام'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* Tab 4: Suppliers Management (دليل الموردين) */}
        {activeTab === 'suppliers' && (
          <div className="flex-1 flex flex-col gap-4 bg-white rounded-3xl p-5 border border-[#71330F]/15 shadow-sm overflow-hidden">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-lg font-black text-[#B21F24]">دليل الموردين وشركات التوريد</h2>
                <p className="text-xs text-[#71330F]/70 font-semibold">جهات توريد الدقيق، الأجبان، اللحوم، والتغليف</p>
              </div>
              <button
                type="button"
                onClick={() => setShowSupplierModal(true)}
                className="h-10 px-4 rounded-xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-bold text-xs flex items-center gap-2 shadow-xs transition-all cursor-pointer"
              >
                <span>➕</span>
                <span>إضافة مورد جديد</span>
              </button>
            </div>

            <div className="flex-1 overflow-auto border border-[#71330F]/10 rounded-2xl">
              {suppliers.length === 0 ? (
                <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-[#71330F]/60">
                  <span className="text-4xl mb-2">🚚</span>
                  <p className="font-bold text-base">لا يوجد موردون مسجلون حالياً</p>
                </div>
              ) : (
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#FFC20E]/30 text-[#71330F] font-black border-b border-[#71330F]/15">
                      <th className="p-3.5">اسم المورد / الشركة</th>
                      <th className="p-3.5">رقم الهاتف والتواصل</th>
                      <th className="p-3.5">ملاحظات والتوريدات المعتادة</th>
                      <th className="p-3.5 text-center">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#71330F]/10 font-bold">
                    {suppliers.map((s) => (
                      <tr key={s.id} className="hover:bg-[#FFF4D8]/30 transition-colors">
                        <td className="p-3.5 font-black text-sm text-[#71330F]">{s.name}</td>
                        <td className="p-3.5 text-sm text-[#71330F]/80 font-mono" dir="ltr">{s.phone || '-'}</td>
                        <td className="p-3.5 text-[#71330F]/70">{s.notes || '-'}</td>
                        <td className="p-3.5 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setPurSupplierId(s.id);
                              setShowPurchaseModal(true);
                            }}
                            className="h-8 px-3 rounded-lg bg-[#B21F24] text-white hover:bg-[#B21F24]/90 font-bold text-xs inline-flex items-center gap-1 cursor-pointer transition-all"
                          >
                            <span>🛒</span>
                            <span>تسجيل فاتورة للمورد</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </main>

      {/* ========================================================================= */}
      {/* MODAL 1: Record Purchase Invoice (تسجيل فاتورة مشتريات وتوريد للمخزن) */}
      {/* ========================================================================= */}
      {showPurchaseModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-2xl w-full border-2 border-[#71330F]/20 overflow-hidden flex flex-col max-h-[90vh] animate-in fade-in duration-200">
            <div className="p-5 bg-[#FFC20E] border-b-2 border-[#71330F]/20 flex items-center justify-between">
              <div>
                <h3 className="text-xl font-black text-[#B21F24]">تسجيل فاتورة شراء وتوريد خامات</h3>
                <p className="text-xs text-[#71330F] font-bold">إضافة أصناف جديدة للرصيد وتحديث متوسط التكلفة</p>
              </div>
              <button
                type="button"
                onClick={() => setShowPurchaseModal(false)}
                className="w-9 h-9 rounded-full bg-white/70 hover:bg-white text-[#71330F] font-bold text-lg flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitPurchase} className="p-6 flex-1 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#71330F] mb-1">المورد</label>
                  <select
                    value={purSupplierId}
                    onChange={(e) => setPurSupplierId(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-xs font-bold focus:outline-none focus:border-[#B21F24]"
                  >
                    <option value="">مشتريات سوق / نقدي (بدون مورد محدد)</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#71330F] mb-1">طريقة الدفع ومصدر الأموال</label>
                  <select
                    value={purPaymentSource}
                    onChange={(e) => setPurPaymentSource(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-xs font-bold focus:outline-none focus:border-[#B21F24]"
                  >
                    <option value="safe">خزينة المحل الرئيسية (الخزنة)</option>
                    <option value="drawer">درج نقدية الكاشير</option>
                    <option value="bank">الحساب البنكي</option>
                    <option value="wallet">محفظة إلكترونية / انستاباي</option>
                    <option value="credit">آجل / ذمم موردين</option>
                  </select>
                </div>
              </div>

              {/* Items List */}
              <div className="border border-[#71330F]/15 rounded-2xl p-4 bg-[#FFF4D8]/20 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-black text-[#71330F]">أصناف الفاتورة والخامات المشتراة</h4>
                  <button
                    type="button"
                    onClick={handleAddPurchaseLine}
                    className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1 cursor-pointer transition-all"
                  >
                    <span>➕</span>
                    <span>إضافة بند آخر</span>
                  </button>
                </div>

                {purItems.map((line, idx) => {
                  const lineMat = materials.find((m) => m.id === line.material_id);
                  const subTotal = (parseFloat(line.qty || '0') * parseFloat(line.unit_price_egp || '0')).toFixed(2);
                  return (
                    <div key={idx} className="flex flex-wrap items-end gap-2 bg-white p-3 rounded-xl border border-[#71330F]/15">
                      <div className="flex-1 min-w-[160px]">
                        <label className="block text-[11px] font-bold text-[#71330F]/80 mb-1">الخامة</label>
                        <select
                          value={line.material_id}
                          onChange={(e) => handleUpdatePurchaseLine(idx, 'material_id', e.target.value)}
                          className="w-full h-10 px-2.5 rounded-lg bg-[#FFF4D8]/40 border border-[#71330F]/20 text-xs font-bold"
                          required
                        >
                          <option value="">اختر الخامة...</option>
                          {materials.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name_ar} ({m.stock_unit})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="w-24">
                        <label className="block text-[11px] font-bold text-[#71330F]/80 mb-1">
                          الكمية ({lineMat?.stock_unit || 'وحدة'})
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0.01"
                          value={line.qty}
                          onChange={(e) => handleUpdatePurchaseLine(idx, 'qty', e.target.value)}
                          className="w-full h-10 px-2.5 rounded-lg bg-[#FFF4D8]/40 border border-[#71330F]/20 text-xs font-bold"
                          required
                        />
                      </div>

                      <div className="w-28">
                        <label className="block text-[11px] font-bold text-[#71330F]/80 mb-1">سعر الوحدة (ج.م)</label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={line.unit_price_egp}
                          onChange={(e) => handleUpdatePurchaseLine(idx, 'unit_price_egp', e.target.value)}
                          className="w-full h-10 px-2.5 rounded-lg bg-[#FFF4D8]/40 border border-[#71330F]/20 text-xs font-bold"
                          required
                        />
                      </div>

                      <div className="w-24 text-left">
                        <span className="block text-[10px] text-[#71330F]/60">الإجمالي</span>
                        <span className="text-xs font-black text-[#B21F24]">{subTotal} ج.م</span>
                      </div>

                      {purItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemovePurchaseLine(idx)}
                          className="w-8 h-10 rounded-lg text-rose-600 hover:bg-rose-50 font-bold flex items-center justify-center cursor-pointer"
                          title="حذف البند"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">ملاحظات أو رقم إيصال التوريد</label>
                <input
                  type="text"
                  value={purNotes}
                  onChange={(e) => setPurNotes(e.target.value)}
                  placeholder="مثال: فاتورة توريد رقم 1402 أو شيكارة دقيق استخراج 72%"
                  className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-xs font-bold focus:outline-none focus:border-[#B21F24]"
                />
              </div>

              {/* Total & Submit */}
              <div className="bg-[#FFC20E]/20 p-4 rounded-2xl flex items-center justify-between border border-[#FFC20E]/40">
                <div>
                  <span className="text-xs font-bold text-[#71330F]">إجمالي قيمة الفاتورة:</span>
                  <div className="text-2xl font-black text-[#B21F24]">{purchaseTotalEgp.toFixed(2)} ج.م</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowPurchaseModal(false)}
                    className="h-11 px-4 rounded-xl bg-stone-200 text-[#71330F] font-bold text-xs hover:bg-stone-300 transition-all cursor-pointer"
                  >
                    إلغاء
                  </button>
                  <button
                    type="submit"
                    className="h-11 px-6 rounded-xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-black text-sm shadow-md transition-all cursor-pointer active:scale-95"
                  >
                    حفظ وتوريد للمخزن ✓
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: Add / Edit Material (إضافة وتعديل مادة خام) */}
      {/* ========================================================================= */}
      {showAddMaterialModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full border-2 border-[#71330F]/20 overflow-hidden flex flex-col animate-in fade-in duration-200">
            <div className="p-5 bg-[#FFC20E] border-b-2 border-[#71330F]/20 flex items-center justify-between">
              <div>
                <h3 className="text-xl font-black text-[#B21F24]">
                  {editingMaterial ? 'تعديل بيانات الخامة' : 'إضافة مادة خام جديدة'}
                </h3>
                <p className="text-xs text-[#71330F] font-bold">تسجيل الخامة في بطاقة المخزون ووحدة القياس والتكلفة</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddMaterialModal(false)}
                className="w-9 h-9 rounded-full bg-white/70 hover:bg-white text-[#71330F] font-bold text-lg flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveMaterial} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">اسم المادة الخام (بالعربية) *</label>
                <input
                  type="text"
                  value={matNameAr}
                  onChange={(e) => setMatNameAr(e.target.value)}
                  placeholder="مثال: جبنة موزاريلا طبيعي، دقيق 72%، سمن بلدي"
                  className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-sm font-bold focus:outline-none focus:border-[#B21F24]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">الاسم بالإنجليزية (اختياري)</label>
                <input
                  type="text"
                  value={matNameEn}
                  onChange={(e) => setMatNameEn(e.target.value)}
                  placeholder="e.g. Mozzarella Cheese, Flour"
                  className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-sm font-bold focus:outline-none focus:border-[#B21F24]"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#71330F] mb-1">التصنيف</label>
                  <select
                    value={matCatId}
                    onChange={(e) => setMatCatId(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-xs font-bold focus:outline-none focus:border-[#B21F24]"
                  >
                    <option value="">عام / أخرى</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name_ar}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#71330F] mb-1">وحدة القياس بالمخزن</label>
                  <select
                    value={matUnit}
                    onChange={(e) => setMatUnit(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-xs font-bold focus:outline-none focus:border-[#B21F24]"
                  >
                    <option value="كجم">كيلوجرام (كجم)</option>
                    <option value="جرام">جرام</option>
                    <option value="لتر">لتر</option>
                    <option value="مل">مليلتر (مل)</option>
                    <option value="قطعة">قطعة / كرتونة</option>
                    <option value="علبة">علبة</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#71330F] mb-1">حد الأمان (تنبيه النقص)</label>
                  <input
                    type="number"
                    step="any"
                    value={matMinLevel}
                    onChange={(e) => setMatMinLevel(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-sm font-bold focus:outline-none focus:border-[#B21F24]"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#71330F] mb-1">متوسط سعر التكلفة (ج.م)</label>
                  <input
                    type="number"
                    step="any"
                    value={matAvgCostEgp}
                    onChange={(e) => setMatAvgCostEgp(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-sm font-bold focus:outline-none focus:border-[#B21F24]"
                  />
                </div>
              </div>

              {!editingMaterial && (
                <div>
                  <label className="block text-xs font-bold text-[#71330F] mb-1">الرصيد الافتتاحي الأولي (الكمية الحالية)</label>
                  <input
                    type="number"
                    step="any"
                    value={matCurrentQty}
                    onChange={(e) => setMatCurrentQty(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-sm font-bold focus:outline-none focus:border-[#B21F24]"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">المورد المفضل (اختياري)</label>
                <select
                  value={matSupplierId}
                  onChange={(e) => setMatSupplierId(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-xs font-bold focus:outline-none focus:border-[#B21F24]"
                >
                  <option value="">بدون مورد محدد</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#71330F]/10">
                <button
                  type="button"
                  onClick={() => setShowAddMaterialModal(false)}
                  className="h-11 px-4 rounded-xl bg-stone-200 text-[#71330F] font-bold text-xs hover:bg-stone-300 transition-all cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-11 px-6 rounded-xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-black text-sm shadow-md transition-all cursor-pointer active:scale-95"
                >
                  {editingMaterial ? 'حفظ التعديلات ✓' : 'إضافة المادة الخام ✓'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: Stocktake Adjustment (جرد وتعديل رصيد المخزن) */}
      {/* ========================================================================= */}
      {showAdjustmentModal && adjustingMaterial && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full border-2 border-[#71330F]/20 overflow-hidden flex flex-col animate-in fade-in duration-200">
            <div className="p-5 bg-[#FFC20E] border-b-2 border-[#71330F]/20 flex items-center justify-between">
              <div>
                <h3 className="text-xl font-black text-[#B21F24]">جرد وتعديل رصيد</h3>
                <p className="text-xs text-[#71330F] font-bold">{adjustingMaterial.name_ar}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAdjustmentModal(false)}
                className="w-9 h-9 rounded-full bg-white/70 hover:bg-white text-[#71330F] font-bold text-lg flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitAdjustment} className="p-6 space-y-4">
              <div className="bg-[#FFF4D8] p-4 rounded-2xl border border-[#71330F]/20 flex justify-between items-center">
                <span className="text-xs font-bold text-[#71330F]">الرصيد الحالي المسجل بالسيستم:</span>
                <span className="text-lg font-black text-[#71330F]">
                  {adjustingMaterial.current_qty} {adjustingMaterial.stock_unit}
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">
                  الرصيد الفعلي بعد العدّ اليدوي ({adjustingMaterial.stock_unit}) *
                </label>
                <input
                  type="number"
                  step="any"
                  value={adjCountedQty}
                  onChange={(e) => setAdjCountedQty(e.target.value)}
                  className="w-full h-12 px-3 rounded-xl bg-white border-2 border-[#B21F24] text-lg font-black text-center focus:outline-none"
                  required
                />
              </div>

              {adjCountedQty !== '' && (
                <div className="text-center font-bold text-xs">
                  الفارق: {' '}
                  <span
                    className={
                      parseFloat(adjCountedQty) - adjustingMaterial.current_qty >= 0
                        ? 'text-emerald-700'
                        : 'text-rose-700'
                    }
                  >
                    {(parseFloat(adjCountedQty) - adjustingMaterial.current_qty).toFixed(2)} {adjustingMaterial.stock_unit}
                  </span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">سبب التسوية / بيان الجرد</label>
                <input
                  type="text"
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="مثال: جرد نهاية الأسبوع، تصحيح خطأ إدخال سابق"
                  className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-xs font-bold focus:outline-none focus:border-[#B21F24]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#71330F]/10">
                <button
                  type="button"
                  onClick={() => setShowAdjustmentModal(false)}
                  className="h-11 px-4 rounded-xl bg-stone-200 text-[#71330F] font-bold text-xs hover:bg-stone-300 transition-all cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-11 px-6 rounded-xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-black text-sm shadow-md transition-all cursor-pointer active:scale-95"
                >
                  تأكيد وحفظ الجرد ✓
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 4: Record Waste (تسجيل هالك وتالف) */}
      {/* ========================================================================= */}
      {showWasteModal && wastingMaterial && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full border-2 border-[#71330F]/20 overflow-hidden flex flex-col animate-in fade-in duration-200">
            <div className="p-5 bg-rose-600 text-white border-b-2 border-rose-700 flex items-center justify-between">
              <div>
                <h3 className="text-xl font-black">تسجيل هالك وتالف</h3>
                <p className="text-xs text-rose-100 font-bold">{wastingMaterial.name_ar}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowWasteModal(false)}
                className="w-9 h-9 rounded-full bg-white/20 hover:bg-white/40 text-white font-bold text-lg flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSubmitWaste} className="p-6 space-y-4">
              <div className="bg-rose-50 p-4 rounded-2xl border border-rose-200 text-xs text-rose-800 font-bold">
                سيتم خصم الكمية المحددة مباشرة من رصيد المخزن وتسجيلها في تقرير الهالك والتالف.
              </div>

              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">
                  كمية الهالك المراد خصمها ({wastingMaterial.stock_unit}) *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.01"
                  value={wasteQty}
                  onChange={(e) => setWasteQty(e.target.value)}
                  className="w-full h-12 px-3 rounded-xl bg-white border-2 border-rose-500 text-lg font-black text-center focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">سبب الهالك أو التلف *</label>
                <select
                  value={wasteReason}
                  onChange={(e) => setWasteReason(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-xs font-bold focus:outline-none focus:border-[#B21F24]"
                >
                  <option value="تلف أو انتهاء صلاحية">تلف أو انتهاء صلاحية</option>
                  <option value="حرق أو خطأ تشغيل بالفرن">حرق أو خطأ تشغيل بالفرن</option>
                  <option value="كسر أو تسريب أثناء النقل">كسر أو تسريب أثناء النقل</option>
                  <option value="وجبة عاملين / طعام موظفين">وجبة عاملين / طعام موظفين</option>
                  <option value="أخرى">أخرى</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#71330F]/10">
                <button
                  type="button"
                  onClick={() => setShowWasteModal(false)}
                  className="h-11 px-4 rounded-xl bg-stone-200 text-[#71330F] font-bold text-xs hover:bg-stone-300 transition-all cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-11 px-6 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-sm shadow-md transition-all cursor-pointer active:scale-95"
                >
                  خصم الهالك الآن ✓
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 5: Add Supplier (إضافة مورد جديد) */}
      {/* ========================================================================= */}
      {showSupplierModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full border-2 border-[#71330F]/20 overflow-hidden flex flex-col animate-in fade-in duration-200">
            <div className="p-5 bg-[#FFC20E] border-b-2 border-[#71330F]/20 flex items-center justify-between">
              <div>
                <h3 className="text-xl font-black text-[#B21F24]">إضافة مورد جديد</h3>
                <p className="text-xs text-[#71330F] font-bold">تسجيل بيانات المورد للتواصل وسرعة فواتير الشراء</p>
              </div>
              <button
                type="button"
                onClick={() => setShowSupplierModal(false)}
                className="w-9 h-9 rounded-full bg-white/70 hover:bg-white text-[#71330F] font-bold text-lg flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveSupplier} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">اسم المورد أو الشركة *</label>
                <input
                  type="text"
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                  placeholder="مثال: شركة مطاحن السلام، مزارع الخير"
                  className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-sm font-bold focus:outline-none focus:border-[#B21F24]"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">رقم الهاتف والتواصل</label>
                <input
                  type="text"
                  value={supPhone}
                  onChange={(e) => setSupPhone(e.target.value)}
                  placeholder="010XXXXXXXX"
                  className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-sm font-bold font-mono focus:outline-none focus:border-[#B21F24]"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">ملاحظات والتوريدات المعتادة</label>
                <input
                  type="text"
                  value={supNotes}
                  onChange={(e) => setSupNotes(e.target.value)}
                  placeholder="توريد دقيق أسبوعي، أجبان، تعبئة وتغليف"
                  className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/20 text-xs font-bold focus:outline-none focus:border-[#B21F24]"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#71330F]/10">
                <button
                  type="button"
                  onClick={() => setShowSupplierModal(false)}
                  className="h-11 px-4 rounded-xl bg-stone-200 text-[#71330F] font-bold text-xs hover:bg-stone-300 transition-all cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="h-11 px-6 rounded-xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-black text-sm shadow-md transition-all cursor-pointer active:scale-95"
                >
                  حفظ المورد ✓
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 6: Purchase Details Review (مراجعة تفاصيل فاتورة مشتريات) */}
      {/* ========================================================================= */}
      {selectedPurchaseDetail && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl shadow-2xl max-w-xl w-full border-2 border-[#71330F]/20 overflow-hidden flex flex-col animate-in fade-in duration-200">
            <div className="p-5 bg-[#FFC20E] border-b-2 border-[#71330F]/20 flex items-center justify-between">
              <div>
                <h3 className="text-xl font-black text-[#B21F24]">تفاصيل فاتورة المشتريات</h3>
                <p className="text-xs text-[#71330F] font-bold">
                  {selectedPurchaseDetail.supplier_name || 'مشتريات سوق'} - {selectedPurchaseDetail.date}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPurchaseDetail(null)}
                className="w-9 h-9 rounded-full bg-white/70 hover:bg-white text-[#71330F] font-bold text-lg flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="border border-[#71330F]/15 rounded-2xl overflow-hidden">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#FFC20E]/20 text-[#71330F] font-black border-b border-[#71330F]/10">
                      <th className="p-3">اسم الخامة</th>
                      <th className="p-3">الكمية</th>
                      <th className="p-3">سعر الوحدة</th>
                      <th className="p-3">الإجمالي</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#71330F]/10 font-bold">
                    {selectedPurchaseDetail.lines?.map((line) => (
                      <tr key={line.id}>
                        <td className="p-3 text-[#71330F]">{line.material_name}</td>
                        <td className="p-3">
                          {line.qty} {line.unit}
                        </td>
                        <td className="p-3">{(line.unit_price / 100).toFixed(2)} ج.م</td>
                        <td className="p-3 text-[#B21F24] font-black">{(line.line_total / 100).toFixed(2)} ج.م</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="bg-[#FFF4D8] p-4 rounded-2xl border border-[#71330F]/20 flex justify-between items-center font-bold">
                <div>
                  <span className="text-xs text-[#71330F]/70">إجمالي الفاتورة:</span>
                  <div className="text-xl font-black text-[#B21F24]">
                    {((selectedPurchaseDetail.total || 0) / 100).toFixed(2)} ج.م
                  </div>
                </div>
                {selectedPurchaseDetail.notes && (
                  <div className="text-xs text-[#71330F]">
                    <span className="font-semibold text-[#71330F]/60">ملاحظات:</span> {selectedPurchaseDetail.notes}
                  </div>
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setSelectedPurchaseDetail(null)}
                  className="h-11 px-6 rounded-xl bg-[#71330F] text-white font-bold text-xs hover:bg-[#71330F]/90 cursor-pointer"
                >
                  إغلاق
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default InventoryScreen;
