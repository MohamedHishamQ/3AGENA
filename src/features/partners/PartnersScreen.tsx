/**
 * Agina POS - Partner Account Statement & Settlement Screen
 *
 * - Partner role: views ONLY their own ledger statement & settlements (no POS, no sales totals).
 * - Owner role: views all partners, compares balances, records cash withdrawals,
 *   monthly signed settlements, and reversals.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { SafeUser } from '@/types/api';

interface PartnersScreenProps {
  user: SafeUser;
  onBack?: () => void;
  onLogout?: () => void;
}

const TX_LABELS: Record<string, string> = {
  withdrawal: 'سحب كاش من الدرج',
  items: 'أوردر على الحساب',
  expense: 'مصروف دفعه الشريك',
  settlement: 'تسوية شهرية',
  reversal: 'حركة عكسية',
};

export function PartnersScreen({ user, onBack, onLogout }: PartnersScreenProps) {
  const isOwner = user.role === 'owner';
  const [partners, setPartners] = useState<Array<{ id: string; name: string; active: number; balance: number }>>([]);
  const [selectedId, setSelectedId] = useState<string>(user.role === 'partner' ? user.id : '');
  const [statement, setStatement] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Settle modal state (Owner only)
  const [showSettle, setShowSettle] = useState(false);
  const [signedName, setSignedName] = useState('');
  const [ownerPin, setOwnerPin] = useState('');

  // Withdraw modal state (Owner)
  const [showWithdraw, setShowWithdraw] = useState(false);
  const [withdrawEgp, setWithdrawEgp] = useState('');
  const [withdrawReason, setWithdrawReason] = useState('');
  const [partnerPin, setPartnerPin] = useState('');

  const formatEgp = (piasters: number) =>
    (piasters / 100).toLocaleString('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' ج.م';

  const loadData = useCallback(async () => {
    if (!window.api?.partners) return;
    setLoading(true);
    setError(null);
    try {
      if (isOwner) {
        const list = await window.api.partners.list();
        setPartners(list);
        const target = selectedId || list[0]?.id || '';
        setSelectedId(target);
        if (target) {
          setStatement(await window.api.partners.statement(target));
        } else {
          setStatement(null);
        }
      } else {
        setStatement(await window.api.partners.statement(user.id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تحميل كشف الشريك');
    } finally {
      setLoading(false);
    }
  }, [isOwner, selectedId, user.id]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSettle = async () => {
    if (!window.api?.partners || !selectedId) return;
    try {
      const today = new Date().toISOString().slice(0, 10);
      await window.api.partners.settle(
        selectedId,
        { start: today.slice(0, 8) + '01', end: today },
        signedName,
        ownerPin
      );
      setShowSettle(false);
      setSignedName('');
      setOwnerPin('');
      setToast('✓ تمت التسوية بنجاح وتصفير الرصيد');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تنفيذ التسوية');
    }
  };

  const handleWithdraw = async () => {
    if (!window.api?.partners || !selectedId) return;
    try {
      const piasters = Math.round((parseFloat(withdrawEgp) || 0) * 100);
      await window.api.partners.withdraw(piasters, withdrawReason, partnerPin, selectedId);
      setShowWithdraw(false);
      setWithdrawEgp('');
      setWithdrawReason('');
      setPartnerPin('');
      setToast('✓ تم تسجيل سحب الشريك بنجاح');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تسجيل السحب');
    }
  };

  return (
    <div className="min-h-screen bg-[#FFF4D8] text-[#71330F] p-6" dir="rtl">
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="bg-[#FFC20E] rounded-2xl p-4 border-2 border-[#71330F]/20 flex items-center justify-between shadow-sm">
          <div>
            <h1 className="text-2xl font-black text-[#B21F24]">
              {isOwner ? 'حسابات الشركاء والتسويات' : `كشف حساب الشريك: ${user.name}`}
            </h1>
            <p className="text-xs font-bold text-[#71330F]/80">سجل الحركات المالية والمشتريات والتسويات الشهرية</p>
          </div>
          <div className="flex items-center gap-2">
            {statement && (
              <button
                type="button"
                onClick={() => window.api?.partners.printStatement(statement.partner.id)}
                className="h-10 px-4 rounded-xl bg-white text-[#B21F24] font-black text-xs border border-[#71330F]/20 cursor-pointer"
              >
                طباعة الكشف
              </button>
            )}
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="h-10 px-4 rounded-xl bg-[#B21F24] text-white font-black text-xs cursor-pointer"
              >
                رجوع
              </button>
            )}
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="h-10 px-4 rounded-xl bg-[#71330F] text-white font-black text-xs cursor-pointer"
              >
                تسجيل خروج
              </button>
            )}
          </div>
        </header>

        {toast && (
          <div className="p-3 rounded-xl bg-green-100 border border-green-300 text-green-900 font-bold text-sm">
            {toast}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-xl bg-red-100 border border-red-300 text-red-900 font-bold text-sm">
            {error}
          </div>
        )}

        {isOwner && partners.length > 0 && (
          <div className="bg-white rounded-2xl p-4 border-2 border-[#71330F]/15 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              {partners.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedId(p.id)}
                  className={`px-4 py-2 rounded-xl font-black text-sm border-2 cursor-pointer ${
                    selectedId === p.id
                      ? 'bg-[#B21F24] text-white border-[#B21F24]'
                      : 'bg-[#FFF4D8] text-[#71330F] border-[#71330F]/15'
                  }`}
                >
                  {p.name} ({formatEgp(p.balance)})
                </button>
              ))}
            </div>
            {selectedId && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowWithdraw(true)}
                  className="px-4 py-2 rounded-xl bg-[#FFC20E] text-[#B21F24] font-black text-xs border border-[#71330F]/20 cursor-pointer"
                >
                  سحب كاش من الدرج
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettle(true)}
                  className="px-4 py-2 rounded-xl bg-[#2E7D32] text-white font-black text-xs cursor-pointer"
                >
                  تسوية شهرية
                </button>
              </div>
            )}
          </div>
        )}

        {loading ? (
          <div className="text-center py-12 font-bold">جاري تحميل كشف الحساب...</div>
        ) : !statement ? (
          <div className="bg-white rounded-2xl p-8 text-center font-bold border border-[#71330F]/15">
            لا يوجد شركاء مسجلون حالياً.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="bg-white p-4 rounded-2xl border border-[#71330F]/15">
                <div className="text-xs font-bold text-[#71330F]/70">سحوبات نقدية</div>
                <div className="text-xl font-black text-[#B21F24]">{formatEgp(statement.totals.total_cash)}</div>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-[#71330F]/15">
                <div className="text-xs font-bold text-[#71330F]/70">طلبات على الحساب</div>
                <div className="text-xl font-black text-[#B21F24]">{formatEgp(statement.totals.total_items)}</div>
              </div>
              <div className="bg-white p-4 rounded-2xl border border-[#71330F]/15">
                <div className="text-xs font-bold text-[#71330F]/70">مصاريف مدفوعة من الشريك</div>
                <div className="text-xl font-black text-[#2E7D32]">{formatEgp(statement.totals.total_expenses)}</div>
              </div>
              <div className="bg-[#FFC20E]/30 p-4 rounded-2xl border-2 border-[#71330F]/20">
                <div className="text-xs font-bold text-[#71330F]">الرصيد الحالي</div>
                <div className="text-xl font-black text-[#B21F24]">{formatEgp(statement.totals.balance)}</div>
              </div>
            </div>

            <div className="bg-white rounded-2xl p-5 border border-[#71330F]/15">
              <h2 className="text-base font-black text-[#B21F24] mb-3">الحركات</h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#71330F]/15 text-xs text-right text-[#71330F]/70">
                      <th className="py-2">التاريخ</th>
                      <th className="py-2">النوع</th>
                      <th className="py-2">السبب</th>
                      <th className="py-2 text-left">المبلغ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#71330F]/10">
                    {statement.transactions.map((tx: any) => (
                      <tr key={tx.id}>
                        <td className="py-2 text-xs">{new Date(tx.created_at).toLocaleString('ar-EG')}</td>
                        <td className="py-2 font-bold text-xs">{TX_LABELS[tx.type] || tx.type}</td>
                        <td className="py-2 text-xs">{tx.reason}</td>
                        <td className="py-2 text-left font-black">{formatEgp(tx.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {showWithdraw && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4">
              <h3 className="text-lg font-black text-[#B21F24]">سحب كاش للشريك من الدرج</h3>
              <input
                type="number"
                placeholder="المبلغ بالجنيه"
                value={withdrawEgp}
                onChange={(e) => setWithdrawEgp(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-[#71330F]/20"
              />
              <input
                type="text"
                placeholder="السبب"
                value={withdrawReason}
                onChange={(e) => setWithdrawReason(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-[#71330F]/20"
              />
              <input
                type="password"
                placeholder="الرقم السري للشريك"
                value={partnerPin}
                onChange={(e) => setPartnerPin(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-[#71330F]/20"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowWithdraw(false)}
                  className="flex-1 h-11 rounded-xl border font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleWithdraw}
                  className="flex-1 h-11 rounded-xl bg-[#B21F24] text-white font-black cursor-pointer"
                >
                  تأكيد السحب
                </button>
              </div>
            </div>
          </div>
        )}

        {showSettle && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4">
              <h3 className="text-lg font-black text-[#B21F24]">تسوية شهرية للشريك</h3>
              <input
                type="text"
                placeholder="التوقيع الاسمي"
                value={signedName}
                onChange={(e) => setSignedName(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-[#71330F]/20"
              />
              <input
                type="password"
                placeholder="الرقم السري للمالك"
                value={ownerPin}
                onChange={(e) => setOwnerPin(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-[#71330F]/20"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowSettle(false)}
                  className="flex-1 h-11 rounded-xl border font-bold cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleSettle}
                  className="flex-1 h-11 rounded-xl bg-[#2E7D32] text-white font-black cursor-pointer"
                >
                  تأكيد التسوية
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
