import { type PaymentStatus, roundCurrency, type TaxMode } from '@/lib/registrationSchema';
import {
  calculatePurchaseTotals,
  PURCHASE_CONSTRAINTS,
  type PurchaseFormState,
  type RoundOffMode,
  validatePurchaseForm,
} from '@/lib/purchaseSchema';

export const MAX_IMPORT_ROWS = 200;

export interface ParsedPurchasePayload {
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
  roundOff: number;
  roundOffMode: RoundOffMode;
  totalValue: number;
  paymentStatus: PaymentStatus;
  paidAmount: number;
  remainingAmount: number;
  notes: string;
}

export interface ParsedPurchaseImportRow {
  rowNumber: number; // 1-based CSV data row (excluding header)
  payload: ParsedPurchasePayload | null;
  previewVendor: string;
  previewBillNo: string;
  previewDate: string;
  previewTotal: number;
  previewStatus: PaymentStatus;
  errors: string[];
  isDuplicate: boolean;
  duplicateReason?: string;
}

/**
 * RFC 4180 CSV parser supporting quoted fields, escaped quotes, embedded newlines,
 * and leading UTF-8 BOM stripping.
 */
export function parseCsvText(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      if (row.some((cell) => cell.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((cell) => cell.length > 0)) rows.push(row);

  return rows;
}

function normalizeHeaderKey(header: string): string {
  return header
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const HEADER_ALIASES: Record<keyof PurchaseFormState | 'ignore', string[]> = {
  vendorName: ['vendorname', 'vendor', 'supplier', 'suppliername', 'party', 'partyname'],
  vendorGstin: ['vendorgstin', 'gstin', 'suppliergstin', 'gstno', 'gstnumber'],
  billNo: ['billno', 'invoiceno', 'billnumber', 'invoicenumber', 'invno', 'bill'],
  purchaseDate: ['purchasedate', 'invoicedate', 'billdate', 'date'],
  district: ['district', 'city', 'location'],
  itemDescription: [
    'itemdescription',
    'description',
    'item',
    'items',
    'particulars',
    'work',
    'material',
  ],
  taxMode: ['taxmode', 'gstmode', 'supplytype'],
  gstRate: ['gstrate', 'gstratepercent', 'gstpercent', 'taxrate', 'rate'],
  taxableValue: ['taxablevalue', 'taxable', 'taxableamount', 'baseamount', 'amount'],
  cgst: ['cgst', 'cgstamount'],
  sgst: ['sgst', 'sgstamount'],
  igst: ['igst', 'igstamount'],
  roundOffMode: ['roundoffmode', 'roundingmode', 'roundmode'],
  roundOff: ['roundoff', 'rounding', 'roundoffamount', 'ro'],
  paymentStatus: ['paymentstatus', 'status', 'paystatus'],
  paidAmount: ['paidamount', 'paid', 'amountpaid'],
  notes: ['notes', 'note', 'remarks', 'remark'],
  ignore: [],
};

function resolveFieldForHeader(header: string): keyof PurchaseFormState | null {
  const norm = normalizeHeaderKey(header);
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    if (field === 'ignore') continue;
    if (aliases.includes(norm)) {
      return field as keyof PurchaseFormState;
    }
  }
  return null;
}

function cleanNumberString(raw: string): string {
  if (!raw) return '';
  return raw.replace(/[₹,\s%]/g, '').replace(/^'/, '');
}

function normalizeDateString(raw: string): string {
  const trimmed = raw.trim().replace(/^'/, '');
  if (!trimmed) return '';
  // Already YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  // DD-MM-YYYY or DD/MM/YYYY
  const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3];
    return `${year}-${month}-${day}`;
  }
  return trimmed;
}

function stripFormulaPrefix(val: string): string {
  return val.trim().replace(/^'/, '');
}

function sanitizeBillNo(val: string): string {
  return stripFormulaPrefix(val)
    .toUpperCase()
    .replace(/\s+/g, '-');
}

function parseTaxMode(raw: string, hasManualTaxes: boolean): TaxMode {
  const norm = raw.trim().toLowerCase();
  if (norm === 'inter' || norm === 'interstate' || norm === 'inter-state' || norm === 'igst') {
    return 'inter';
  }
  if (norm === 'manual') return 'manual';
  if (norm === 'intra' || norm === 'intrastate' || norm === 'intra-state' || norm === 'cgst+sgst') {
    return 'intra';
  }
  return hasManualTaxes ? 'manual' : 'intra';
}

function parsePaymentStatus(raw: string): PaymentStatus {
  const norm = raw.trim().toLowerCase();
  if (norm === 'paid' || norm === 'settled' || norm === 'complete' || norm === 'completed') {
    return 'paid';
  }
  if (norm === 'partial' || norm === 'partially paid' || norm === 'part') {
    return 'partial';
  }
  return 'pending';
}

export function parsePurchaseCsv(
  rawText: string,
  existingBillNos: Set<string>
): {
  rows: ParsedPurchaseImportRow[];
  missingRequiredHeaders: string[];
  headerError?: string;
} {
  const matrix = parseCsvText(rawText);
  if (matrix.length < 2) {
    return {
      rows: [],
      missingRequiredHeaders: [],
      headerError:
        'The CSV file must include a header row and at least one purchase data row.',
    };
  }

  const headerRow = matrix[0];
  const columnMap = new Map<keyof PurchaseFormState, number>();
  headerRow.forEach((col, idx) => {
    const field = resolveFieldForHeader(col);
    if (field && !columnMap.has(field)) {
      columnMap.set(field, idx);
    }
  });

  const requiredCols: { key: keyof PurchaseFormState; label: string }[] = [
    { key: 'vendorName', label: 'Vendor Name' },
    { key: 'billNo', label: 'Bill No.' },
    { key: 'purchaseDate', label: 'Purchase Date' },
    { key: 'itemDescription', label: 'Item Description' },
    { key: 'taxableValue', label: 'Taxable Value' },
  ];

  const missingRequiredHeaders = requiredCols
    .filter((c) => !columnMap.has(c.key))
    .map((c) => c.label);

  if (missingRequiredHeaders.length > 0) {
    return {
      rows: [],
      missingRequiredHeaders,
      headerError: `Missing required column(s): ${missingRequiredHeaders.join(', ')}. Download the sample template to match the expected headers.`,
    };
  }

  const dataRows = matrix.slice(1);
  if (dataRows.length > MAX_IMPORT_ROWS) {
    return {
      rows: [],
      missingRequiredHeaders: [],
      headerError: `A maximum of ${MAX_IMPORT_ROWS} purchase rows can be imported at once. Your file contains ${dataRows.length} rows.`,
    };
  }

  const seenInFile = new Map<string, number>();

  const rows: ParsedPurchaseImportRow[] = dataRows.map((cells, idx) => {
    const rowNumber = idx + 1;
    const get = (key: keyof PurchaseFormState): string => {
      const colIdx = columnMap.get(key);
      if (colIdx === undefined) return '';
      return cells[colIdx] ?? '';
    };

    const rawVendor = stripFormulaPrefix(get('vendorName'));
    const rawGstin = stripFormulaPrefix(get('vendorGstin')).toUpperCase();
    const rawBillNo = sanitizeBillNo(get('billNo'));
    const rawDate = normalizeDateString(get('purchaseDate'));
    const rawDistrict = stripFormulaPrefix(get('district'));
    const rawDesc = stripFormulaPrefix(get('itemDescription'));
    const rawNotes = stripFormulaPrefix(get('notes'));

    const rawTaxable = cleanNumberString(get('taxableValue'));
    const rawGstRate = cleanNumberString(get('gstRate'));
    const rawCgst = cleanNumberString(get('cgst'));
    const rawSgst = cleanNumberString(get('sgst'));
    const rawIgst = cleanNumberString(get('igst'));
    const rawRoundOff = cleanNumberString(get('roundOff'));
    const rawRoundOffMode = get('roundOffMode').trim().toLowerCase();
    const rawPaid = cleanNumberString(get('paidAmount'));

    const hasExplicitTaxAmounts =
      (rawCgst !== '' && Number(rawCgst) > 0) ||
      (rawSgst !== '' && Number(rawSgst) > 0) ||
      (rawIgst !== '' && Number(rawIgst) > 0);

    const taxMode = parseTaxMode(get('taxMode'), hasExplicitTaxAmounts && rawGstRate === '');
    const paymentStatus = parsePaymentStatus(get('paymentStatus'));

    let roundOffMode: RoundOffMode = 'none';
    if (rawRoundOffMode === 'auto' || rawRoundOffMode === 'nearest') {
      roundOffMode = 'auto';
    } else if (rawRoundOffMode === 'up' || rawRoundOffMode === 'round+' || rawRoundOffMode === 'roundplus' || rawRoundOffMode === 'ceil') {
      roundOffMode = 'up';
    } else if (rawRoundOffMode === 'manual') {
      roundOffMode = 'manual';
    } else if (rawRoundOff !== '' && Number.isFinite(Number(rawRoundOff)) && Math.abs(Number(rawRoundOff)) >= 0.005) {
      roundOffMode = 'manual';
    }

    const formState: PurchaseFormState = {
      vendorName: rawVendor.slice(0, PURCHASE_CONSTRAINTS.vendorName.maxLength),
      vendorGstin: rawGstin.slice(0, PURCHASE_CONSTRAINTS.vendorGstin.maxLength),
      billNo: rawBillNo.slice(0, PURCHASE_CONSTRAINTS.billNo.maxLength),
      purchaseDate: rawDate,
      district: rawDistrict.slice(0, PURCHASE_CONSTRAINTS.district.maxLength),
      itemDescription: rawDesc.slice(0, PURCHASE_CONSTRAINTS.itemDescription.maxLength),
      taxMode,
      gstRate: rawGstRate !== '' ? rawGstRate : taxMode === 'manual' ? '0' : '18',
      taxableValue: rawTaxable,
      cgst: rawCgst !== '' ? rawCgst : '0',
      sgst: rawSgst !== '' ? rawSgst : '0',
      igst: rawIgst !== '' ? rawIgst : '0',
      roundOffMode,
      roundOff: rawRoundOff !== '' ? rawRoundOff : '0',
      paymentStatus,
      paidAmount:
        paymentStatus === 'paid'
          ? ''
          : paymentStatus === 'partial'
          ? rawPaid
          : '0',
      notes: rawNotes.slice(0, PURCHASE_CONSTRAINTS.notes.maxLength),
    };

    const validationErrors = validatePurchaseForm(formState);
    const errorMessages = Object.values(validationErrors).filter(
      (msg): msg is string => Boolean(msg)
    );

    const calc = calculatePurchaseTotals(formState);

    let isDuplicate = false;
    let duplicateReason: string | undefined;
    const billKey = formState.billNo.trim().toUpperCase();
    if (billKey) {
      if (existingBillNos.has(billKey)) {
        isDuplicate = true;
        duplicateReason = 'Already exists in Purchase Ledger';
      } else if (seenInFile.has(billKey)) {
        isDuplicate = true;
        duplicateReason = `Duplicate of row #${seenInFile.get(billKey)} in file`;
      } else {
        seenInFile.set(billKey, rowNumber);
      }
    }

    if (errorMessages.length > 0) {
      return {
        rowNumber,
        payload: null,
        previewVendor: formState.vendorName || '—',
        previewBillNo: formState.billNo || '—',
        previewDate: formState.purchaseDate || '—',
        previewTotal: roundCurrency(calc.totalValue),
        previewStatus: calc.paymentStatus,
        errors: errorMessages,
        isDuplicate,
        duplicateReason,
      };
    }

    return {
      rowNumber,
      payload: {
        vendorName: formState.vendorName.trim(),
        vendorGstin: formState.vendorGstin.trim().toUpperCase(),
        billNo: formState.billNo.trim().toUpperCase(),
        purchaseDate: formState.purchaseDate.trim(),
        district: formState.district.trim(),
        itemDescription: formState.itemDescription.trim(),
        taxMode: formState.taxMode,
        gstRate: calc.gstRate,
        taxableValue: calc.taxableValue,
        cgst: calc.cgst,
        sgst: calc.sgst,
        igst: calc.igst,
        roundOff: calc.roundOff,
        roundOffMode: calc.roundOffMode,
        totalValue: calc.totalValue,
        paymentStatus: calc.paymentStatus,
        paidAmount: calc.paidAmount,
        remainingAmount: calc.remainingAmount,
        notes: formState.notes.trim(),
      },
      previewVendor: formState.vendorName.trim(),
      previewBillNo: formState.billNo.trim().toUpperCase(),
      previewDate: formState.purchaseDate.trim(),
      previewTotal: calc.totalValue,
      previewStatus: calc.paymentStatus,
      errors: [],
      isDuplicate,
      duplicateReason,
    };
  });

  return { rows, missingRequiredHeaders: [] };
}

export function downloadPurchaseImportTemplate(): void {
  const headers = [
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
    'PAYMENT STATUS',
    'PAID AMOUNT',
    'NOTES',
  ];

  const sampleRows = [
    [
      '2026-12-29',
      'PUR-2026/101',
      'Rajasthan Security Systems Pvt Ltd',
      '08AABCR1234F1Z5',
      'Jaipur',
      'CCTV cameras, DVR and CAT6 cable',
      'intra',
      '18',
      '25000',
      '',
      '',
      '',
      'pending',
      '0',
      'Sample intra-state purchase',
    ],
    [
      '2026-12-28',
      'PUR-2026/102',
      'Shree Fire Safety Traders',
      '08BBECS5678G1Z2',
      'Jodhpur',
      'Fire exit signage and emergency lights',
      'intra',
      '18',
      '12000',
      '',
      '',
      '',
      'partial',
      '5000',
      'Advance paid via UPI',
    ],
    [
      '2026-12-27',
      'PUR-2026/103',
      'Delhi Electronics Corp',
      '07CCDEF9012H1Z8',
      'Udaipur',
      'Alarm control panels',
      'inter',
      '18',
      '18000',
      '',
      '',
      '',
      'paid',
      '21240',
      'Settled via NEFT',
    ],
  ];

  const csvEscape = (v: string) =>
    /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;

  const content = [
    headers.map(csvEscape).join(','),
    ...sampleRows.map((row) => row.map(csvEscape).join(',')),
  ].join('\r\n');

  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'purchase-import-template.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
