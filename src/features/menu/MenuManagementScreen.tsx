/**
 * Agina POS - Menu Management Screen (Owner / Manager)
 * 
 * Screen 12: Managing categories, items, sizes/variants, modifiers, combos, import/export, and seed data.
 */

import React, { useState, useEffect } from 'react';
import {
  CategoryInfo,
  MenuItemInfo,
  ModifierGroupInfo,
  SafeUser,
} from '@/types/api';

interface MenuManagementScreenProps {
  user: SafeUser;
  onBack: () => void;
}

export function MenuManagementScreen({ user, onBack }: MenuManagementScreenProps) {
  const [categories, setCategories] = useState<CategoryInfo[]>([]);
  const [items, setItems] = useState<MenuItemInfo[]>([]);
  const [modifierGroups, setModifierGroups] = useState<ModifierGroupInfo[]>([]);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modals state
  const [showItemModal, setShowItemModal] = useState(false);
  const [showCategoryModal, setShowCategoryModal] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItemInfo | null>(null);
  const [editingCategory, setEditingCategory] = useState<CategoryInfo | null>(null);

  // Item Form State
  const [itemNameAr, setItemNameAr] = useState('');
  const [itemNameEn, setItemNameEn] = useState('');
  const [itemCatId, setItemCatId] = useState('');
  const [itemDesc, setItemDesc] = useState('');
  const [pricingMode, setPricingMode] = useState<'base' | 'variants'>('variants');
  const [basePriceEgp, setBasePriceEgp] = useState('50');
  const [variantsList, setVariantsList] = useState<{ name_ar: string; priceEgp: string }[]>([
    { name_ar: 'صغير', priceEgp: '80' },
    { name_ar: 'وسط', priceEgp: '115' },
    { name_ar: 'كبير', priceEgp: '150' },
  ]);
  const [selectedModGroups, setSelectedModGroups] = useState<string[]>([]);
  const [itemIsFavorite, setItemIsFavorite] = useState(false);

  // Category Form State
  const [catNameAr, setCatNameAr] = useState('');
  const [catNameEn, setCatNameEn] = useState('');
  const [catColor, setCatColor] = useState('#FFC20E');

  const loadMenuData = async () => {
    if (!window.api) return;
    setLoading(true);
    try {
      const [cats, itms, mods] = await Promise.all([
        window.api.menu.getCategories(),
        window.api.menu.getItems(),
        window.api.menu.getModifierGroups(),
      ]);
      setCategories(cats);
      setItems(itms);
      setModifierGroups(mods);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل تحميل بيانات القائمة');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMenuData();
  }, []);

  // Normalize Arabic letters for instant searching (ignore tashkeel, normalize alef, yaa, taa marbouta)
  const normalizeArabic = (text: string) => {
    return text
      .toLowerCase()
      .replace(/[\u064B-\u065F]/g, '') // Remove tashkeel
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .trim();
  };

  const filteredItems = items.filter((item) => {
    const matchesCategory = selectedCategoryId === 'all' || item.category_id === selectedCategoryId;
    const matchesSearch =
      !searchQuery ||
      normalizeArabic(item.name_ar).includes(normalizeArabic(searchQuery)) ||
      (item.name_en && item.name_en.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesCategory && matchesSearch;
  });

  const openAddItemModal = () => {
    setEditingItem(null);
    setItemNameAr('');
    setItemNameEn('');
    setItemCatId(categories[0]?.id || '');
    setItemDesc('');
    setPricingMode('variants');
    setBasePriceEgp('50');
    setVariantsList([
      { name_ar: 'صغير', priceEgp: '80' },
      { name_ar: 'وسط', priceEgp: '115' },
      { name_ar: 'كبير', priceEgp: '150' },
    ]);
    setSelectedModGroups([]);
    setItemIsFavorite(false);
    setShowItemModal(true);
  };

  const openEditItemModal = (item: MenuItemInfo) => {
    setEditingItem(item);
    setItemNameAr(item.name_ar);
    setItemNameEn(item.name_en || '');
    setItemCatId(item.category_id);
    setItemDesc(item.description || '');
    if (item.variants && item.variants.length > 0) {
      setPricingMode('variants');
      setVariantsList(
        item.variants.map((v) => ({
          name_ar: v.name_ar,
          priceEgp: (v.price / 100).toString(),
        }))
      );
      setBasePriceEgp('');
    } else {
      setPricingMode('base');
      setBasePriceEgp(item.base_price ? (item.base_price / 100).toString() : '0');
      setVariantsList([]);
    }
    setSelectedModGroups(item.modifier_group_ids || []);
    setItemIsFavorite(item.is_favorite === 1);
    setShowItemModal(true);
  };

  const handleSaveItem = async () => {
    if (!itemNameAr.trim()) {
      alert('يرجى إدخال اسم الصنف بالعربية');
      return;
    }
    if (!itemCatId) {
      alert('يرجى اختيار القسم');
      return;
    }

    const payload = {
      category_id: itemCatId,
      name_ar: itemNameAr.trim(),
      name_en: itemNameEn.trim() || undefined,
      description: itemDesc.trim() || undefined,
      base_price: pricingMode === 'base' ? Math.round((parseFloat(basePriceEgp) || 0) * 100) : null,
      is_favorite: itemIsFavorite ? 1 : 0,
      variants:
        pricingMode === 'variants'
          ? variantsList.map((v, idx) => ({
              name_ar: v.name_ar.trim(),
              price: Math.round((parseFloat(v.priceEgp) || 0) * 100),
              sort_order: idx + 1,
            }))
          : undefined,
      modifier_group_ids: selectedModGroups,
    };

    try {
      if (window.api) {
        if (editingItem) {
          await window.api.menu.updateItem(user.id, editingItem.id, payload);
        } else {
          await window.api.menu.createItem(user.id, payload);
        }
        setShowItemModal(false);
        await loadMenuData();
      }
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'فشل حفظ الصنف');
    }
  };

  const handleToggleAvailability = async (item: MenuItemInfo) => {
    if (!window.api) return;
    try {
      await window.api.menu.toggleAvailability(user.id, item.id);
      setItems((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, available: it.available === 1 ? 0 : 1 } : it))
      );
    } catch (err) {
      console.error(err);
    }
  };

  const handleToggleFavorite = async (item: MenuItemInfo) => {
    if (!window.api) return;
    try {
      await window.api.menu.toggleFavorite(user.id, item.id);
      setItems((prev) =>
        prev.map((it) => (it.id === item.id ? { ...it, is_favorite: it.is_favorite === 1 ? 0 : 1 } : it))
      );
    } catch (err) {
      console.error(err);
    }
  };

  const handleDuplicateItem = async (item: MenuItemInfo) => {
    if (!window.api) return;
    try {
      await window.api.menu.duplicateItem(user.id, item.id);
      await loadMenuData();
    } catch (err) {
      alert('فشل نسخ الصنف');
    }
  };

  const handleDeleteItem = async (item: MenuItemInfo) => {
    if (!confirm(`هل أنت متأكد من حذف صنف "${item.name_ar}"؟`)) return;
    if (!window.api) return;
    try {
      await window.api.menu.deleteItem(user.id, item.id);
      await loadMenuData();
    } catch (err) {
      alert('فشل حذف الصنف');
    }
  };

  const handleSaveCategory = async () => {
    if (!catNameAr.trim()) {
      alert('يرجى إدخال اسم القسم');
      return;
    }
    try {
      if (window.api) {
        if (editingCategory) {
          await window.api.menu.updateCategory(user.id, editingCategory.id, {
            name_ar: catNameAr.trim(),
            name_en: catNameEn.trim() || undefined,
            color: catColor,
          });
        } else {
          await window.api.menu.createCategory(user.id, {
            name_ar: catNameAr.trim(),
            name_en: catNameEn.trim() || undefined,
            color: catColor,
          });
        }
        setShowCategoryModal(false);
        await loadMenuData();
      }
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'فشل حفظ القسم');
    }
  };

  const handleSeedMenu = async () => {
    if (!confirm('هل ترغب في تحميل القائمة النموذجية الكاملة لمطعم عجينة (فطير، بيتزا، مشروبات، طاولات، ومناطق توصيل)؟')) return;
    if (!window.api) return;
    try {
      await window.api.menu.runSeed(true);
      await loadMenuData();
      alert('تم تحميل القائمة النموذجية بنجاح!');
    } catch (err) {
      alert('فشل تحميل البيانات النموذجية');
    }
  };

  const handleExportJson = async () => {
    if (!window.api) return;
    try {
      const data = await window.api.menu.export();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `agina-menu-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
    } catch (err) {
      alert('فشل تصدير القائمة');
    }
  };

  return (
    <div className="min-h-screen bg-[#FFF4D8] flex flex-col text-[#71330F]" dir="rtl">
      {/* Top Bar */}
      <header className="h-16 bg-[#FFC20E] border-b-2 border-[#71330F]/20 px-6 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="h-10 px-3.5 rounded-xl bg-white text-[#B21F24] font-bold text-sm border border-[#71330F]/20 hover:bg-cream flex items-center gap-1 cursor-pointer"
          >
            <span>←</span>
            <span>العودة للرئيسية</span>
          </button>
          <h1 className="text-xl font-black text-[#B21F24] font-['Cairo']">
            إدارة قائمة الطعام والأسعار (Menu Management)
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSeedMenu}
            className="h-10 px-3.5 rounded-xl bg-amber-100 border border-[#71330F]/20 text-[#71330F] font-bold text-xs hover:bg-amber-200 cursor-pointer"
            title="تحميل أصناف تجريبية فورية"
          >
            ⚡ تحميل القائمة النموذجية
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="h-10 px-3.5 rounded-xl bg-white border border-[#71330F]/20 text-[#71330F] font-bold text-xs hover:bg-gray-50 cursor-pointer"
          >
            📤 تصدير JSON
          </button>
          <button
            type="button"
            onClick={openAddItemModal}
            className="h-10 px-4 rounded-xl bg-[#B21F24] text-white font-bold text-xs hover:bg-[#B21F24]/90 shadow-sm cursor-pointer flex items-center gap-1.5"
          >
            <span>+</span>
            <span>إضافة صنف جديد</span>
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 p-6 flex flex-col gap-6 max-w-7xl mx-auto w-full">
        {/* Search & Actions Bar */}
        <div className="bg-white p-4 rounded-2xl border-2 border-[#71330F]/15 shadow-sm flex flex-col md:flex-row items-center justify-between gap-4">
          {/* Global Search Input */}
          <div className="relative w-full md:w-96">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="🔍 بحث باسم الصنف (عربي أو إنجليزي)..."
              className="w-full h-11 px-4 pr-10 rounded-xl bg-[#FFF4D8]/40 border-2 border-[#71330F]/20 text-sm font-semibold outline-none focus:border-[#FFC20E]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute left-3 top-2.5 text-xs text-[#71330F]/60 hover:text-[#71330F]"
              >
                ✕
              </button>
            )}
          </div>

          {/* Categories Tab Row */}
          <div className="flex items-center gap-2 overflow-x-auto w-full pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('all')}
              className={`h-10 px-4 rounded-xl font-bold text-xs transition-all cursor-pointer whitespace-nowrap ${
                selectedCategoryId === 'all'
                  ? 'bg-[#B21F24] text-white shadow-xs'
                  : 'bg-cream text-[#71330F] border border-[#71330F]/15 hover:bg-[#FFC20E]/30'
              }`}
            >
              جميع الأقسام ({items.length})
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(cat.id)}
                className={`h-10 px-4 rounded-xl font-bold text-xs transition-all cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                  selectedCategoryId === cat.id
                    ? 'bg-[#B21F24] text-white shadow-xs'
                    : 'bg-white text-[#71330F] border border-[#71330F]/15 hover:bg-cream'
                }`}
              >
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: cat.color }} />
                <span>{cat.name_ar}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setEditingCategory(null);
                setCatNameAr('');
                setCatNameEn('');
                setCatColor('#FFC20E');
                setShowCategoryModal(true);
              }}
              className="h-10 px-3 rounded-xl border border-dashed border-[#71330F]/40 text-[#71330F] text-xs font-bold hover:bg-cream cursor-pointer"
            >
              + قسم جديد
            </button>
          </div>
        </div>

        {/* Items Grid */}
        {loading ? (
          <div className="text-center py-20 font-bold text-base text-[#B21F24]">جاري تحميل الأصناف...</div>
        ) : filteredItems.length === 0 ? (
          <div className="bg-white rounded-3xl p-12 text-center border-2 border-dashed border-[#71330F]/20 space-y-3">
            <div className="text-4xl">🍕</div>
            <h3 className="text-xl font-bold text-[#B21F24]">لا توجد أصناف مطابقة</h3>
            <p className="text-sm text-[#71330F]/70">
              يمكنك إضافة صنف جديد أو الضغط على "تحميل القائمة النموذجية" لإدراج أصناف تجريبية فورية.
            </p>
            <button
              type="button"
              onClick={handleSeedMenu}
              className="h-12 px-6 rounded-xl bg-[#FFC20E] text-[#B21F24] font-black text-sm shadow-sm hover:bg-[#FFC20E]/90 cursor-pointer"
            >
              تحميل القائمة النموذجية لعجينة
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filteredItems.map((item) => {
              const isAvailable = item.available === 1;
              const isFav = item.is_favorite === 1;

              return (
                <div
                  key={item.id}
                  className={`bg-white rounded-2xl p-4 border-2 transition-all shadow-xs flex flex-col justify-between ${
                    !isAvailable ? 'opacity-65 border-gray-300 bg-gray-50/50' : 'border-[#71330F]/15 hover:border-[#FFC20E]'
                  }`}
                >
                  <div>
                    {/* Item Card Header */}
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div>
                        <span className="text-[10px] font-bold text-[#71330F]/60 bg-cream px-2 py-0.5 rounded-md">
                          {item.category_name_ar}
                        </span>
                        <h4 className="text-base font-black text-[#B21F24] mt-1 leading-snug">
                          {item.name_ar}
                        </h4>
                        {item.name_en && (
                          <div className="text-xs text-[#71330F]/50 font-medium" dir="ltr">
                            {item.name_en}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleToggleFavorite(item)}
                        className={`text-lg p-1 transition-transform active:scale-125 cursor-pointer ${
                          isFav ? 'text-amber-500' : 'text-gray-300 hover:text-amber-400'
                        }`}
                        title="مفضل"
                      >
                        ★
                      </button>
                    </div>

                    {item.description && (
                      <p className="text-xs text-[#71330F]/70 line-clamp-2 mb-3">
                        {item.description}
                      </p>
                    )}

                    {/* Price / Variants Display */}
                    <div className="my-2 p-2.5 bg-[#FFF4D8]/60 rounded-xl border border-[#71330F]/10">
                      {item.variants && item.variants.length > 0 ? (
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-[#71330F]/60 block mb-1">الأحجام المتوفرة:</span>
                          <div className="flex flex-wrap gap-1.5">
                            {item.variants.map((v) => (
                              <span
                                key={v.id}
                                className="px-2 py-1 bg-white rounded-lg border border-[#71330F]/15 text-xs font-bold text-[#B21F24]"
                              >
                                {v.name_ar}: {v.price / 100} ج.م
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="flex justify-between items-center">
                          <span className="text-xs font-bold text-[#71330F]/70">السعر:</span>
                          <span className="text-lg font-black text-[#B21F24]">
                            {(item.base_price || 0) / 100} ج.م
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Actions Bar */}
                  <div className="pt-3 border-t border-[#71330F]/10 flex items-center justify-between gap-2">
                    {/* Available Today (86 Toggle) */}
                    <button
                      type="button"
                      onClick={() => handleToggleAvailability(item)}
                      className={`h-8 px-2.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                        isAvailable
                          ? 'bg-[#2E7D32]/10 text-[#2E7D32] hover:bg-[#2E7D32]/20 border border-[#2E7D32]/30'
                          : 'bg-[#C62828]/10 text-[#C62828] hover:bg-[#C62828]/20 border border-[#C62828]/30'
                      }`}
                    >
                      {isAvailable ? '✓ متاح اليوم' : '✕ غير متوفر (86)'}
                    </button>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditItemModal(item)}
                        className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200 text-[#71330F] text-xs font-bold flex items-center justify-center cursor-pointer"
                        title="تعديل"
                      >
                        ✏️
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicateItem(item)}
                        className="w-8 h-8 rounded-lg bg-gray-100 hover:bg-gray-200 text-[#71330F] text-xs font-bold flex items-center justify-center cursor-pointer"
                        title="تكرار / نسخ"
                      >
                        📋
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteItem(item)}
                        className="w-8 h-8 rounded-lg bg-red-50 hover:bg-red-100 text-[#C62828] text-xs font-bold flex items-center justify-center cursor-pointer"
                        title="حذف"
                      >
                        🗑️
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Item Modal (Create / Edit) */}
      {showItemModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none overflow-y-auto" dir="rtl">
          <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-2xl border-3 border-[#71330F]/20 my-8">
            <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-4 mb-4">
              <h2 className="text-xl font-black text-[#B21F24]">
                {editingItem ? 'تعديل صنف' : 'إضافة صنف جديد'}
              </h2>
              <button
                type="button"
                onClick={() => setShowItemModal(false)}
                className="w-9 h-9 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-bold flex items-center justify-center cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#71330F] mb-1">
                    اسم الصنف بالعربية <span className="text-[#C62828]">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={itemNameAr}
                    onChange={(e) => setItemNameAr(e.target.value)}
                    placeholder="مثال: فطير مشكل لحوم"
                    className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm outline-none focus:border-[#FFC20E]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-[#71330F] mb-1">الاسم بالإنجليزية (اختياري)</label>
                  <input
                    type="text"
                    value={itemNameEn}
                    onChange={(e) => setItemNameEn(e.target.value)}
                    placeholder="e.g. Mix Meat Feteer"
                    dir="ltr"
                    className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm outline-none focus:border-[#FFC20E]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-[#71330F] mb-1">
                    القسم <span className="text-[#C62828]">*</span>
                  </label>
                  <select
                    value={itemCatId}
                    onChange={(e) => setItemCatId(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm outline-none focus:border-[#FFC20E] bg-white"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name_ar}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center gap-4 pt-6">
                  <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={itemIsFavorite}
                      onChange={(e) => setItemIsFavorite(e.target.checked)}
                      className="w-4 h-4 rounded text-[#B21F24]"
                    />
                    <span>إضافة للمفضلة ★</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">الوصف والمكونات</label>
                <textarea
                  value={itemDesc}
                  onChange={(e) => setItemDesc(e.target.value)}
                  placeholder="مكونات الصنف أو طريقة تحضيره..."
                  className="w-full h-16 p-2.5 rounded-xl border-2 border-[#71330F]/20 text-xs outline-none focus:border-[#FFC20E] resize-none"
                />
              </div>

              {/* Pricing Mode Toggle */}
              <div className="border-t border-[#71330F]/10 pt-3">
                <span className="block text-xs font-bold text-[#71330F] mb-2">نوع التسعير:</span>
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <button
                    type="button"
                    onClick={() => setPricingMode('variants')}
                    className={`h-11 rounded-xl font-bold text-xs cursor-pointer border ${
                      pricingMode === 'variants'
                        ? 'bg-[#B21F24] text-white border-[#B21F24]'
                        : 'bg-white text-[#71330F] border-[#71330F]/20'
                    }`}
                  >
                    أحجام ومقاسات متعددة (صغير / وسط / كبير)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPricingMode('base')}
                    className={`h-11 rounded-xl font-bold text-xs cursor-pointer border ${
                      pricingMode === 'base'
                        ? 'bg-[#B21F24] text-white border-[#B21F24]'
                        : 'bg-white text-[#71330F] border-[#71330F]/20'
                    }`}
                  >
                    سعر ثابت موحد (بدون أحجام)
                  </button>
                </div>

                {pricingMode === 'base' ? (
                  <div>
                    <label className="block text-xs font-bold text-[#71330F] mb-1">
                      السعر الثابت (بالجنيه المصري) <span className="text-[#C62828]">*</span>
                    </label>
                    <input
                      type="number"
                      value={basePriceEgp}
                      onChange={(e) => setBasePriceEgp(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm font-bold text-[#B21F24] outline-none"
                    />
                  </div>
                ) : (
                  <div className="space-y-2 bg-[#FFF4D8]/50 p-3 rounded-2xl border border-[#71330F]/15">
                    <span className="block text-xs font-bold text-[#71330F]">قائمة الأحجام والأسعار:</span>
                    {variantsList.map((v, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          type="text"
                          value={v.name_ar}
                          onChange={(e) => {
                            const updated = [...variantsList];
                            updated[idx].name_ar = e.target.value;
                            setVariantsList(updated);
                          }}
                          placeholder="اسم الحجم (مثال: وسط)"
                          className="flex-1 h-10 px-3 rounded-lg border border-[#71330F]/20 text-xs font-bold bg-white"
                        />
                        <div className="relative w-32">
                          <input
                            type="number"
                            value={v.priceEgp}
                            onChange={(e) => {
                              const updated = [...variantsList];
                              updated[idx].priceEgp = e.target.value;
                              setVariantsList(updated);
                            }}
                            placeholder="السعر"
                            className="w-full h-10 px-2 pl-8 rounded-lg border border-[#71330F]/20 text-xs font-black text-[#B21F24] bg-white text-center"
                          />
                          <span className="absolute left-2 top-2.5 text-[10px] text-[#71330F]/60">ج.م</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setVariantsList(variantsList.filter((_, i) => i !== idx))}
                          className="w-9 h-9 rounded-lg bg-red-100 text-[#C62828] text-xs font-bold flex items-center justify-center hover:bg-red-200"
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => setVariantsList([...variantsList, { name_ar: '', priceEgp: '0' }])}
                      className="text-xs font-bold text-[#B21F24] hover:underline pt-1 block"
                    >
                      + إضافة حجم آخر
                    </button>
                  </div>
                )}
              </div>

              {/* Modifier Groups Picker */}
              <div className="border-t border-[#71330F]/10 pt-3">
                <span className="block text-xs font-bold text-[#71330F] mb-2">
                  مجموعات الإضافات المرتبطة بهذا الصنف:
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {modifierGroups.map((g) => {
                    const isChecked = selectedModGroups.includes(g.id);
                    return (
                      <label
                        key={g.id}
                        className={`p-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 cursor-pointer transition-all ${
                          isChecked
                            ? 'bg-[#FFF4D8] border-[#B21F24] text-[#B21F24]'
                            : 'bg-white border-[#71330F]/15 text-[#71330F]'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedModGroups([...selectedModGroups, g.id]);
                            } else {
                              setSelectedModGroups(selectedModGroups.filter((id) => id !== g.id));
                            }
                          }}
                          className="w-4 h-4 rounded text-[#B21F24]"
                        />
                        <span>{g.name_ar}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="mt-6 pt-4 border-t border-[#71330F]/10 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setShowItemModal(false)}
                className="h-12 px-5 rounded-xl border border-[#71330F]/20 text-xs font-bold text-[#71330F] hover:bg-gray-50 cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleSaveItem}
                className="h-12 px-6 rounded-xl bg-[#B21F24] text-white text-sm font-bold hover:bg-[#B21F24]/90 shadow-md cursor-pointer"
              >
                {editingItem ? 'حفظ التعديلات' : 'إضافة الصنف'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Category Modal */}
      {showCategoryModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none" dir="rtl">
          <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-md border-3 border-[#71330F]/20">
            <h2 className="text-xl font-black text-[#B21F24] mb-4">
              {editingCategory ? 'تعديل القسم' : 'إضافة قسم جديد'}
            </h2>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">اسم القسم بالعربية</label>
                <input
                  type="text"
                  value={catNameAr}
                  onChange={(e) => setCatNameAr(e.target.value)}
                  placeholder="مثال: مقبلات وسلطات"
                  className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm outline-none focus:border-[#FFC20E]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-[#71330F] mb-1">لون القسم</label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={catColor}
                    onChange={(e) => setCatColor(e.target.value)}
                    className="w-12 h-11 rounded-xl cursor-pointer border border-[#71330F]/20 p-1"
                  />
                  <span className="font-mono text-xs text-[#71330F]/70">{catColor}</span>
                </div>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCategoryModal(false)}
                className="h-11 px-4 rounded-xl border border-[#71330F]/20 text-xs font-bold text-[#71330F]"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={handleSaveCategory}
                className="h-11 px-5 rounded-xl bg-[#B21F24] text-white text-xs font-bold"
              >
                حفظ
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
