/**
 * Agina POS - Users Management Screen (Owner only)
 *
 * List / create / edit (incl. PIN reset) / deactivate / delete users.
 */

import React, { useCallback, useEffect, useState } from 'react';
import { SafeUser } from '@/types/api';

type UserRow = SafeUser;

const ROLE_LABEL: Record<UserRow['role'], string> = {
  owner: 'المالك',
  manager: 'مدير',
  cashier: 'كاشير',
  partner: 'شريك',
};

// Convert Arabic-Indic digits (٠١٢) to ASCII so Arabic keyboard layout works
const normalizeDigits = (s: string): string =>
  s
    .replace(/[\u0660-\u0669]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) - 0x06f0));

const onlyDigits = (s: string): string => normalizeDigits(s).replace(/[^0-9]/g, '');

interface UserFormState {
  name: string;
  role: 'manager' | 'cashier' | 'partner';
  pin: string;
  pinConfirm: string;
  max_discount_percent: number;
}

const EMPTY_FORM: UserFormState = {
  name: '',
  role: 'cashier',
  pin: '',
  pinConfirm: '',
  max_discount_percent: 10,
};

export function UsersScreen({ user, onBack }: { user: SafeUser; onBack: () => void }) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);
  const [form, setForm] = useState<UserFormState>(EMPTY_FORM);
  const [editPin, setEditPin] = useState({ pin: '', pinConfirm: '' });
  const [confirmDelete, setConfirmDelete] = useState<UserRow | null>(null);
  const [busy, setBusy] = useState(false);

  const isOwner = user.role === 'owner';

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setUsers((await window.api?.users.list()) ?? []);
    } catch (err) {
      setError(String((err as Error).message ?? err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openCreate = () => {
    setForm({ ...EMPTY_FORM, max_discount_percent: 10 });
    setShowCreate(true);
  };

  const openEdit = (u: UserRow) => {
    setEditing(u);
    setEditPin({ pin: '', pinConfirm: '' });
  };

  const handleCreate = async () => {
    setError(null);
    if (!form.name.trim()) return setError('أدخل اسم المستخدم');
    if (form.pin.length < 4 || form.pin.length > 6) return setError('رمز PIN يجب أن يكون من 4 إلى 6 أرقام');
    if (form.pin !== form.pinConfirm) return setError('رقما PIN غير متطابقين');
    setBusy(true);
    try {
      await window.api?.users.create(user.id, {
        name: form.name.trim(),
        role: form.role,
        pin: form.pin,
        max_discount_percent: form.max_discount_percent,
      });
      setShowCreate(false);
      await load();
    } catch (err) {
      setError(String((err as Error).message ?? err));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdate = async (u: UserRow, updates: Record<string, unknown>) => {
    setError(null);
    setBusy(true);
    try {
      await window.api?.users.update(user.id, u.id, updates);
      if (editing && u.id === editing.id) setEditing(null);
      await load();
    } catch (err) {
      setError(String((err as Error).message ?? err));
    } finally {
      setBusy(false);
    }
  };

  const handleResetPin = async (u: UserRow) => {
    setError(null);
    if (editPin.pin.length < 4 || editPin.pin.length > 6) return setError('رمز PIN يجب أن يكون من 4 إلى 6 أرقام');
    if (editPin.pin !== editPin.pinConfirm) return setError('رقما PIN غير متطابقين');
    setBusy(true);
    try {
      await window.api?.users.update(user.id, u.id, { pin: editPin.pin });
      setEditing(null);
      await load();
    } catch (err) {
      setError(String((err as Error).message ?? err));
    } finally {
      setBusy(false);
    }
  };

  const handleDeactivate = async (u: UserRow) => {
    setError(null);
    setBusy(true);
    try {
      await window.api?.users.update(user.id, u.id, { active: 0 });
      setConfirmDelete(null);
      await load();
    } catch (err) {
      setError(String((err as Error).message ?? err));
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (u: UserRow) => {
    setError(null);
    setBusy(true);
    try {
      await window.api?.users.delete(user.id, u.id);
      setConfirmDelete(null);
      await load();
    } catch (err) {
      setError(String((err as Error).message ?? err));
    } finally {
      setBusy(false);
    }
  };

  const handleReactivate = async (u: UserRow) => {
    setError(null);
    setBusy(true);
    try {
      await window.api?.users.update(user.id, u.id, { active: 1 });
      await load();
    } catch (err) {
      setError(String((err as Error).message ?? err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#FFF4D8] text-[#71330F] flex flex-col" dir="rtl">
      {/* Header */}
      <header className="h-16 bg-[#FFC20E] border-b-2 border-[#71330F]/20 px-6 flex items-center justify-between shadow-sm">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="h-10 w-10 rounded-xl bg-white text-[#B21F24] border border-[#71330F]/20 flex items-center justify-center font-black text-lg hover:bg-white/90 active:scale-95 transition-all cursor-pointer"
            title="رجوع"
          >
            →
          </button>
          <h1 className="text-2xl font-black text-[#B21F24] font-['Cairo']">إدارة المستخدمين والصلاحيات</h1>
        </div>
        {isOwner && (
          <button
            type="button"
            onClick={openCreate}
            className="h-11 px-5 rounded-xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white text-sm font-black flex items-center gap-2 shadow-md active:scale-95 transition-all cursor-pointer"
          >
            <span className="text-lg">+</span>
            <span>إضافة مستخدم</span>
          </button>
        )}
      </header>

      {/* Error banner */}
      {error && (
        <div className="mx-6 mt-4 px-4 py-3 rounded-xl bg-red-100 border border-red-300 text-[#C62828] text-sm font-bold">
          ⚠️ {error}
          <button type="button" onClick={() => setError(null)} className="mr-2 text-xs underline cursor-pointer">إخفاء</button>
        </div>
      )}

      {/* Users list */}
      <main className="flex-1 p-6 overflow-auto">
        {loading ? (
          <div className="text-center font-bold text-[#71330F]/60 mt-10">جاري التحميل…</div>
        ) : (
          <div className="grid gap-3 max-w-3xl mx-auto">
            {users.map((u) => (
              <div
                key={u.id}
                className={`bg-white rounded-2xl border-2 p-4 flex items-center justify-between gap-4 shadow-sm ${
                  u.active === 1 ? 'border-[#71330F]/10' : 'border-[#71330F]/10 opacity-60'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-[#FFC20E] border-2 border-[#71330F] flex items-center justify-center font-black text-lg text-[#B21F24] shrink-0">
                    {u.name.charAt(0)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-black text-[#71330F] truncate">{u.name}</span>
                      {u.id === user.id && <span className="text-[10px] bg-[#FFF4D8] border border-[#FFC20E] px-2 py-0.5 rounded-full font-bold">أنت</span>}
                      {u.active !== 1 && <span className="text-[10px] bg-gray-100 px-2 py-0.5 rounded-full font-bold text-gray-500">غير مُفعّل</span>}
                    </div>
                    <div className="text-xs font-bold text-[#71330F]/70 mt-0.5">
                      {ROLE_LABEL[u.role]} • أقصى خصم {u.max_discount_percent}%
                    </div>
                  </div>
                </div>

                {isOwner && u.role !== 'owner' && (
                  <div className="flex items-center gap-2 shrink-0">
                    {u.active === 1 ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openEdit(u)}
                          className="h-9 px-3 rounded-lg bg-[#FFF4D8] border border-[#71330F]/15 text-xs font-black text-[#71330F] hover:border-[#FFC20E] active:scale-95 transition-all cursor-pointer"
                        >
                          ✏️ تعديل
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(u)}
                          className="h-9 px-3 rounded-lg bg-red-50 border border-red-200 text-xs font-black text-[#C62828] hover:bg-red-100 active:scale-95 transition-all cursor-pointer"
                        >
                          🚫 تعطيل
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleReactivate(u)}
                          disabled={busy}
                          className="h-9 px-3 rounded-lg bg-green-50 border border-green-200 text-xs font-black text-[#2E7D32] hover:bg-green-100 disabled:opacity-50 active:scale-95 transition-all cursor-pointer"
                        >
                          ✅ إعادة تفعيل
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(u)}
                          disabled={busy}
                          className="h-9 px-3 rounded-lg bg-red-50 border border-red-200 text-xs font-black text-[#C62828] hover:bg-red-100 disabled:opacity-50 active:scale-95 transition-all cursor-pointer"
                        >
                          🗑️ حذف نهائي
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
            {!loading && users.length === 0 && (
              <div className="text-center text-sm font-bold text-[#71330F]/60 py-10">لا يوجد مستخدمون بعد</div>
            )}
          </div>
        )}
      </main>

      {/* ---------- Create modal ---------- */}
      {showCreate && (
        <div className="fixed inset-0 bg-[#5C2D0E]/60 flex items-center justify-center z-50 p-4" onClick={() => setShowCreate(false)}>
          <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl" onClick={(e) => e.stopPropagation()} dir="rtl">
            <h2 className="text-xl font-black text-[#B21F24] mb-4 font-['Cairo']">إضافة مستخدم</h2>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-black text-[#71330F] block mb-1">الاسم</label>
                <input
                  autoFocus
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="مثال: أحمد"
                  className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 font-bold focus:outline-none focus:border-[#FFC20E]"
                />
              </div>
              <div>
                <label className="text-xs font-black text-[#71330F] block mb-1">الدور</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['cashier', 'manager', 'partner'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          role: r,
                          max_discount_percent: r === 'manager' ? 25 : r === 'partner' ? 0 : 10,
                        })
                      }
                      className={`h-11 rounded-xl font-black text-xs cursor-pointer border-2 transition-all ${
                        form.role === r
                          ? 'bg-[#B21F24] text-white border-[#B21F24]'
                          : 'bg-[#FFF4D8] text-[#71330F] border-[#71330F]/15 hover:border-[#FFC20E]'
                      }`}
                    >
                      {r === 'cashier' ? 'كاشير (10%)' : r === 'manager' ? 'مدير (25%)' : 'شريك (كشف فقط)'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs font-black text-[#71330F] block mb-1">
                  أقصى خصم (%) — الحد الأقصى {form.role === 'manager' ? 25 : 10}
                </label>
                <input
                  type="number"
                  min={0}
                  max={form.role === 'manager' ? 25 : 10}
                  value={form.max_discount_percent}
                  onChange={(e) => setForm({ ...form, max_discount_percent: Number(e.target.value) })}
                  className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 font-bold focus:outline-none focus:border-[#FFC20E]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-black text-[#71330F] block mb-1">رمز PIN (4-6)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={form.pin}
                    onChange={(e) => setForm({ ...form, pin: onlyDigits(e.target.value) })}
                    className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 font-black tracking-[0.3em] text-center focus:outline-none focus:border-[#FFC20E]"
                  />
                </div>
                <div>
                  <label className="text-xs font-black text-[#71330F] block mb-1">تأكيد PIN</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={form.pinConfirm}
                    onChange={(e) => setForm({ ...form, pinConfirm: onlyDigits(e.target.value) })}
                    className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 font-black tracking-[0.3em] text-center focus:outline-none focus:border-[#FFC20E]"
                  />
                </div>
              </div>
            </div>
            <div className="flex gap-2 mt-5">
              <button
                type="button"
                onClick={handleCreate}
                disabled={busy}
                className="flex-1 h-12 rounded-xl bg-[#B21F24] text-white font-black hover:bg-[#B21F24]/90 disabled:opacity-50 active:scale-95 transition-all cursor-pointer"
              >
                حفظ
              </button>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="h-12 px-5 rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 font-black text-[#71330F] hover:border-[#FFC20E] active:scale-95 transition-all cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- Edit modal ---------- */}
      {editing && (
        <div className="fixed inset-0 bg-[#5C2D0E]/60 flex items-center justify-center z-50 p-4" onClick={() => setEditing(null)}>
          <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl" onClick={(e) => e.stopPropagation()} dir="rtl">
            <h2 className="text-xl font-black text-[#B21F24] mb-4 font-['Cairo']">تعديل {editing.name}</h2>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-black text-[#71330F] block mb-1">الاسم</label>
                <input
                  autoFocus
                  type="text"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 font-bold focus:outline-none focus:border-[#FFC20E]"
                />
              </div>
              <div>
                <label className="text-xs font-black text-[#71330F] block mb-1">الدور</label>
                <div className="grid grid-cols-2 gap-2">
                  {(['cashier', 'manager'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setEditing({ ...editing, role: r })}
                      className={`h-11 rounded-xl font-black text-sm cursor-pointer border-2 transition-all ${
                        editing.role === r
                          ? 'bg-[#B21F24] text-white border-[#B21F24]'
                          : 'bg-[#FFF4D8] text-[#71330F] border-[#71330F]/15 hover:border-[#FFC20E]'
                      }`}
                    >
                      {r === 'cashier' ? 'كاشير' : 'مدير'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs font-black text-[#71330F] block mb-1">أقصى خصم (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={editing.max_discount_percent}
                  onChange={(e) => setEditing({ ...editing, max_discount_percent: Number(e.target.value) })}
                  className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 font-bold focus:outline-none focus:border-[#FFC20E]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-dashed border-[#71330F]/20">
                <div>
                  <label className="text-xs font-black text-[#71330F] block mb-1">PIN جديد (اختياري)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="4-6 أرقام"
                    value={editPin.pin}
                    onChange={(e) => setEditPin({ ...editPin, pin: onlyDigits(e.target.value) })}
                    className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 font-black tracking-[0.3em] text-center focus:outline-none focus:border-[#FFC20E]"
                  />
                </div>
                <div>
                  <label className="text-xs font-black text-[#71330F] block mb-1">تأكيد PIN</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={editPin.pinConfirm}
                    onChange={(e) => setEditPin({ ...editPin, pinConfirm: onlyDigits(e.target.value) })}
                    className="w-full h-11 px-3 rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 font-black tracking-[0.3em] text-center focus:outline-none focus:border-[#FFC20E]"
                  />
                </div>
              </div>
            </div>

            <div className="flex gap-2 mt-5">
              <button
                type="button"
                onClick={() =>
                  handleUpdate(editing, { name: editing.name, role: editing.role, max_discount_percent: editing.max_discount_percent })
                }
                disabled={busy}
                className="flex-1 h-12 rounded-xl bg-[#B21F24] text-white font-black hover:bg-[#B21F24]/90 disabled:opacity-50 active:scale-95 transition-all cursor-pointer"
              >
                حفظ التعديلات
              </button>
              {(editPin.pin || editPin.pinConfirm) && (
                <button
                  type="button"
                  onClick={() => handleResetPin(editing)}
                  disabled={busy}
                  className="h-12 px-4 rounded-xl bg-[#FFC20E] text-[#71330F] font-black border-2 border-[#71330F] hover:bg-[#FFC20E]/90 disabled:opacity-50 active:scale-95 transition-all cursor-pointer"
                >
                  تغيير PIN
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-12 px-4 rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 font-black text-[#71330F] hover:border-[#FFC20E] active:scale-95 transition-all cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- Deactivate confirmation ---------- */}
      {confirmDelete && (
        <div className="fixed inset-0 bg-[#5C2D0E]/60 flex items-center justify-center z-50 p-4" onClick={() => setConfirmDelete(null)}>
          <div className="bg-white rounded-3xl p-6 w-full max-w-sm shadow-2xl text-center" onClick={(e) => e.stopPropagation()} dir="rtl">
            <div className="text-4xl mb-2">🚫</div>
            <h2 className="text-lg font-black text-[#B21F24] mb-2">تعطيل {confirmDelete.name}؟</h2>
            <p className="text-sm font-bold text-[#71330F]/70 mb-5">
              لن يتمكن من تسجيل الدخول، ويمكن إعادة تفعيله لاحقاً من هذه الشاشة.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleDeactivate(confirmDelete)}
                disabled={busy}
                className="flex-1 h-12 rounded-xl bg-[#C62828] text-white font-black hover:bg-[#C62828]/90 disabled:opacity-50 active:scale-95 transition-all cursor-pointer"
              >
                تعطيل
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="h-12 px-4 rounded-xl bg-[#FFF4D8] border-2 border-[#71330F]/15 font-black text-[#71330F] hover:border-[#FFC20E] active:scale-95 transition-all cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
