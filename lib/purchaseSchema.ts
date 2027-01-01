import type { Timestamp } from 'firebase/firestore';
import {
  type PaymentStatus,
  roundCurrency,
  type TaxMode,
} from '@/lib/registrationSchema';

export const PURCHASE_CONSTRAINTS = {
  vendorName: { minLength: 2, maxLength: 150 },
  vendorGstin: { maxLength: 15, pattern: /^[a-zA-Z0-9]*$/ },
  billNo: { minLength: 1, maxLength: 64, pattern: /^[a-zA-Z0-9\-/]+$/ },
  date: { length: 10, pattern: /^\d{4}-\d{2}-\d{2}$/ },
  district: { maxLength: 100, pattern: /^[a-zA-Z0-9\s\-.,/&()]*$/ },
  itemDescription: { minLength: 2, maxLength: 500 },
  notes: { maxLength: 300 },
  maxAmount: 10000000000,
  maxTotal: 40000000000,
  minRoundOff: -10,
  maxRoundOff: 10,
} as const;

export type RoundOffMode = 'auto' | 'up' | 'manual' | 'none';

export interface PurchaseFormState {
  vendorName: string;
  vendorGstin: string;
  billNo: string;
  purchaseDate: string;
  district: string;
  itemDescription: string;
  taxMode: TaxMode;
  gstRate: string;
  taxableValue: string;
  cgst: string;
  sgst: string;
  igst: string;
  roundOffMode: RoundOffMode;
  roundOff: string;
  paymentStatus: PaymentStatus;
  paidAmount: string;
  notes: string;
}

export interface PurchaseRecord {
  id: string;
  vendorName: string;
  vendorGstin: string;
  billNo: string;
  purchaseDate: string;
  district: string;
  itemDescription: string;
  taxMode: TaxMode;
  gstRate: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff?: number;
  roundOffMode?: RoundOffMode;
  totalValue: number;
  paymentStatus: PaymentStatus;
  paidAmount: number;
  remainingAmount: number;
  notes: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export type PurchaseValidationErrors = Partial<
  Record<keyof PurchaseFormState | 'totalValue', string>
>;

export function createInitialPurchaseForm(): PurchaseFormState {
  return {
    vendorName: '',
    vendorGstin: '',
    billNo: '',
    purchaseDate: new Date().toISOString().slice(0, 10),
    district: '',
    itemDescription: '',
    taxMode: 'intra',
    gstRate: '18',
    taxableValue: '',
    cgst: '0.00',
    sgst: '0.00',
    igst: '0.00',
    roundOffMode: 'auto',
    roundOff: '0.00',
    paymentStatus: 'pending',
    paidAmount: '0',
    notes: '',
  };
}

export function calculatePurchaseTotals(state: PurchaseFormState): {
  taxableValue: number;
  gstRate: number;
  cgst: number;
  sgst: number;
  igst: number;
  subTotal: number;
  roundOff: number;
  roundOffMode: RoundOffMode;
  totalValue: number;
  paidAmount: number;
  remainingAmount: number;
  paymentStatus: PaymentStatus;
} {
  const rawTaxable = state.taxableValue.trim() === '' ? NaN : Number(state.taxableValue);
  const taxableValue =
    Number.isFinite(rawTaxable) && rawTaxable >= 0 ? roundCurrency(rawTaxable) : 0;

  const rawRate = state.gstRate.trim() === '' ? NaN : Number(state.gstRate);
  const gstRate =
    Number.isFinite(rawRate) && rawRate >= 0 && rawRate <= 100
      ? roundCurrency(rawRate)
      : 0;

  let cgst = 0;
  let sgst = 0;
  let igst = 0;

  if (state.taxMode === 'intra') {
    const half = gstRate / 2;
    cgst = roundCurrency((taxableValue * half) / 100);
    sgst = roundCurrency((taxableValue * half) / 100);
  } else if (state.taxMode === 'inter') {
    igst = roundCurrency((taxableValue * gstRate) / 100);
  } else {
    const rawC = state.cgst.trim() === '' ? NaN : Number(state.cgst);
    const rawS = state.sgst.trim() === '' ? NaN : Number(state.sgst);
    const rawI = state.igst.trim() === '' ? NaN : Number(state.igst);
    cgst = Number.isFinite(rawC) && rawC >= 0 ? roundCurrency(rawC) : 0;
    sgst = Number.isFinite(rawS) && rawS >= 0 ? roundCurrency(rawS) : 0;
    igst = Number.isFinite(rawI) && rawI >= 0 ? roundCurrency(rawI) : 0;
  }

  const subTotal = roundCurrency(taxableValue + cgst + sgst + igst);
  const roundOffMode: RoundOffMode = state.roundOffMode || 'none';

  let roundOff = 0;
  if (subTotal > 0 || roundOffMode === 'manual') {
    if (roundOffMode === 'auto') {
      roundOff = roundCurrency(Math.round(subTotal) - subTotal);
    } else if (roundOffMode === 'up') {
      roundOff = roundCurrency(Math.ceil(subTotal - 1e-9) - subTotal);
    } else if (roundOffMode === 'manual') {
      const rawRound = state.roundOff.trim() === '' ? NaN : Number(state.roundOff);
      roundOff = Number.isFinite(rawRound) ? roundCurrency(rawRound) : 0;
    } else {
      roundOff = 0;
    }
  }

  const totalValue = roundCurrency(Math.max(0, subTotal + roundOff));

  let paidAmount = 0;
  if (state.paymentStatus === 'paid') {
    paidAmount = totalValue;
  } else if (state.paymentStatus === 'partial') {
    const rawPaid = state.paidAmount.trim() === '' ? NaN : Number(state.paidAmount);
    paidAmount =
      Number.isFinite(rawPaid) && rawPaid >= 0
        ? roundCurrency(Math.min(totalValue, rawPaid))
        : 0;
  }

  const remainingAmount = roundCurrency(Math.max(0, totalValue - paidAmount));
  const derivedStatus: PaymentStatus =
    totalValue === 0
      ? state.paymentStatus === 'paid'
        ? 'paid'
        : 'pending'
      : remainingAmount <= 0.01
      ? 'paid'
      : paidAmount > 0.01
      ? 'partial'
      : 'pending';

  return {
    taxableValue,
    gstRate,
    cgst,
    sgst,
    igst,
    subTotal,
    roundOff,
    roundOffMode,
    totalValue,
    paidAmount: derivedStatus === 'paid' ? totalValue : paidAmount,
    remainingAmount: derivedStatus === 'paid' ? 0 : remainingAmount,
    paymentStatus: derivedStatus,
  };
}

function isValidCalendarDate(dateStr: string): boolean {
  if (!PURCHASE_CONSTRAINTS.date.pattern.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function validatePurchaseForm(state: PurchaseFormState): PurchaseValidationErrors {
  const errors: PurchaseValidationErrors = {};

  const vendorName = state.vendorName.trim();
  if (!vendorName) {
    errors.vendorName = 'Vendor name is required.';
  } else if (vendorName.length < PURCHASE_CONSTRAINTS.vendorName.minLength) {
    errors.vendorName = `Vendor name must be at least ${PURCHASE_CONSTRAINTS.vendorName.minLength} characters.`;
  } else if (vendorName.length > PURCHASE_CONSTRAINTS.vendorName.maxLength) {
    errors.vendorName = `Vendor name must be at most ${PURCHASE_CONSTRAINTS.vendorName.maxLength} characters.`;
  }

  const gstin = state.vendorGstin.trim().toUpperCase();
  if (gstin.length > PURCHASE_CONSTRAINTS.vendorGstin.maxLength) {
    errors.vendorGstin = 'GSTIN must be at most 15 characters.';
  } else if (gstin && !PURCHASE_CONSTRAINTS.vendorGstin.pattern.test(gstin)) {
    errors.vendorGstin = 'GSTIN may contain only letters and numbers.';
  }

  const billNo = state.billNo.trim();
  if (!billNo) {
    errors.billNo = 'Bill / Invoice No. is required.';
  } else if (billNo.length > PURCHASE_CONSTRAINTS.billNo.maxLength) {
    errors.billNo = `Bill No. must be at most ${PURCHASE_CONSTRAINTS.billNo.maxLength} characters.`;
  } else if (!PURCHASE_CONSTRAINTS.billNo.pattern.test(billNo)) {
    errors.billNo = 'Use only letters, numbers, hyphens (-), or slashes (/).';
  }

  if (!state.purchaseDate.trim()) {
    errors.purchaseDate = 'Purchase date is required.';
  } else if (!isValidCalendarDate(state.purchaseDate.trim())) {
    errors.purchaseDate = 'Enter a valid date (YYYY-MM-DD).';
  }

  const district = state.district.trim();
  if (district.length > PURCHASE_CONSTRAINTS.district.maxLength) {
    errors.district = `District must be at most ${PURCHASE_CONSTRAINTS.district.maxLength} characters.`;
  } else if (district && !PURCHASE_CONSTRAINTS.district.pattern.test(district)) {
    errors.district = 'Contains unsupported characters.';
  }

  const desc = state.itemDescription.trim();
  if (!desc) {
    errors.itemDescription = 'Item or service description is required.';
  } else if (desc.length < PURCHASE_CONSTRAINTS.itemDescription.minLength) {
    errors.itemDescription = `Description must be at least ${PURCHASE_CONSTRAINTS.itemDescription.minLength} characters.`;
  } else if (desc.length > PURCHASE_CONSTRAINTS.itemDescription.maxLength) {
    errors.itemDescription = `Description must be at most ${PURCHASE_CONSTRAINTS.itemDescription.maxLength} characters.`;
  }

  const taxable = state.taxableValue.trim() === '' ? NaN : Number(state.taxableValue);
  if (state.taxableValue.trim() === '') {
    errors.taxableValue = 'Taxable value is required.';
  } else if (!Number.isFinite(taxable) || taxable < 0) {
    errors.taxableValue = 'Enter a valid non-negative amount.';
  } else if (taxable > PURCHASE_CONSTRAINTS.maxAmount) {
    errors.taxableValue = 'Amount exceeds maximum limit.';
  }

  if (state.taxMode !== 'manual') {
    const rate = state.gstRate.trim() === '' ? NaN : Number(state.gstRate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
      errors.gstRate = 'GST rate must be between 0% and 100%.';
    }
  } else {
    const c = state.cgst.trim() === '' ? NaN : Number(state.cgst);
    const s = state.sgst.trim() === '' ? NaN : Number(state.sgst);
    const i = state.igst.trim() === '' ? NaN : Number(state.igst);
    if (!Number.isFinite(c) || c < 0 || c > PURCHASE_CONSTRAINTS.maxAmount) {
      errors.cgst = 'Enter a valid CGST amount.';
    }
    if (!Number.isFinite(s) || s < 0 || s > PURCHASE_CONSTRAINTS.maxAmount) {
      errors.sgst = 'Enter a valid SGST amount.';
    }
    if (!Number.isFinite(i) || i < 0 || i > PURCHASE_CONSTRAINTS.maxAmount) {
      errors.igst = 'Enter a valid IGST amount.';
    }
  }

  if (state.roundOffMode === 'manual') {
    const rawRound = state.roundOff.trim() === '' ? NaN : Number(state.roundOff);
    if (!Number.isFinite(rawRound)) {
      errors.roundOff = 'Enter a valid round-off amount (e.g. -0.45 or 0.55).';
    } else if (
      rawRound < PURCHASE_CONSTRAINTS.minRoundOff ||
      rawRound > PURCHASE_CONSTRAINTS.maxRoundOff
    ) {
      errors.roundOff = `Round-off must be between ${PURCHASE_CONSTRAINTS.minRoundOff.toFixed(2)} and +${PURCHASE_CONSTRAINTS.maxRoundOff.toFixed(2)}.`;
    }
  }

  const totals = calculatePurchaseTotals(state);
  if (totals.subTotal + totals.roundOff < -0.001) {
    errors.totalValue = 'Total value cannot be negative after round-off.';
  } else if (totals.totalValue > PURCHASE_CONSTRAINTS.maxTotal) {
    errors.totalValue = 'Total value exceeds maximum limit.';
  }

  if (state.paymentStatus === 'partial') {
    const rawPaid = state.paidAmount.trim() === '' ? NaN : Number(state.paidAmount);
    if (!Number.isFinite(rawPaid) || rawPaid <= 0) {
      errors.paidAmount = 'Enter a partial paid amount greater than 0.';
    } else if (rawPaid > totals.totalValue + 0.01) {
      errors.paidAmount = 'Paid amount cannot exceed total purchase value.';
    }
  }

  if (state.notes.trim().length > PURCHASE_CONSTRAINTS.notes.maxLength) {
    errors.notes = `Notes must be at most ${PURCHASE_CONSTRAINTS.notes.maxLength} characters.`;
  }

  return errors;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  const formulaSafe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export function exportPurchasesToCsv(
  records: PurchaseRecord[],
  filenamePrefix = 'admin-ses-portal-purchases'
): void {
  const headers = [
    '#',
    'PURCHASE DATE',
    'BILL NO.',
    'VENDOR NAME',
    'VENDOR GSTIN',
    'DISTRICT',
    'ITEM DESCRIPTION',
    'TAX MODE',
    'GST RATE (%)',
    'TAXABLE VALUE',
    'CGST',
    'SGST',
    'IGST',
    'ROUND OFF',
    'TOTAL VALUE',
    'PAYMENT STATUS',
    'PAID AMOUNT',
    'REMAINING AMOUNT',
    'NOTES',
    'RECORDED BY',
  ];

  const rows = records.map((p, index) => [
    String(index + 1),
    p.purchaseDate,
    p.billNo,
    p.vendorName,
    p.vendorGstin || '',
    p.district || '',
    p.itemDescription,
    p.taxMode.toUpperCase(),
    p.gstRate.toFixed(2),
    p.taxableValue.toFixed(2),
    p.cgst.toFixed(2),
    p.sgst.toFixed(2),
    p.igst.toFixed(2),
    (p.roundOff ?? 0).toFixed(2),
    p.totalValue.toFixed(2),
    p.paymentStatus.toUpperCase(),
    p.paidAmount.toFixed(2),
    p.remainingAmount.toFixed(2),
    p.notes || '',
    p.createdBy,
  ]);

  const csvContent = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ].join('\r\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `${filenamePrefix}-${today}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
