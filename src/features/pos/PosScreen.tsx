/**
 * Agina POS - Main POS Screen (Phase D Core)
 *
 * The most important screen in the app. Layout (RTL):
 * - Top: order type selector (صالة / تيك أواي / دليفري) + search
 * - Start side (right in RTL): order panel with lines, notes, discount, totals, pay
 * - Center: category tabs + favorites row + item grid
 *
 * Speed targets: item tap to panel update < 100ms, a 3-item order < 15 seconds.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SafeUser,
  ShiftInfo,
  CategoryInfo,
  MenuItemInfo,
  ModifierGroupInfo,
  ComboInfo,
  TableRowInfo,
  DeliveryZoneInfo,
  OrderLineItem,
  OrderType,
  CalculatedOrderTotals,
  PaymentItem,
  CreateOrderPayload,
} from '@/types/api';
import { arabicIncludes } from '@/utils/arabic';
import { ItemOptionsModal } from '@/features/pos/ItemOptionsModal';
import { PaymentModal } from '@/features/pos/PaymentModal';
import { HeldOrdersModal } from '@/features/pos/HeldOrdersModal';
import { OrdersScreen } from '@/features/orders/OrdersScreen';
import { DiscountModal, OrderDiscount } from '@/features/pos/DiscountModal';
import { TablePickerModal } from '@/features/pos/TablePickerModal';
import { DeliveryDetailsModal, DeliveryForm } from '@/features/pos/DeliveryDetailsModal';
import { OrderTypeLabels, EmptyDeliveryForm } from '@/features/pos/posConstants';

interface PosScreenProps {
  user: SafeUser;
  shift: ShiftInfo;
}

// Shape of the crash-safe draft saved on every change
interface OrderDraft {
  v: 1;
  orderType: OrderType;
  tableId: string | null;
  tableName: string | null;
  delivery: DeliveryForm;
  lines: OrderLineItem[];
  orderNote: string;
  discount: OrderDiscount | null;
  heldOrderId: string | null;
  heldDailyNumber: number | null;
}

export function PosScreen({ user, shift }: PosScreenProps) {
  // ---------- Data ----------
  const [categories, setCategories] = useState<CategoryInfo[]>([]);
  const [items, setItems] = useState<MenuItemInfo[]>([]);
  const [modifierGroups, setModifierGroups] = useState<ModifierGroupInfo[]>([]);
  const [combos, setCombos] = useState<ComboInfo[]>([]);
  const [tables, setTables] = useState<TableRowInfo[]>([]);
  const [zones, setZones] = useState<DeliveryZoneInfo[]>([]);
  const [dataReady, setDataReady] = useState(false);

  // ---------- Navigation / filter state ----------
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  // ---------- Current order state ----------
  const [orderType, setOrderType] = useState<OrderType>('takeaway');
  const [tableId, setTableId] = useState<string | null>(null);
  const [tableName, setTableName] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<DeliveryForm>({ ...EmptyDeliveryForm });
  const [lines, setLines] = useState<OrderLineItem[]>([]);
  const [orderNote, setOrderNote] = useState('');
  const [discount, setDiscount] = useState<OrderDiscount | null>(null);
  const [heldOrderId, setHeldOrderId] = useState<string | null>(null);
  const [heldDailyNumber, setHeldDailyNumber] = useState<number | null>(null);

  // ---------- Totals & busy state ----------
  const [totals, setTotals] = useState<CalculatedOrderTotals>({
    subtotal: 0, discount_amount: 0, service_charge: 0, tax: 0, delivery_fee: 0, total: 0, lines: [],
  });
  const [saving, setSaving] = useState(false);
  const inFlightRef = useRef(false);
  const pendingCreateKeyRef = useRef<string | null>(null);
  const [lastResult, setLastResult] = useState<{ dailyNumber: number; total: number; change: number; held?: boolean } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [printWarning, setPrintWarning] = useState<string | null>(null);

  // ---------- Modals ----------
  const [optionsItem, setOptionsItem] = useState<MenuItemInfo | null>(null);
  const [showPayment, setShowPayment] = useState(false);
  const [showDiscount, setShowDiscount] = useState(false);
  const [showHeld, setShowHeld] = useState(false);
  const [showOrders, setShowOrders] = useState(false);
  const [showTables, setShowTables] = useState(false);
  const [showDelivery, setShowDelivery] = useState(false);

  // ================= Data loading =================
  useEffect(() => {
    const load = async () => {
      if (!window.api) return;
      try {
        const [cats, its, mods, cms, tbls, zns] = await Promise.all([
          window.api.menu.getCategories(true),
          window.api.menu.getItems(undefined, true),
          window.api.menu.getModifierGroups(),
          window.api.menu.getCombos(),
          window.api.dining.tables.list(),
          window.api.dining.zones.list(true),
        ]);
        setCategories(cats);
        setItems(its);
        setModifierGroups(mods);
        setCombos(cms);
        setTables(tbls);
        setZones(zns);
      } catch (err) {
        console.error('Failed to load POS data', err);
      } finally {
        setDataReady(true);
      }
    };
    load();
  }, []);

  // ================= Draft restoration (crash-safe) =================
  useEffect(() => {
    const restore = async () => {
      if (!window.api) return;
      try {
        const draftJson = await window.api.orders.getDraft();
        if (draftJson) {
          const draft = JSON.parse(draftJson) as OrderDraft;
          if (draft.v === 1) {
            if (draft.heldOrderId) {
              try {
                const details = await window.api.orders.getDetails(draft.heldOrderId);
                const status = (details?.order as { status?: string } | undefined)?.status;
                if (status !== 'open' && status !== 'held') {
                  await window.api.orders.clearDraft();
                  return;
                }
              } catch {
                await window.api.orders.clearDraft();
                return;
              }
            }
            setOrderType(draft.orderType);
            setTableId(draft.tableId);
            setTableName(draft.tableName);
            setDelivery({ ...EmptyDeliveryForm, ...draft.delivery });
            setLines(draft.lines || []);
            setOrderNote(draft.orderNote || '');
            setDiscount(draft.discount || null);
            setHeldOrderId(draft.heldOrderId || null);
            setHeldDailyNumber(draft.heldDailyNumber || null);
          }
        }
      } catch {
        // Corrupt draft: ignore and start fresh
      }
    };
    restore();
  }, []);

  // Debounced draft persistence on every order change
  const draftTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!dataReady || !window.api) return;
    if (draftTimer.current) clearTimeout(draftTimer.current);
    draftTimer.current = setTimeout(() => {
      const hasContent = lines.length > 0 || orderNote.trim() || discount || heldOrderId;
      if (hasContent) {
        const draft: OrderDraft = {
          v: 1, orderType, tableId, tableName, delivery,
          lines, orderNote, discount, heldOrderId, heldDailyNumber,
        };
        window.api!.orders.saveDraft(JSON.stringify(draft)).catch(() => undefined);
      }
    }, 600);
    return () => {
      if (draftTimer.current) clearTimeout(draftTimer.current);
    };
  }, [dataReady, lines, orderNote, discount, orderType, tableId, tableName, delivery, heldOrderId, heldDailyNumber]);

  // ================= Totals from the service layer (single source of truth) =================
  useEffect(() => {
    if (!window.api) return;
    const timer = setTimeout(async () => {
      const t = await window.api!.orders.calculateTotals({
        lines,
        type: orderType,
        discount_type: discount?.type ?? null,
        discount_value: discount?.value ?? null,
        delivery_fee: orderType === 'delivery' ? delivery.delivery_fee : 0,
      });
      setTotals(t);
    }, 200);
    return () => clearTimeout(timer);
  }, [lines, orderType, discount, delivery.delivery_fee]);

  // ================= Item tap handler =================
  const handleItemTap = useCallback(async (item: MenuItemInfo) => {
    if (item.available === 0) return;
    const needsOptions = (item.variants && item.variants.length > 0) || (item.modifier_group_ids && item.modifier_group_ids.length > 0);
    if (needsOptions) {
      setOptionsItem(item);
    } else {
      // Simple item: add immediately with qty 1
      setLines((prev) => [
        ...prev,
        {
          item_id: item.id,
          variant_id: null,
          name_snapshot: item.name_ar,
          variant_name_snapshot: null,
          unit_price_snapshot: item.base_price || 0,
          qty: 1,
          note: null,
          modifiers: [],
        },
      ]);
    }
  }, []);

  const addComboLine = useCallback((combo: ComboInfo) => {
    setLines((prev) => [
      ...prev,
      {
        item_id: null,
        variant_id: null,
        name_snapshot: `🎁 ${combo.name_ar}`,
        variant_name_snapshot: null,
        unit_price_snapshot: combo.price,
        qty: 1,
        note: null,
        modifiers: [],
      },
    ]);
  }, []);

  // ================= Line operations =================
  const updateLine = (idx: number, updater: (l: OrderLineItem) => OrderLineItem) => {
    setLines((prev) => prev.map((l, i) => (i === idx ? updater(l) : l)));
  };
  const changeQty = (idx: number, delta: number) => {
    updateLine(idx, (l) => {
      const q = l.qty + delta;
      return q <= 0 ? l : { ...l, qty: q };
    });
  };
  const removeLine = (idx: number) => setLines((prev) => prev.filter((_, i) => i !== idx));
  const setLineNote = (idx: number, note: string) => updateLine(idx, (l) => ({ ...l, note: note.trim() || null }));

  // ================= Order lifecycle =================
  const resetOrder = useCallback(() => {
    setLines([]);
    setOrderNote('');
    setDiscount(null);
    setOrderType('takeaway');
    setTableId(null);
    setTableName(null);
    setDelivery({ ...EmptyDeliveryForm });
    setHeldOrderId(null);
    setHeldDailyNumber(null);
    setSaveError(null);
    pendingCreateKeyRef.current = null;
    setSelectedCategory('favorites');
    if (window.api) window.api.orders.clearDraft().catch(() => undefined);
  }, []);

  const buildPayload = useCallback((withPayments?: PaymentItem[]): CreateOrderPayload => {
    const payload: CreateOrderPayload = {
      type: orderType,
      status: heldOrderId ? undefined : undefined,
      table_id: orderType === 'dine_in' ? tableId : null,
      customer_id: delivery.customer_id || null,
      customer_name: delivery.customer_name || null,
      customer_phone: delivery.customer_phone || null,
      delivery_address: orderType === 'delivery' ? delivery.delivery_address || null : null,
      delivery_area: orderType === 'delivery' ? delivery.delivery_area : null,
      delivery_fee: orderType === 'delivery' ? delivery.delivery_fee : 0,
      discount_type: discount?.type ?? null,
      discount_value: discount?.value ?? null,
      discount_percent_bp: discount?.type === 'percent' ? Math.round(discount.value * 100) : null,
      discount_value_piasters: discount?.type === 'fixed' ? Math.round(discount.value) : null,
      discount_reason: discount?.reason ?? null,
      approval_token: discount?.approvalToken ?? null,
      note: orderNote.trim() || null,
      shift_id: shift.id,
      user_id: user.id,
      lines,
    };
    if (withPayments && withPayments.length > 0) payload.payments = withPayments;
    return payload;
  }, [orderType, tableId, delivery, discount, orderNote, shift.id, user.id, lines, heldOrderId]);

  const getOrCreateOrderKey = useCallback(() => {
    if (!pendingCreateKeyRef.current) {
      pendingCreateKeyRef.current =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `ord-${crypto.randomUUID()}`
          : `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    }
    return pendingCreateKeyRef.current;
  }, []);

  const handlePayConfirm = useCallback(async (
    payments: PaymentItem[],
    meta?: { collectedAmount?: number; idempotencyKey?: string }
  ) => {
    if (!window.api || inFlightRef.current) return;
    inFlightRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      let dailyNumber = heldDailyNumber || 0;
      if (heldOrderId) {
        // Resumed order: update contents first, then pay with idempotency
        await window.api.orders.update(heldOrderId, buildPayload());
        const payRes = await window.api.orders.pay(heldOrderId, shift.id, user.id, payments, {
          idempotencyKey: meta?.idempotencyKey,
          collectedAmount: meta?.collectedAmount,
        });
        if (payRes && 'duplicate' in payRes && payRes.duplicate) {
          setShowPayment(false);
          resetOrder();
          return;
        }
      } else {
        const res = await window.api.orders.create({
          ...buildPayload(payments),
          idempotency_key: meta?.idempotencyKey || getOrCreateOrderKey(),
        });
        dailyNumber = res.dailyNumber;
      }
      const change = payments.reduce((s, p) => s + (p.change || 0), 0);
      const total = totals.total;
      resetOrder();
      setShowPayment(false);
      setLastResult({ dailyNumber, total, change, held: false });
    } catch (err) {
      console.error('Payment failed', err);
      const message = err instanceof Error ? err.message : 'فشل حفظ الطلب. تأكد من وجود وردية مفتوحة ثم حاول مرة أخرى.';
      setSaveError(message);
      throw err instanceof Error ? err : new Error(message);
    } finally {
      inFlightRef.current = false;
      setSaving(false);
    }
  }, [heldOrderId, heldDailyNumber, buildPayload, getOrCreateOrderKey, shift.id, user.id, totals.total, resetOrder]);

  const handleHold = useCallback(async () => {
    if (lines.length === 0 || !window.api || inFlightRef.current) return;
    inFlightRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const total = totals.total;
      let dailyNumber = heldDailyNumber || 0;
      if (heldOrderId) {
        await window.api.orders.update(heldOrderId, buildPayload());
      } else {
        const res = await window.api.orders.create({
          ...buildPayload(),
          status: 'held',
          idempotency_key: getOrCreateOrderKey(),
        });
        dailyNumber = res.dailyNumber;
      }
      resetOrder();
      setLastResult({ dailyNumber, total, change: 0, held: true });
    } catch (err) {
      console.error('Hold failed', err);
      setSaveError(err instanceof Error ? err.message : 'فشل تعليق الطلب');
    } finally {
      inFlightRef.current = false;
      setSaving(false);
    }
  }, [lines.length, heldOrderId, heldDailyNumber, buildPayload, getOrCreateOrderKey, totals.total, resetOrder]);

  const handleResumeOrder = useCallback((resumed: { order: Record<string, unknown>; lines: Record<string, unknown>[] }) => {
    const o = resumed.order as Record<string, any>;
    const ls = resumed.lines as Record<string, any>[];
    setHeldOrderId(o.id as string);
    setHeldDailyNumber(o.daily_number as number);
    setOrderType(o.type as OrderType);
    setTableId((o.table_id as string) || null);
    setDelivery({
      customer_id: (o.customer_id as string) || null,
      customer_name: (o.customer_name as string) || '',
      customer_phone: (o.customer_phone as string) || '',
      delivery_address: (o.delivery_address as string) || '',
      delivery_area: (o.delivery_area as string) || null,
      delivery_fee: (o.delivery_fee as number) || 0,
    });
    setLines(
      ls.map((l) => ({
        item_id: (l.item_id as string) || '',
        variant_id: (l.variant_id as string) || null,
        name_snapshot: l.name_snapshot as string,
        variant_name_snapshot: (l.variant_name_snapshot as string) || null,
        unit_price_snapshot: l.unit_price_snapshot as number,
        qty: l.qty as number,
        note: (l.note as string) || null,
        modifiers: Array.isArray(l.modifiers) ? (l.modifiers as unknown as OrderLineItem['modifiers']) : [],
      }))
    );
  }, []);

  // ================= New order helper =================
  const newOrder = useCallback(() => {
    if (lines.length > 0 && !confirm('سيتم مسح الطلب الحالي ومتابعة طلب جديد. متأكد؟')) return;
    resetOrder();
    setLastResult(null);
  }, [lines.length, resetOrder]);

  // ================= Print failure listener & Ctrl+P reprint (Phase E) =================
  useEffect(() => {
    const off = window.api?.on('print:failed', (_payload) => {
      setPrintWarning('تعذر إكمال طباعة — اضغط "إعادة النسخ" لطباعة الطلب من سجل الطلبات.');
      setTimeout(() => setPrintWarning(null), 8000);
    });
    return off;
  }, []);

  const handleReprintLast = useCallback(async () => {
    if (!window.api) return;
    try {
      await window.api.print.reprintLastReceipt();
    } catch (err) {
      console.error('Reprint failed', err);
      setPrintWarning('فشل إعادة الطباعة');
    }
  }, []);

  // ================= Keyboard shortcuts =================
  // F-keys work natively, but many laptops/tablets map F1-F12 to media keys
  // (need Fn pressed) - so every shortcut also has a Ctrl-based alternate.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      // Don't intercept when typing in inputs
      const target = e.target as HTMLElement;
      const isTyping = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA');

      if (e.key === 'F1' || (e.ctrlKey && (e.key === 'n' || e.key === 'N'))) {
        e.preventDefault();
        newOrder();
      } else if (e.key === 'F2' || (e.ctrlKey && (e.key === 'f' || e.key === 'F'))) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (
        (e.key === 'F4' || (e.ctrlKey && e.key === 'Enter')) &&
        !showPayment &&
        lines.length > 0
      ) {
        e.preventDefault();
        setShowPayment(true);
      } else if (e.key === 'F5' || (e.ctrlKey && (e.key === 'h' || e.key === 'H'))) {
        e.preventDefault();
        handleHold();
      } else if (e.key === 'F8' || (e.ctrlKey && (e.key === 'y' || e.key === 'Y'))) {
        e.preventDefault();
        setShowHeld(true);
      } else if (e.ctrlKey && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        handleReprintLast();
      } else if (e.key === 'Escape' && !isTyping) {
        setSearchQuery('');
      } else if (
        !isTyping &&
        !e.ctrlKey && !e.altKey && !e.metaKey &&
        e.key.length === 1 &&
        /[\u0600-\u06FFa-zA-Z0-9]/.test(e.key)
      ) {
        // Start typing anywhere -> jump into the search box
        e.preventDefault();
        searchRef.current?.focus();
        setSearchQuery((q) => q + e.key);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [newOrder, showPayment, lines.length, handleHold, handleReprintLast]);

  // ================= Derived menu data =================
  const favorites = useMemo(
    () => items.filter((i) => i.is_favorite === 1 && i.available === 1),
    [items]
  );

  const visibleItems = useMemo(() => {
    let list = items;
    if (searchQuery.trim()) {
      list = list.filter(
        (i) => arabicIncludes(i.name_ar, searchQuery) || (i.name_en && arabicIncludes(i.name_en, searchQuery))
      );
    } else if (selectedCategory !== 'all') {
      if (selectedCategory !== 'offers') {
        list = list.filter((i) => i.category_id === selectedCategory);
      }
    } else {
      list = favorites;
    }
    return list.filter((i) => i.active === 1);
  }, [items, searchQuery, selectedCategory, favorites]);

  const hasCombos = combos.length > 0;
  const showingCombos = searchQuery.trim() === '' && selectedCategory === 'offers';

  const canPay = lines.length > 0 && !saving && !heldOrderId || (!!heldOrderId && lines.length > 0 && !saving);

  // ================= Render =================
  return (
    <div className="flex-1 flex overflow-hidden" dir="rtl">
      {/* ---------- Order panel (start side / right in RTL) ---------- */}
      <aside className="w-[400px] min-w-[360px] bg-white border-e-[3px] border-[#71330F]/10 flex flex-col">
        {/* Type selector */}
        <div className="p-3 border-b border-[#71330F]/10">
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(OrderTypeLabels) as OrderType[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setOrderType(t)}
                className={`min-h-[52px] rounded-xl font-black text-sm flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                  orderType === t
                    ? 'bg-[#B21F24] text-white shadow-md'
                    : 'bg-[#FFF4D8] text-[#71330F] border-2 border-[#71330F]/10 hover:border-[#FFC20E]'
                }`}
              >
                <span>{OrderTypeLabels[t].icon}</span>
                <span>{OrderTypeLabels[t].label}</span>
              </button>
            ))}
          </div>

          {/* Contextual type details */}
          {orderType === 'dine_in' && (
            <button
              type="button"
              onClick={() => setShowTables(true)}
              className="mt-2 w-full min-h-[44px] rounded-xl bg-[#FFF4D8] border-2 border-dashed border-[#71330F]/25 text-sm font-black text-[#B21F24] hover:border-[#FFC20E] cursor-pointer"
            >
              {tableId ? `🪑 ${tableName}` : '🪑 اختر رقم الطاولة'}
            </button>
          )}
          {orderType === 'delivery' ? (
            <button
              type="button"
              onClick={() => setShowDelivery(true)}
              className={`mt-2 w-full min-h-[44px] rounded-xl text-sm font-black cursor-pointer border-2 ${
                delivery.customer_name && delivery.customer_phone && delivery.delivery_address
                  ? 'bg-[#2E7D32]/10 border-[#2E7D32]/30 text-[#2E7D32]'
                  : 'bg-[#FFF4D8] border-dashed border-[#B21F24]/50 text-[#B21F24] hover:border-[#FFC20E]'
              }`}
            >
              {delivery.customer_name
                ? `🛵 ${delivery.customer_name} — ${delivery.customer_phone} — توصيل ${(delivery.delivery_fee / 100)} ج.م`
                : '🛵 أدخل بيانات العميل والتوصيل (إجباري)'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowDelivery(true)}
              className={`mt-2 w-full min-h-[38px] rounded-xl text-xs font-black cursor-pointer border-2 ${
                delivery.customer_name || delivery.customer_phone
                  ? 'bg-[#2E7D32]/10 border-[#2E7D32]/30 text-[#2E7D32]'
                  : 'bg-[#FFF4D8]/60 border-dashed border-[#71330F]/20 text-[#71330F]/80 hover:border-[#FFC20E]'
              }`}
            >
              {delivery.customer_name || delivery.customer_phone
                ? `👤 ${delivery.customer_name}${delivery.customer_phone ? ` — ${delivery.customer_phone}` : ''}`
                : '👤 بحث أو ربط عميل (اختياري)'}
            </button>
          )}
        </div>

        {/* Lines */}
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {lines.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-[#71330F]/50 text-center py-10">
              <span className="text-4xl mb-2">🧾</span>
              <span className="text-sm font-bold">اضغط على أصناف القائمة لإضافتها هنا</span>
                {heldDailyNumber ? (
                <span className="text-xs font-bold text-[#B21F24] mt-2 bg-[#FFF4D8] px-3 py-1 rounded-lg">
                  طلب معلق مستأنف: #{heldDailyNumber.toString().padStart(3, '0')}
                </span>
              ) : null}
            </div>
          ) : (
            lines.map((line, idx) => {
              const modsSum = (line.modifiers || []).reduce((s, m) => s + m.price_delta_snapshot, 0);
              const unit = line.unit_price_snapshot + modsSum;
              const lineTotal = unit * line.qty;
              return (
                <div key={idx} className="bg-[#FFF4D8]/60 rounded-2xl p-2.5 border border-[#71330F]/10">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1 min-w-0">
                      <div className="font-black text-sm text-[#71330F] truncate">
                        {line.name_snapshot}
                        {line.variant_name_snapshot ? ` (${line.variant_name_snapshot})` : ''}
                      </div>
                      {(line.modifiers || []).length > 0 && (
                        <div className="text-[10px] text-[#71330F]/70 font-bold truncate">
                          {line.modifiers!.map((m) => m.name_snapshot).join(' • ')}
                        </div>
                      )}
                      {line.note && (
                        <div className="text-[10px] text-[#C62828] font-bold">📝 {line.note}</div>
                      )}
                    </div>
                    <span className="font-black text-sm text-[#B21F24] whitespace-nowrap">
                      {(lineTotal / 100).toLocaleString('ar-EG')} ج.م
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-2">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => changeQty(idx, -1)}
                        className="w-9 h-9 rounded-lg bg-white border border-[#71330F]/15 font-black text-base text-[#71330F] active:scale-95 cursor-pointer"
                      >
                        −
                      </button>
                      <span className="w-7 text-center font-black text-base text-[#B21F24]">{line.qty}</span>
                      <button
                        type="button"
                        onClick={() => changeQty(idx, 1)}
                        className="w-9 h-9 rounded-lg bg-[#FFC20E] font-black text-base text-[#B21F24] active:scale-95 cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const note = prompt('ملاحظة على الصنف:', line.note || '');
                          if (note !== null) setLineNote(idx, note);
                        }}
                        className="w-9 h-9 rounded-lg bg-white hover:bg-gray-100 border border-[#71330F]/15 text-sm cursor-pointer"
                        title="ملاحظة"
                      >
                        📝
                      </button>
                      <button
                        type="button"
                        onClick={() => removeLine(idx)}
                        className="w-9 h-9 rounded-lg bg-red-50 hover:bg-red-100 border border-[#C62828]/20 text-sm cursor-pointer"
                        title="إزالة"
                      >
                        🗑️
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Totals & actions */}
        <div className="border-t-[3px] border-[#71330F]/10 p-3 space-y-2">
          {/* Note + discount row */}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowDiscount(true)}
              className={`flex-1 min-h-[42px] rounded-xl text-xs font-black cursor-pointer border-2 transition-all ${
                discount
                  ? 'bg-[#C62828]/10 border-[#C62828]/30 text-[#C62828]'
                  : 'bg-[#FFF4D8] border-[#71330F]/15 text-[#71330F] hover:border-[#FFC20E]'
              }`}
            >
              {discount
                ? `خصم: ${discount.type === 'percent' ? `${discount.value}%` : `${discount.value / 100} ج.م`}`
                : '➖ إضافة خصم'}
            </button>
            <button
              type="button"
              onClick={() => setShowHeld(true)}
              className="min-h-[42px] px-3 rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 text-xs font-black text-[#71330F] hover:border-[#FFC20E] cursor-pointer"
              title="الطلبات المعلقة (F8)"
            >
              ⏸️ معلق
            </button>
            <button
              type="button"
              onClick={() => setShowOrders(true)}
              className="min-h-[42px] px-3 rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 text-xs font-black text-[#71330F] hover:border-[#FFC20E] cursor-pointer"
              title="لوحة الطلبات وسجل الطلبيات"
            >
              🗂️ الطلبات
            </button>
          </div>

          {/* Order note */}
          <input
            type="text"
            value={orderNote}
            onChange={(e) => setOrderNote(e.target.value)}
            placeholder="ملاحظة على الطلب العام..."
            className="w-full h-10 px-3 rounded-xl border-2 border-[#71330F]/15 text-xs font-semibold outline-none focus:border-[#FFC20E]"
          />

          {/* Totals list */}
          <div className="text-xs font-bold text-[#71330F] space-y-1 bg-[#FFF4D8]/60 rounded-2xl p-3 border border-[#71330F]/10">
            <div className="flex justify-between">
              <span>المجموع الفرعي</span>
              <span>{(totals.subtotal / 100).toLocaleString('ar-EG')} ج.م</span>
            </div>
            {totals.discount_amount > 0 && (
              <div className="flex justify-between text-[#C62828]">
                <span>الخصم</span>
                <span>− {(totals.discount_amount / 100).toLocaleString('ar-EG')} ج.م</span>
              </div>
            )}
            {totals.service_charge > 0 && (
              <div className="flex justify-between">
                <span>الخدمة</span>
                <span>{(totals.service_charge / 100).toLocaleString('ar-EG')} ج.م</span>
              </div>
            )}
            {totals.tax > 0 && (
              <div className="flex justify-between">
                <span>الضريبة</span>
                <span>{(totals.tax / 100).toLocaleString('ar-EG')} ج.م</span>
              </div>
            )}
            {orderType === 'delivery' && (
              <div className="flex justify-between">
                <span>رسوم التوصيل</span>
                <span>{(totals.delivery_fee / 100).toLocaleString('ar-EG')} ج.م</span>
              </div>
            )}
          </div>

          {/* Big total */}
          <div className="flex items-center justify-between px-3 py-2 rounded-2xl bg-[#B21F24] text-white">
            <span className="text-sm font-black">الإجمالي</span>
            <span className="text-2xl font-black">{(totals.total / 100).toLocaleString('ar-EG')} ج.م</span>
          </div>

          {/* Hold + Pay */}
          <div className="grid grid-cols-[auto_1fr] gap-2">
            <button
              type="button"
              onClick={handleHold}
              disabled={lines.length === 0 || saving}
              className="min-h-[64px] w-[72px] rounded-2xl bg-[#FFF4D8] border-2 border-[#71330F]/20 text-[#B21F24] font-black text-xs shadow-md disabled:opacity-40 disabled:cursor-not-allowed hover:border-[#FFC20E] cursor-pointer disabled:cursor-not-allowed"
              title="تعليق الطلب (F5)"
            >
              ⏸️<br />تعليق
            </button>
            <button
              type="button"
              onClick={() => setShowPayment(true)}
              disabled={!canPay}
              className="min-h-[64px] rounded-2xl bg-[#FFC20E] hover:bg-[#fdc20e] text-[#B21F24] text-xl font-black shadow-lg border-2 border-[#6A3011]/20 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              💳 دفع (F4)
            </button>
          </div>

          {saveError && (
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-[#C62828] text-xs font-bold text-center">
              {saveError}
            </div>
          )}

          {printWarning && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-700 text-xs font-bold text-center">
              🖨️ {printWarning}
              <button
                type="button"
                onClick={handleReprintLast}
                className="mr-2 underline cursor-pointer"
              >
                إعادة النسخ
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* ---------- Menu area ---------- */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#FFF4D8]">
        {/* Search box */}
        <div className="p-3 pb-1">
          <div className="relative">
            <input
              ref={searchRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="🔍 ابحث عن صنف... (بحث عربي ذكي: يتجاهل الشكل ويوحد الأ / إ / ا)"
              className="w-full h-12 px-4 rounded-2xl bg-white border-2 border-[#71330F]/15 text-sm font-bold outline-none focus:border-[#FFC20E]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute inset-y-0 left-3 my-auto h-7 w-7 text-xs rounded-lg bg-gray-100 hover:bg-gray-200 cursor-pointer"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Category tabs */}
        <div className="px-3 pb-1 flex gap-2 overflow-x-auto items-center" role="tablist">
          <button
            type="button"
            onClick={() => { setSelectedCategory('all'); setSearchQuery(''); }}
            className={`min-h-[44px] px-4 rounded-xl font-black text-xs whitespace-nowrap cursor-pointer transition-all ${
              selectedCategory === 'all' && !searchQuery
                ? 'bg-[#B21F24] text-white shadow-md'
                : 'bg-white text-[#71330F] border-2 border-[#71330F]/10 hover:border-[#FFC20E]'
            }`}
          >
            📋 الكل
          </button>
          <button
            type="button"
            onClick={() => { setSelectedCategory('favorites'); setSearchQuery(''); }}
            className={`min-h-[44px] px-4 rounded-xl font-black text-xs whitespace-nowrap cursor-pointer transition-all ${
              selectedCategory === 'favorites' && !searchQuery
                ? 'bg-[#B21F24] text-white shadow-md'
                : 'bg-white text-[#71330F] border-2 border-[#71330F]/10 hover:border-[#FFC20E]'
            }`}
          >
            ⭐ الأكثر طلباً
          </button>
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => { setSelectedCategory(c.id); setSearchQuery(''); }}
              className={`min-h-[44px] px-4 rounded-xl font-black text-xs whitespace-nowrap cursor-pointer transition-all ${
                selectedCategory === c.id && !searchQuery
                  ? 'text-white shadow-md'
                  : 'bg-white text-[#71330F] border-2 border-[#71330F]/10 hover:border-[#FFC20E]'
              }`}
              style={selectedCategory === c.id && !searchQuery ? { backgroundColor: c.color || '#B21F24' } : undefined}
            >
              {c.name_ar}
            </button>
          ))}
          {hasCombos && (
            <button
              type="button"
              onClick={() => { setSelectedCategory('offers'); setSearchQuery(''); }}
              className={`min-h-[44px] px-4 rounded-xl font-black text-xs whitespace-nowrap cursor-pointer transition-all ${
                selectedCategory === 'offers' && !searchQuery
                  ? 'bg-[#B21F24] text-white shadow-md'
                  : 'bg-white text-[#71330F] border-2 border-[#71330F]/10 hover:border-[#FFC20E]'
              }`}
            >
              🎁 عروض
            </button>
          )}
        </div>

        {/* Favorites quick row (only in favorites view) */}
        {selectedCategory === 'favorites' && !searchQuery && favorites.length > 0 && (
          <div className="px-3 pt-1">
            <div className="flex gap-2 overflow-x-auto pb-1">
              {favorites.slice(0, 12).map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => handleItemTap(i)}
                  className="min-h-[44px] px-3 rounded-xl bg-[#FFC20E]/25 border-2 border-[#FFC20E]/50 text-xs font-black text-[#B21F24] whitespace-nowrap hover:bg-[#FFC20E]/40 active:scale-95 transition-all cursor-pointer"
                >
                  ⭐ {i.name_ar} — {((i.base_price || 0) / 100).toLocaleString('ar-EG')} ج.م
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Item grid */}
        <div className="flex-1 overflow-y-auto p-3">
          {showingCombos ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
              {combos.filter((c) => c.active === 1).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => addComboLine(c)}
                  className="h-28 rounded-2xl bg-white border-3 border-[#FFC20E]/40 hover:border-[#FFC20E] p-3 flex flex-col items-center justify-center text-center active:scale-95 transition-all cursor-pointer shadow-xs"
                >
                  <span>🎁</span>
                  <span className="font-black text-sm text-[#71330F]">{c.name_ar}</span>
                  <span className="font-black text-base text-[#B21F24]">{c.price / 100} ج.م</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
              {visibleItems.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => handleItemTap(i)}
                  disabled={i.available === 0}
                  className={`h-28 rounded-2xl p-2 flex flex-col items-center justify-center text-center border-3 transition-all shadow-xs ${
                    i.available === 0
                      ? 'bg-gray-200 border-gray-300 opacity-60 cursor-not-allowed'
                      : 'bg-white border-[#71330F]/10 hover:border-[#FFC20E] active:scale-95 cursor-pointer'
                  }`}
                >
                  <span className="font-black text-sm text-[#71330F] leading-tight px-1">{i.name_ar}</span>
                  {i.available === 0 ? (
                    <span className="text-[10px] font-black text-[#C62828] mt-1 bg-red-50 px-2 py-0.5 rounded-md">
                      غير متاح اليوم
                    </span>
                  ) : (
                    <span className="font-black text-base text-[#B21F24] mt-1">
                      {(i.variants && i.variants.length > 0
                        ? Math.min(...i.variants.map((v) => v.price))
                        : (i.base_price || 0)) / 100}{' '}
                      ج.م
                    </span>
                  )}
                  {i.variants && i.variants.length > 0 && i.available === 1 && (
                    <span className="text-[9px] font-bold text-[#71330F]/50 mt-0.5">يحتاج اختيار حجم</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {searchQuery.trim() && visibleItems.length === 0 && !showingCombos && (
            <div className="h-full flex flex-col items-center justify-center text-[#71330F]/50">
              <span className="text-3xl mb-2">🔍</span>
              <span className="font-bold text-sm">لا نتائج للبحث "{searchQuery}"</span>
            </div>
          )}
        </div>

        {/* Shortcut hint bar */}
        <div className="px-3 pb-2 text-center text-[10px] font-bold text-[#71330F]/40" dir="rtl">
          F1 طلب جديد • F2 بحث • F4 دفع • F5 تعليق • F8 المعلقة
          <span className="mx-1">|</span>
          بدائل: Ctrl+N جديد • Ctrl+F بحث • Ctrl+Enter دفع • Ctrl+H تعليق • Ctrl+Y المعلقة • Ctrl+P إعادة طباعة
        </div>
      </div>

      {/* ---------- Modals ---------- */}
      {optionsItem && (
        <ItemOptionsModal
          item={optionsItem}
          modifierGroups={modifierGroups}
          onConfirm={(line) => {
            setLines((prev) => [...prev, line]);
            setOptionsItem(null);
          }}
          onClose={() => setOptionsItem(null)}
        />
      )}

      {showPayment && (
        <PaymentModal
          totalPiasters={totals.total}
          onConfirmPayment={handlePayConfirm}
          onClose={() => !saving && setShowPayment(false)}
        />
      )}

      {showDiscount && (
        <DiscountModal
          user={user}
          subtotalPiasters={totals.subtotal}
          initial={discount}
          onApply={(d) => {
            setDiscount(d);
            setShowDiscount(false);
          }}
          onClose={() => setShowDiscount(false)}
        />
      )}

      {showHeld && (
        <HeldOrdersModal
          userId={user.id}
          onResumeOrder={handleResumeOrder}
          onClose={() => setShowHeld(false)}
        />
      )}

      {showOrders && (
        <OrdersScreen
          user={user}
          onResumeOrder={(full) => {
            handleResumeOrder(full);
            setShowOrders(false);
          }}
          onClose={() => setShowOrders(false)}
        />
      )}

      {showTables && (
        <TablePickerModal
          tables={tables}
          currentTableId={tableId}
          onPick={(t) => {
            setTableId(t.id || null);
            setTableName(t.name || null);
            setShowTables(false);
          }}
          onClose={() => setShowTables(false)}
        />
      )}

      {showDelivery && (
        <DeliveryDetailsModal
          zones={zones}
          defaultDeliveryFee={0}
          initial={delivery}
          mode={orderType === 'delivery' ? 'delivery' : 'optional'}
          onApply={(f) => {
            setDelivery(f);
            setShowDelivery(false);
          }}
          onClose={() => setShowDelivery(false)}
        />
      )}

      {/* ---------- Success overlay ---------- */}
      {lastResult && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[60] select-none" dir="rtl">
          <div className={`bg-white rounded-3xl shadow-2xl p-8 w-full max-w-md text-center border-3 ${lastResult.held ? 'border-amber-400' : 'border-[#2E7D32]/40'}`}>
            <div className={`w-20 h-20 mx-auto rounded-full flex items-center justify-center text-4xl mb-4 ${lastResult.held ? 'bg-amber-100' : 'bg-[#2E7D32]/10'}`}>
              {lastResult.held ? '⏸️' : '✅'}
            </div>
            <h3 className="text-2xl font-black text-[#B21F24] mb-1">
              {lastResult.held ? 'تم تعليق الطلب (غير مدفوع)' : 'تم سداد الطلب بنجاح'}
            </h3>
            <p className="text-sm font-bold text-[#71330F]/70 mb-5">
              {lastResult.dailyNumber > 0 ? `طلب #${lastResult.dailyNumber.toString().padStart(3, '0')} • ` : ''}
              وردية {user.name}
            </p>
            {lastResult.held && (
              <p className="text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-4">
                تم إرساله للمطبخ وخصم الخامات. يمكنك تحصيله من «الطلبات الجارية» عند عودة المندوب.
              </p>
            )}
            <div className="bg-[#FFF4D8] rounded-2xl p-4 mb-5 space-y-2">
              <div className="flex justify-between text-sm font-black text-[#71330F]">
                <span>{lastResult.held ? 'المبلغ المطلوب تحصيله' : 'الإجمالي المدفوع'}</span>
                <span className="text-[#B21F24]">{(lastResult.total / 100).toLocaleString('ar-EG')} ج.م</span>
              </div>
              {!lastResult.held && lastResult.change > 0 && (
                <div className="flex justify-between text-sm font-black">
                  <span className="text-[#2E7D32]">الباقي للعميل</span>
                  <span className="text-[#2E7D32]">{(lastResult.change / 100).toLocaleString('ar-EG')} ج.م</span>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setLastResult(null)}
              className="w-full min-h-[64px] rounded-2xl bg-[#FFC20E] hover:bg-[#fdc20e] text-[#B21F24] text-lg font-black shadow-md cursor-pointer active:scale-[0.98] transition-all"
            >
              طلب جديد ←
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
