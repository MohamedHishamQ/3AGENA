/**
 * Agina POS - Held Orders Modal (Parked Orders)
 * 
 * Screen 8: Parked orders that can be resumed or discarded.
 */

import React, { useState, useEffect } from 'react';

interface HeldOrdersModalProps {
  userId: string;
  onResumeOrder: (orderData: any) => void;
  onClose: () => void;
}

export function HeldOrdersModal({ userId, onResumeOrder, onClose }: HeldOrdersModalProps) {
  const [heldOrders, setHeldOrders] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const loadHeldOrders = async () => {
    if (!window.api) return;
    setLoading(true);
    try {
      const list = await window.api.orders.getHeld();
      setHeldOrders(list);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadHeldOrders();
  }, []);

  const handleResume = async (orderId: string) => {
    if (!window.api) return;
    try {
      const fullOrder = await window.api.orders.resumeHeld(orderId);
      onResumeOrder(fullOrder);
      onClose();
    } catch (err) {
      alert('فشل استئناف الطلب');
    }
  };

  const handleDiscard = async (orderId: string) => {
    if (!confirm('هل أنت متأكد من إلغاء وحذف هذا الطلب المعلق؟')) return;
    if (!window.api) return;
    try {
      await window.api.orders.discardHeld(userId, orderId);
      await loadHeldOrders();
    } catch (err) {
      alert('فشل حذف الطلب المعلق');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 select-none" dir="rtl">
      <div className="bg-white rounded-3xl shadow-2xl p-6 w-full max-w-2xl border-3 border-[#71330F]/20">
        <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-4 mb-4">
          <h3 className="text-xl font-black text-[#B21F24]">
            الطلبات المعلقة ({heldOrders.length})
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-bold flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        {loading ? (
          <div className="text-center py-12 text-[#B21F24] font-bold">جاري تحميل الطلبات المعلقة...</div>
        ) : heldOrders.length === 0 ? (
          <div className="py-12 text-center text-[#71330F]/60 space-y-2">
            <div className="text-3xl">☕</div>
            <div className="font-bold text-base">لا توجد طلبات معلقة حالياً</div>
          </div>
        ) : (
          <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
            {heldOrders.map((o) => (
              <div
                key={o.id}
                className="p-4 rounded-2xl border-2 border-[#71330F]/15 hover:border-[#FFC20E] bg-cream/40 flex items-center justify-between"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-black text-base text-[#B21F24]">
                      #{o.daily_number?.toString().padStart(3, '0')}
                    </span>
                    <span className="text-xs font-bold text-[#71330F] bg-white px-2.5 py-0.5 rounded-md border border-[#71330F]/10">
                      {o.type === 'dine_in' ? `صالة (${o.table_name || 'طاولة'})` : o.type === 'delivery' ? 'دليفري' : 'تيك أواي'}
                    </span>
                  </div>
                  <div className="text-xs text-[#71330F]/60 mt-1">
                    عُلق بواسطة: {o.cashier_name} | في:{' '}
                    {new Date(o.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-xl font-black text-[#B21F24]">
                    {(o.total || 0) / 100} ج.م
                  </span>
                  <button
                    type="button"
                    onClick={() => handleResume(o.id)}
                    className="h-10 px-4 rounded-xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white font-bold text-xs shadow-xs cursor-pointer active:scale-95"
                  >
                    استئناف الطلب ←
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDiscard(o.id)}
                    className="h-10 w-10 rounded-xl bg-red-50 hover:bg-red-100 text-[#C62828] text-xs font-bold flex items-center justify-center cursor-pointer"
                    title="حذف الطلب المعلق"
                  >
                    🗑️
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
