/**
 * Agina POS - Customer & Delivery Details Modal (Phase D + Phase 3)
 *
 * - Fast live partial search by name or phone (starting from 1 char, includes extra_phones)
 * - Selecting a customer autofills name, phone, address, and area/zone fee immediately
 * - Inline creation of a new customer with duplicate phone feedback
 * - Supports both mandatory 'delivery' mode and 'optional' mode (takeaway / dine-in)
 */

import React, { useEffect, useState } from 'react';
import {
  DeliveryZoneInfo,
  CustomerInfo,
  CustomerAddressInfo,
} from '@/types/api';

export interface DeliveryForm {
  customer_id?: string | null;
  customer_name: string;
  customer_phone: string;
  delivery_address: string;
  delivery_area: string | null;
  delivery_fee: number; // piasters
}

interface DeliveryDetailsModalProps {
  zones: DeliveryZoneInfo[];
  defaultDeliveryFee: number;
  initial: DeliveryForm;
  mode?: 'delivery' | 'optional';
  onApply: (form: DeliveryForm) => void;
  onClose: () => void;
}

export function DeliveryDetailsModal({
  zones,
  defaultDeliveryFee,
  initial,
  mode = 'delivery',
  onApply,
  onClose,
}: DeliveryDetailsModalProps) {
  const isDelivery = mode === 'delivery';
  const [customerId, setCustomerId] = useState<string | null>(initial.customer_id || null);
  const [name, setName] = useState(initial.customer_name || '');
  const [phone, setPhone] = useState(initial.customer_phone || '');
  const [extraPhones, setExtraPhones] = useState('');
  const [address, setAddress] = useState(initial.delivery_address || '');
  const [areaId, setAreaId] = useState<string | null>(() => {
    if (!initial.delivery_area) return null;
    const z = zones.find((zone) => zone.name === initial.delivery_area || zone.id === initial.delivery_area);
    return z ? z.id : null;
  });
  const [feeStr, setFeeStr] = useState(String((initial.delivery_fee || defaultDeliveryFee) / 100));
  const [quickSearch, setQuickSearch] = useState('');
  const [matches, setMatches] = useState<CustomerInfo[]>([]);
  const [addresses, setAddresses] = useState<CustomerAddressInfo[]>([]);
  const [savingNew, setSavingNew] = useState(false);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Fast live partial search from 1 character
  useEffect(() => {
    if (!window.api) return;
    const query =
      quickSearch.trim().length >= 1
        ? quickSearch.trim()
        : phone.trim().length >= 2
          ? phone.trim()
          : name.trim().length >= 2
            ? name.trim()
            : '';
    if (!query) {
      setMatches([]);
      return;
    }
    const timer = setTimeout(() => {
      window.api!.dining.customers.search(query).then(setMatches).catch(() => setMatches([]));
    }, 150);
    return () => clearTimeout(timer);
  }, [quickSearch, phone, name]);

  // Load saved addresses when a customer is selected or matched by exact phone
  useEffect(() => {
    if (!window.api) return;
    if (customerId) {
      window.api.dining.customers.getAddresses(customerId).then(setAddresses).catch(() => setAddresses([]));
      return;
    }
    if (phone.trim().length >= 7) {
      window.api.dining.customers.findByPhone(phone.trim()).then((c) => {
        if (c) {
          window.api!.dining.customers.getAddresses(c.id).then(setAddresses).catch(() => setAddresses([]));
        } else {
          setAddresses([]);
        }
      }).catch(() => setAddresses([]));
    } else {
      setAddresses([]);
    }
  }, [customerId, phone]);

  const applyZone = (zone: DeliveryZoneInfo) => {
    setAreaId(zone.id);
    setFeeStr(String(zone.fee / 100));
  };

  const handleUseMatch = async (m: CustomerInfo) => {
    setCustomerId(m.id);
    setName(m.name);
    setPhone(m.phone || '');
    setExtraPhones(m.extra_phones?.join(', ') || '');
    setQuickSearch('');
    setMatches([]);
    setError(null);
    setInfoMsg(`تم اختيار العميل: ${m.name}`);

    // Autofill default address and area/fee immediately
    if (m.default_address) {
      setAddress(m.default_address);
    }
    if (m.default_area) {
      const zone = zones.find((z) => z.name === m.default_area);
      if (zone) applyZone(zone);
    }
    if (window.api) {
      try {
        const addrs = await window.api.dining.customers.getAddresses(m.id);
        setAddresses(addrs);
        if (addrs.length > 0 && !m.default_address) {
          setAddress(addrs[0].address);
          if (addrs[0].area) {
            const zone = zones.find((z) => z.name === addrs[0].area);
            if (zone) applyZone(zone);
          }
        }
      } catch {
        // ignore
      }
    }
  };

  const handleUseAddress = (a: CustomerAddressInfo) => {
    setAddress(a.address);
    if (a.area) {
      const zone = zones.find((z) => z.name === a.area);
      if (zone) applyZone(zone);
    }
  };

  const handleSaveNewCustomer = async () => {
    if (!window.api) return;
    setError(null);
    setInfoMsg(null);
    if (!name.trim()) {
      setError('أدخل اسم العميل أولاً');
      return;
    }
    const digitsOnly = phone.replace(/[^0-9٠-٩]/g, '');
    if (digitsOnly.length < 7) {
      setError('رقم الهاتف يجب أن يكون 7 أرقام على الأقل');
      return;
    }
    setSavingNew(true);
    try {
      const area = zones.find((z) => z.id === areaId);
      const created = await window.api.dining.customers.create({
        name: name.trim(),
        phone: digitsOnly,
        extra_phones: extraPhones.trim() || null,
        address: address.trim() || null,
        area: area ? area.name : null,
      });
      setCustomerId(created.id);
      setPhone(created.phone || digitsOnly);
      setInfoMsg(`تم تسجيل العميل الجديد: ${created.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل العميل');
    } finally {
      setSavingNew(false);
    }
  };

  const handleApply = () => {
    setError(null);
    const digitsOnly = phone.replace(/[^0-9]/g, '');
    if (isDelivery) {
      if (!name.trim()) {
        setError('اسم العميل مطلوب لطلبات التوصيل');
        return;
      }
      if (digitsOnly.length < 7) {
        setError('رقم الهاتف مطلوب لطلبات التوصيل (7 أرقام على الأقل)');
        return;
      }
      if (!address.trim()) {
        setError('عنوان التوصيل مطلوب');
        return;
      }
    }
    const area = zones.find((z) => z.id === areaId);
    onApply({
      customer_id: customerId,
      customer_name: name.trim(),
      customer_phone: digitsOnly,
      delivery_address: address.trim(),
      delivery_area: area ? area.name : null,
      delivery_fee: isDelivery ? Math.round((parseFloat(feeStr) || 0) * 100) : 0,
    });
  };

  const handleClear = () => {
    setCustomerId(null);
    setName('');
    setPhone('');
    setExtraPhones('');
    setAddress('');
    setAreaId(null);
    setAddresses([]);
    setInfoMsg(null);
    setError(null);
    onApply({
      customer_id: null,
      customer_name: '',
      customer_phone: '',
      delivery_address: '',
      delivery_area: null,
      delivery_fee: 0,
    });
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-xl border-3 border-[#71330F]/20 my-6">
        <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-3 mb-4">
          <h3 className="text-2xl font-black text-[#B21F24]">
            {isDelivery ? 'بيانات التوصيل والعميل' : 'ربط عميل بالطلب (اختياري)'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-bold cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Fast live search bar */}
        <div className="mb-3">
          <input
            type="text"
            value={quickSearch}
            onChange={(e) => setQuickSearch(e.target.value)}
            placeholder="🔍 بحث سريع بالاسم أو رقم الهاتف (ولو برقم أو حرف واحد)..."
            className="w-full h-11 px-4 rounded-xl bg-[#FFF4D8]/60 border-2 border-[#FFC20E]/60 text-sm font-bold outline-none focus:border-[#B21F24]"
            autoFocus
          />
        </div>

        {error && (
          <div className="mb-3 p-3 rounded-xl bg-red-50 border border-red-200 text-[#C62828] text-xs font-bold text-center">
            {error}
          </div>
        )}
        {infoMsg && (
          <div className="mb-3 p-2.5 rounded-xl bg-green-50 border border-green-200 text-[#2E7D32] text-xs font-bold text-center">
            {infoMsg}
          </div>
        )}

        <div className="space-y-3.5 max-h-[60vh] overflow-y-auto pl-1">
          {/* Saved matches */}
          {matches.length > 0 && (
            <div className="p-3 rounded-xl bg-[#FFF4D8] border border-[#FFC20E]/40">
              <span className="block text-xs font-black text-[#71330F] mb-2">عملاء مطابقون (اضغط لملء البيانات تلقائياً):</span>
              <div className="flex flex-wrap gap-2">
                {matches.slice(0, 8).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleUseMatch(m)}
                    className="min-h-[42px] px-3 py-1.5 rounded-xl bg-white border-2 border-[#71330F]/15 text-xs font-bold text-[#71330F] hover:border-[#FFC20E] cursor-pointer text-right"
                  >
                    <div>{m.name} — <span className="font-mono">{m.phone || '—'}</span></div>
                    <div className="text-[10px] text-[#71330F]/60">
                      {m.default_area ? `${m.default_area} • ` : ''}{m.order_count} طلب
                      {m.extra_phones?.length ? ` • +${m.extra_phones.length} رقم` : ''}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <span className="block text-xs font-bold text-[#71330F] mb-1">
                اسم العميل: {isDelivery && <span className="text-[#C62828]">*</span>}
              </span>
              <input
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (customerId) setCustomerId(null);
                }}
                className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm font-semibold outline-none focus:border-[#FFC20E]"
                placeholder="مثال: أحمد محمد"
              />
            </div>
            <div>
              <span className="block text-xs font-bold text-[#71330F] mb-1">
                رقم الهاتف الأساسي: {isDelivery && <span className="text-[#C62828]">*</span>}
              </span>
              <input
                type="tel"
                dir="ltr"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value.replace(/[^0-9٠-٩]/g, ''));
                  if (customerId) setCustomerId(null);
                }}
                className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm font-semibold outline-none focus:border-[#FFC20E] text-left"
                placeholder="01xxxxxxxxx"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-bold text-[#71330F] mb-1">أرقام إضافية (اختياري — مفصولة بفاصلة):</span>
            <input
              type="text"
              dir="ltr"
              value={extraPhones}
              onChange={(e) => setExtraPhones(e.target.value)}
              className="w-full h-10 px-3 rounded-xl border-2 border-[#71330F]/15 text-xs font-semibold outline-none focus:border-[#FFC20E] text-left"
              placeholder="011xxxxxxxx, 012xxxxxxxx"
            />
          </div>

          {/* Saved addresses */}
          {addresses.length > 0 && (
            <div>
              <span className="block text-xs font-bold text-[#71330F] mb-1">عناوين محفوظة للعميل:</span>
              <div className="flex flex-wrap gap-2">
                {addresses.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => handleUseAddress(a)}
                    className="min-h-[40px] px-3 rounded-xl bg-white border-2 border-[#71330F]/15 text-xs font-bold text-[#71330F] hover:border-[#FFC20E] cursor-pointer"
                  >
                    {a.area ? `${a.area}: ` : ''}{a.address}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Zones (delivery mode) */}
          {isDelivery && zones.length > 0 && (
            <div>
              <span className="block text-xs font-bold text-[#71330F] mb-1">منطقة التوصيل (تحديد الرسوم تلقائياً):</span>
              <div className="grid grid-cols-2 gap-2">
                {zones.map((z) => (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => applyZone(z)}
                    className={`min-h-[44px] px-3 rounded-xl border-2 text-xs font-black flex items-center justify-between cursor-pointer transition-all ${
                      areaId === z.id
                        ? 'border-[#B21F24] bg-[#B21F24]/10 text-[#B21F24]'
                        : 'border-[#71330F]/15 text-[#71330F] hover:border-[#FFC20E]'
                    }`}
                  >
                    <span>{z.name}</span>
                    <span>{z.fee / 100} ج.م</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {isDelivery && (
            <>
              <div>
                <span className="block text-xs font-bold text-[#71330F] mb-1">
                  العنوان بالتفصيل: <span className="text-[#C62828]">*</span>
                </span>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm font-semibold outline-none focus:border-[#FFC20E]"
                  placeholder="مثال: 5 شارع 9، المعادي"
                />
              </div>
              <div>
                <span className="block text-xs font-bold text-[#71330F] mb-1">رسوم التوصيل (ج.م):</span>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  dir="ltr"
                  value={feeStr}
                  onChange={(e) => setFeeStr(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border-2 border-[#71330F]/20 text-sm font-semibold outline-none focus:border-[#FFC20E] text-left"
                />
              </div>
            </>
          )}

          {!customerId && name.trim() && phone.replace(/[^0-9٠-٩]/g, '').length >= 7 && (
            <button
              type="button"
              disabled={savingNew}
              onClick={handleSaveNewCustomer}
              className="w-full h-10 rounded-xl bg-[#2E7D32]/10 border-2 border-[#2E7D32]/30 text-[#2E7D32] text-xs font-black cursor-pointer hover:bg-[#2E7D32]/15 disabled:opacity-50"
            >
              {savingNew ? 'جاري التسجيل...' : '➕ تسجيل كعميل جديد الآن (يُحفظ أيضاً تلقائياً عند حفظ الطلب)'}
            </button>
          )}
        </div>

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={handleApply}
            className="flex-1 h-14 rounded-2xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-black shadow-md cursor-pointer active:scale-98 transition-all"
          >
            {isDelivery ? 'حفظ بيانات التوصيل' : 'ربط العميل بالطلب'}
          </button>
          {!isDelivery && (name || phone) && (
            <button
              type="button"
              onClick={handleClear}
              className="h-14 px-4 rounded-2xl bg-red-50 text-[#C62828] font-bold cursor-pointer"
            >
              إلغاء الربط
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="h-14 px-5 rounded-2xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-bold cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
}
