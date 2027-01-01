/**
 * Agina POS - Top Bar Component
 */

import React, { useState, useEffect } from 'react';
import { SafeUser, ShiftInfo } from '@/types/api';

interface TopBarProps {
  user: SafeUser;
  shift: ShiftInfo | null;
  currentView: 'pos' | 'menu' | 'reports' | 'settings' | 'users' | 'inventory' | 'partners';
  onNavigate: (view: 'pos' | 'menu' | 'reports' | 'settings' | 'users' | 'inventory' | 'partners') => void;
  onOpenCashModal: () => void;
  onOpenCloseShiftModal: () => void;
  onLock: () => void;
  onLogout: () => void;
}

export function TopBar({
  user,
  shift,
  currentView,
  onNavigate,
  onOpenCashModal,
  onOpenCloseShiftModal,
  onLock,
  onLogout,
}: TopBarProps) {
  const [timeStr, setTimeStr] = useState('');

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setTimeStr(
        now.toLocaleTimeString('ar-EG', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    };
    updateTime();
    const interval = setInterval(updateTime, 1000);
    return () => clearInterval(interval);
  }, []);

  const getRoleLabel = (role: SafeUser['role']) => {
    switch (role) {
      case 'owner':
        return 'المالك';
      case 'manager':
        return 'مدير';
      case 'cashier':
        return 'كاشير';
    }
  };

  const isOwnerOrManager = user.role === 'owner' || user.role === 'manager';

  return (
    <header className="h-16 bg-[#FFC20E] border-b-2 border-[#71330F]/20 px-4 flex items-center justify-between select-none shadow-sm z-30" dir="rtl">
      {/* Right side (start in RTL): Logo & restaurant name */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-white border-2 border-[#71330F] flex items-center justify-center p-1 shadow-xs">
          <span className="text-xl font-black text-[#B21F24] font-['Lalezar']">ع</span>
        </div>
        <div>
          <h1 className="text-xl font-black text-[#B21F24] leading-tight font-['Cairo']">
            عجينة <span className="text-xs font-bold text-[#71330F]/80">POS</span>
          </h1>
          <div className="text-[10px] text-[#71330F]/70 font-semibold leading-none">
            فطير وبيتزا
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1.5 mr-4 bg-white/40 p-1 rounded-xl border border-[#71330F]/10">
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className={`h-8 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
              currentView === 'pos'
                ? 'bg-[#B21F24] text-white shadow-xs'
                : 'text-[#71330F] hover:bg-white/60'
            }`}
          >
            نقطة البيع (POS)
          </button>
          {isOwnerOrManager && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('menu')}
                className={`h-8 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  currentView === 'menu'
                    ? 'bg-[#B21F24] text-white shadow-xs'
                    : 'text-[#71330F] hover:bg-white/60'
                }`}
              >
                قائمة الطعام (Menu)
              </button>
              <button
                type="button"
                onClick={() => onNavigate('inventory')}
                className={`h-8 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer flex items-center gap-1 ${
                  currentView === 'inventory'
                    ? 'bg-[#B21F24] text-white shadow-xs'
                    : 'text-[#71330F] hover:bg-white/60'
                }`}
              >
                <span>🏪</span>
                <span>المخزن والمشتريات (Store)</span>
              </button>
              {user.role === 'owner' && (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigate('reports')}
                    className={`h-8 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      currentView === 'reports'
                        ? 'bg-[#B21F24] text-white shadow-xs'
                        : 'text-[#71330F] hover:bg-white/60'
                    }`}
                  >
                    التقارير (Reports)
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('settings')}
                    className={`h-8 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      currentView === 'settings'
                        ? 'bg-[#B21F24] text-white shadow-xs'
                        : 'text-[#71330F] hover:bg-white/60'
                    }`}
                  >
                    الإعدادات (Settings)
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('users')}
                    className={`h-8 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      currentView === 'users'
                        ? 'bg-[#B21F24] text-white shadow-xs'
                        : 'text-[#71330F] hover:bg-white/60'
                    }`}
                  >
                    المستخدمون (Users)
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('partners')}
                    className={`h-8 px-3 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      currentView === 'partners'
                        ? 'bg-[#B21F24] text-white shadow-xs'
                        : 'text-[#71330F] hover:bg-white/60'
                    }`}
                  >
                    الشركاء
                  </button>
                </>
              )}
            </>
          )}
        </div>
      </div>

      {/* Center: Shift status & Live Clock */}
      <div className="flex items-center gap-4">
        {shift ? (
          <div className="flex items-center gap-2 bg-white/70 px-3 py-1.5 rounded-xl border border-[#71330F]/15 text-xs font-bold text-[#71330F]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#2E7D32] animate-pulse" />
            <span>وردية مفتوحة</span>
            <span className="text-[#71330F]/60 text-[11px]">
              (منذ {new Date(shift.opened_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })})
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2 bg-red-100/80 px-3 py-1.5 rounded-xl border border-[#C62828]/20 text-xs font-bold text-[#C62828]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#C62828]" />
            <span>لا توجد وردية مفتوحة</span>
          </div>
        )}

        <div className="bg-white/80 px-3.5 py-1 rounded-xl border border-[#71330F]/15 text-sm font-black text-[#B21F24] tracking-wider min-w-[90px] text-center" dir="ltr">
          {timeStr}
        </div>
      </div>

      {/* Left side (end in RTL): Cashier info & Shift Actions */}
      <div className="flex items-center gap-2.5">
        {/* User Card */}
        <div className="flex items-center gap-2 bg-white/60 px-3 py-1.5 rounded-xl border border-[#71330F]/10">
          <div className="w-7 h-7 rounded-lg bg-[#B21F24] text-white flex items-center justify-center font-bold text-xs">
            {user.name.charAt(0)}
          </div>
          <div className="text-right">
            <div className="text-xs font-bold text-[#71330F] leading-tight">{user.name}</div>
            <div className="text-[10px] text-[#B21F24] font-extrabold">{getRoleLabel(user.role)}</div>
          </div>
        </div>

        {/* Cash In/Out Button */}
        {shift && (
          <button
            type="button"
            onClick={onOpenCashModal}
            className="h-10 px-3 rounded-xl bg-white hover:bg-white/90 text-[#71330F] border border-[#71330F]/20 text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95 transition-all"
            title="حركة نقدية بالدرج"
          >
            <span>💵</span>
            <span>حركة درج</span>
          </button>
        )}

        {/* Close Shift Button */}
        {shift && (
          <button
            type="button"
            onClick={onOpenCloseShiftModal}
            className="h-10 px-3 rounded-xl bg-[#B21F24] hover:bg-[#B21F24]/90 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95 transition-all"
          >
            <span>🔒</span>
            <span>إغلاق وردية</span>
          </button>
        )}

        {/* Quick Lock */}
        <button
          type="button"
          onClick={onLock}
          className="h-10 w-10 rounded-xl bg-white/60 hover:bg-white text-[#71330F] border border-[#71330F]/20 flex items-center justify-center font-bold text-sm shadow-xs cursor-pointer active:scale-95 transition-all"
          title="قفل الشاشة مؤقتاً"
        >
          🔐
        </button>

        {/* Logout */}
        <button
          type="button"
          onClick={onLogout}
          className="h-10 w-10 rounded-xl bg-red-100 hover:bg-red-200 text-[#C62828] border border-[#C62828]/20 flex items-center justify-center font-bold text-sm shadow-xs cursor-pointer active:scale-95 transition-all"
          title="تسجيل الخروج"
        >
          🚪
        </button>
      </div>
    </header>
  );
}
