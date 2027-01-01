/**
 * Agina POS - Reports & Analytics Screen (Phase G)
 * 
 * Provides interactive sales analytics, peak hours charts, bestsellers,
 * category breakdowns, cashier performance metrics, and shift archives.
 * Uses official Ajeena Brand tokens (#B21F24, #FFC20E, #71330F, #FFF4D8).
 */

import React, { useState, useEffect, useMemo } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { SafeUser } from '@/types/api';

interface ReportsScreenProps {
  user: SafeUser;
  onBack: () => void;
}

type TabType = 'overview' | 'hourly' | 'items' | 'cashiers' | 'shifts';
type DatePreset = 'today' | 'yesterday' | 'week' | 'month' | 'custom';

export const ReportsScreen: React.FC<ReportsScreenProps> = ({ user: _user, onBack }) => {
  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [preset, setPreset] = useState<DatePreset>('today');
  const [startDate, setStartDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [loading, setLoading] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  // Data states
  const [summary, setSummary] = useState<any>(null);
  const [hourlyData, setHourlyData] = useState<any[]>([]);
  const [topItems, setTopItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [cashiers, setCashiers] = useState<any[]>([]);
  const [shifts, setShifts] = useState<any[]>([]);

  // Calculate dates when preset changes
  useEffect(() => {
    const today = new Date();
    const formatDate = (d: Date) => d.toISOString().slice(0, 10);

    if (preset === 'today') {
      const todayStr = formatDate(today);
      setStartDate(todayStr);
      setEndDate(todayStr);
    } else if (preset === 'yesterday') {
      const yesterday = new Date(today);
      yesterday.setDate(yesterday.getDate() - 1);
      const yStr = formatDate(yesterday);
      setStartDate(yStr);
      setEndDate(yStr);
    } else if (preset === 'week') {
      const pastWeek = new Date(today);
      pastWeek.setDate(pastWeek.getDate() - 6);
      setStartDate(formatDate(pastWeek));
      setEndDate(formatDate(today));
    } else if (preset === 'month') {
      const firstOfMonth = new Date(today.getFullYear(), today.getMonth(), 1);
      setStartDate(formatDate(firstOfMonth));
      setEndDate(formatDate(today));
    }
  }, [preset]);

  // Load report data
  const loadData = async () => {
    if (!window.api?.reports) return;
    setLoading(true);
    try {
      const filter = { startDate, endDate };
      const [sum, hourly, top, cats, cash, sh] = await Promise.all([
        window.api.reports.getSalesSummary(filter),
        window.api.reports.getHourlySales(filter),
        window.api.reports.getTopSellingItems(filter, 15),
        window.api.reports.getSalesByCategory(filter),
        window.api.reports.getCashierPerformance(filter),
        window.api.reports.getShiftHistory(30),
      ]);

      setSummary(sum);
      setHourlyData(hourly);
      setTopItems(top);
      setCategories(cats);
      setCashiers(cash);
      setShifts(sh);
    } catch (err) {
      console.error('Failed to load reports data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [startDate, endDate]);

  const handleExportCsv = async () => {
    if (!window.api?.reports) return;
    const res = await window.api.reports.exportCsv({ startDate, endDate });
    if (res.success && res.filePath) {
      setExportMessage(`تم تصدير التقرير بنجاح: ${res.filePath}`);
      setTimeout(() => setExportMessage(null), 5000);
    }
  };

  const formatPiasters = (p: number = 0) => (p / 100).toLocaleString('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + ' ج.م';

  const chartHourlyData = useMemo(() => {
    return hourlyData.map((h) => ({
      hour: h.label,
      sales: Math.round(h.totalSales / 100),
      count: h.orderCount,
    }));
  }, [hourlyData]);

  const categoryChartColors = ['#B21F24', '#FFC20E', '#71330F', '#2E7D32', '#E65100', '#1565C0', '#6A1B9A'];

  return (
    <div className="fixed inset-0 bg-[#FFF4D8] z-40 flex flex-col font-din text-[#71330F] overflow-hidden" dir="rtl">
      {/* Top Header Bar */}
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
              <span>📊 لوحة التقارير والمبيعات</span>
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-[#B21F24] text-white font-bold font-din">عجينة</span>
            </h1>
            <p className="text-xs font-semibold text-[#71330F]/70">إحصائيات المبيعات، تحليلات الورديات، وقنوات الطلب</p>
          </div>
        </div>

        {/* Date Filter Quick Presets */}
        <div className="flex items-center gap-2 bg-white/70 p-1.5 rounded-2xl border border-[#71330F]/15 shadow-xs">
          <button
            type="button"
            onClick={() => setPreset('today')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              preset === 'today' ? 'bg-[#B21F24] text-white shadow-xs' : 'text-[#71330F] hover:bg-white'
            }`}
          >
            اليوم
          </button>
          <button
            type="button"
            onClick={() => setPreset('yesterday')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              preset === 'yesterday' ? 'bg-[#B21F24] text-white shadow-xs' : 'text-[#71330F] hover:bg-white'
            }`}
          >
            أمس
          </button>
          <button
            type="button"
            onClick={() => setPreset('week')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              preset === 'week' ? 'bg-[#B21F24] text-white shadow-xs' : 'text-[#71330F] hover:bg-white'
            }`}
          >
            آخر 7 أيام
          </button>
          <button
            type="button"
            onClick={() => setPreset('month')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              preset === 'month' ? 'bg-[#B21F24] text-white shadow-xs' : 'text-[#71330F] hover:bg-white'
            }`}
          >
            هذا الشهر
          </button>

          {/* Custom Date Pickers */}
          <div className="flex items-center gap-1.5 px-2 border-r border-[#71330F]/20 text-xs font-bold">
            <span className="text-[#71330F]/70">من:</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setPreset('custom');
                setStartDate(e.target.value);
              }}
              className="bg-white border border-[#71330F]/20 rounded-lg px-2 py-1 text-xs font-semibold text-[#71330F]"
            />
            <span className="text-[#71330F]/70">إلى:</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setPreset('custom');
                setEndDate(e.target.value);
              }}
              className="bg-white border border-[#71330F]/20 rounded-lg px-2 py-1 text-xs font-semibold text-[#71330F]"
            />
          </div>

          {/* Export Action */}
          <button
            type="button"
            onClick={handleExportCsv}
            className="h-8 px-3 rounded-xl bg-[#2E7D32] hover:bg-[#2E7D32]/90 text-white font-bold text-xs flex items-center gap-1.5 shadow-xs transition-all active:scale-95 cursor-pointer"
            title="تصدير ملف إكسل CSV"
          >
            <span>📥</span>
            <span>تصدير Excel</span>
          </button>
        </div>
      </header>

      {/* Export notification toast */}
      {exportMessage && (
        <div className="bg-[#2E7D32] text-white text-xs font-bold py-2 px-6 text-center shadow-md animate-fade-in shrink-0">
          {exportMessage}
        </div>
      )}

      {/* Sub-Navigation Tabs */}
      <div className="bg-white/60 border-b border-[#71330F]/15 px-6 flex items-center gap-2 py-2 shrink-0">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`h-10 px-5 rounded-xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'overview'
              ? 'bg-[#B21F24] text-white shadow-xs'
              : 'text-[#71330F] hover:bg-white/80'
          }`}
        >
          <span>📊</span>
          <span>الملخص العام</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('hourly')}
          className={`h-10 px-5 rounded-xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'hourly'
              ? 'bg-[#B21F24] text-white shadow-xs'
              : 'text-[#71330F] hover:bg-white/80'
          }`}
        >
          <span>⏰</span>
          <span>المبيعات بالساعة (أوقات الذروة)</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('items')}
          className={`h-10 px-5 rounded-xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'items'
              ? 'bg-[#B21F24] text-white shadow-xs'
              : 'text-[#71330F] hover:bg-white/80'
          }`}
        >
          <span>🍕</span>
          <span>الأصناف والأقسام الأكثر مبيعاً</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('cashiers')}
          className={`h-10 px-5 rounded-xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'cashiers'
              ? 'bg-[#B21F24] text-white shadow-xs'
              : 'text-[#71330F] hover:bg-white/80'
          }`}
        >
          <span>👨‍🍳</span>
          <span>أداء الكاشير</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('shifts')}
          className={`h-10 px-5 rounded-xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'shifts'
              ? 'bg-[#B21F24] text-white shadow-xs'
              : 'text-[#71330F] hover:bg-white/80'
          }`}
        >
          <span>📋</span>
          <span>سجل الورديات (تقارير Z)</span>
        </button>

        {loading && (
          <div className="mr-auto flex items-center gap-2 text-xs font-bold text-[#B21F24]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#B21F24] animate-ping" />
            <span>جاري تحديث البيانات...</span>
          </div>
        )}
      </div>

      {/* Content Area */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && summary && (
          <div className="space-y-6">
            {/* Primary KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="bg-white rounded-2xl p-5 border-2 border-[#71330F]/15 shadow-sm">
                <div className="text-xs font-bold text-[#71330F]/70 mb-1">صافي المبيعات (Net Sales)</div>
                <div className="text-3xl font-black text-[#B21F24] font-jozoor">{formatPiasters(summary.netSales)}</div>
                <div className="text-[11px] font-semibold text-[#71330F]/60 mt-1">بعد خصم المستردات والضرائب المطبقة</div>
              </div>

              <div className="bg-white rounded-2xl p-5 border-2 border-[#71330F]/15 shadow-sm">
                <div className="text-xs font-bold text-[#71330F]/70 mb-1">إجمالي المبيعات (Gross)</div>
                <div className="text-3xl font-black text-[#71330F] font-jozoor">{formatPiasters(summary.grossSales)}</div>
                <div className="text-[11px] font-semibold text-[#71330F]/60 mt-1">مجموع فواتير البيع قبل الاسترداد</div>
              </div>

              <div className="bg-white rounded-2xl p-5 border-2 border-[#71330F]/15 shadow-sm">
                <div className="text-xs font-bold text-[#71330F]/70 mb-1">عدد الطلبات المكتملة</div>
                <div className="text-3xl font-black text-[#2E7D32] font-jozoor">{summary.totalOrders} <span className="text-sm font-din">طلب</span></div>
                <div className="text-[11px] font-semibold text-[#71330F]/60 mt-1">
                  متوسط الطلب: {formatPiasters(summary.totalOrders > 0 ? Math.round(summary.grossSales / summary.totalOrders) : 0)}
                </div>
              </div>

              <div className="bg-white rounded-2xl p-5 border-2 border-[#71330F]/15 shadow-sm">
                <div className="text-xs font-bold text-[#71330F]/70 mb-1">المستردات (Refunds)</div>
                <div className="text-3xl font-black text-[#C62828] font-jozoor">{formatPiasters(summary.refundsSummary.totalAmount)}</div>
                <div className="text-[11px] font-semibold text-[#71330F]/60 mt-1">{summary.refundsSummary.count} عمليات استرداد</div>
              </div>
            </div>

            {/* Split: Payment Methods & Order Types */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Payment Methods */}
              <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm">
                <h3 className="text-base font-black text-[#B21F24] mb-4 flex items-center gap-2">
                  <span>💳</span>
                  <span>طرق الدفع والتحصيل</span>
                </h3>
                <div className="space-y-4">
                  <div className="flex items-center justify-between p-3.5 bg-[#FFF4D8]/50 rounded-xl border border-[#71330F]/10">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">💵</span>
                      <div>
                        <div className="text-sm font-bold text-[#71330F]">نقدية (كاش الدرج)</div>
                        <div className="text-xs text-[#71330F]/60 font-semibold">المبالغ المستلمة نقداً</div>
                      </div>
                    </div>
                    <div className="text-lg font-black text-[#71330F]">{formatPiasters(summary.paymentMethodBreakdown.cash)}</div>
                  </div>

                  <div className="flex items-center justify-between p-3.5 bg-[#FFF4D8]/50 rounded-xl border border-[#71330F]/10">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">💳</span>
                      <div>
                        <div className="text-sm font-bold text-[#71330F]">بطاقات بنكية (فيزا / ماستركارد)</div>
                        <div className="text-xs text-[#71330F]/60 font-semibold">مدفوعات نقاط البيع الإلكترونية</div>
                      </div>
                    </div>
                    <div className="text-lg font-black text-[#71330F]">{formatPiasters(summary.paymentMethodBreakdown.card)}</div>
                  </div>

                  <div className="flex items-center justify-between p-3.5 bg-[#FFF4D8]/50 rounded-xl border border-[#71330F]/10">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">📱</span>
                      <div>
                        <div className="text-sm font-bold text-[#71330F]">محفظة ذكية / انستاباي (InstaPay)</div>
                        <div className="text-xs text-[#71330F]/60 font-semibold">تحويلات رقمية مباشرة</div>
                      </div>
                    </div>
                    <div className="text-lg font-black text-[#71330F]">{formatPiasters(summary.paymentMethodBreakdown.wallet)}</div>
                  </div>
                </div>
              </div>

              {/* Order Channels */}
              <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm">
                <h3 className="text-base font-black text-[#B21F24] mb-4 flex items-center gap-2">
                  <span>🍽️</span>
                  <span>قنوات البيع والطلبات</span>
                </h3>
                <div className="space-y-4">
                  <div className="flex items-center justify-between p-3.5 bg-[#FFF4D8]/50 rounded-xl border border-[#71330F]/10">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">🍽️</span>
                      <div>
                        <div className="text-sm font-bold text-[#71330F]">صالة (Dine-in)</div>
                        <div className="text-xs text-[#71330F]/60 font-semibold">{summary.orderTypeBreakdown.dineIn.count} طلبات</div>
                      </div>
                    </div>
                    <div className="text-lg font-black text-[#71330F]">{formatPiasters(summary.orderTypeBreakdown.dineIn.total)}</div>
                  </div>

                  <div className="flex items-center justify-between p-3.5 bg-[#FFF4D8]/50 rounded-xl border border-[#71330F]/10">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">🥡</span>
                      <div>
                        <div className="text-sm font-bold text-[#71330F]">تيك أواي (Takeaway)</div>
                        <div className="text-xs text-[#71330F]/60 font-semibold">{summary.orderTypeBreakdown.takeaway.count} طلبات</div>
                      </div>
                    </div>
                    <div className="text-lg font-black text-[#71330F]">{formatPiasters(summary.orderTypeBreakdown.takeaway.total)}</div>
                  </div>

                  <div className="flex items-center justify-between p-3.5 bg-[#FFF4D8]/50 rounded-xl border border-[#71330F]/10">
                    <div className="flex items-center gap-3">
                      <span className="text-2xl">🛵</span>
                      <div>
                        <div className="text-sm font-bold text-[#71330F]">توصيل (Delivery)</div>
                        <div className="text-xs text-[#71330F]/60 font-semibold">{summary.orderTypeBreakdown.delivery.count} طلبات</div>
                      </div>
                    </div>
                    <div className="text-lg font-black text-[#71330F]">{formatPiasters(summary.orderTypeBreakdown.delivery.total)}</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Deductions & Additions Breakdown */}
            <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm">
              <h3 className="text-base font-black text-[#B21F24] mb-3">تفاصيل الإضافات والخصومات المحاسبية</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
                <div className="p-3 bg-[#FFF4D8]/60 rounded-xl">
                  <div className="text-xs font-semibold text-[#71330F]/70">إجمالي الخصومات</div>
                  <div className="text-lg font-black text-[#C62828]">{formatPiasters(summary.discountTotal)}</div>
                </div>
                <div className="p-3 bg-[#FFF4D8]/60 rounded-xl">
                  <div className="text-xs font-semibold text-[#71330F]/70">ضريبة القيمة المضافة</div>
                  <div className="text-lg font-black text-[#71330F]">{formatPiasters(summary.taxTotal)}</div>
                </div>
                <div className="p-3 bg-[#FFF4D8]/60 rounded-xl">
                  <div className="text-xs font-semibold text-[#71330F]/70">رسوم الخدمة (صالة)</div>
                  <div className="text-lg font-black text-[#71330F]">{formatPiasters(summary.serviceChargeTotal)}</div>
                </div>
                <div className="p-3 bg-[#FFF4D8]/60 rounded-xl">
                  <div className="text-xs font-semibold text-[#71330F]/70">إجمالي رسوم التوصيل</div>
                  <div className="text-lg font-black text-[#71330F]">{formatPiasters(summary.deliveryFeeTotal)}</div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: HOURLY SALES CHART */}
        {activeTab === 'hourly' && (
          <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-[#B21F24]">⏰ توزيع المبيعات بالساعة (أوقات الذروة)</h3>
                <p className="text-xs font-semibold text-[#71330F]/60">يوضح أوقات الإقبال العالي لتنظيم جداول عمل وتجهيز المطبخ</p>
              </div>
              <div className="flex items-center gap-4 text-xs font-bold">
                <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded-full bg-[#B21F24]" /> المبيعات (ج.م)</span>
              </div>
            </div>

            <div className="h-96 w-full pt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartHourlyData} margin={{ top: 10, right: 10, left: 10, bottom: 20 }}>
                  <XAxis dataKey="hour" stroke="#71330F" fontSize={11} tickLine={false} />
                  <YAxis stroke="#71330F" fontSize={11} tickLine={false} />
                  <Tooltip
                    formatter={(value: any) => [`${value} ج.م`, 'المبيعات']}
                    labelFormatter={(label) => `الساعة: ${label}`}
                    contentStyle={{ backgroundColor: '#FFF4D8', borderColor: '#71330F', borderRadius: '12px', fontWeight: 'bold' }}
                  />
                  <Bar dataKey="sales" fill="#B21F24" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* TAB 3: TOP ITEMS & CATEGORIES */}
        {activeTab === 'items' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Top items table */}
            <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm">
              <h3 className="text-base font-black text-[#B21F24] mb-4 flex items-center gap-2">
                <span>🏆</span>
                <span>الأصناف الأكثر طلباً ومبيعاً</span>
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b-2 border-[#71330F]/20 text-xs font-bold text-[#71330F]/70 text-right">
                      <th className="py-2.5 pr-2">#</th>
                      <th className="py-2.5">اسم الصنف</th>
                      <th className="py-2.5 text-center">الكمية المباعة</th>
                      <th className="py-2.5 text-left pl-2">الإيراد</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#71330F]/10">
                    {topItems.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="py-8 text-center text-sm text-[#71330F]/60">لا توجد مبيعات في الفترة المحددة</td>
                      </tr>
                    ) : (
                      topItems.map((item, idx) => (
                        <tr key={idx} className="hover:bg-[#FFF4D8]/30">
                          <td className="py-2.5 pr-2 font-bold text-xs text-[#B21F24]">{idx + 1}</td>
                          <td className="py-2.5 font-bold text-[#71330F]">{item.name}</td>
                          <td className="py-2.5 text-center font-bold text-[#2E7D32]">{item.qty}</td>
                          <td className="py-2.5 text-left pl-2 font-black text-[#B21F24]">{formatPiasters(item.revenue)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Category breakdown */}
            <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm flex flex-col">
              <h3 className="text-base font-black text-[#B21F24] mb-4 flex items-center gap-2">
                <span>🍰</span>
                <span>المبيعات حسب الأقسام</span>
              </h3>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categories}
                      dataKey="revenue"
                      nameKey="categoryName"
                      cx="50%"
                      cy="50%"
                      outerRadius={80}
                      label={({ name, percent }: any) => `${name} (${(percent * 100).toFixed(0)}%)`}
                    >
                      {categories.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color || categoryChartColors[index % categoryChartColors.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(value: any) => [formatPiasters(value), 'الإيراد']} />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div className="mt-4 space-y-2">
                {categories.map((cat, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs font-bold p-2 bg-[#FFF4D8]/40 rounded-xl">
                    <div className="flex items-center gap-2">
                      <span className="w-3 h-3 rounded-full" style={{ backgroundColor: cat.color || categoryChartColors[idx % categoryChartColors.length] }} />
                      <span>{cat.categoryName}</span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[#71330F]/70">{cat.qty} صنف</span>
                      <span className="text-[#B21F24] font-black">{formatPiasters(cat.revenue)} ({cat.percentage}%)</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: CASHIERS */}
        {activeTab === 'cashiers' && (
          <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm space-y-4">
            <h3 className="text-base font-black text-[#B21F24] flex items-center gap-2">
              <span>👨‍🍳</span>
              <span>معدلات أداء الكاشير والموظفين</span>
            </h3>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b-2 border-[#71330F]/20 text-xs font-bold text-[#71330F]/70 text-right">
                    <th className="py-3 pr-3">اسم الموظف</th>
                    <th className="py-3">الدور الوظيفي</th>
                    <th className="py-3 text-center">عدد الطلبات المنفذة</th>
                    <th className="py-3 text-center">إجمالي المبيعات</th>
                    <th className="py-3 text-left pl-3">متوسط قيمة الطلب</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#71330F]/10">
                  {cashiers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-sm text-[#71330F]/60">لا توجد بيانات كاشير في هذه الفترة</td>
                    </tr>
                  ) : (
                    cashiers.map((c, idx) => (
                      <tr key={idx} className="hover:bg-[#FFF4D8]/30">
                        <td className="py-3 pr-3 font-bold text-[#71330F]">{c.userName}</td>
                        <td className="py-3 text-xs font-semibold text-[#71330F]/70">
                          {c.role === 'owner' ? 'المالك' : c.role === 'manager' ? 'مدير صالة' : 'كاشير'}
                        </td>
                        <td className="py-3 text-center font-bold text-[#2E7D32]">{c.orderCount}</td>
                        <td className="py-3 text-center font-black text-[#B21F24]">{formatPiasters(c.totalSales)}</td>
                        <td className="py-3 text-left pl-3 font-bold text-[#71330F]">{formatPiasters(c.avgOrderValue)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 5: SHIFTS HISTORY */}
        {activeTab === 'shifts' && (
          <div className="bg-white rounded-2xl p-6 border-2 border-[#71330F]/15 shadow-sm space-y-4">
            <h3 className="text-base font-black text-[#B21F24] flex items-center gap-2">
              <span>📋</span>
              <span>أرشيف الورديات وتقارير الإغلاق Z-Reports</span>
            </h3>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b-2 border-[#71330F]/20 text-xs font-bold text-[#71330F]/70 text-right">
                    <th className="py-3 pr-3">الكاشير</th>
                    <th className="py-3 text-center">الحالة</th>
                    <th className="py-3">وقت الفتح</th>
                    <th className="py-3">وقت الإغلاق</th>
                    <th className="py-3 text-center">افتتاحي الدرج</th>
                    <th className="py-3 text-center">المتوقع</th>
                    <th className="py-3 text-center">المعدود فعلياً</th>
                    <th className="py-3 text-center">الفرق (عجز/زيادة)</th>
                    <th className="py-3 text-left pl-3">إجمالي المبيعات</th>
                    <th className="py-3 text-center">تقرير Z</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#71330F]/10">
                  {shifts.map((s) => {
                    const diff = s.difference;
                    const diffColor =
                      diff == null
                        ? 'text-[#71330F]/60'
                        : diff === 0
                        ? 'text-[#2E7D32]'
                        : diff < 0
                        ? 'text-[#C62828]'
                        : 'text-[#1565C0]';

                    return (
                      <tr key={s.id} className="hover:bg-[#FFF4D8]/30">
                        <td className="py-3 pr-3 font-bold text-[#71330F]">{s.userName}</td>
                        <td className="py-3 text-center">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                              s.status === 'open' ? 'bg-[#2E7D32]/10 text-[#2E7D32]' : 'bg-[#71330F]/10 text-[#71330F]'
                            }`}
                          >
                            {s.status === 'open' ? 'مفتوحة' : 'مغلقة'}
                          </span>
                        </td>
                        <td className="py-3 text-xs text-[#71330F]/80 font-semibold">
                          {new Date(s.openedAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })}
                        </td>
                        <td className="py-3 text-xs text-[#71330F]/80 font-semibold">
                          {s.closedAt
                            ? new Date(s.closedAt).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })
                            : '—'}
                        </td>
                        <td className="py-3 text-center font-bold text-xs">{formatPiasters(s.openingCash)}</td>
                        <td className="py-3 text-center font-bold text-xs">
                          {s.expectedCash != null ? formatPiasters(s.expectedCash) : '—'}
                        </td>
                        <td className="py-3 text-center font-bold text-xs">
                          {s.countedCash != null ? formatPiasters(s.countedCash) : '—'}
                        </td>
                        <td className={`py-3 text-center font-black text-xs ${diffColor}`}>
                          {diff != null ? (diff > 0 ? `+${formatPiasters(diff)}` : formatPiasters(diff)) : '—'}
                        </td>
                        <td className="py-3 text-left pl-3 font-black text-sm text-[#B21F24]">
                          {formatPiasters(s.totalSales)}
                        </td>
                        <td className="py-3 text-center">
                          {s.status === 'closed' && (
                            <button
                              type="button"
                              onClick={() => window.api?.reports.printShiftReport(s.id)}
                              className="px-2.5 py-1 rounded-lg bg-[#FFF4D8] border border-[#71330F]/20 text-xs font-bold text-[#B21F24] hover:bg-[#FFC20E]/40 cursor-pointer"
                            >
                              طباعة Z
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
