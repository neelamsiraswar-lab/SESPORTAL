import type { Timestamp } from 'firebase/firestore';
import { isValidRajasthanDistrict } from '@/lib/rajasthanDistricts';

export type TaxMode = 'intra' | 'inter' | 'manual';
export type RegistrationStatus = 'submitted' | 'verified' | 'archived';
export type PaymentStatus = 'pending' | 'partial' | 'paid';
export type SettlementPaymentMode = 'bank' | 'upi' | 'cheque' | 'cash' | 'other';

export const SETTLEMENT_MODE_LABELS: Record<SettlementPaymentMode, string> = {
  bank: 'Bank Transfer / NEFT / RTGS',
  upi: 'UPI',
  cheque: 'Cheque',
  cash: 'Cash',
  other: 'Other',
};

export interface BillSettlementRecord {
  id: string;
  amount: number;
  paidDate: string;
  paymentMode: SettlementPaymentMode;
  referenceNo: string;
  note: string;
  recordedBy: string;
  createdAt?: Timestamp | null;
}

export interface BillSettlementSummary {
  totalValue: number;
  paidAmount: number;
  remainingAmount: number;
  paymentStatus: PaymentStatus;
  progressPercent: number;
}

export function getBillSettlement(record: {
  totalValue?: number | null;
  paidAmount?: number | null;
  remainingAmount?: number | null;
  paymentStatus?: PaymentStatus | null;
}): BillSettlementSummary {
  const rawTotal = Number(record.totalValue ?? 0);
  const totalValue = Number.isFinite(rawTotal) && rawTotal >= 0 ? roundCurrency(rawTotal) : 0;

  let paidAmount = 0;
  if (typeof record.paidAmount === 'number' && Number.isFinite(record.paidAmount)) {
    paidAmount = roundCurrency(Math.min(totalValue, Math.max(0, record.paidAmount)));
  } else if (record.paymentStatus === 'paid') {
    paidAmount = totalValue;
  } else if (
    typeof record.remainingAmount === 'number' &&
    Number.isFinite(record.remainingAmount)
  ) {
    paidAmount = roundCurrency(Math.min(totalValue, Math.max(0, totalValue - record.remainingAmount)));
  }

  const remainingAmount = roundCurrency(Math.max(0, totalValue - paidAmount));

  let paymentStatus: PaymentStatus = 'pending';
  if (totalValue === 0) {
    paymentStatus = record.paymentStatus === 'paid' ? 'paid' : 'pending';
  } else if (remainingAmount <= 0.01) {
    paymentStatus = 'paid';
  } else if (paidAmount > 0.01) {
    paymentStatus = 'partial';
  } else {
    paymentStatus = 'pending';
  }

  const progressPercent =
    totalValue > 0 ? Math.min(100, Math.round((paidAmount / totalValue) * 100)) : paymentStatus === 'paid' ? 100 : 0;

  return {
    totalValue,
    paidAmount: paymentStatus === 'paid' ? totalValue : paidAmount,
    remainingAmount: paymentStatus === 'paid' ? 0 : remainingAmount,
    paymentStatus,
    progressPercent,
  };
}

export function getPaymentStatus(record: {
  totalValue?: number | null;
  paidAmount?: number | null;
  remainingAmount?: number | null;
  paymentStatus?: PaymentStatus | null;
}): PaymentStatus {
  return getBillSettlement(record).paymentStatus;
}

/**
 * Validation constraints synchronized verbatim with firebase-blueprint.json and firestore.rules
 */
export const FIELD_CONSTRAINTS = {
  district: {
    minLength: 2,
    maxLength: 100,
    pattern: /^[a-zA-Z0-9\s\-.,/&()]+$/,
  },
  branchCode: {
    minLength: 1,
    maxLength: 32,
    pattern: /^[a-zA-Z0-9\-/]+$/,
  },
  branchName: {
    minLength: 2,
    maxLength: 150,
  },
  rbo: {
    maxLength: 100,
    pattern: /^[a-zA-Z0-9\s\-.,/&()]*$/,
  },
  recipientName: {
    maxLength: 150,
  },
  recipientGstin: {
    maxLength: 15,
    pattern: /^[a-zA-Z0-9]*$/,
  },
  billNo: {
    minLength: 1,
    maxLength: 64,
    pattern: /^[a-zA-Z0-9\-/]+$/,
  },
  date: {
    length: 10,
    pattern: /^\d{4}-\d{2}-\d{2}$/,
  },
  work: {
    minLength: 3,
    maxLength: 500,
  },
  maxAmount: 10000000000,
  maxTotal: 40000000000,
} as const;

export const DEFAULT_SALE_RECIPIENT_NAME = 'RAJASTHAN GRAMIN BANK';
export const DEFAULT_SALE_RECIPIENT_GSTIN = '08AAMAR4795G1ZV';

export const GST_RATE_PRESETS = [0, 5, 12, 18, 28] as const;

export const WORK_OPTIONS = ['ALARM', 'CCTV', 'FIRE EXIT', 'OTHER'] as const;
export type WorkOption = (typeof WORK_OPTIONS)[number];

export interface RegistrationFormState {
  district: string;
  branchCode: string;
  branchName: string;
  rbo: string;
  recipientName: string;
  recipientGstin: string;
  billNo: string;
  invoiceDate: string;
  challanDate: string;
  work: string;
  taxMode: TaxMode;
  gstRate: string;
  taxableValue: string;
  cgst: string;
  sgst: string;
  igst: string;
}

export interface RegistrationRecord {
  id: string;
  sn?: string;
  district: string;
  branchCode: string;
  branchName: string;
  rbo?: string;
  recipientName?: string;
  recipientGstin?: string;
  billNo: string;
  invoiceDate: string;
  challanDate: string;
  work: string;
  taxMode: TaxMode;
  gstRate: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalValue: number;
  submittedByUsername: string;
  submittedByName: string;
  status: RegistrationStatus;
  paymentStatus?: PaymentStatus;
  paidAmount?: number;
  remainingAmount?: number;
  lastPaymentDate?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface AppUserProfile {
  id: string;
  username: string;
  displayName: string;
  district: string;
  branchCode: string;
  active?: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export type ValidationErrors = Partial<Record<keyof RegistrationFormState | 'totalValue', string>>;

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function parseNonNegativeNumber(raw: string): number {
  if (raw.trim() === '') return NaN;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return NaN;
  return parsed;
}

export interface TaxCalculationResult {
  taxableValue: number;
  gstRate: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalValue: number;
}

export function calculateTaxBreakdown(state: RegistrationFormState): TaxCalculationResult {
  const rawTaxable = parseNonNegativeNumber(state.taxableValue);
  const taxableValue = Number.isFinite(rawTaxable) && rawTaxable >= 0 ? roundCurrency(rawTaxable) : 0;

  const rawRate = parseNonNegativeNumber(state.gstRate);
  const gstRate = Number.isFinite(rawRate) && rawRate >= 0 && rawRate <= 100 ? roundCurrency(rawRate) : 0;

  let cgst = 0;
  let sgst = 0;
  let igst = 0;

  if (state.taxMode === 'intra') {
    const halfRate = gstRate / 2;
    cgst = roundCurrency((taxableValue * halfRate) / 100);
    sgst = roundCurrency((taxableValue * halfRate) / 100);
    igst = 0;
  } else if (state.taxMode === 'inter') {
    cgst = 0;
    sgst = 0;
    igst = roundCurrency((taxableValue * gstRate) / 100);
  } else {
    const rawCgst = parseNonNegativeNumber(state.cgst);
    const rawSgst = parseNonNegativeNumber(state.sgst);
    const rawIgst = parseNonNegativeNumber(state.igst);
    cgst = Number.isFinite(rawCgst) && rawCgst >= 0 ? roundCurrency(rawCgst) : 0;
    sgst = Number.isFinite(rawSgst) && rawSgst >= 0 ? roundCurrency(rawSgst) : 0;
    igst = Number.isFinite(rawIgst) && rawIgst >= 0 ? roundCurrency(rawIgst) : 0;
  }

  const totalValue = roundCurrency(taxableValue + cgst + sgst + igst);

  return {
    taxableValue,
    gstRate,
    cgst,
    sgst,
    igst,
    totalValue,
  };
}

function isValidCalendarDate(dateStr: string): boolean {
  if (!FIELD_CONSTRAINTS.date.pattern.test(dateStr)) return false;
  const [yStr, mStr, dStr] = dateStr.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function validateRegistrationForm(state: RegistrationFormState): ValidationErrors {
  const errors: ValidationErrors = {};

  const district = state.district.trim();
  if (!district) {
    errors.district = 'District is required.';
  } else if (!isValidRajasthanDistrict(district)) {
    errors.district = 'Please select a valid district of Rajasthan from the list.';
  }

  const branchCode = state.branchCode.trim();
  if (!branchCode) {
    errors.branchCode = 'Branch code is required.';
  } else if (branchCode.length > FIELD_CONSTRAINTS.branchCode.maxLength) {
    errors.branchCode = `Branch code must be at most ${FIELD_CONSTRAINTS.branchCode.maxLength} characters.`;
  } else if (!FIELD_CONSTRAINTS.branchCode.pattern.test(branchCode)) {
    errors.branchCode = 'Use only letters, numbers, hyphens (-), or slashes (/).';
  }

  const branchName = state.branchName.trim();
  if (!branchName) {
    errors.branchName = 'Branch name is required.';
  } else if (branchName.length < FIELD_CONSTRAINTS.branchName.minLength) {
    errors.branchName = `Branch name must be at least ${FIELD_CONSTRAINTS.branchName.minLength} characters.`;
  } else if (branchName.length > FIELD_CONSTRAINTS.branchName.maxLength) {
    errors.branchName = `Branch name must be at most ${FIELD_CONSTRAINTS.branchName.maxLength} characters.`;
  }

  const rbo = state.rbo.trim();
  if (rbo.length > FIELD_CONSTRAINTS.rbo.maxLength) {
    errors.rbo = `RBO must be at most ${FIELD_CONSTRAINTS.rbo.maxLength} characters.`;
  } else if (rbo && !FIELD_CONSTRAINTS.rbo.pattern.test(rbo)) {
    errors.rbo = 'Use only letters, numbers, spaces, and basic punctuation (- . , / & ( )).';
  }

  const recipientName = state.recipientName.trim();
  if (recipientName.length > FIELD_CONSTRAINTS.recipientName.maxLength) {
    errors.recipientName = `Recipient name must be at most ${FIELD_CONSTRAINTS.recipientName.maxLength} characters.`;
  }

  const recipientGstin = state.recipientGstin.trim().toUpperCase();
  if (recipientGstin.length > FIELD_CONSTRAINTS.recipientGstin.maxLength) {
    errors.recipientGstin = `GST number must be at most ${FIELD_CONSTRAINTS.recipientGstin.maxLength} characters.`;
  } else if (recipientGstin && !FIELD_CONSTRAINTS.recipientGstin.pattern.test(recipientGstin)) {
    errors.recipientGstin = 'GST number may contain only letters and numbers.';
  }

  const billNo = state.billNo.trim();
  if (!billNo) {
    errors.billNo = 'Bill number is required.';
  } else if (billNo.length > FIELD_CONSTRAINTS.billNo.maxLength) {
    errors.billNo = `Bill number must be at most ${FIELD_CONSTRAINTS.billNo.maxLength} characters.`;
  } else if (!FIELD_CONSTRAINTS.billNo.pattern.test(billNo)) {
    errors.billNo = 'Use only letters, numbers, hyphens (-), or slashes (/).';
  }

  if (!state.invoiceDate.trim()) {
    errors.invoiceDate = 'Invoice date is required.';
  } else if (!isValidCalendarDate(state.invoiceDate.trim())) {
    errors.invoiceDate = 'Enter a valid invoice date (YYYY-MM-DD).';
  }

  if (!state.challanDate.trim()) {
    errors.challanDate = 'Challan date is required.';
  } else if (!isValidCalendarDate(state.challanDate.trim())) {
    errors.challanDate = 'Enter a valid challan date (YYYY-MM-DD).';
  }

  const work = state.work.trim();
  if (!work) {
    errors.work = 'Please select a work category.';
  } else if (work.length < FIELD_CONSTRAINTS.work.minLength) {
    errors.work = `Work description must be at least ${FIELD_CONSTRAINTS.work.minLength} characters.`;
  } else if (work.length > FIELD_CONSTRAINTS.work.maxLength) {
    errors.work = `Work description must be at most ${FIELD_CONSTRAINTS.work.maxLength} characters.`;
  }

  const taxable = parseNonNegativeNumber(state.taxableValue);
  if (state.taxableValue.trim() === '') {
    errors.taxableValue = 'Taxable value is required.';
  } else if (!Number.isFinite(taxable) || taxable < 0) {
    errors.taxableValue = 'Enter a valid non-negative taxable value.';
  } else if (taxable > FIELD_CONSTRAINTS.maxAmount) {
    errors.taxableValue = 'Taxable value exceeds maximum allowed limit.';
  }

  const rate = parseNonNegativeNumber(state.gstRate);
  if (state.taxMode !== 'manual') {
    if (state.gstRate.trim() === '' || !Number.isFinite(rate) || rate < 0 || rate > 100) {
      errors.gstRate = 'GST rate must be between 0% and 100%.';
    }
  }

  if (state.taxMode === 'manual') {
    const cgst = parseNonNegativeNumber(state.cgst);
    const sgst = parseNonNegativeNumber(state.sgst);
    const igst = parseNonNegativeNumber(state.igst);

    if (state.cgst.trim() === '' || !Number.isFinite(cgst) || cgst < 0 || cgst > FIELD_CONSTRAINTS.maxAmount) {
      errors.cgst = 'Enter a valid non-negative CGST amount.';
    }
    if (state.sgst.trim() === '' || !Number.isFinite(sgst) || sgst < 0 || sgst > FIELD_CONSTRAINTS.maxAmount) {
      errors.sgst = 'Enter a valid non-negative SGST amount.';
    }
    if (state.igst.trim() === '' || !Number.isFinite(igst) || igst < 0 || igst > FIELD_CONSTRAINTS.maxAmount) {
      errors.igst = 'Enter a valid non-negative IGST amount.';
    }
  }

  const calc = calculateTaxBreakdown(state);
  if (calc.totalValue > FIELD_CONSTRAINTS.maxTotal) {
    errors.totalValue = 'Total value exceeds maximum allowed limit.';
  }

  return errors;
}

export function formatCurrency(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  const formulaSafe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export function exportRegistrationsToCsv(records: RegistrationRecord[], filenamePrefix = 'billreg-registrations'): void {
  const headers = [
    '#',
    'DISTRICT',
    'BRANCH CODE',
    'RBO',
    'BRANCH NAME',
    'RECIPIENT NAME',
    'GST NUMBER',
    'BILL NO.',
    'INVOICE DATE',
    'CHALLAN DATE',
    'WORK',
    'TAX MODE',
    'GST RATE (%)',
    'TAXABLE VALUE',
    'CGST',
    'SGST',
    'IGST',
    'TOTAL VALUE',
    'STATUS',
    'PAYMENT STATUS',
    'PAID AMOUNT',
    'REMAINING AMOUNT',
    'LAST PAYMENT DATE',
    'SUBMITTED BY',
  ];

  const rows = records.map((r, index) => {
    const settlement = getBillSettlement(r);
    return [
      String(index + 1),
      r.district,
      r.branchCode,
      r.rbo || '',
      r.branchName,
      r.recipientName || '',
      r.recipientGstin || '',
      r.billNo,
      r.invoiceDate,
      r.challanDate,
      r.work,
      r.taxMode.toUpperCase(),
      r.gstRate.toFixed(2),
      r.taxableValue.toFixed(2),
      r.cgst.toFixed(2),
      r.sgst.toFixed(2),
      r.igst.toFixed(2),
      r.totalValue.toFixed(2),
      r.status.toUpperCase(),
      settlement.paymentStatus.toUpperCase(),
      settlement.paidAmount.toFixed(2),
      settlement.remainingAmount.toFixed(2),
      r.lastPaymentDate || '',
      r.submittedByUsername || 'guest',
    ];
  });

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

export function createInitialFormState(defaults?: {
  district?: string;
  branchCode?: string;
}): RegistrationFormState {
  const today = new Date().toISOString().slice(0, 10);
  return {
    district: defaults?.district ?? '',
    branchCode: defaults?.branchCode ?? '',
    branchName: '',
    rbo: '',
    recipientName: DEFAULT_SALE_RECIPIENT_NAME,
    recipientGstin: DEFAULT_SALE_RECIPIENT_GSTIN,
    billNo: '',
    invoiceDate: today,
    challanDate: today,
    work: '',
    taxMode: 'intra',
    gstRate: '18',
    taxableValue: '',
    cgst: '0.00',
    sgst: '0.00',
    igst: '0.00',
  };
}
