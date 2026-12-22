/**
 * Agina POS - PIN Login Screen
 */

import React, { useState, useEffect } from 'react';
import { SafeUser } from '@/types/api';
import { Numpad } from '@/components/Numpad';
import { isBrowserPreviewMode } from '@/utils/browserApiFallback';

interface LoginScreenProps {
  onLoginSuccess: (user: SafeUser) => void;
  lockedUser?: SafeUser | null;
  onUnlock?: () => void;
}

export function LoginScreen({ onLoginSuccess, lockedUser, onUnlock }: LoginScreenProps) {
  const [users, setUsers] = useState<SafeUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<SafeUser | null>(lockedUser || null);
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!lockedUser && window.api) {
      window.api.users.list().then((list: SafeUser[]) => {
        setUsers(list);
        if (list.length > 0 && !selectedUser) {
          setSelectedUser(list[0]);
        }
      });
    }
  }, [lockedUser]);

  const handleAuthenticate = async () => {
    if (!selectedUser) {
      setError('يرجى اختيار المستخدم');
      return;
    }

    if (pin.length < 4) {
      setError('الرقم السري لا يقل عن 4 أرقام');
      return;
    }

    setLoading(true);
    setError(null);

    try {
      if (window.api) {
        const res = await window.api.users.authenticate(selectedUser.id, pin);
        if (res.success && res.user) {
          if (lockedUser && onUnlock) {
            onUnlock();
          } else {
            onLoginSuccess(res.user);
          }
        } else {
          setError('الرقم السري غير صحيح، حاول مرة أخرى');
          setPin('');
        }
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'فشل تسجيل الدخول');
      setPin('');
    } finally {
      setLoading(false);
    }
  };

  const getRoleBadge = (role: SafeUser['role']) => {
    switch (role) {
      case 'owner':
        return { label: 'المالك', bg: 'bg-[#B21F24] text-white' };
      case 'manager':
        return { label: 'مدير', bg: 'bg-[#71330F] text-white' };
      case 'cashier':
      default:
        return { label: 'كاشير', bg: 'bg-[#FFC20E] text-[#B21F24]' };
    }
  };

  return (
    <div className="min-h-screen bg-[#FFF4D8] flex flex-col items-center justify-center p-6 text-[#71330F]" dir="rtl">
      {/* Top Header */}
      <div className="flex flex-col items-center gap-2 mb-6">
        <div className="w-20 h-20 bg-[#FFC20E] rounded-2xl flex items-center justify-center shadow-md border-3 border-[#71330F] p-2">
          <span className="text-3xl font-extrabold text-[#B21F24] font-['Lalezar']">عجينة</span>
        </div>
        <h1 className="text-2xl font-black text-[#B21F24]">
          {lockedUser ? 'الشاشة مقفلة — أدخل الرقم السري للمتابعة' : 'تسجيل دخول الكاشير'}
        </h1>
        <p className="text-sm text-[#71330F]/70">
          {lockedUser ? 'لم يتم فقدان أي بيانات من الطلب الحالي' : 'اختر المستخدم ثم أدخل الرقم السري'}
        </p>
        {isBrowserPreviewMode() && (
          <div className="mt-1 px-4 py-1.5 rounded-xl bg-amber-100 border border-amber-300 text-amber-900 text-xs font-bold text-center">
            وضع معاينة المتصفح (بيانات تجريبية منفصلة تماماً عن قاعدة بيانات اللابتوب) — المالك: <span className="font-mono">1234</span> • المدير: <span className="font-mono">2222</span> • الكاشير: <span className="font-mono">5678</span>
          </div>
        )}
      </div>

      {/* Main Container */}
      <div className="bg-white rounded-3xl shadow-xl p-8 w-full max-w-3xl border-2 border-[#71330F]/20 flex flex-col md:flex-row gap-8">
        {/* Left Side: Users List (if not in locked mode) */}
        {!lockedUser && (
          <div className="flex-1 border-b md:border-b-0 md:border-l border-[#71330F]/15 pb-6 md:pb-0 md:pl-6">
            <h2 className="text-lg font-bold text-[#71330F] mb-4">اختر المستخدم:</h2>
            <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
              {users.map((u) => {
                const isSelected = selectedUser?.id === u.id;
                const badge = getRoleBadge(u.role);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => {
                      setSelectedUser(u);
                      setPin('');
                      setError(null);
                    }}
                    className={`w-full p-4 rounded-2xl border-2 text-right transition-all flex items-center justify-between cursor-pointer ${
                      isSelected
                        ? 'border-[#B21F24] bg-[#FFF4D8]/60 shadow-md scale-[1.02]'
                        : 'border-[#71330F]/15 hover:border-[#FFC20E] bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-12 h-12 rounded-xl flex items-center justify-center font-bold text-lg ${
                          isSelected ? 'bg-[#B21F24] text-white' : 'bg-[#71330F]/10 text-[#71330F]'
                        }`}
                      >
                        {u.name.charAt(0)}
                      </div>
                      <div>
                        <div className="font-bold text-base text-[#71330F]">{u.name}</div>
                        <div className="text-xs text-[#71330F]/60">مستخدم نشط</div>
                      </div>
                    </div>
                    <span className={`px-3 py-1 rounded-full text-xs font-bold ${badge.bg}`}>
                      {badge.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Right Side: PIN Numpad */}
        <div className="flex-1 flex flex-col items-center justify-center">
          {selectedUser && (
            <div className="mb-4 text-center">
              <span className="text-xs font-bold text-[#71330F]/60">المستخدم المحدد:</span>
              <div className="text-xl font-black text-[#B21F24]">{selectedUser.name}</div>
            </div>
          )}

          {/* PIN Dots */}
          <div className="flex justify-center gap-3.5 mb-6 h-10 items-center">
            {Array.from({ length: 6 }).map((_, i) => {
              const isFilled = i < pin.length;
              return (
                <div
                  key={i}
                  className={`w-4 h-4 rounded-full border-2 transition-all ${
                    isFilled ? 'bg-[#B21F24] border-[#B21F24] scale-125' : 'border-[#71330F]/30 bg-transparent'
                  }`}
                />
              );
            })}
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-[#C62828] text-xs font-bold text-center">
              {error}
            </div>
          )}

          <Numpad
            value={pin}
            onChange={(val) => {
              setPin(val);
              setError(null);
            }}
            onSubmit={handleAuthenticate}
            submitLabel={loading ? 'جاري التحقق...' : 'دخول'}
            submitDisabled={loading || pin.length < 4}
          />
        </div>
      </div>
    </div>
  );
}
