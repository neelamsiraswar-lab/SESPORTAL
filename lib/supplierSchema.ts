import type { Timestamp } from 'firebase/firestore';
import { type PurchaseRecord } from '@/lib/purchaseSchema';
import { roundCurrency } from '@/lib/registrationSchema';

export type SupplierSource = 'manual' | 'purchase_sync';

export const SUPPLIER_CONSTRAINTS = {
  name: { minLength: 2, maxLength: 150 },
  gstin: { maxLength: 15, pattern: /^[a-zA-Z0-9]*$/ },
  phone: { maxLength: 20, pattern: /^[0-9+\-\s()]*$/ },
  email: { maxLength: 120 },
  district: { maxLength: 100, pattern: /^[a-zA-Z0-9\s\-.,/&()]*$/ },
  address: { maxLength: 300 },
  notes: { maxLength: 300 },
} as const;

export interface SupplierRecord {
  id: string;
  name: string;
  gstin: string;
  phone: string;
  email: string;
  district: string;
  address: string;
  notes: string;
  source: SupplierSource;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface SupplierFormState {
  name: string;
  gstin: string;
  phone: string;
  email: string;
  district: string;
  address: string;
  notes: string;
}

export type SupplierValidationErrors = Partial<Record<keyof SupplierFormState, string>>;

export interface SupplierPurchaseStats {
  invoiceCount: number;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  lastPurchaseDate: string;
  latestGstin: string;
  latestDistrict: string;
}

export interface CombinedSupplierRow {
  key: string;
  id: string | null; // null if only derived from purchase invoices and not yet saved to /suppliers
  name: string;
  gstin: string;
  phone: string;
  email: string;
  district: string;
  address: string;
  notes: string;
  source: SupplierSource;
  saved: boolean;
  savedRecord: SupplierRecord | null;
  stats: SupplierPurchaseStats;
}

export function createInitialSupplierForm(defaults?: Partial<SupplierFormState>): SupplierFormState {
  return {
    name: defaults?.name ?? '',
    gstin: defaults?.gstin ?? '',
    phone: defaults?.phone ?? '',
    email: defaults?.email ?? '',
    district: defaults?.district ?? '',
    address: defaults?.address ?? '',
    notes: defaults?.notes ?? '',
  };
}

export function normalizeSupplierName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Deterministic, Firestore-safe ID matching ^[a-zA-Z0-9_\-]+$ (length <= 128).
 * Guarantees saving or syncing the same supplier name maps to the same document.
 */
export function supplierDocId(name: string): string {
  const normalized = normalizeSupplierName(name);
  // FNV-1a 32-bit hash for collision resistance when punctuation differs
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i += 1) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  const slug = normalized
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'vendor';
  return `sup_${slug}_${hex}`;
}

export function validateSupplierForm(state: SupplierFormState): SupplierValidationErrors {
  const errors: SupplierValidationErrors = {};

  const name = state.name.trim();
  if (!name) {
    errors.name = 'Supplier name is required.';
  } else if (name.length < SUPPLIER_CONSTRAINTS.name.minLength) {
    errors.name = `Supplier name must be at least ${SUPPLIER_CONSTRAINTS.name.minLength} characters.`;
  } else if (name.length > SUPPLIER_CONSTRAINTS.name.maxLength) {
    errors.name = `Supplier name must be at most ${SUPPLIER_CONSTRAINTS.name.maxLength} characters.`;
  }

  const gstin = state.gstin.trim().toUpperCase();
  if (gstin.length > SUPPLIER_CONSTRAINTS.gstin.maxLength) {
    errors.gstin = 'GSTIN must be at most 15 characters.';
  } else if (gstin && !SUPPLIER_CONSTRAINTS.gstin.pattern.test(gstin)) {
    errors.gstin = 'GSTIN may contain only letters and numbers.';
  }

  const phone = state.phone.trim();
  if (phone.length > SUPPLIER_CONSTRAINTS.phone.maxLength) {
    errors.phone = `Phone must be at most ${SUPPLIER_CONSTRAINTS.phone.maxLength} characters.`;
  } else if (phone && !SUPPLIER_CONSTRAINTS.phone.pattern.test(phone)) {
    errors.phone = 'Use only digits, spaces, +, -, or parentheses.';
  }

  const email = state.email.trim();
  if (email.length > SUPPLIER_CONSTRAINTS.email.maxLength) {
    errors.email = `Email must be at most ${SUPPLIER_CONSTRAINTS.email.maxLength} characters.`;
  } else if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Enter a valid email address.';
  }

  const district = state.district.trim();
  if (district.length > SUPPLIER_CONSTRAINTS.district.maxLength) {
    errors.district = `District must be at most ${SUPPLIER_CONSTRAINTS.district.maxLength} characters.`;
  } else if (district && !SUPPLIER_CONSTRAINTS.district.pattern.test(district)) {
    errors.district = 'Contains unsupported characters.';
  }

  if (state.address.trim().length > SUPPLIER_CONSTRAINTS.address.maxLength) {
    errors.address = `Address must be at most ${SUPPLIER_CONSTRAINTS.address.maxLength} characters.`;
  }

  if (state.notes.trim().length > SUPPLIER_CONSTRAINTS.notes.maxLength) {
    errors.notes = `Notes must be at most ${SUPPLIER_CONSTRAINTS.notes.maxLength} characters.`;
  }

  return errors;
}

export function buildCombinedSuppliers(
  suppliers: SupplierRecord[],
  purchases: PurchaseRecord[]
): CombinedSupplierRow[] {
  const statsMap = new Map<string, { displayName: string; stats: SupplierPurchaseStats }>();

  for (const p of purchases) {
    const key = normalizeSupplierName(p.vendorName || '');
    if (!key) continue;
    const existing = statsMap.get(key);
    const pDate = p.purchaseDate || '';
    if (!existing) {
      statsMap.set(key, {
        displayName: p.vendorName.trim(),
        stats: {
          invoiceCount: 1,
          totalAmount: p.totalValue || 0,
          paidAmount: p.paidAmount || 0,
          remainingAmount: p.remainingAmount || 0,
          lastPurchaseDate: pDate,
          latestGstin: (p.vendorGstin || '').trim().toUpperCase(),
          latestDistrict: (p.district || '').trim(),
        },
      });
    } else {
      existing.stats.invoiceCount += 1;
      existing.stats.totalAmount += p.totalValue || 0;
      existing.stats.paidAmount += p.paidAmount || 0;
      existing.stats.remainingAmount += p.remainingAmount || 0;
      if (pDate >= existing.stats.lastPurchaseDate) {
        existing.stats.lastPurchaseDate = pDate;
        if (p.vendorGstin?.trim()) {
          existing.stats.latestGstin = p.vendorGstin.trim().toUpperCase();
        }
        if (p.district?.trim()) {
          existing.stats.latestDistrict = p.district.trim();
        }
      } else {
        if (!existing.stats.latestGstin && p.vendorGstin?.trim()) {
          existing.stats.latestGstin = p.vendorGstin.trim().toUpperCase();
        }
        if (!existing.stats.latestDistrict && p.district?.trim()) {
          existing.stats.latestDistrict = p.district.trim();
        }
      }
    }
  }

  const rows: CombinedSupplierRow[] = [];
  const handledKeys = new Set<string>();

  for (const sup of suppliers) {
    const key = normalizeSupplierName(sup.name);
    if (!key || handledKeys.has(key)) continue;
    handledKeys.add(key);
    const statEntry = statsMap.get(key);
    const stats: SupplierPurchaseStats = statEntry
      ? {
          invoiceCount: statEntry.stats.invoiceCount,
          totalAmount: roundCurrency(statEntry.stats.totalAmount),
          paidAmount: roundCurrency(statEntry.stats.paidAmount),
          remainingAmount: roundCurrency(statEntry.stats.remainingAmount),
          lastPurchaseDate: statEntry.stats.lastPurchaseDate,
          latestGstin: statEntry.stats.latestGstin,
          latestDistrict: statEntry.stats.latestDistrict,
        }
      : {
          invoiceCount: 0,
          totalAmount: 0,
          paidAmount: 0,
          remainingAmount: 0,
          lastPurchaseDate: '',
          latestGstin: '',
          latestDistrict: '',
        };

    rows.push({
      key,
      id: sup.id,
      name: sup.name,
      gstin: sup.gstin || stats.latestGstin,
      phone: sup.phone || '',
      email: sup.email || '',
      district: sup.district || stats.latestDistrict,
      address: sup.address || '',
      notes: sup.notes || '',
      source: sup.source,
      saved: true,
      savedRecord: sup,
      stats,
    });
  }

  // Append suppliers auto-fetched from purchase invoices that aren't saved in /suppliers yet
  for (const [key, entry] of statsMap.entries()) {
    if (handledKeys.has(key)) continue;
    handledKeys.add(key);
    rows.push({
      key,
      id: null,
      name: entry.displayName,
      gstin: entry.stats.latestGstin,
      phone: '',
      email: '',
      district: entry.stats.latestDistrict,
      address: '',
      notes: '',
      source: 'purchase_sync',
      saved: false,
      savedRecord: null,
      stats: {
        invoiceCount: entry.stats.invoiceCount,
        totalAmount: roundCurrency(entry.stats.totalAmount),
        paidAmount: roundCurrency(entry.stats.paidAmount),
        remainingAmount: roundCurrency(entry.stats.remainingAmount),
        lastPurchaseDate: entry.stats.lastPurchaseDate,
        latestGstin: entry.stats.latestGstin,
        latestDistrict: entry.stats.latestDistrict,
      },
    });
  }

  return rows;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  const formulaSafe = /^[=+\-@]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export function exportSuppliersToCsv(
  rows: CombinedSupplierRow[],
  filenamePrefix = 'admin-ses-portal-suppliers'
): void {
  const headers = [
    '#',
    'SUPPLIER NAME',
    'GSTIN',
    'PHONE',
    'EMAIL',
    'DISTRICT',
    'ADDRESS',
    'SOURCE',
    'PURCHASE BILLS',
    'TOTAL PURCHASED',
    'PAID AMOUNT',
    'DUE AMOUNT',
    'LAST PURCHASE DATE',
    'NOTES',
  ];

  const csvRows = rows.map((r, idx) => [
    String(idx + 1),
    r.name,
    r.gstin || '',
    r.phone || '',
    r.email || '',
    r.district || '',
    r.address || '',
    r.saved ? (r.source === 'purchase_sync' ? 'SYNCED' : 'MANUAL') : 'FROM PURCHASES',
    String(r.stats.invoiceCount),
    r.stats.totalAmount.toFixed(2),
    r.stats.paidAmount.toFixed(2),
    r.stats.remainingAmount.toFixed(2),
    r.stats.lastPurchaseDate || '',
    r.notes || '',
  ]);

  const content = [
    headers.map(escapeCsvCell).join(','),
    ...csvRows.map((row) => row.map(escapeCsvCell).join(',')),
  ].join('\r\n');

  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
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
