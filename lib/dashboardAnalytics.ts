import { normalizeDateToIso } from '@/lib/gstReturn';
import { type PurchaseRecord } from '@/lib/purchaseSchema';
import {
  getBillSettlement,
  type RegistrationRecord,
  roundCurrency,
} from '@/lib/registrationSchema';

export const MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const MONTH_FULL = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export type DashboardPeriodMode = 'last12' | 'fy';

export interface MonthlyAnalyticsPoint {
  monthKey: string;
  label: string;
  fullLabel: string;
  salesCount: number;
  salesTaxable: number;
  outputCgst: number;
  outputSgst: number;
  outputIgst: number;
  outputGst: number;
  salesTotal: number;
  salesPaid: number;
  salesPending: number;
  purchasesCount: number;
  purchasesTaxable: number;
  inputCgst: number;
  inputSgst: number;
  inputIgst: number;
  inputGst: number;
  purchasesTotal: number;
  netGst: number;
  cumulativeSales: number;
  cumulativeGst: number;
}

export interface DistrictRevenuePoint {
  district: string;
  revenue: number;
  count: number;
  outputGst: number;
}

export interface PaymentStatusSlice {
  name: string;
  status: 'paid' | 'partial' | 'pending';
  value: number;
  count: number;
  color: string;
}

export interface DashboardAnalyticsTotals {
  salesCount: number;
  salesTaxable: number;
  outputCgst: number;
  outputSgst: number;
  outputIgst: number;
  outputGst: number;
  salesTotal: number;
  salesPaid: number;
  salesPending: number;
  purchasesCount: number;
  purchasesTaxable: number;
  inputCgst: number;
  inputSgst: number;
  inputIgst: number;
  inputGst: number;
  purchasesTotal: number;
  netGst: number;
  collectionRatePercent: number;
}

export interface DashboardAnalyticsSummary {
  months: MonthlyAnalyticsPoint[];
  totals: DashboardAnalyticsTotals;
  paymentSlices: PaymentStatusSlice[];
  topDistricts: DistrictRevenuePoint[];
  activeMonthsCount: number;
  unmappedSalesCount: number;
  unmappedPurchasesCount: number;
}

function safeNum(val: unknown): number {
  const n = Number(val ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function getMonthKeyFromDate(rawDate: string | undefined | null): string | null {
  const iso = normalizeDateToIso(rawDate);
  const match = iso.match(/^(\d{4})-(\d{2})-\d{2}$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) {
    return null;
  }
  return `${year}-${String(month).padStart(2, '0')}`;
}

/**
 * Indian Financial Year runs April (04) of `fyStartYear` through March (03) of `fyStartYear + 1`.
 */
export function getFinancialYearStartForDate(
  rawDate: string | undefined | null
): number | null {
  const key = getMonthKeyFromDate(rawDate);
  if (!key) return null;
  const [yStr, mStr] = key.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return null;
  return month >= 4 ? year : year - 1;
}

export function formatFyLabel(fyStartYear: number): string {
  const nextShort = String(fyStartYear + 1).slice(-2);
  return `FY ${fyStartYear}-${nextShort}`;
}

export function buildAvailableFinancialYears(
  sales: RegistrationRecord[],
  purchases: PurchaseRecord[],
  referenceDate: Date = new Date()
): number[] {
  const currentMonth = referenceDate.getMonth() + 1;
  const currentFy =
    currentMonth >= 4 ? referenceDate.getFullYear() : referenceDate.getFullYear() - 1;
  const set = new Set<number>([currentFy]);

  for (const r of sales) {
    const fy = getFinancialYearStartForDate(r.invoiceDate);
    if (fy !== null && fy >= 2017 && fy <= currentFy + 2) set.add(fy);
  }
  for (const p of purchases) {
    const fy = getFinancialYearStartForDate(p.purchaseDate);
    if (fy !== null && fy >= 2017 && fy <= currentFy + 2) set.add(fy);
  }

  return Array.from(set).sort((a, b) => b - a);
}

export function formatCompactInr(value: number): string {
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e7) {
    const cr = abs / 1e7;
    return `${sign}₹${cr >= 10 ? cr.toFixed(1) : cr.toFixed(2)}Cr`;
  }
  if (abs >= 1e5) {
    const l = abs / 1e5;
    return `${sign}₹${l >= 10 ? l.toFixed(1) : l.toFixed(2)}L`;
  }
  if (abs >= 1e3) {
    const k = abs / 1e3;
    return `${sign}₹${k >= 10 ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return `${sign}₹${Math.round(abs)}`;
}

function buildMonthMeta(year: number, monthIndexZeroBased: number): MonthlyAnalyticsPoint {
  const monthNum = monthIndexZeroBased + 1;
  const monthKey = `${year}-${String(monthNum).padStart(2, '0')}`;
  const shortYear = String(year).slice(-2);
  return {
    monthKey,
    label: `${MONTH_SHORT[monthIndexZeroBased]} ${shortYear}`,
    fullLabel: `${MONTH_FULL[monthIndexZeroBased]} ${year}`,
    salesCount: 0,
    salesTaxable: 0,
    outputCgst: 0,
    outputSgst: 0,
    outputIgst: 0,
    outputGst: 0,
    salesTotal: 0,
    salesPaid: 0,
    salesPending: 0,
    purchasesCount: 0,
    purchasesTaxable: 0,
    inputCgst: 0,
    inputSgst: 0,
    inputIgst: 0,
    inputGst: 0,
    purchasesTotal: 0,
    netGst: 0,
    cumulativeSales: 0,
    cumulativeGst: 0,
  };
}

function buildMonthRange(
  mode: DashboardPeriodMode,
  fyStartYear: number,
  referenceDate: Date
): MonthlyAnalyticsPoint[] {
  const list: MonthlyAnalyticsPoint[] = [];

  if (mode === 'fy') {
    for (let i = 0; i < 12; i++) {
      const monthIndex = (3 + i) % 12;
      const year = monthIndex >= 3 ? fyStartYear : fyStartYear + 1;
      list.push(buildMonthMeta(year, monthIndex));
    }
    return list;
  }

  const endYear = referenceDate.getFullYear();
  const endMonth = referenceDate.getMonth();
  for (let offset = 11; offset >= 0; offset--) {
    const d = new Date(endYear, endMonth - offset, 1);
    list.push(buildMonthMeta(d.getFullYear(), d.getMonth()));
  }
  return list;
}

export function computeDashboardAnalytics(params: {
  sales: RegistrationRecord[];
  purchases: PurchaseRecord[];
  mode: DashboardPeriodMode;
  fyStartYear: number;
  referenceDate?: Date;
}): DashboardAnalyticsSummary {
  const { sales, purchases, mode, fyStartYear, referenceDate = new Date() } = params;
  const months = buildMonthRange(mode, fyStartYear, referenceDate);
  const bucketMap = new Map<string, MonthlyAnalyticsPoint>();
  for (const m of months) {
    bucketMap.set(m.monthKey, m);
  }

  let unmappedSalesCount = 0;
  let unmappedPurchasesCount = 0;

  const districtMap = new Map<
    string,
    { district: string; revenue: number; count: number; outputGst: number }
  >();

  let paidCount = 0;
  let paidValue = 0;
  let partialCount = 0;
  let partialValue = 0;
  let pendingCount = 0;
  let pendingValue = 0;

  for (const record of sales) {
    const monthKey = getMonthKeyFromDate(record.invoiceDate);
    if (!monthKey) {
      unmappedSalesCount += 1;
      continue;
    }
    const bucket = bucketMap.get(monthKey);
    if (!bucket) continue;

    const settlement = getBillSettlement(record);
    const taxable = safeNum(record.taxableValue);
    const cgst = safeNum(record.cgst);
    const sgst = safeNum(record.sgst);
    const igst = safeNum(record.igst);
    const gst = cgst + sgst + igst;
    const total = settlement.totalValue;

    bucket.salesCount += 1;
    bucket.salesTaxable += taxable;
    bucket.outputCgst += cgst;
    bucket.outputSgst += sgst;
    bucket.outputIgst += igst;
    bucket.outputGst += gst;
    bucket.salesTotal += total;
    bucket.salesPaid += settlement.paidAmount;
    bucket.salesPending += settlement.remainingAmount;

    if (settlement.paymentStatus === 'paid') {
      paidCount += 1;
      paidValue += total;
    } else if (settlement.paymentStatus === 'partial') {
      partialCount += 1;
      partialValue += total;
    } else {
      pendingCount += 1;
      pendingValue += total;
    }

    const districtName = (record.district || 'Unspecified').trim() || 'Unspecified';
    const dKey = districtName.toLowerCase();
    const existing = districtMap.get(dKey);
    if (existing) {
      existing.revenue += total;
      existing.count += 1;
      existing.outputGst += gst;
    } else {
      districtMap.set(dKey, {
        district: districtName,
        revenue: total,
        count: 1,
        outputGst: gst,
      });
    }
  }

  for (const purchase of purchases) {
    const monthKey = getMonthKeyFromDate(purchase.purchaseDate);
    if (!monthKey) {
      unmappedPurchasesCount += 1;
      continue;
    }
    const bucket = bucketMap.get(monthKey);
    if (!bucket) continue;

    const taxable = safeNum(purchase.taxableValue);
    const cgst = safeNum(purchase.cgst);
    const sgst = safeNum(purchase.sgst);
    const igst = safeNum(purchase.igst);
    const gst = cgst + sgst + igst;
    const total = safeNum(purchase.totalValue);

    bucket.purchasesCount += 1;
    bucket.purchasesTaxable += taxable;
    bucket.inputCgst += cgst;
    bucket.inputSgst += sgst;
    bucket.inputIgst += igst;
    bucket.inputGst += gst;
    bucket.purchasesTotal += total;
  }

  const totals: DashboardAnalyticsTotals = {
    salesCount: 0,
    salesTaxable: 0,
    outputCgst: 0,
    outputSgst: 0,
    outputIgst: 0,
    outputGst: 0,
    salesTotal: 0,
    salesPaid: 0,
    salesPending: 0,
    purchasesCount: 0,
    purchasesTaxable: 0,
    inputCgst: 0,
    inputSgst: 0,
    inputIgst: 0,
    inputGst: 0,
    purchasesTotal: 0,
    netGst: 0,
    collectionRatePercent: 0,
  };

  let runningSales = 0;
  let runningGst = 0;
  let activeMonthsCount = 0;

  for (const m of months) {
    m.salesTaxable = roundCurrency(m.salesTaxable);
    m.outputCgst = roundCurrency(m.outputCgst);
    m.outputSgst = roundCurrency(m.outputSgst);
    m.outputIgst = roundCurrency(m.outputIgst);
    m.outputGst = roundCurrency(m.outputGst);
    m.salesTotal = roundCurrency(m.salesTotal);
    m.salesPaid = roundCurrency(m.salesPaid);
    m.salesPending = roundCurrency(m.salesPending);
    m.purchasesTaxable = roundCurrency(m.purchasesTaxable);
    m.inputCgst = roundCurrency(m.inputCgst);
    m.inputSgst = roundCurrency(m.inputSgst);
    m.inputIgst = roundCurrency(m.inputIgst);
    m.inputGst = roundCurrency(m.inputGst);
    m.purchasesTotal = roundCurrency(m.purchasesTotal);
    m.netGst = roundCurrency(m.outputGst - m.inputGst);

    runningSales = roundCurrency(runningSales + m.salesTotal);
    runningGst = roundCurrency(runningGst + m.outputGst);
    m.cumulativeSales = runningSales;
    m.cumulativeGst = runningGst;

    if (m.salesCount > 0 || m.purchasesCount > 0) {
      activeMonthsCount += 1;
    }

    totals.salesCount += m.salesCount;
    totals.salesTaxable += m.salesTaxable;
    totals.outputCgst += m.outputCgst;
    totals.outputSgst += m.outputSgst;
    totals.outputIgst += m.outputIgst;
    totals.outputGst += m.outputGst;
    totals.salesTotal += m.salesTotal;
    totals.salesPaid += m.salesPaid;
    totals.salesPending += m.salesPending;
    totals.purchasesCount += m.purchasesCount;
    totals.purchasesTaxable += m.purchasesTaxable;
    totals.inputCgst += m.inputCgst;
    totals.inputSgst += m.inputSgst;
    totals.inputIgst += m.inputIgst;
    totals.inputGst += m.inputGst;
    totals.purchasesTotal += m.purchasesTotal;
  }

  totals.salesTaxable = roundCurrency(totals.salesTaxable);
  totals.outputCgst = roundCurrency(totals.outputCgst);
  totals.outputSgst = roundCurrency(totals.outputSgst);
  totals.outputIgst = roundCurrency(totals.outputIgst);
  totals.outputGst = roundCurrency(totals.outputGst);
  totals.salesTotal = roundCurrency(totals.salesTotal);
  totals.salesPaid = roundCurrency(totals.salesPaid);
  totals.salesPending = roundCurrency(totals.salesPending);
  totals.purchasesTaxable = roundCurrency(totals.purchasesTaxable);
  totals.inputCgst = roundCurrency(totals.inputCgst);
  totals.inputSgst = roundCurrency(totals.inputSgst);
  totals.inputIgst = roundCurrency(totals.inputIgst);
  totals.inputGst = roundCurrency(totals.inputGst);
  totals.purchasesTotal = roundCurrency(totals.purchasesTotal);
  totals.netGst = roundCurrency(totals.outputGst - totals.inputGst);
  totals.collectionRatePercent =
    totals.salesTotal > 0
      ? Math.min(100, Math.round((totals.salesPaid / totals.salesTotal) * 100))
      : 0;

  const paymentSlices: PaymentStatusSlice[] = [
    {
      name: 'Paid',
      status: 'paid',
      value: roundCurrency(paidValue),
      count: paidCount,
      color: '#059669',
    },
    {
      name: 'Partial',
      status: 'partial',
      value: roundCurrency(partialValue),
      count: partialCount,
      color: '#d97706',
    },
    {
      name: 'Pending',
      status: 'pending',
      value: roundCurrency(pendingValue),
      count: pendingCount,
      color: '#94a3b8',
    },
  ];

  const topDistricts: DistrictRevenuePoint[] = Array.from(districtMap.values())
    .map((d) => ({
      district: d.district,
      revenue: roundCurrency(d.revenue),
      count: d.count,
      outputGst: roundCurrency(d.outputGst),
    }))
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6);

  return {
    months,
    totals,
    paymentSlices,
    topDistricts,
    activeMonthsCount,
    unmappedSalesCount,
    unmappedPurchasesCount,
  };
}
