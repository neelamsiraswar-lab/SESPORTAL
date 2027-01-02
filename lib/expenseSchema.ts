import type { Timestamp } from 'firebase/firestore';
import { roundCurrency } from '@/lib/registrationSchema';

export const EXPENSES_COLLECTION = 'expenses';

export const EXPENSE_CATEGORIES = [
  'travel',
  'fuel',
  'office',
  'utility',
  'repair',
  'food',
  'accommodation',
  'other',
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  travel: 'Travel & Conveyance',
  fuel: 'Fuel & Vehicle',
  office: 'Office Supplies',
  utility: 'Utilities & Bills',
  repair: 'Repair & Maintenance',
  food: 'Food & Refreshments',
  accommodation: 'Hotel & Stay',
  other: 'Other',
};

export const EXPENSE_PAYMENT_MODES = [
  'cash',
  'upi',
  'bank',
  'card',
  'other',
] as const;

export type ExpensePaymentMode = (typeof EXPENSE_PAYMENT_MODES)[number];

export const EXPENSE_PAYMENT_MODE_LABELS: Record<ExpensePaymentMode, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank: 'Bank Transfer',
  card: 'Card',
  other: 'Other',
};

export const EXPENSE_STATUSES = ['pending', 'approved', 'rejected'] as const;

export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

export const EXPENSE_STATUS_LABELS: Record<ExpenseStatus, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
};

/**
 * Constraints synchronized verbatim with firebase-blueprint.json and firestore.rules
 */
export const EXPENSE_CONSTRAINTS = {
  title: { minLength: 2, maxLength: 150 },
  date: { length: 10, pattern: /^\d{4}-\d{2}-\d{2}$/ },
  maxAmount: 100000000,
  district: { maxLength: 100, pattern: /^[a-zA-Z0-9\s\-.,/&()]*$/ },
  branchCode: { maxLength: 32, pattern: /^[a-zA-Z0-9\-/]*$/ },
  referenceNo: { maxLength: 64 },
  description: { maxLength: 500 },
  reviewNote: { maxLength: 300 },
  reviewedBy: { maxLength: 64, pattern: /^[a-zA-Z0-9_.\-]*$/ },
  reviewedAt: { maxLength: 10, pattern: /^(\d{4}-\d{2}-\d{2})?$/ },
} as const;

export interface ExpenseRecord {
  id: string;
  title: string;
  category: ExpenseCategory;
  expenseDate: string;
  amount: number;
  paymentMode: ExpensePaymentMode;
  district: string;
  branchCode: string;
  referenceNo: string;
  description: string;
  submittedByUsername: string;
  submittedByName: string;
  status: ExpenseStatus;
  reviewedBy: string;
  reviewNote: string;
  reviewedAt: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface ExpenseFormState {
  title: string;
  category: ExpenseCategory;
  expenseDate: string;
  amount: string;
  paymentMode: ExpensePaymentMode;
  district: string;
  branchCode: string;
  referenceNo: string;
  description: string;
}

export type ExpenseValidationErrors = Partial<Record<keyof ExpenseFormState, string>>;

export function createInitialExpenseForm(defaults?: {
  district?: string;
  branchCode?: string;
}): ExpenseFormState {
  return {
    title: '',
    category: 'travel',
    expenseDate: new Date().toISOString().slice(0, 10),
    amount: '',
    paymentMode: 'upi',
    district: defaults?.district ?? '',
    branchCode: defaults?.branchCode ?? '',
    referenceNo: '',
    description: '',
  };
}

export function expenseRecordToForm(record: ExpenseRecord): ExpenseFormState {
  return {
    title: record.title || '',
    category: record.category || 'other',
    expenseDate: record.expenseDate || new Date().toISOString().slice(0, 10),
    amount: String(record.amount ?? ''),
    paymentMode: record.paymentMode || 'cash',
    district: record.district || '',
    branchCode: record.branchCode || '',
    referenceNo: record.referenceNo || '',
    description: record.description || '',
  };
}

export interface SanitizedExpenseFields {
  title: string;
  category: ExpenseCategory;
  expenseDate: string;
  amount: number;
  paymentMode: ExpensePaymentMode;
  district: string;
  branchCode: string;
  referenceNo: string;
  description: string;
}

export function validateExpenseForm(state: ExpenseFormState): {
  isValid: boolean;
  errors: ExpenseValidationErrors;
  sanitized: SanitizedExpenseFields;
} {
  const errors: ExpenseValidationErrors = {};

  const title = state.title.trim();
  if (title.length < EXPENSE_CONSTRAINTS.title.minLength) {
    errors.title = `Enter an expense title (at least ${EXPENSE_CONSTRAINTS.title.minLength} characters).`;
  } else if (title.length > EXPENSE_CONSTRAINTS.title.maxLength) {
    errors.title = `Title must be ${EXPENSE_CONSTRAINTS.title.maxLength} characters or fewer.`;
  }

  const category = EXPENSE_CATEGORIES.includes(state.category)
    ? state.category
    : 'other';

  const expenseDate = state.expenseDate.trim();
  if (
    expenseDate.length !== EXPENSE_CONSTRAINTS.date.length ||
    !EXPENSE_CONSTRAINTS.date.pattern.test(expenseDate)
  ) {
    errors.expenseDate = 'Choose a valid expense date (DD/MM/YYYY).';
  }

  const rawAmount = state.amount.trim() === '' ? NaN : Number(state.amount);
  const amount = Number.isFinite(rawAmount) ? roundCurrency(rawAmount) : 0;
  if (!Number.isFinite(rawAmount) || amount <= 0) {
    errors.amount = 'Enter a valid expense amount greater than 0.';
  } else if (amount > EXPENSE_CONSTRAINTS.maxAmount) {
    errors.amount = 'Amount exceeds the maximum allowed limit.';
  }

  const paymentMode = EXPENSE_PAYMENT_MODES.includes(state.paymentMode)
    ? state.paymentMode
    : 'cash';

  const district = state.district.trim();
  if (district.length > EXPENSE_CONSTRAINTS.district.maxLength) {
    errors.district = `District must be ${EXPENSE_CONSTRAINTS.district.maxLength} characters or fewer.`;
  } else if (!EXPENSE_CONSTRAINTS.district.pattern.test(district)) {
    errors.district = 'District contains unsupported characters.';
  }

  const branchCode = state.branchCode.trim().toUpperCase();
  if (branchCode.length > EXPENSE_CONSTRAINTS.branchCode.maxLength) {
    errors.branchCode = `Branch code must be ${EXPENSE_CONSTRAINTS.branchCode.maxLength} characters or fewer.`;
  } else if (!EXPENSE_CONSTRAINTS.branchCode.pattern.test(branchCode)) {
    errors.branchCode = 'Branch code may only contain letters, digits, hyphens, and slashes.';
  }

  const referenceNo = state.referenceNo.trim();
  if (referenceNo.length > EXPENSE_CONSTRAINTS.referenceNo.maxLength) {
    errors.referenceNo = `Reference no. must be ${EXPENSE_CONSTRAINTS.referenceNo.maxLength} characters or fewer.`;
  }

  const description = state.description.trim();
  if (description.length > EXPENSE_CONSTRAINTS.description.maxLength) {
    errors.description = `Notes must be ${EXPENSE_CONSTRAINTS.description.maxLength} characters or fewer.`;
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
    sanitized: {
      title,
      category,
      expenseDate,
      amount,
      paymentMode,
      district,
      branchCode,
      referenceNo,
      description,
    },
  };
}

export interface ExpenseTotals {
  count: number;
  totalAmount: number;
  pendingCount: number;
  pendingAmount: number;
  approvedCount: number;
  approvedAmount: number;
  rejectedCount: number;
  rejectedAmount: number;
}

export function computeExpenseTotals(records: ExpenseRecord[]): ExpenseTotals {
  let totalAmount = 0;
  let pendingCount = 0;
  let pendingAmount = 0;
  let approvedCount = 0;
  let approvedAmount = 0;
  let rejectedCount = 0;
  let rejectedAmount = 0;

  for (const r of records) {
    const amt = Number.isFinite(Number(r.amount)) ? Number(r.amount) : 0;
    totalAmount += amt;
    if (r.status === 'approved') {
      approvedCount += 1;
      approvedAmount += amt;
    } else if (r.status === 'rejected') {
      rejectedCount += 1;
      rejectedAmount += amt;
    } else {
      pendingCount += 1;
      pendingAmount += amt;
    }
  }

  return {
    count: records.length,
    totalAmount: roundCurrency(totalAmount),
    pendingCount,
    pendingAmount: roundCurrency(pendingAmount),
    approvedCount,
    approvedAmount: roundCurrency(approvedAmount),
    rejectedCount,
    rejectedAmount: roundCurrency(rejectedAmount),
  };
}

function csvEscape(value: string | number | undefined | null): string {
  const s = String(value ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportExpensesToCsv(records: ExpenseRecord[], filenamePrefix = 'ses-expenses'): void {
  const headers = [
    'Date',
    'Title',
    'Category',
    'Amount (INR)',
    'Payment Mode',
    'District',
    'Branch Code',
    'Reference No.',
    'Submitted By',
    'Username',
    'Status',
    'Reviewed By',
    'Reviewed Date',
    'Review Note',
    'Description',
  ];

  const rows = records.map((r) => [
    r.expenseDate,
    r.title,
    EXPENSE_CATEGORY_LABELS[r.category] || r.category,
    roundCurrency(Number(r.amount || 0)).toFixed(2),
    EXPENSE_PAYMENT_MODE_LABELS[r.paymentMode] || r.paymentMode,
    r.district || '',
    r.branchCode || '',
    r.referenceNo || '',
    r.submittedByName || '',
    r.submittedByUsername || '',
    EXPENSE_STATUS_LABELS[r.status] || r.status,
    r.reviewedBy || '',
    r.reviewedAt || '',
    r.reviewNote || '',
    r.description || '',
  ]);

  const csvContent = [headers, ...rows]
    .map((row) => row.map(csvEscape).join(','))
    .join('\r\n');

  const blob = new Blob([`\uFEFF${csvContent}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `${filenamePrefix}-${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
