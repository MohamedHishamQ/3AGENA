/**
 * Agina POS - Settings & Configuration Screen (Phase H)
 * 
 * Manages restaurant profile, tax/service rules, printer configuration,
 * automated & manual SQLite backups, and system preferences.
 * Styled with official Ajeena Brand tokens (#B21F24, #FFC20E, #71330F, #FFF4D8).
 */

import React, { useState, useEffect } from 'react';
import { SafeUser, DeliveryZoneInfo, DriverInfo } from '@/types/api';

interface SettingsScreenProps {
  user: SafeUser;
  onBack: () => void;
}

type SettingsTab = 'restaurant' | 'pricing' | 'delivery' | 'printers' | 'backup' | 'shortcuts';

export const SettingsScreen: React.FC<SettingsScreenProps> = ({ user: _user, onBack }) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('restaurant');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Form states
  const [settings, setSettings] = useState<Record<string, any>>({});
  const [printersList, setPrintersList] = useState<string[]>([]);
  const [backupsList, setBackupsList] = useState<any[]>([]);
  const [restoreConfirmFile, setRestoreConfirmFile] = useState<string | null>(null);

  // Delivery zones & drivers (fully user-defined, nothing hard-coded)
  const [deliveryZones, setDeliveryZones] = useState<DeliveryZoneInfo[]>([]);
  const [driversList, setDriversList] = useState<DriverInfo[]>([]);
  const [newZone, setNewZone] = useState({ name: '', fee: '' });
  const [newDriver, setNewDriver] = useState({ name: '', phone: '' });

  // Print diagnostics state
  const [printDiag, setPrintDiag] = useState<any | null>(null);
  const [testingPrint, setTestingPrint] = useState(false);
  const [clearingFailed, setClearingFailed] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [testPrintResult, setTestPrintResult] = useState<{
    success: boolean;
    error?: string | null;
    errorAr?: string | null;
    deviceName?: string;
    method?: string;
    durationMs?: number;
  } | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const loadPrintDiagnostics = async () => {
    if (!window.api?.print?.getDiagnostics) return;
    try {
      const diag = await window.api.print.getDiagnostics(15);
      setPrintDiag(diag);
    } catch (err) {
      console.error('Failed to load print diagnostics:', err);
    }
  };

  // Load all settings & hardware devices
  const loadSettings = async () => {
    if (!window.api) return;
    setLoading(true);
    try {
      const [allSettings, printers, backups] = await Promise.all([
        window.api.settings.getAll(),
        (window.api as any).print?.listPrinters ? (window.api as any).print.listPrinters() : Promise.resolve([]),
        window.api.backup.list(),
      ]);

      setSettings(allSettings || {});
      setPrintersList(printers || []);
      setBackupsList(backups || []);
      if (window.api) {
        const [zns, drs] = await Promise.all([
          window.api.dining.zones.list(false),
          window.api.dining.drivers.list(false),
        ]);
        setDeliveryZones(zns || []);
        setDriversList(drs || []);
      }
      await loadPrintDiagnostics();
    } catch (err) {
      console.error('Failed to load settings:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleChange = (key: string, value: any) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    if (!window.api) return;
    setSaving(true);
    try {
      for (const [key, val] of Object.entries(settings)) {
        await window.api.settings.set(key, val);
      }
      showToast('✓ تم حفظ جميع الإعدادات بنجاح');
      await loadPrintDiagnostics();
    } catch (err: any) {
      showToast(`فشل حفظ الإعدادات: ${err.message}`);
    } finally {
      setSaving(false);
    }
  };

  // Backup handlers
  const handleCreateBackup = async () => {
    if (!window.api) return;
    try {
      const res = await window.api.backup.create();
      if (res.success) {
        showToast('✓ تم إنشاء نسخة احتياطية جديدة بنجاح');
        const list = await window.api.backup.list();
        setBackupsList(list);
      } else {
        showToast(`خطأ في النسخ الاحتياطي: ${res.error}`);
      }
    } catch (err: any) {
      showToast(`خطأ: ${err.message}`);
    }
  };

  const handleSelectBackupDir = async () => {
    if (!window.api) return;
    const dir = await window.api.backup.selectDirectory();
    if (dir) {
      handleChange('backup_folder', dir);
      await window.api.settings.set('backup_folder', dir);
      const list = await window.api.backup.list(dir);
      setBackupsList(list);
      showToast('✓ تم تحديث مسار مجلد النسخ الاحتياطية');
    }
  };

  const handleRestoreBackup = async (filePath: string) => {
    if (!window.api) return;
    try {
      const res = await window.api.backup.restore(filePath);
      if (res.success) {
        setRestoreConfirmFile(null);
        showToast('✓ تمت استعادة قاعدة البيانات بنجاح! يُرجى إعادة تشغيل التطبيق.');
        setTimeout(() => {
          window.location.reload();
        }, 1500);
      } else {
        showToast(`فشل استعادة النسخة: ${res.error}`);
      }
    } catch (err: any) {
      showToast(`خطأ أثناء الاستعادة: ${err.message}`);
    }
  };

  // Hardware test actions
  const handleTestPrint = async () => {
    if (!window.api?.print?.test) return;
    setTestingPrint(true);
    setTestPrintResult(null);
    try {
      const res = await window.api.print.test();
      if (res && typeof res === 'object' && 'success' in res) {
        setTestPrintResult(res);
        if (res.success) {
          showToast(`✓ نجحت تجربة الطباعة على "${res.deviceName || settings.receipt_printer || ''}"`);
        } else {
          showToast(`✗ فشلت تجربة الطباعة: ${res.errorAr || res.error || 'سبب غير معروف'}`);
        }
      } else {
        setTestPrintResult({ success: true, deviceName: settings.receipt_printer });
        showToast('✓ تم إرسال صفحة الاختبار لطابعة الإيصالات');
      }
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : String(err);
      setTestPrintResult({ success: false, error: msg, errorAr: msg });
      showToast(`✗ فشل اختبار الطباعة: ${msg}`);
    } finally {
      setTestingPrint(false);
      await loadPrintDiagnostics();
    }
  };

  const handleClearFailedJobs = async () => {
    if (!window.api?.print?.clearFailed) return;
    setClearingFailed(true);
    try {
      const res = await window.api.print.clearFailed();
      showToast(`✓ تم تجاهل ${res.clearedCount} مهمة فاشلة/معلقة قديمة (لم تُحذف أي بيانات تاريخية)`);
      await loadPrintDiagnostics();
    } catch (err: any) {
      showToast(`فشل مسح العداد: ${err.message}`);
    } finally {
      setClearingFailed(false);
    }
  };

  const handleRetryJob = async (jobId: string) => {
    if (!window.api?.print?.retryJob) return;
    setRetryingJobId(jobId);
    try {
      const res = await window.api.print.retryJob(jobId);
      if (res.success) {
        showToast('✓ تمت إعادة الطباعة بنجاح');
      } else {
        showToast(`✗ فشلت إعادة الطباعة: ${res.errorAr || res.error || 'سبب غير معروف'}`);
      }
    } catch (err: any) {
      showToast(`✗ خطأ أثناء إعادة الطباعة: ${err.message}`);
    } finally {
      setRetryingJobId(null);
      await loadPrintDiagnostics();
    }
  };

  const handleOpenDrawer = async () => {
    if (!(window.api as any)?.print?.openCashDrawer) return;
    try {
      await (window.api as any).print.openCashDrawer('اختبار فتح الدرج من الإعدادات');
      showToast('✓ تم إرسال إشارة فتح درج الكاشير');
    } catch (err: any) {
      showToast(`فشل فتح الدرج: ${err.message}`);
    }
  };

  return (
    <div className="fixed inset-0 bg-[#FFF4D8] z-40 flex flex-col font-din text-[#71330F] overflow-hidden" dir="rtl">
      {/* Header */}
      <header className="h-18 bg-[#FFC20E] border-b-2 border-[#71330F]/20 px-6 flex items-center justify-between shadow-sm shrink-0">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onBack}
            className="h-11 px-4 rounded-xl bg-white/80 hover:bg-white text-[#71330F] font-bold text-sm flex items-center gap-2 border border-[#71330F]/20 shadow-xs cursor-pointer transition-all active:scale-95"
          >
            <span>←</span>
            <span>العودة لنقطة البيع</span>
          </button>
          <div className="h-7 w-[1.5px] bg-[#71330F]/20" />
          <div>
            <h1 className="text-xl font-black text-[#B21F24] font-jozoor flex items-center gap-2">
              <span>⚙️ إعدادات النظام ومطعم عجينة</span>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#B21F24] text-white font-bold font-din">Phase H</span>
            </h1>
            <p className="text-xs font-semibold text-[#71330F]/70">تخصيص بيانات الفاتورة، الضرائب، الطابعات، والنسخ الاحتياطي</p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="h-11 px-6 bg-[#B21F24] hover:bg-[#B21F24]/90 disabled:opacity-50 text-white font-black text-sm rounded-xl shadow-md transition-all active:scale-95 cursor-pointer flex items-center gap-2"
        >
          <span>💾</span>
          <span>{saving ? 'جاري الحفظ...' : 'حفظ التغييرات'}</span>
        </button>
      </header>

      {/* Toast Notification */}
      {toastMessage && (
        <div className="bg-[#B21F24] text-white text-xs font-bold py-2.5 px-6 text-center shadow-md animate-fade-in shrink-0">
          {toastMessage}
        </div>
      )}

      {/* Sub Navigation Tabs */}
      <div className="bg-white/60 border-b border-[#71330F]/15 px-6 flex items-center gap-2 py-2 shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('restaurant')}
          className={`h-10 px-5 rounded-xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'restaurant' ? 'bg-[#B21F24] text-white shadow-xs' : 'text-[#71330F] hover:bg-white/80'
          }`}
        >
          <span>🏪</span>
          <span>بيانات المطعم والفاتورة</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('pricing')}
          className={`h-10 px-5 rounded-xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'pricing' ? 'bg-[#B21F24] text-white shadow-xs' : 'text-[#71330F] hover:bg-white/80'
          }`}
        >
          <span>💰</span>
          <span>الضرائب والخدمة والتوصيل</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('delivery')}
          className={`h-10 px-5 rounded-xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'delivery' ? 'bg-[#B21F24] text-white shadow-xs' : 'text-[#71330F] hover:bg-white/80'
          }`}
        >
          <span>🛵</span>
          <span>مناطق التوصيل والسواق</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('printers')}
          className={`h-10 px-5 rounded-xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'printers' ? 'bg-[#B21F24] text-white shadow-xs' : 'text-[#71330F] hover:bg-white/80'
          }`}
        >
          <span>🖨️</span>
          <span>الطابعات والدرج والعتاد</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('backup')}
          className={`h-10 px-5 rounded-xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'backup' ? 'bg-[#B21F24] text-white shadow-xs' : 'text-[#71330F] hover:bg-white/80'
          }`}
        >
          <span>💾</span>
          <span>النسخ الاحتياطي والأمان</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('shortcuts')}
          className={`h-10 px-5 rounded-xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'shortcuts' ? 'bg-[#B21F24] text-white shadow-xs' : 'text-[#71330F] hover:bg-white/80'
          }`}
        >
          <span>⌨️</span>
          <span>اختصارات الكيبورد</span>
        </button>
      </div>

      {/* Main Content Form */}
      <div className="flex-1 overflow-y-auto p-6 max-w-5xl mx-auto w-full space-y-6">
        {loading ? (
          <div className="py-20 text-center font-bold text-sm text-[#71330F]/70">جاري تحميل الإعدادات...</div>
        ) : (
          <>
            {/* TAB 1: RESTAURANT PROFILE */}
            {activeTab === 'restaurant' && (
              <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm space-y-5">
                <h3 className="text-base font-black text-[#B21F24] border-b border-[#71330F]/10 pb-3">
                  بيانات المنشأة وعنوان الفاتورة
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#71330F] mb-1.5">اسم المطعم</label>
                    <input
                      type="text"
                      value={settings.restaurant_name || ''}
                      onChange={(e) => handleChange('restaurant_name', e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm text-[#71330F]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#71330F] mb-1.5">أرقام الهواتف (تظهر على الإيصال)</label>
                    <input
                      type="text"
                      value={settings.restaurant_phone || ''}
                      onChange={(e) => handleChange('restaurant_phone', e.target.value)}
                      placeholder="01012345678 / 01234567890"
                      className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm text-[#71330F]"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-[#71330F] mb-1.5">عنوان المطعم والفرع</label>
                    <input
                      type="text"
                      value={settings.restaurant_address || ''}
                      onChange={(e) => handleChange('restaurant_address', e.target.value)}
                      placeholder="مثال: شارع النصر، المعادي، القاهرة"
                      className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm text-[#71330F]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#71330F] mb-1.5">الرقم الضريبي (Tax ID)</label>
                    <input
                      type="text"
                      value={settings.tax_number || ''}
                      onChange={(e) => handleChange('tax_number', e.target.value)}
                      placeholder="XXX-XXX-XXX"
                      className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm text-[#71330F]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#71330F] mb-1.5">شعار أو جملة ترحيبية أعلى الإيصال</label>
                    <input
                      type="text"
                      value={settings.receipt_header || ''}
                      onChange={(e) => handleChange('receipt_header', e.target.value)}
                      placeholder="أشهى الفطير المشلتت والبيتزا الشرقية"
                      className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm text-[#71330F]"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <label className="block text-xs font-bold text-[#71330F] mb-1.5">تذييل الإيصال (رسالة الشكر أسفل الفاتورة)</label>
                    <textarea
                      rows={2}
                      value={settings.receipt_footer || ''}
                      onChange={(e) => handleChange('receipt_footer', e.target.value)}
                      placeholder="شكراً لزيارتكم 🙏 نتمنى لكم وجبة شهية!"
                      className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm text-[#71330F]"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: PRICING & TAX RULES */}
            {activeTab === 'pricing' && (
              <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm space-y-6">
                <h3 className="text-base font-black text-[#B21F24] border-b border-[#71330F]/10 pb-3">
                  قواعد الضرائب ورسوم الخدمة والتوصيل
                </h3>

                {/* Tax */}
                <div className="p-4 bg-[#FFF4D8]/40 rounded-xl border border-[#71330F]/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-black text-sm text-[#71330F]">ضريبة القيمة المضافة (VAT)</div>
                      <div className="text-xs text-[#71330F]/60 font-semibold">تطبيق النسبة القانونية للضريبة على المبيعات</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={!!settings.tax_enabled}
                      onChange={(e) => handleChange('tax_enabled', e.target.checked)}
                      className="w-6 h-6 accent-[#B21F24] cursor-pointer"
                    />
                  </div>

                  {settings.tax_enabled && (
                    <div className="grid grid-cols-2 gap-4 pt-2 border-t border-[#71330F]/10">
                      <div>
                        <label className="block text-xs font-bold mb-1">نسبة الضريبة المئوية (%)</label>
                        <input
                          type="number"
                          value={settings.tax_percent ?? 14}
                          onChange={(e) => handleChange('tax_percent', Number(e.target.value))}
                          className="w-full px-3 py-2 bg-white border border-[#71330F]/20 rounded-lg font-bold"
                        />
                      </div>
                      <div className="flex items-center gap-3 pt-5">
                        <input
                          type="checkbox"
                          id="tax_inclusive"
                          checked={!!settings.tax_inclusive}
                          onChange={(e) => handleChange('tax_inclusive', e.target.checked)}
                          className="w-5 h-5 accent-[#B21F24] cursor-pointer"
                        />
                        <label htmlFor="tax_inclusive" className="text-xs font-bold cursor-pointer">
                          الأسعار بالقائمة شاملة الضريبة (Inclusive)
                        </label>
                      </div>
                    </div>
                  )}
                </div>

                {/* Service Charge */}
                <div className="p-4 bg-[#FFF4D8]/40 rounded-xl border border-[#71330F]/10 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-black text-sm text-[#71330F]">رسوم الخدمة (Service Charge)</div>
                      <div className="text-xs text-[#71330F]/60 font-semibold">إضافة نسبة خدمة على طلبات الصالة</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={!!settings.service_charge_enabled}
                      onChange={(e) => handleChange('service_charge_enabled', e.target.checked)}
                      className="w-6 h-6 accent-[#B21F24] cursor-pointer"
                    />
                  </div>

                  {settings.service_charge_enabled && (
                    <div className="grid grid-cols-2 gap-4 pt-2 border-t border-[#71330F]/10">
                      <div>
                        <label className="block text-xs font-bold mb-1">نسبة الخدمة (%)</label>
                        <input
                          type="number"
                          value={settings.service_charge_percent ?? 12}
                          onChange={(e) => handleChange('service_charge_percent', Number(e.target.value))}
                          className="w-full px-3 py-2 bg-white border border-[#71330F]/20 rounded-lg font-bold"
                        />
                      </div>
                      <div className="flex items-center gap-3 pt-5">
                        <input
                          type="checkbox"
                          id="service_charge_dine_in_only"
                          checked={settings.service_charge_dine_in_only !== false}
                          onChange={(e) => handleChange('service_charge_dine_in_only', e.target.checked)}
                          className="w-5 h-5 accent-[#B21F24] cursor-pointer"
                        />
                        <label htmlFor="service_charge_dine_in_only" className="text-xs font-bold cursor-pointer">
                          تطبيق على طلبات الصالة فقط (تيك أواي ودليفري معفيان)
                        </label>
                      </div>
                    </div>
                  )}
                </div>

                {/* Rounding & Delivery Defaults */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#71330F] mb-1.5">رسوم التوصيل الافتراضية (بالجنيه)</label>
                    <input
                      type="number"
                      value={Math.round((settings.default_delivery_fee || 0) / 100)}
                      onChange={(e) => handleChange('default_delivery_fee', Number(e.target.value) * 100)}
                      className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#71330F] mb-1.5">قاعدة التقريب المحاسبي للإجمالي</label>
                    <select
                      value={settings.rounding_rule || 'none'}
                      onChange={(e) => handleChange('rounding_rule', e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm"
                    >
                      <option value="none">بدون تقريب (مطابقة تامة للقروش)</option>
                      <option value="nearest_half">التقريب لأقرب 50 قرش (0.50 ج.م)</option>
                      <option value="nearest_one">التقريب لأقرب جنيه صحيح (1.00 ج.م)</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: DELIVERY ZONES & DRIVERS */}
            {activeTab === 'delivery' && (
              <div className="space-y-6">
                {/* Zones */}
                <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm space-y-4">
                  <h3 className="text-base font-black text-[#B21F24] border-b border-[#71330F]/10 pb-3">
                    مناطق التوصيل (أنت من يحددها — لا توجد مناطق ثابتة في التطبيق)
                  </h3>

                  {/* Add zone */}
                  <div className="flex flex-wrap gap-2 items-end">
                    <div className="flex-1 min-w-[180px]">
                      <label className="block text-xs font-bold text-[#71330F] mb-1">اسم المنطقة الجديدة</label>
                      <input
                        type="text"
                        value={newZone.name}
                        onChange={(e) => setNewZone({ ...newZone, name: e.target.value })}
                        placeholder="مثال: جوار الدونكية"
                        className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm"
                      />
                    </div>
                    <div className="w-32">
                      <label className="block text-xs font-bold text-[#71330F] mb-1">رسوم التوصيل (ج.م)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.5"
                        value={newZone.fee}
                        onChange={(e) => setNewZone({ ...newZone, fee: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!newZone.name.trim()) return showToast('اكتب اسم المنطقة أولاً');
                        if (newZone.fee === '' || Number(newZone.fee) < 0) return showToast('اكتب رسوم التوصيل');
                        try {
                          await window.api?.dining.zones.create(newZone.name.trim(), Math.round(Number(newZone.fee) * 100));
                          setNewZone({ name: '', fee: '' });
                          showToast('✅ تم إضافة المنطقة');
                          await loadSettings();
                        } catch (err) {
                          showToast('خطأ: ' + String((err as Error).message ?? err));
                        }
                      }}
                      className="h-11 px-5 rounded-xl bg-[#B21F24] text-white text-sm font-black shadow-sm active:scale-95 transition-all cursor-pointer"
                    >
                      + إضافة منطقة
                    </button>
                  </div>

                  {/* Zones list */}
                  {deliveryZones.length === 0 ? (
                    <p className="text-sm font-bold text-[#71330F]/60 py-4 text-center bg-[#FFF4D8]/40 rounded-xl">
                      لا توجد مناطق بعد — أضف مناطقك الخاصة من فوق، وستظهر عند اختيار «دليفري» في نقطة البيع
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {deliveryZones.map((z) => (
                        <div
                          key={z.id}
                          className={`flex flex-wrap items-center gap-2 p-3 rounded-xl border border-[#71330F]/10 ${z.active ? 'bg-[#FFF4D8]/40' : 'bg-gray-100 opacity-60'}`}
                        >
                          <input
                            type="text"
                            defaultValue={z.name}
                            onBlur={async (e) => {
                              if (e.target.value.trim() && e.target.value.trim() !== z.name) {
                                await window.api?.dining.zones.update(z.id, { name: e.target.value.trim() });
                                showToast('✅ تم تعديل اسم المنطقة');
                                await loadSettings();
                              }
                            }}
                            className="flex-1 min-w-[140px] px-3 py-2 bg-white border border-[#71330F]/15 rounded-lg font-bold text-sm"
                          />
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              step="0.5"
                              defaultValue={z.fee / 100}
                              onBlur={async (e) => {
                                const newPiasters = Math.round(Number(e.target.value) * 100);
                                if (!Number.isNaN(newPiasters) && newPiasters !== z.fee) {
                                  await window.api?.dining.zones.update(z.id, { fee: newPiasters });
                                  showToast('✅ تم تعديل رسوم المنطقة');
                                  await loadSettings();
                                }
                              }}
                              className="w-24 px-3 py-2 bg-white border border-[#71330F]/15 rounded-lg font-bold text-sm"
                            />
                            <span className="text-xs font-bold text-[#71330F]/60">ج.م</span>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await window.api?.dining.zones.update(z.id, { active: z.active === 1 ? 0 : 1 });
                              showToast(z.active === 1 ? '🚫 تم إخفاء المنطقة' : '✅ تم تفعيل المنطقة');
                              await loadSettings();
                            }}
                            className={`h-9 px-3 rounded-lg text-xs font-black cursor-pointer border active:scale-95 transition-all ${
                              z.active === 1
                                ? 'bg-red-50 border-red-200 text-[#C62828]'
                                : 'bg-green-50 border-green-200 text-[#2E7D32]'
                            }`}
                          >
                            {z.active === 1 ? 'إخفاء' : 'تفعيل'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Drivers */}
                <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm space-y-4">
                  <h3 className="text-base font-black text-[#B21F24] border-b border-[#71330F]/10 pb-3">
                    السواق (منسوب التوصيل)
                  </h3>

                  <div className="flex flex-wrap gap-2 items-end">
                    <div className="flex-1 min-w-[160px]">
                      <label className="block text-xs font-bold text-[#71330F] mb-1">اسم السواق</label>
                      <input
                        type="text"
                        value={newDriver.name}
                        onChange={(e) => setNewDriver({ ...newDriver, name: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm"
                      />
                    </div>
                    <div className="w-40">
                      <label className="block text-xs font-bold text-[#71330F] mb-1">رقم الموبايل (اختياري)</label>
                      <input
                        type="text"
                        value={newDriver.phone}
                        onChange={(e) => setNewDriver({ ...newDriver, phone: e.target.value })}
                        className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!newDriver.name.trim()) return showToast('اكتب اسم السواق أولاً');
                        try {
                          await window.api?.dining.drivers.create(newDriver.name.trim(), newDriver.phone.trim() || undefined);
                          setNewDriver({ name: '', phone: '' });
                          showToast('✅ تم إضافة السواق');
                          await loadSettings();
                        } catch (err) {
                          showToast('خطأ: ' + String((err as Error).message ?? err));
                        }
                      }}
                      className="h-11 px-5 rounded-xl bg-[#B21F24] text-white text-sm font-black shadow-sm active:scale-95 transition-all cursor-pointer"
                    >
                      + إضافة سواق
                    </button>
                  </div>

                  {driversList.length === 0 ? (
                    <p className="text-sm font-bold text-[#71330F]/60 py-4 text-center bg-[#FFF4D8]/40 rounded-xl">
                      لا يوجد سواق بعد
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {driversList.map((d) => (
                        <div
                          key={d.id}
                          className={`flex items-center gap-2 p-3 rounded-xl border border-[#71330F]/10 ${d.active ? 'bg-[#FFF4D8]/40' : 'bg-gray-100 opacity-60'}`}
                        >
                          <span className="flex-1 font-bold text-sm text-[#71330F]">{d.name}</span>
                          <span className="text-xs font-bold text-[#71330F]/60" dir="ltr">{d.phone || '—'}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              await window.api?.dining.drivers.update(d.id, { active: d.active === 1 ? 0 : 1 });
                              await loadSettings();
                            }}
                            className={`h-9 px-3 rounded-lg text-xs font-black cursor-pointer border active:scale-95 transition-all ${
                              d.active === 1
                                ? 'bg-red-50 border-red-200 text-[#C62828]'
                                : 'bg-green-50 border-green-200 text-[#2E7D32]'
                            }`}
                          >
                            {d.active === 1 ? 'إيقاف' : 'تفعيل'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: PRINTERS & HARDWARE */}
            {activeTab === 'printers' && (
              <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm space-y-6">
                <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-3">
                  <h3 className="text-base font-black text-[#B21F24]">إعدادات الطابعات الحرارية ودرج الكاشير</h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!(window.api as any)?.print?.listPrinters) return;
                        try {
                          const list = await (window.api as any).print.listPrinters();
                          setPrintersList(list || []);
                          showToast(`✓ تم تحديث قائمة الطابعات (${(list || []).length})`);
                        } catch (err: any) {
                          showToast(`تعذر قراءة الطابعات: ${err.message}`);
                        }
                      }}
                      className="px-3.5 py-1.5 bg-white hover:bg-[#FFF4D8] text-[#71330F] font-bold text-xs rounded-xl border border-[#71330F]/20 shadow-xs transition-all active:scale-95 cursor-pointer"
                    >
                      🔄 تحديث الطابعات
                    </button>
                    <button
                      type="button"
                      onClick={handleTestPrint}
                      disabled={testingPrint}
                      className="px-3.5 py-1.5 bg-[#71330F] hover:bg-[#71330F]/90 disabled:opacity-50 text-white font-bold text-xs rounded-xl shadow-xs transition-all active:scale-95 cursor-pointer"
                    >
                      {testingPrint ? '⏳ جاري الطباعة...' : '🖨️ تجربة الطباعة'}
                    </button>
                    <button
                      type="button"
                      onClick={handleOpenDrawer}
                      className="px-3.5 py-1.5 bg-[#FFC20E] text-[#71330F] font-black text-xs rounded-xl shadow-xs border border-[#71330F]/20 transition-all active:scale-95 cursor-pointer"
                    >
                      💵 فتح الدرج
                    </button>
                  </div>
                </div>

                {/* Live Test Print Result Banner */}
                {testPrintResult && (
                  <div
                    className={`p-4 rounded-xl border-2 text-xs font-bold space-y-1 ${
                      testPrintResult.success
                        ? 'bg-green-50 border-green-300 text-[#2E7D32]'
                        : 'bg-red-50 border-red-300 text-[#C62828]'
                    }`}
                  >
                    <div className="text-sm font-black">
                      {testPrintResult.success ? '✓ نجحت تجربة الطباعة' : '✗ فشلت تجربة الطباعة'}
                    </div>
                    <div>
                      الطابعة: <span className="font-mono" dir="ltr">{testPrintResult.deviceName || settings.receipt_printer || 'غير محددة'}</span>
                      {testPrintResult.method && <> • الأسلوب: <span className="font-mono" dir="ltr">{testPrintResult.method}</span></>}
                      {typeof testPrintResult.durationMs === 'number' && <> • المدة: {testPrintResult.durationMs} مللي ثانية</>}
                    </div>
                    {!testPrintResult.success && (
                      <>
                        <div className="text-[#B21F24] leading-relaxed">
                          السبب: {testPrintResult.errorAr || testPrintResult.error || 'سبب غير معروف'}
                        </div>
                        {testPrintResult.error && testPrintResult.errorAr && testPrintResult.error !== testPrintResult.errorAr && (
                          <div className="font-mono text-[11px] opacity-80 break-all" dir="ltr">
                            {testPrintResult.error}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-[#71330F] mb-1.5">طابعة الإيصالات والفواتير</label>
                    <select
                      value={settings.receipt_printer || ''}
                      onChange={(e) => handleChange('receipt_printer', e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm"
                    >
                      <option value="">-- اختر طابعة الإيصالات --</option>
                      {printersList.map((p, idx) => (
                        <option key={idx} value={p}>{p}</option>
                      ))}
                    </select>
                    {printDiag && settings.receipt_printer && !printersList.includes(settings.receipt_printer) && (
                      <div className="mt-1 text-[11px] font-bold text-[#C62828]">
                        ⚠ اسم الطابعة المحفوظ غير مطابق حرفياً لأي طابعة متصلة حالياً — اخترها من القائمة واحفظ.
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#71330F] mb-1.5">طابعة المطبخ (Kitchen Ticket)</label>
                    <select
                      value={settings.kitchen_printer || ''}
                      onChange={(e) => handleChange('kitchen_printer', e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm"
                    >
                      <option value="">-- اختر طابعة المطبخ --</option>
                      {printersList.map((p, idx) => (
                        <option key={idx} value={p}>{p}</option>
                      ))}
                    </select>
                    {printDiag && settings.kitchen_printer && !printersList.includes(settings.kitchen_printer) && (
                      <div className="mt-1 text-[11px] font-bold text-[#C62828]">
                        ⚠ اسم طابعة المطبخ المحفوظ غير مطابق حرفياً لأي طابعة متصلة حالياً.
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#71330F] mb-1.5">عرض ورق الطباعة الحرارية</label>
                    <select
                      value={
                        String(settings.paper_width ?? '80mm').startsWith('58') ? '58mm' : '80mm'
                      }
                      onChange={(e) => handleChange('paper_width', e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm"
                    >
                      <option value="80mm">80 ملم (القياسي 576 نقطة — X-Printer XP80)</option>
                      <option value="58mm">58 ملم (الصغير 384 نقطة)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#71330F] mb-1.5">أسلوب نقل أمر الطباعة</label>
                    <select
                      value={
                        settings.print_method === 'windows_driver'
                          ? 'windows_driver'
                          : settings.print_method === 'escpos_raw'
                          ? 'escpos_raw'
                          : 'thermal_raster'
                      }
                      onChange={(e) => handleChange('print_method', e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-[#FFF4D8]/30 border border-[#71330F]/20 rounded-xl font-bold text-sm"
                    >
                      <option value="thermal_raster">ESC/POS Raster (نقطي عبر WinSpool RAW مع بديل تلقائي لتعريف الويندوز)</option>
                      <option value="escpos_raw">ESC/POS Raw (بايتات خام مباشرة عبر WinSpool — بدون تحويل تلقائي)</option>
                      <option value="windows_driver">Windows Driver (طباعة مباشرة عبر تعريف الويندوز بنافذة مخفية)</option>
                    </select>
                    <div className="mt-1 text-[11px] font-semibold text-[#71330F]/70">
                      ملاحظة: بعد تغيير الأسلوب أو الطابعة اضغط <b>«حفظ التغييرات»</b> بالأعلى قبل تجربة الطباعة.
                    </div>
                  </div>
                </div>

                {/* Checkbox Toggles */}
                <div className="space-y-3 pt-2">
                  <label className="flex items-center gap-3 p-3 bg-[#FFF4D8]/40 rounded-xl cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.auto_print_receipt !== false}
                      onChange={(e) => handleChange('auto_print_receipt', e.target.checked)}
                      className="w-5 h-5 accent-[#B21F24]"
                    />
                    <span className="text-xs font-bold">طباعة إيصال العميل تلقائياً عند إتمام السداد</span>
                  </label>

                  <label className="flex items-center gap-3 p-3 bg-[#FFF4D8]/40 rounded-xl cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.auto_print_kitchen !== false}
                      onChange={(e) => handleChange('auto_print_kitchen', e.target.checked)}
                      className="w-5 h-5 accent-[#B21F24]"
                    />
                    <span className="text-xs font-bold">إرسال وطباعة تذكرة التحضير إلى طابعة المطبخ تلقائياً</span>
                  </label>

                  <label className="flex items-center gap-3 p-3 bg-[#FFF4D8]/40 rounded-xl cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!settings.cash_drawer_on_cash}
                      onChange={(e) => handleChange('cash_drawer_on_cash', e.target.checked)}
                      className="w-5 h-5 accent-[#B21F24]"
                    />
                    <span className="text-xs font-bold">فتح درج الكاشير تلقائياً مع كل عملية سداد نقدي (Cash)</span>
                  </label>

                  <label className="flex items-center gap-3 p-3 bg-[#FFF4D8]/40 rounded-xl cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.receipt_digits === 'arabic_indic'}
                      onChange={(e) => handleChange('receipt_digits', e.target.checked ? 'arabic_indic' : 'western')}
                      className="w-5 h-5 accent-[#B21F24]"
                    />
                    <span className="text-xs font-bold">طباعة الأرقام على الإيصال بالأرقام المشرقية (١٢٣) بدلاً من (123)</span>
                  </label>
                </div>

                {/* Diagnostics Panel */}
                {printDiag && (
                  <div className="pt-4 border-t border-[#71330F]/15 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-black text-[#B21F24]">لوحة تشخيص الطباعة وسجل المهام</h4>
                        <p className="text-[11px] font-semibold text-[#71330F]/65">
                          فحص مطابقة الطابعة والمهام الفاشلة السابقة — مسح المهام القديمة يخفيها من العداد ويمنع طباعتها التلقائية دون حذف أي سجل تاريخي.
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={loadPrintDiagnostics}
                          className="px-3 py-1.5 bg-white hover:bg-[#FFF4D8] text-[#71330F] font-bold text-xs rounded-xl border border-[#71330F]/20 cursor-pointer"
                        >
                          تحديث التشخيص
                        </button>
                        <button
                          type="button"
                          onClick={handleClearFailedJobs}
                          disabled={clearingFailed || (printDiag.failedCount === 0 && printDiag.pendingCount === 0)}
                          className="px-3 py-1.5 bg-[#C62828] hover:bg-[#C62828]/90 disabled:opacity-40 text-white font-bold text-xs rounded-xl cursor-pointer"
                        >
                          {clearingFailed ? 'جاري المسح...' : 'مسح المهام الفاشلة القديمة'}
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                      <div className="p-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/10">
                        <div className="text-[#71330F]/70 font-semibold">مهام فاشلة/معلقة نشطة</div>
                        <div className={`text-xl font-black mt-0.5 ${printDiag.failedCount > 0 ? 'text-[#C62828]' : 'text-[#2E7D32]'}`}>
                          {printDiag.failedCount}
                        </div>
                        {printDiag.totalFailedAllTime > printDiag.failedCount && (
                          <div className="text-[10px] text-[#71330F]/60">
                            إجمالي السجل التاريخي: {printDiag.totalFailedAllTime}
                          </div>
                        )}
                      </div>

                      <div className="p-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/10">
                        <div className="text-[#71330F]/70 font-semibold">مطابقة اسم طابعة الإيصالات</div>
                        <div className={`text-sm font-black mt-1 ${printDiag.savedReceiptPrinterFound ? 'text-[#2E7D32]' : 'text-[#C62828]'}`}>
                          {printDiag.config.receipt_printer
                            ? printDiag.savedReceiptPrinterFound
                              ? '✓ مطابق تماماً'
                              : '✗ غير موجود في القائمة'
                            : 'لم تُحدَّد طابعة'}
                        </div>
                        <div className="font-mono text-[10px] text-[#71330F]/70 truncate mt-0.5" dir="ltr">
                          {printDiag.config.receipt_printer || '—'}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-[#FFF4D8]/50 border border-[#71330F]/10">
                        <div className="text-[#71330F]/70 font-semibold">الطابعات المتاحة في الويندوز</div>
                        <div className="text-xl font-black mt-0.5 text-[#71330F]">
                          {printDiag.availablePrinters.length}
                        </div>
                        <div className="font-mono text-[10px] text-[#71330F]/70 truncate mt-0.5" dir="ltr">
                          {printDiag.availablePrinters.map((p: any) => p.name).join(' | ') || '—'}
                        </div>
                      </div>
                    </div>

                    {printDiag.lastError && (
                      <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs space-y-1">
                        <div className="font-black text-[#C62828]">آخر خطأ طباعة مسجل:</div>
                        <div className="font-bold text-[#71330F]">{printDiag.lastErrorAr || printDiag.lastError}</div>
                        {printDiag.lastErrorAr && printDiag.lastErrorAr !== printDiag.lastError && (
                          <div className="font-mono text-[10px] text-[#C62828]/80 break-all" dir="ltr">
                            {printDiag.lastError}
                          </div>
                        )}
                      </div>
                    )}

                    {printDiag.recentJobs && printDiag.recentJobs.length > 0 && (
                      <div className="overflow-x-auto max-h-60 border border-[#71330F]/10 rounded-xl">
                        <table className="w-full text-xs">
                          <thead className="bg-[#FFF4D8]/60 text-[#71330F]/80">
                            <tr>
                              <th className="py-2 px-3 text-right">النوع</th>
                              <th className="py-2 px-2 text-center">الحالة</th>
                              <th className="py-2 px-2 text-center">محاولات</th>
                              <th className="py-2 px-2 text-right">السبب</th>
                              <th className="py-2 px-2 text-left">إجراء</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#71330F]/10">
                            {printDiag.recentJobs.map((j: any) => (
                              <tr key={j.id} className="hover:bg-[#FFF4D8]/25">
                                <td className="py-2 px-3 font-bold">{j.type}</td>
                                <td className="py-2 px-2 text-center">
                                  <span
                                    className={`px-2 py-0.5 rounded-lg font-bold text-[10px] ${
                                      j.status === 'done'
                                        ? 'bg-green-100 text-[#2E7D32]'
                                        : j.status === 'failed'
                                        ? 'bg-red-100 text-[#C62828]'
                                        : 'bg-amber-100 text-amber-900'
                                    }`}
                                  >
                                    {j.status === 'done' ? 'تمت' : j.status === 'failed' ? 'فشلت' : j.status === 'printing' ? 'جارية' : 'معلقة'}
                                  </span>
                                </td>
                                <td className="py-2 px-2 text-center font-mono">{j.attempts}</td>
                                <td className="py-2 px-2 text-[#C62828] max-w-xs truncate" title={j.error_ar || j.last_error || ''}>
                                  {j.error_ar || j.last_error || '—'}
                                </td>
                                <td className="py-2 px-2 text-left">
                                  {j.status === 'failed' && (
                                    <button
                                      type="button"
                                      onClick={() => handleRetryJob(j.id)}
                                      disabled={retryingJobId === j.id}
                                      className="px-2.5 py-1 bg-[#71330F] text-white rounded-lg font-bold text-[10px] disabled:opacity-50 cursor-pointer"
                                    >
                                      {retryingJobId === j.id ? '...' : 'إعادة'}
                                    </button>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: BACKUP & SECURITY */}
            {activeTab === 'backup' && (
              <div className="space-y-6">
                <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm space-y-5">
                  <div className="flex items-center justify-between border-b border-[#71330F]/10 pb-3">
                    <div>
                      <h3 className="text-base font-black text-[#B21F24]">النسخ الاحتياطي لقاعدة البيانات SQLite</h3>
                      <p className="text-xs text-[#71330F]/60 font-semibold">حفظ لقطات ذرية آمنة (Atomic WAL Snapshots) لمقاومة انقطاع التيار وتلف القرص</p>
                    </div>
                    <button
                      type="button"
                      onClick={handleCreateBackup}
                      className="h-10 px-5 bg-[#2E7D32] hover:bg-[#2E7D32]/90 text-white font-bold text-xs rounded-xl shadow-xs transition-all active:scale-95 cursor-pointer flex items-center gap-2"
                    >
                      <span>💾</span>
                      <span>إنشاء نسخة احتياطية فورية</span>
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-[#71330F] mb-1.5">مجلد حفظ النسخ الاحتياطية</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={settings.backup_folder || 'المجلد الافتراضي للتطبيق (AppData)'}
                        className="flex-1 px-3.5 py-2.5 bg-[#FFF4D8]/40 border border-[#71330F]/20 rounded-xl font-mono text-xs text-[#71330F]"
                      />
                      <button
                        type="button"
                        onClick={handleSelectBackupDir}
                        className="px-4 py-2.5 bg-white border border-[#71330F]/30 hover:bg-white/80 rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                      >
                        تغيير المجلد...
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-[#71330F] mb-1.5">الاحتفاظ بآخر X نسخة (الفرز والحذف التلقائي)</label>
                      <input
                        type="number"
                        value={settings.backup_keep_count || 30}
                        onChange={(e) => handleChange('backup_keep_count', Number(e.target.value))}
                        className="w-full px-3.5 py-2 bg-white border border-[#71330F]/20 rounded-xl font-bold text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#71330F] mb-1.5">قفل الشاشة التلقائي عند السكون (بالدقائق)</label>
                      <input
                        type="number"
                        value={settings.idle_lock_minutes || 10}
                        onChange={(e) => handleChange('idle_lock_minutes', Number(e.target.value))}
                        className="w-full px-3.5 py-2 bg-white border border-[#71330F]/20 rounded-xl font-bold text-sm"
                      />
                    </div>
                  </div>
                </div>

                {/* Backups List Table */}
                <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm space-y-4">
                  <h4 className="text-sm font-black text-[#71330F] flex items-center justify-between">
                    <span>قائمة النسخ المحفوظة على الجهاز ({backupsList.length})</span>
                  </h4>

                  <div className="overflow-x-auto max-h-72">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b-2 border-[#71330F]/20 text-xs font-bold text-[#71330F]/70 text-right">
                          <th className="py-2.5 pr-2">اسم الملف</th>
                          <th className="py-2.5">تاريخ ووقت الإنشاء</th>
                          <th className="py-2.5 text-center">الحجم</th>
                          <th className="py-2.5 text-left pl-2">الإجراء</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#71330F]/10">
                        {backupsList.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-6 text-center text-xs text-[#71330F]/60">لا توجد نسخ احتياطية محفوظة حالياً</td>
                          </tr>
                        ) : (
                          backupsList.map((b, idx) => (
                            <tr key={idx} className="hover:bg-[#FFF4D8]/30">
                              <td className="py-2.5 pr-2 font-mono text-xs text-[#71330F]">{b.filename}</td>
                              <td className="py-2.5 text-xs text-[#71330F]/80 font-semibold">
                                {new Date(b.createdAt).toLocaleString('ar-EG')}
                              </td>
                              <td className="py-2.5 text-center font-bold text-xs text-[#71330F]">{b.sizeFormatted}</td>
                              <td className="py-2.5 text-left pl-2">
                                <button
                                  type="button"
                                  onClick={() => setRestoreConfirmFile(b.fullPath)}
                                  className="px-3 py-1 bg-[#B21F24]/10 hover:bg-[#B21F24] text-[#B21F24] hover:text-white rounded-lg text-xs font-bold transition-all cursor-pointer"
                                >
                                  استعادة
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: KEYBOARD SHORTCUTS */}
            {activeTab === 'shortcuts' && (
              <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm space-y-4">
                <h3 className="text-base font-black text-[#B21F24] border-b border-[#71330F]/10 pb-3 flex items-center gap-2">
                  <span>⌨️</span>
                  <span>دليل اختصارات لوحة المفاتيح السريعة للكاشير</span>
                </h3>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="flex items-center justify-between p-3.5 bg-[#FFF4D8]/50 rounded-xl border border-[#71330F]/10">
                    <span className="font-bold text-sm text-[#71330F]">طلب جديد وإفراغ السلة</span>
                    <kbd className="px-3 py-1 bg-white border-2 border-[#71330F]/30 rounded-lg font-mono font-black text-xs text-[#B21F24] shadow-xs">F1</kbd>
                  </div>

                  <div className="flex items-center justify-between p-3.5 bg-[#FFF4D8]/50 rounded-xl border border-[#71330F]/10">
                    <span className="font-bold text-sm text-[#71330F]">التركيز على خانة البحث السريع</span>
                    <kbd className="px-3 py-1 bg-white border-2 border-[#71330F]/30 rounded-lg font-mono font-black text-xs text-[#B21F24] shadow-xs">F2</kbd>
                  </div>

                  <div className="flex items-center justify-between p-3.5 bg-[#FFF4D8]/50 rounded-xl border border-[#71330F]/10">
                    <span className="font-bold text-sm text-[#71330F]">فتح نافذة الدفع والسداد المالي</span>
                    <kbd className="px-3 py-1 bg-white border-2 border-[#71330F]/30 rounded-lg font-mono font-black text-xs text-[#B21F24] shadow-xs">F4</kbd>
                  </div>

                  <div className="flex items-center justify-between p-3.5 bg-[#FFF4D8]/50 rounded-xl border border-[#71330F]/10">
                    <span className="font-bold text-sm text-[#71330F]">تعليق الطلب الحالي (Hold Order)</span>
                    <kbd className="px-3 py-1 bg-white border-2 border-[#71330F]/30 rounded-lg font-mono font-black text-xs text-[#B21F24] shadow-xs">F5</kbd>
                  </div>

                  <div className="flex items-center justify-between p-3.5 bg-[#FFF4D8]/50 rounded-xl border border-[#71330F]/10">
                    <span className="font-bold text-sm text-[#71330F]">عرض قائمة الطلبات المعلقة</span>
                    <kbd className="px-3 py-1 bg-white border-2 border-[#71330F]/30 rounded-lg font-mono font-black text-xs text-[#B21F24] shadow-xs">F8</kbd>
                  </div>

                  <div className="flex items-center justify-between p-3.5 bg-[#FFF4D8]/50 rounded-xl border border-[#71330F]/10">
                    <span className="font-bold text-sm text-[#71330F]">إعادة طباعة آخر إيصال تم سداده</span>
                    <kbd className="px-3 py-1 bg-white border-2 border-[#71330F]/30 rounded-lg font-mono font-black text-xs text-[#B21F24] shadow-xs">Ctrl + P</kbd>
                  </div>

                  <div className="flex items-center justify-between p-3.5 bg-[#FFF4D8]/50 rounded-xl border border-[#71330F]/10 md:col-span-2">
                    <span className="font-bold text-sm text-[#71330F]">إلغاء النافذة المفتوحة / مسح حقل البحث</span>
                    <kbd className="px-3 py-1 bg-white border-2 border-[#71330F]/30 rounded-lg font-mono font-black text-xs text-[#B21F24] shadow-xs">Esc</kbd>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Restore Confirmation Modal */}
      {restoreConfirmFile && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 max-w-md w-full border-2 border-[#C62828] shadow-2xl space-y-4 text-center">
            <div className="w-16 h-16 bg-[#C62828]/10 text-[#C62828] rounded-2xl mx-auto flex items-center justify-center text-3xl">
              ⚠️
            </div>
            <h3 className="text-xl font-black text-[#C62828]">تأكيد استعادة قاعدة البيانات</h3>
            <p className="text-xs text-[#71330F] font-semibold leading-relaxed">
              تحذير: سيتم استبدال قاعدة البيانات الحالية بالنسخة المحددة. سيتم أخذ نسخة أمان تلقائية قبل الاستعادة، وسيُعاد تشغيل التطبيق.
            </p>
            <div className="font-mono text-xs bg-[#FFF4D8] p-2 rounded-xl text-left truncate dir-ltr">
              {restoreConfirmFile}
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRestoreConfirmFile(null)}
                className="flex-1 h-12 rounded-xl bg-gray-100 hover:bg-gray-200 text-[#71330F] font-bold text-sm cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => handleRestoreBackup(restoreConfirmFile)}
                className="flex-1 h-12 rounded-xl bg-[#C62828] hover:bg-[#C62828]/90 text-white font-black text-sm shadow-md cursor-pointer"
              >
                تأكيد الاستعادة الآن
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
