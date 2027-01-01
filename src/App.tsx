/**
 * Agina POS - Root Application Component
 * 
 * Orchestrates Phase A, B, and C:
 * - Setup Wizard (First run)
 * - User PIN Authentication
 * - Auto-Lock Screen (Idle timer)
 * - Shift Management (Open shift, Cash in/out, Close shift / Z-Report)
 * - Menu Management (Categories, Items, Variants, Modifiers, Seed Data)
 * - Branded Shell with Real-time Clock and Top Bar
 */

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ShiftSummaryInfo } from '@/types/api';
import { useAppStore } from '@/store/useAppStore';
import { useIdleTimer } from '@/hooks/useIdleTimer';
import { SetupWizard } from '@/features/setup/SetupWizard';
import { LoginScreen } from '@/features/auth/LoginScreen';
import { OpenShiftModal } from '@/features/shifts/OpenShiftModal';
import { CloseShiftModal } from '@/features/shifts/CloseShiftModal';
import { CashInOutModal } from '@/features/shifts/CashInOutModal';
import { MenuManagementScreen } from '@/features/menu/MenuManagementScreen';
import { PosScreen } from '@/features/pos/PosScreen';
import { ReportsScreen } from '@/features/reports/ReportsScreen';
import { SettingsScreen } from '@/features/settings/SettingsScreen';
import { UsersScreen } from '@/features/users/UsersScreen';
import { InventoryScreen } from '@/features/inventory/InventoryScreen';
import { PartnersScreen } from '@/features/partners/PartnersScreen';
import { TopBar } from '@/components/TopBar';
import { MISSING_BRIDGE_MESSAGE } from '@/utils/bridge';

export function App() {
  const { i18n } = useTranslation();
  const {
    currentUser,
    currentShift,
    isLocked,
    setCurrentUser,
    setCurrentShift,
    setIsLocked,
    logout,
  } = useAppStore();

  useIdleTimer();

  const [loading, setLoading] = useState(true);
  const [hasOwner, setHasOwner] = useState<boolean | null>(null);
  const [currentView, setCurrentView] = useState<'pos' | 'menu' | 'reports' | 'settings' | 'users' | 'inventory' | 'partners'>('pos');
  const [showCashModal, setShowCashModal] = useState(false);
  const [showCloseShiftModal, setShowCloseShiftModal] = useState(false);
  const [_lastShiftSummary, setLastShiftSummary] = useState<ShiftSummaryInfo | null>(null);
  const [auditBroken, setAuditBroken] = useState<{ brokenSeq?: number; reason?: string } | null>(null);
  const [clockFlagged, setClockFlagged] = useState(false);

  useEffect(() => {
    if (!currentUser || !window.api) return;
    window.api.audit
      ?.verifyChain?.()
      .then((res) => {
        if (res && !res.ok) setAuditBroken({ brokenSeq: res.brokenSeq, reason: res.reason });
        else setAuditBroken(null);
      })
      .catch(() => {});
    window.api.app
      ?.getClockStatus?.()
      .then((st) => setClockFlagged(Boolean(st?.flagged)))
      .catch(() => {});
  }, [currentUser]);

  const handleConfirmClock = async () => {
    if (!window.api?.app?.confirmClockByOwner) return;
    const reason = window.prompt('اكتب سبب تأكيد ساعة الجهاز (٥ حروف على الأقل):');
    if (!reason) return;
    try {
      const st = await window.api.app.confirmClockByOwner(reason);
      setClockFlagged(Boolean(st.flagged));
    } catch (err) {
      alert(err instanceof Error ? err.message : 'فشل تأكيد الساعة');
    }
  };

  // Initialize application state from Electron main process
  const initApp = async () => {
    if (!window.api) {
      setLoading(false);
      return;
    }

    try {
      // 1. Check if an owner exists
      const ownerExists = await window.api.users.hasOwner();
      setHasOwner(ownerExists);

      // 2. Check if a shift is currently open
      const shift = await window.api.shifts.getCurrent();
      setCurrentShift(shift);

      // 3. Load idle timeout setting
      const timeoutSetting = (await window.api.settings.get('idle_lock_minutes')) as number | null;
      if (timeoutSetting) {
        useAppStore.getState().setIdleTimeoutMinutes(timeoutSetting);
      }
    } catch (err) {
      console.error('Failed to initialize app state:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    initApp();
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FFF4D8] flex flex-col items-center justify-center p-6 text-[#71330F]" dir="rtl">
        <div className="w-20 h-20 bg-[#FFC20E] rounded-2xl flex items-center justify-center shadow-lg border-3 border-[#71330F] animate-bounce">
          <span className="text-3xl font-extrabold text-[#B21F24] font-['Lalezar']">ع</span>
        </div>
        <div className="mt-4 text-base font-bold text-[#B21F24]">جاري تشغيل عجينة POS...</div>
      </div>
    );
  }

  if (!window.api) {
    return (
      <div className="min-h-screen bg-[#FFF4D8] flex flex-col items-center justify-center p-6 text-[#71330F]" dir="rtl">
        <div className="max-w-md w-full bg-white rounded-3xl shadow-xl p-8 border-2 border-[#71330F]/20 text-center space-y-4">
          <div className="w-16 h-16 mx-auto bg-[#FFC20E] rounded-2xl flex items-center justify-center shadow border-2 border-[#71330F]">
            <span className="text-2xl font-extrabold text-[#B21F24] font-['Lalezar']">ع</span>
          </div>
          <h1 className="text-xl font-black text-[#B21F24]">عجينة POS</h1>
          <p className="text-sm font-bold text-[#71330F] leading-relaxed">
            {MISSING_BRIDGE_MESSAGE}
          </p>
        </div>
      </div>
    );
  }

  // 1. First run: Setup Wizard
  if (hasOwner === false) {
    return (
      <SetupWizard
        onComplete={() => {
          setHasOwner(true);
          initApp();
        }}
      />
    );
  }

  // 2. Lock screen mode
  if (currentUser && isLocked) {
    return (
      <LoginScreen
        lockedUser={currentUser}
        onLoginSuccess={() => {}}
        onUnlock={() => setIsLocked(false)}
      />
    );
  }

  // 3. Unauthenticated: Login Screen
  if (!currentUser) {
    return (
      <LoginScreen
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          setIsLocked(false);
          if (window.api) {
            window.api.shifts.getCurrent().then(setCurrentShift);
          }
        }}
      />
    );
  }

  // 3b. Partner role: restricted exclusively to their own Partner Statement screen
  if (currentUser.role === 'partner') {
    return <PartnersScreen user={currentUser} onLogout={logout} />;
  }

  // 4. Authenticated: Menu Management View
  if (currentView === 'menu' && (currentUser.role === 'owner' || currentUser.role === 'manager')) {
    return (
      <MenuManagementScreen
        user={currentUser}
        onBack={() => setCurrentView('pos')}
      />
    );
  }

  // 4b. Owner-only: Reports & Analytics View
  if (currentView === 'reports' && currentUser.role === 'owner') {
    return (
      <ReportsScreen
        user={currentUser}
        onBack={() => setCurrentView('pos')}
      />
    );
  }

  // 4c. Owner-only: Settings & Hardware Configuration View
  if (currentView === 'settings' && currentUser.role === 'owner') {
    return (
      <SettingsScreen
        user={currentUser}
        onBack={() => setCurrentView('pos')}
      />
    );
  }

  // 4d. Owner-only: Users Management View
  if (currentView === 'users' && currentUser.role === 'owner') {
    return (
      <UsersScreen
        user={currentUser}
        onBack={() => setCurrentView('pos')}
      />
    );
  }

  // 4e. Owner & Manager: Inventory & Store Management View
  if (currentView === 'inventory' && (currentUser.role === 'owner' || currentUser.role === 'manager')) {
    return (
      <InventoryScreen
        user={currentUser}
        onBack={() => setCurrentView('pos')}
      />
    );
  }

  // 4f. Owner-only: Partners & Settlements View
  if (currentView === 'partners' && currentUser.role === 'owner') {
    return (
      <PartnersScreen
        user={currentUser}
        onBack={() => setCurrentView('pos')}
      />
    );
  }

  // 5. Authenticated: Main Workspace Shell
  return (
    <div className="min-h-screen bg-[#FFF4D8] flex flex-col text-[#71330F]" dir={i18n.dir()}>
      {/* Top Header Bar */}
      <TopBar
        user={currentUser}
        shift={currentShift}
        currentView={currentView}
        onNavigate={setCurrentView}
        onOpenCashModal={() => setShowCashModal(true)}
        onOpenCloseShiftModal={() => setShowCloseShiftModal(true)}
        onLock={() => setIsLocked(true)}
        onLogout={logout}
      />

      {auditBroken && (
        <div className="bg-[#C62828] text-white px-6 py-2.5 text-sm font-black flex items-center justify-between">
          <span>⚠️ تحذير أمني: سلسلة سجل التدقيق مكسورة ({auditBroken.reason || `رقم ${auditBroken.brokenSeq}`})</span>
        </div>
      )}

      {clockFlagged && (
        <div className="bg-[#B21F24] text-white px-6 py-2.5 text-sm font-black flex items-center justify-between">
          <span>⏰ ساعة الجهاز غير سليمة — البيع متوقف. نادي المالك لتأكيد الساعة.</span>
          {currentUser.role === 'owner' && (
            <button
              type="button"
              onClick={handleConfirmClock}
              className="px-3 py-1 rounded-lg bg-[#FFC20E] text-[#B21F24] text-xs font-black cursor-pointer"
            >
              تأكيد الساعة
            </button>
          )}
        </div>
      )}

      {/* Main Content Area */}
      <main className="flex-1 p-6 flex flex-col items-center justify-center">
        {!currentShift ? (
          <div className="bg-white rounded-3xl shadow-xl p-8 max-w-md w-full border-2 border-[#71330F]/20 text-center space-y-4">
            <div className="w-16 h-16 bg-[#FFC20E] rounded-2xl mx-auto flex items-center justify-center text-3xl shadow-sm">
              💵
            </div>
            <h2 className="text-2xl font-black text-[#B21F24]">لا توجد وردية مفتوحة</h2>
            <p className="text-sm text-[#71330F]/70 font-medium">
              مرحباً <span className="font-bold text-[#71330F]">{currentUser.name}</span>! للبدء في استقبال الطلبات وتسجيل المدفوعات، يرجى فتح الوردية وتحديد النقدية الافتتاحية.
            </p>
            <button
              type="button"
              onClick={() => {
                setCurrentShift(null);
              }}
              className="w-full h-14 bg-[#B21F24] hover:bg-[#B21F24]/90 text-white text-lg font-bold rounded-2xl shadow-md transition-all active:scale-98 cursor-pointer flex items-center justify-center gap-2"
            >
              <span>فتح وردية جديدة الآن</span>
              <span>←</span>
            </button>
          </div>
        ) : (
          <PosScreen user={currentUser} shift={currentShift} />
        )}
      </main>

      {/* Modal: Open Shift */}
      {!currentShift && (
        <OpenShiftModal
          user={currentUser}
          onShiftOpened={(newShift) => setCurrentShift(newShift)}
          onCancel={logout}
        />
      )}

      {/* Modal: Drawer Cash In / Out */}
      {showCashModal && currentShift && (
        <CashInOutModal
          shift={currentShift}
          user={currentUser}
          onSuccess={() => setShowCashModal(false)}
          onClose={() => setShowCashModal(false)}
        />
      )}

      {/* Modal: Close Shift */}
      {showCloseShiftModal && currentShift && (
        <CloseShiftModal
          shift={currentShift}
          user={currentUser}
          onShiftClosed={() => {
            setShowCloseShiftModal(false);
            setCurrentShift(null);
            setLastShiftSummary(null);
          }}
          onClose={() => setShowCloseShiftModal(false)}
        />
      )}
    </div>
  );
}

export default App;
