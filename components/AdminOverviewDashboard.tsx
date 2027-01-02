'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Calendar,
  FileSpreadsheet,
  ReceiptText,
  RefreshCw,
  ShoppingBag,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { type AdminSidebarSection } from '@/components/AdminSidebar';
import {
  buildAvailableFinancialYears,
  computeDashboardAnalytics,
  type DashboardPeriodMode,
  type DistrictRevenuePoint,
  formatCompactInr,
  formatFyLabel,
  type MonthlyAnalyticsPoint,
  type PaymentStatusSlice,
} from '@/lib/dashboardAnalytics';
import { fetchAllCollectionDocs } from '@/lib/firestoreFetch';
import { type PurchaseRecord } from '@/lib/purchaseSchema';
import {
  formatCurrency,
  type RegistrationRecord,
} from '@/lib/registrationSchema';

interface AdminOverviewDashboardProps {
  adminToken: string | null;
  salesRecords: RegistrationRecord[];
  salesLoaded: boolean;
  onUnauthorized: () => void;
  onRefreshSales: () => Promise<void> | void;
  onNavigateSection: (section: AdminSidebarSection) => void;
}

type RevenueChartMode = 'monthly' | 'cumulative';
type GstChartMode = 'comparison' | 'split';

interface TooltipPayloadEntry {
  dataKey?: string | number;
  name?: string;
  value?: number | string;
  color?: string;
  payload?: MonthlyAnalyticsPoint;
}

interface CurrencyTooltipProps {
  active?: boolean;
  label?: string;
  payload?: TooltipPayloadEntry[];
}

function CurrencyTooltip({ active, label, payload }: CurrencyTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const fullLabel = payload[0]?.payload?.fullLabel || label || '';
  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5 shadow-lg text-xs min-w-[190px]">
      <p className="font-semibold text-slate-900 pb-1.5 mb-1.5 border-b border-slate-100">
        {fullLabel}
      </p>
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div
            key={`${String(entry.dataKey)}-${idx}`}
            className="flex items-center justify-between gap-4"
          >
            <span className="flex items-center gap-1.5 text-slate-600">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: entry.color || '#1d4ed8' }}
              />
              {entry.name}
            </span>
            <span className="font-mono font-semibold tabular-nums text-slate-900">
              {formatCurrency(Number(entry.value ?? 0))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface PieTooltipEntry {
  payload?: PaymentStatusSlice;
}

function PaymentPieTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: PieTooltipEntry[];
}) {
  const slice = payload?.[0]?.payload;
  if (!active || !slice) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 shadow-lg text-xs">
      <p className="font-semibold text-slate-900">{slice.name} Invoices</p>
      <p className="mt-0.5 font-mono tabular-nums text-slate-700">
        {formatCurrency(slice.value)}
      </p>
      <p className="text-slate-500">
        {slice.count} {slice.count === 1 ? 'invoice' : 'invoices'}
      </p>
    </div>
  );
}

interface DistrictTooltipEntry {
  payload?: DistrictRevenuePoint;
}

function DistrictBarTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: DistrictTooltipEntry[];
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  return (
    <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 shadow-lg text-xs">
      <p className="font-semibold text-slate-900">{point.district}</p>
      <p className="mt-1 flex items-center justify-between gap-4 text-slate-600">
        <span>Revenue</span>
        <span className="font-mono font-semibold tabular-nums text-slate-900">
          {formatCurrency(point.revenue)}
        </span>
      </p>
      <p className="flex items-center justify-between gap-4 text-slate-600">
        <span>Output GST</span>
        <span className="font-mono tabular-nums text-slate-700">
          {formatCurrency(point.outputGst)}
        </span>
      </p>
      <p className="flex items-center justify-between gap-4 text-slate-500">
        <span>Invoices</span>
        <span className="font-mono tabular-nums">{point.count}</span>
      </p>
    </div>
  );
}

function truncateLabel(value: string, maxLen = 14): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 1)}…`;
}

export function AdminOverviewDashboard({
  adminToken,
  salesRecords,
  salesLoaded,
  onUnauthorized,
  onRefreshSales,
  onNavigateSection,
}: AdminOverviewDashboardProps) {
  const [referenceDate] = useState<Date>(() => new Date());
  const defaultFy = useMemo(() => {
    const m = referenceDate.getMonth() + 1;
    return m >= 4 ? referenceDate.getFullYear() : referenceDate.getFullYear() - 1;
  }, [referenceDate]);

  const [periodMode, setPeriodMode] = useState<DashboardPeriodMode>('last12');
  const [selectedFy, setSelectedFy] = useState<number>(defaultFy);
  const [revenueChartMode, setRevenueChartMode] = useState<RevenueChartMode>('monthly');
  const [gstChartMode, setGstChartMode] = useState<GstChartMode>('comparison');

  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [purchasesLoaded, setPurchasesLoaded] = useState(false);
  const [purchasesLoading, setPurchasesLoading] = useState(false);
  const [purchasesError, setPurchasesError] = useState<string | null>(null);
  const [refreshingAll, setRefreshingAll] = useState(false);

  const loadPurchases = useCallback(async () => {
    if (!adminToken) return;
    setPurchasesLoading(true);
    setPurchasesError(null);
    try {
      const docs = await fetchAllCollectionDocs<PurchaseRecord>('purchases');
      setPurchases(docs);
      setPurchasesLoaded(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to load purchase data.';
      if (
        message.toLowerCase().includes('unauthorized') ||
        message.toLowerCase().includes('unauthenticated')
      ) {
        onUnauthorized();
        return;
      }
      console.error('Failed to load purchases for dashboard:', err);
      setPurchasesError('Could not load purchase records for ITC comparison.');
    } finally {
      setPurchasesLoading(false);
    }
  }, [adminToken, onUnauthorized]);

  useEffect(() => {
    if (!adminToken) return;
    let cancelled = false;
    fetchAllCollectionDocs<PurchaseRecord>('purchases')
      .then((docs) => {
        if (cancelled) return;
        setPurchases(docs);
        setPurchasesLoaded(true);
        setPurchasesError(null);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : 'Unable to load purchase data.';
        if (
          message.toLowerCase().includes('unauthorized') ||
          message.toLowerCase().includes('unauthenticated')
        ) {
          onUnauthorized();
          return;
        }
        console.error('Failed to load purchases for dashboard:', err);
        setPurchasesError('Could not load purchase records for ITC comparison.');
      });
    return () => {
      cancelled = true;
    };
  }, [adminToken, onUnauthorized]);

  const handleRefreshAll = async () => {
    setRefreshingAll(true);
    try {
      await Promise.all([
        Promise.resolve(onRefreshSales()),
        loadPurchases(),
      ]);
    } finally {
      setRefreshingAll(false);
    }
  };

  const availableFys = useMemo(
    () => buildAvailableFinancialYears(salesRecords, purchases, referenceDate),
    [salesRecords, purchases, referenceDate]
  );

  const effectiveFy = availableFys.includes(selectedFy)
    ? selectedFy
    : availableFys[0] ?? defaultFy;

  const analytics = useMemo(
    () =>
      computeDashboardAnalytics({
        sales: salesRecords,
        purchases,
        mode: periodMode,
        fyStartYear: effectiveFy,
        referenceDate,
      }),
    [salesRecords, purchases, periodMode, effectiveFy, referenceDate]
  );

  const { totals, months, paymentSlices, topDistricts } = analytics;
  const isInitialLoading = !salesLoaded && !purchasesLoaded && !purchasesError;
  const hasAnySales = totals.salesCount > 0;
  const hasAnyActivity = totals.salesCount > 0 || totals.purchasesCount > 0;
  const nonZeroPaymentSlices = paymentSlices.filter((s) => s.value > 0);
  const netGstIsPayable = totals.netGst >= 0;
  const periodLabel = periodMode === 'last12' ? 'Last 12 Months' : formatFyLabel(effectiveFy);

  return (
    <div className="space-y-6">
      {/* Toolbar: Period Switcher & Quick Section Links */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Analytics period mode"
            className="inline-flex items-center bg-slate-100 rounded-lg p-1"
          >
            <button
              type="button"
              onClick={() => setPeriodMode('last12')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                periodMode === 'last12'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Last 12 Months
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('fy')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                periodMode === 'fy'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Financial Year
            </button>
          </div>

          {periodMode === 'fy' && (
            <div className="relative inline-flex items-center">
              <Calendar className="w-3.5 h-3.5 text-slate-400 pointer-events-none absolute left-2.5" />
              <select
                aria-label="Select financial year"
                value={effectiveFy}
                onChange={(e) => setSelectedFy(Number(e.target.value))}
                className="pl-8 pr-7 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700 cursor-pointer"
              >
                {availableFys.map((fy) => (
                  <option key={fy} value={fy}>
                    {formatFyLabel(fy)}
                  </option>
                ))}
              </select>
            </div>
          )}

          <span className="text-xs text-slate-500">
            Showing <span className="font-medium text-slate-700">{periodLabel}</span>
            {analytics.activeMonthsCount > 0
              ? ` · ${analytics.activeMonthsCount} active ${
                  analytics.activeMonthsCount === 1 ? 'month' : 'months'
                }`
              : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigateSection('registrations')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-blue-700" />
            Sale Invoice
            <ArrowRight className="w-3 h-3 text-slate-400" />
          </button>
          <button
            type="button"
            onClick={() => onNavigateSection('purchases')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ShoppingBag className="w-3.5 h-3.5 text-slate-600" />
            Purchases
            <ArrowRight className="w-3 h-3 text-slate-400" />
          </button>
          <button
            type="button"
            onClick={() => onNavigateSection('gst_return')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ReceiptText className="w-3.5 h-3.5 text-emerald-700" />
            GST Return
            <ArrowRight className="w-3 h-3 text-slate-400" />
          </button>
          <button
            type="button"
            onClick={() => void handleRefreshAll()}
            disabled={refreshingAll || purchasesLoading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg hover:bg-slate-100 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${
                refreshingAll || purchasesLoading ? 'animate-spin' : ''
              }`}
            />
            Refresh
          </button>
        </div>
      </div>

      {purchasesError && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 flex items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>{purchasesError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadPurchases()}
            className="px-2.5 py-1 font-medium text-amber-900 bg-white border border-amber-300 rounded-md hover:bg-amber-100 cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <section
        aria-label="Dashboard summary metrics"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Total Revenue</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatCurrency(totals.salesTotal)}
            </p>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {totals.salesCount} {totals.salesCount === 1 ? 'invoice' : 'invoices'} ·{' '}
              {totals.collectionRatePercent}% collected
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Output GST Collected</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-blue-700">
              {formatCurrency(totals.outputGst)}
            </p>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              Taxable {formatCompactInr(totals.salesTaxable)}
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Input GST Credit (ITC)</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {formatCurrency(totals.inputGst)}
            </p>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {totals.purchasesCount}{' '}
              {totals.purchasesCount === 1 ? 'purchase' : 'purchases'} ·{' '}
              {formatCompactInr(totals.purchasesTotal)}
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">
              {netGstIsPayable ? 'Net GST Payable' : 'Excess Input Credit'}
            </p>
            <p
              className={`mt-1.5 text-2xl font-bold font-mono tabular-nums ${
                netGstIsPayable ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {formatCurrency(Math.abs(totals.netGst))}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {netGstIsPayable
                ? 'Output GST minus Input ITC'
                : 'Available ITC exceeds Output GST'}
            </p>
          </div>
        </div>
      </section>

      {isInitialLoading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <div className="w-7 h-7 border-2 border-slate-200 border-t-blue-700 rounded-full animate-spin mx-auto" />
          <p className="mt-3 text-sm font-medium text-slate-700">
            Loading monthly revenue and GST analytics...
          </p>
        </div>
      ) : (
        <>
          {/* Row 1: Revenue & Purchase Trends (8 cols) + Payment Collection Status (4 cols) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
            <section
              aria-label="Monthly revenue and purchase trends"
              className="xl:col-span-8 bg-white border border-slate-200 rounded-xl p-5 flex flex-col"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-blue-700 shrink-0" />
                    <h2 className="text-sm font-semibold text-slate-900">
                      {revenueChartMode === 'monthly'
                        ? 'Monthly Revenue & Purchase Trends'
                        : 'Cumulative Revenue & Output GST'}
                    </h2>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {revenueChartMode === 'monthly'
                      ? 'Sales invoice revenue, amount collected, and purchase value per month'
                      : 'Running cumulative sales revenue and GST billed across the selected period'}
                  </p>
                </div>

                <div
                  role="group"
                  aria-label="Revenue chart view"
                  className="inline-flex items-center bg-slate-100 rounded-lg p-1 self-start sm:self-auto"
                >
                  <button
                    type="button"
                    onClick={() => setRevenueChartMode('monthly')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      revenueChartMode === 'monthly'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setRevenueChartMode('cumulative')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      revenueChartMode === 'cumulative'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Cumulative
                  </button>
                </div>
              </div>

              {!hasAnyActivity ? (
                <div className="h-[300px] flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/60 px-4">
                  <BarChart3 className="w-6 h-6 text-slate-300" />
                  <p className="mt-2 text-sm font-medium text-slate-700">
                    No invoices recorded in {periodLabel}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Switch the period above or add sale and purchase invoices to view trends.
                  </p>
                </div>
              ) : (
                <>
                  <div className="h-[300px] w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      {revenueChartMode === 'monthly' ? (
                        <ComposedChart
                          data={months}
                          margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                        >
                          <defs>
                            <linearGradient id="sesSalesFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#1d4ed8" stopOpacity={0.22} />
                              <stop offset="95%" stopColor="#1d4ed8" stopOpacity={0.01} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid
                            stroke="#e2e8f0"
                            strokeDasharray="3 3"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="label"
                            tick={{ fill: '#64748b', fontSize: 11 }}
                            axisLine={{ stroke: '#cbd5e1' }}
                            tickLine={false}
                          />
                          <YAxis
                            tickFormatter={formatCompactInr}
                            tick={{ fill: '#64748b', fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            width={62}
                          />
                          <Tooltip content={<CurrencyTooltip />} />
                          <Area
                            type="monotone"
                            dataKey="salesTotal"
                            name="Sales Revenue"
                            stroke="#1d4ed8"
                            strokeWidth={2}
                            fill="url(#sesSalesFill)"
                            activeDot={{ r: 4, fill: '#1d4ed8' }}
                          />
                          <Bar
                            dataKey="purchasesTotal"
                            name="Purchases"
                            fill="#94a3b8"
                            radius={[4, 4, 0, 0]}
                            maxBarSize={22}
                          />
                          <Line
                            type="monotone"
                            dataKey="salesPaid"
                            name="Collected"
                            stroke="#059669"
                            strokeWidth={2}
                            dot={{ r: 2.5, fill: '#059669' }}
                            activeDot={{ r: 4.5, fill: '#059669' }}
                          />
                        </ComposedChart>
                      ) : (
                        <AreaChart
                          data={months}
                          margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                        >
                          <defs>
                            <linearGradient id="sesCumSales" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#1d4ed8" stopOpacity={0.22} />
                              <stop offset="95%" stopColor="#1d4ed8" stopOpacity={0.02} />
                            </linearGradient>
                            <linearGradient id="sesCumGst" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="5%" stopColor="#d97706" stopOpacity={0.22} />
                              <stop offset="95%" stopColor="#d97706" stopOpacity={0.02} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid
                            stroke="#e2e8f0"
                            strokeDasharray="3 3"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="label"
                            tick={{ fill: '#64748b', fontSize: 11 }}
                            axisLine={{ stroke: '#cbd5e1' }}
                            tickLine={false}
                          />
                          <YAxis
                            tickFormatter={formatCompactInr}
                            tick={{ fill: '#64748b', fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            width={62}
                          />
                          <Tooltip content={<CurrencyTooltip />} />
                          <Area
                            type="monotone"
                            dataKey="cumulativeSales"
                            name="Cumulative Revenue"
                            stroke="#1d4ed8"
                            strokeWidth={2}
                            fill="url(#sesCumSales)"
                          />
                          <Area
                            type="monotone"
                            dataKey="cumulativeGst"
                            name="Cumulative Output GST"
                            stroke="#d97706"
                            strokeWidth={2}
                            fill="url(#sesCumGst)"
                          />
                        </AreaChart>
                      )}
                    </ResponsiveContainer>
                  </div>

                  {/* Chart Legend */}
                  <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-600">
                    {revenueChartMode === 'monthly' ? (
                      <>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-blue-700" />
                          Sales Revenue
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-600" />
                          Collected
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-xs bg-slate-400" />
                          Purchases
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-blue-700" />
                          Cumulative Revenue
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-amber-600" />
                          Cumulative Output GST
                        </span>
                      </>
                    )}
                  </div>
                </>
              )}
            </section>

            {/* Payment Collection Status Donut */}
            <section
              aria-label="Payment collection status"
              className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 flex flex-col"
            >
              <div className="mb-3">
                <h2 className="text-sm font-semibold text-slate-900">
                  Payment Collection Status
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Invoice value by settlement status in {periodLabel}
                </p>
              </div>

              {!hasAnySales ? (
                <div className="flex-1 min-h-[260px] flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/60 px-4">
                  <p className="text-sm font-medium text-slate-700">No sales data yet</p>
                  <p className="mt-1 text-xs text-slate-500">
                    Collection breakdown will appear once sale invoices exist in this period.
                  </p>
                </div>
              ) : (
                <div className="flex-1 flex flex-col justify-between gap-4">
                  <div className="relative h-[210px] w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      <PieChart>
                        <Pie
                          data={nonZeroPaymentSlices}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={58}
                          outerRadius={84}
                          paddingAngle={nonZeroPaymentSlices.length > 1 ? 2 : 0}
                          stroke="none"
                        >
                          {nonZeroPaymentSlices.map((slice) => (
                            <Cell key={slice.status} fill={slice.color} />
                          ))}
                        </Pie>
                        <Tooltip content={<PaymentPieTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                        {totals.collectionRatePercent}%
                      </span>
                      <span className="text-[11px] font-medium text-slate-500">
                        Collected
                      </span>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-3 space-y-2.5">
                    {paymentSlices.map((slice) => (
                      <div
                        key={slice.status}
                        className="flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: slice.color }}
                          />
                          <span className="font-medium text-slate-700">
                            {slice.name}
                          </span>
                          <span className="text-slate-400 font-mono tabular-nums">
                            ({slice.count})
                          </span>
                        </div>
                        <span className="font-mono font-semibold tabular-nums text-slate-900">
                          {formatCurrency(slice.value)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Row 2: Monthly GST Collections (7 cols) + Top Districts by Revenue (5 cols) */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
            <section
              aria-label="Monthly GST collections"
              className="xl:col-span-7 bg-white border border-slate-200 rounded-xl p-5 flex flex-col"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <ReceiptText className="w-4 h-4 text-emerald-700 shrink-0" />
                    <h2 className="text-sm font-semibold text-slate-900">
                      {gstChartMode === 'comparison'
                        ? 'Monthly GST Collections (Output vs ITC)'
                        : 'Output GST Tax Component Split'}
                    </h2>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {gstChartMode === 'comparison'
                      ? 'Output GST collected on sales compared against eligible Input GST credit'
                      : 'Monthly breakdown of billed CGST, SGST, and IGST components'}
                  </p>
                </div>

                <div
                  role="group"
                  aria-label="GST chart view"
                  className="inline-flex items-center bg-slate-100 rounded-lg p-1 self-start sm:self-auto"
                >
                  <button
                    type="button"
                    onClick={() => setGstChartMode('comparison')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      gstChartMode === 'comparison'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Output vs ITC
                  </button>
                  <button
                    type="button"
                    onClick={() => setGstChartMode('split')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      gstChartMode === 'split'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Tax Split
                  </button>
                </div>
              </div>

              {!hasAnyActivity ? (
                <div className="h-[290px] flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/60 px-4">
                  <ReceiptText className="w-6 h-6 text-slate-300" />
                  <p className="mt-2 text-sm font-medium text-slate-700">
                    No GST entries in {periodLabel}
                  </p>
                </div>
              ) : (
                <>
                  <div className="h-[290px] w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                      {gstChartMode === 'comparison' ? (
                        <BarChart
                          data={months}
                          margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                        >
                          <CartesianGrid
                            stroke="#e2e8f0"
                            strokeDasharray="3 3"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="label"
                            tick={{ fill: '#64748b', fontSize: 11 }}
                            axisLine={{ stroke: '#cbd5e1' }}
                            tickLine={false}
                          />
                          <YAxis
                            tickFormatter={formatCompactInr}
                            tick={{ fill: '#64748b', fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            width={62}
                          />
                          <Tooltip content={<CurrencyTooltip />} />
                          <Bar
                            dataKey="outputGst"
                            name="Output GST"
                            fill="#1d4ed8"
                            radius={[4, 4, 0, 0]}
                            maxBarSize={20}
                          />
                          <Bar
                            dataKey="inputGst"
                            name="Input GST (ITC)"
                            fill="#059669"
                            radius={[4, 4, 0, 0]}
                            maxBarSize={20}
                          />
                        </BarChart>
                      ) : (
                        <BarChart
                          data={months}
                          margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                        >
                          <CartesianGrid
                            stroke="#e2e8f0"
                            strokeDasharray="3 3"
                            vertical={false}
                          />
                          <XAxis
                            dataKey="label"
                            tick={{ fill: '#64748b', fontSize: 11 }}
                            axisLine={{ stroke: '#cbd5e1' }}
                            tickLine={false}
                          />
                          <YAxis
                            tickFormatter={formatCompactInr}
                            tick={{ fill: '#64748b', fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                            width={62}
                          />
                          <Tooltip content={<CurrencyTooltip />} />
                          <Bar
                            dataKey="outputCgst"
                            name="CGST"
                            stackId="tax"
                            fill="#1d4ed8"
                            maxBarSize={28}
                          />
                          <Bar
                            dataKey="outputSgst"
                            name="SGST"
                            stackId="tax"
                            fill="#3b82f6"
                            maxBarSize={28}
                          />
                          <Bar
                            dataKey="outputIgst"
                            name="IGST"
                            stackId="tax"
                            fill="#d97706"
                            radius={[4, 4, 0, 0]}
                            maxBarSize={28}
                          />
                        </BarChart>
                      )}
                    </ResponsiveContainer>
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-600">
                    {gstChartMode === 'comparison' ? (
                      <>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-xs bg-blue-700" />
                          Output GST ({formatCompactInr(totals.outputGst)})
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600" />
                          Input GST / ITC ({formatCompactInr(totals.inputGst)})
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-xs bg-blue-700" />
                          CGST ({formatCompactInr(totals.outputCgst)})
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-xs bg-blue-500" />
                          SGST ({formatCompactInr(totals.outputSgst)})
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-xs bg-amber-600" />
                          IGST ({formatCompactInr(totals.outputIgst)})
                        </span>
                      </>
                    )}
                  </div>
                </>
              )}
            </section>

            {/* Top Districts by Revenue */}
            <section
              aria-label="Top districts by revenue"
              className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col"
            >
              <div className="mb-4">
                <h2 className="text-sm font-semibold text-slate-900">
                  Top Districts by Revenue
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Leading billing districts across {periodLabel}
                </p>
              </div>

              {topDistricts.length === 0 ? (
                <div className="flex-1 min-h-[290px] flex flex-col items-center justify-center text-center border border-dashed border-slate-200 rounded-lg bg-slate-50/60 px-4">
                  <p className="text-sm font-medium text-slate-700">No district totals yet</p>
                  <p className="mt-1 text-xs text-slate-500">
                    District rankings will appear once sale invoices exist in this period.
                  </p>
                </div>
              ) : (
                <div className="h-[290px] w-full min-w-0">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                    <BarChart
                      data={topDistricts}
                      layout="vertical"
                      margin={{ top: 4, right: 16, left: 4, bottom: 4 }}
                    >
                      <CartesianGrid
                        stroke="#e2e8f0"
                        strokeDasharray="3 3"
                        horizontal={false}
                      />
                      <XAxis
                        type="number"
                        tickFormatter={formatCompactInr}
                        tick={{ fill: '#64748b', fontSize: 11 }}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="district"
                        width={106}
                        tickFormatter={(val: string) => truncateLabel(val, 14)}
                        tick={{ fill: '#334155', fontSize: 11, fontWeight: 500 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip content={<DistrictBarTooltip />} />
                      <Bar
                        dataKey="revenue"
                        name="Revenue"
                        fill="#1d4ed8"
                        radius={[0, 4, 4, 0]}
                        maxBarSize={26}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          {/* Monthly Summary Table */}
          <section
            aria-label="Monthly breakdown table"
            className="bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Monthly Summary Table
                </h2>
                <p className="text-xs text-slate-500">
                  Reconciled sale revenue, GST liability, input credit, and purchase value for{' '}
                  {periodLabel}
                </p>
              </div>
              {(analytics.unmappedSalesCount > 0 ||
                analytics.unmappedPurchasesCount > 0) && (
                <p className="text-xs text-amber-700">
                  {analytics.unmappedSalesCount + analytics.unmappedPurchasesCount} records
                  missing valid dates were skipped.
                </p>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-3 px-4 whitespace-nowrap">Month</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Sales</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Revenue</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Output GST</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Input GST</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Net GST</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Purchases</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Collected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {months.map((m) => {
                    const isEmpty = m.salesCount === 0 && m.purchasesCount === 0;
                    return (
                      <tr
                        key={m.monthKey}
                        className={`transition-colors ${
                          isEmpty
                            ? 'text-slate-400 hover:bg-slate-50/60'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-4 font-medium whitespace-nowrap text-slate-800">
                          {m.fullLabel}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {m.salesCount}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                          {formatCurrency(m.salesTotal)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-blue-700">
                          {formatCurrency(m.outputGst)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                          {formatCurrency(m.inputGst)}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${
                            m.netGst > 0
                              ? 'text-amber-700'
                              : m.netGst < 0
                              ? 'text-emerald-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {formatCurrency(m.netGst)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(m.purchasesTotal)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(m.salesPaid)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-200 text-xs font-bold text-slate-900">
                    <td className="py-3 px-4 whitespace-nowrap">Total ({periodLabel})</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {totals.salesCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(totals.salesTotal)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-blue-700">
                      {formatCurrency(totals.outputGst)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {formatCurrency(totals.inputGst)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums ${
                        totals.netGst >= 0 ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {formatCurrency(totals.netGst)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(totals.purchasesTotal)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(totals.salesPaid)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
