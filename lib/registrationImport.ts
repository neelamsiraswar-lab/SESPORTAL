import { parseCsvText, MAX_IMPORT_ROWS } from '@/lib/purchaseImport';
import { type BranchRecord, normalizeBranchCode } from '@/lib/branchDirectory';
import { RAJASTHAN_DISTRICTS } from '@/lib/rajasthanDistricts';
import {
  calculateTaxBreakdown,
  DEFAULT_SALE_RECIPIENT_GSTIN,
  DEFAULT_SALE_RECIPIENT_NAME,
  FIELD_CONSTRAINTS,
  type PaymentStatus,
  type RegistrationFormState,
  type RegistrationStatus,
  roundCurrency,
  type TaxMode,
  validateRegistrationForm,
} from '@/lib/registrationSchema';

export { MAX_IMPORT_ROWS };

export interface ParsedRegistrationPayload {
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
  gstRate: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalValue: number;
  status: RegistrationStatus;
  paymentStatus: PaymentStatus;
  paidAmount: number;
  remainingAmount: number;
  lastPaymentDate?: string;
}

export interface ParsedRegistrationImportRow {
  rowNumber: number; // 1-based CSV data row (excluding header)
  payload: ParsedRegistrationPayload | null;
  previewDate: string;
  previewBillNo: string;
  previewBranchCode: string;
  previewBranchName: string;
  previewDistrict: string;
  previewWork: string;
  previewTotal: number;
  previewPaymentStatus: PaymentStatus;
  previewStatus: RegistrationStatus;
  autoFilledFromBranchDirectory: boolean;
  errors: string[];
  isDuplicate: boolean;
  duplicateReason?: string;
}

type ImportColumnKey =
  | keyof RegistrationFormState
  | 'status'
  | 'paymentStatus'
  | 'paidAmount'
  | 'lastPaymentDate';

const HEADER_ALIASES: Record<ImportColumnKey, string[]> = {
  district: ['district', 'city', 'location'],
  branchCode: ['branchcode', 'brcode', 'bcode', 'code', 'sol', 'solid'],
  branchName: ['branchname', 'brname', 'branch', 'officename', 'site'],
  rbo: ['rbo', 'region', 'regionaloffice', 'regionalbusinessoffice'],
  recipientName: ['recipientname', 'recipient', 'partyname', 'customername', 'buyername', 'billedto', 'clientname'],
  recipientGstin: ['recipientgstin', 'gstno', 'gstnumber', 'gstin', 'buyergstin', 'customergstin', 'partygstin'],
  billNo: ['billno', 'invoiceno', 'billnumber', 'invoicenumber', 'invno', 'bill'],
  invoiceDate: ['invoicedate', 'billdate', 'invdate', 'date'],
  challanDate: ['challandate', 'chdate', 'deliverydate', 'dcdate'],
  work: ['work', 'worktype', 'category', 'description', 'itemdescription', 'particulars', 'service'],
  taxMode: ['taxmode', 'gstmode', 'supplytype'],
  gstRate: ['gstrate', 'gstratepercent', 'gstpercent', 'taxrate', 'rate', 'gst'],
  taxableValue: ['taxablevalue', 'taxable', 'taxableamount', 'baseamount', 'amount'],
  cgst: ['cgst', 'cgstamount'],
  sgst: ['sgst', 'sgstamount'],
  igst: ['igst', 'igstamount'],
  status: ['status', 'billstatus', 'recordstatus'],
  paymentStatus: ['paymentstatus', 'paystatus', 'settlementstatus'],
  paidAmount: ['paidamount', 'paid', 'amountpaid', 'settledamount'],
  lastPaymentDate: ['lastpaymentdate', 'paymentdate', 'paiddate', 'settleddate'],
};

const DISTRICT_LOOKUP = new Map<string, string>(
  RAJASTHAN_DISTRICTS.map((d) => [d.toLowerCase(), d])
);

function normalizeHeaderKey(header: string): string {
  return header.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function resolveFieldForHeader(header: string): ImportColumnKey | null {
  const norm = normalizeHeaderKey(header);
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    if (aliases.includes(norm)) {
      return field as ImportColumnKey;
    }
  }
  return null;
}

function stripFormulaPrefix(val: string): string {
  return val.trim().replace(/^'/, '');
}

function cleanNumberString(raw: string): string {
  if (!raw) return '';
  return raw.replace(/[₹,\s%]/g, '').replace(/^'/, '');
}

function normalizeDateString(raw: string): string {
  const trimmed = stripFormulaPrefix(raw);
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3];
    return `${year}-${month}-${day}`;
  }
  return trimmed;
}

function sanitizeCodeOrBillNo(raw: string): string {
  return stripFormulaPrefix(raw).toUpperCase().replace(/\s+/g, '-');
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

function parseRegistrationStatus(raw: string): RegistrationStatus {
  const norm = raw.trim().toLowerCase();
  if (norm === 'verified' || norm === 'approved') return 'verified';
  if (norm === 'archived') return 'archived';
  return 'submitted';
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

export function parseRegistrationCsv(
  rawText: string,
  existingBillNos: Set<string>,
  branches: BranchRecord[]
): {
  rows: ParsedRegistrationImportRow[];
  missingRequiredHeaders: string[];
  headerError?: string;
} {
  const matrix = parseCsvText(rawText);
  if (matrix.length < 2) {
    return {
      rows: [],
      missingRequiredHeaders: [],
      headerError:
        'The CSV file must include a header row and at least one registration bill row.',
    };
  }

  const headerRow = matrix[0];
  const columnMap = new Map<ImportColumnKey, number>();
  headerRow.forEach((col, idx) => {
    const field = resolveFieldForHeader(col);
    if (field && !columnMap.has(field)) {
      columnMap.set(field, idx);
    }
  });

  const requiredCols: { key: ImportColumnKey; label: string }[] = [
    { key: 'branchCode', label: 'Branch Code' },
    { key: 'billNo', label: 'Bill No.' },
    { key: 'invoiceDate', label: 'Invoice Date' },
    { key: 'work', label: 'Work' },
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
      headerError: `A maximum of ${MAX_IMPORT_ROWS} registration bills can be imported at once. Your file contains ${dataRows.length} rows.`,
    };
  }

  const branchLookup = new Map<string, BranchRecord>();
  for (const b of branches) {
    branchLookup.set(normalizeBranchCode(b.branchCode), b);
  }

  const seenInFile = new Map<string, number>();

  const rows: ParsedRegistrationImportRow[] = dataRows.map((cells, idx) => {
    const rowNumber = idx + 1;
    const get = (key: ImportColumnKey): string => {
      const colIdx = columnMap.get(key);
      if (colIdx === undefined) return '';
      return cells[colIdx] ?? '';
    };

    const rawBranchCode = sanitizeCodeOrBillNo(get('branchCode')).slice(
      0,
      FIELD_CONSTRAINTS.branchCode.maxLength
    );
    const matchedBranch = rawBranchCode
      ? branchLookup.get(normalizeBranchCode(rawBranchCode))
      : undefined;

    const rawDistrict = stripFormulaPrefix(get('district'));
    const rawBranchName = stripFormulaPrefix(get('branchName'));
    const rawRbo = stripFormulaPrefix(get('rbo'));

    const autoFilledFromBranchDirectory = Boolean(
      matchedBranch && (!rawDistrict || !rawBranchName || !rawRbo)
    );

    const districtCandidate = rawDistrict || matchedBranch?.district || '';
    const canonicalDistrict =
      DISTRICT_LOOKUP.get(districtCandidate.trim().toLowerCase()) ?? districtCandidate;
    const branchName = (rawBranchName || matchedBranch?.branchName || '').slice(
      0,
      FIELD_CONSTRAINTS.branchName.maxLength
    );
    const rbo = (rawRbo || matchedBranch?.rbo || '').slice(
      0,
      FIELD_CONSTRAINTS.rbo.maxLength
    );
    const recipientName = (
      stripFormulaPrefix(get('recipientName')) || DEFAULT_SALE_RECIPIENT_NAME
    ).slice(0, FIELD_CONSTRAINTS.recipientName.maxLength);
    const recipientGstin = (
      stripFormulaPrefix(get('recipientGstin')).toUpperCase().replace(/\s+/g, '') ||
      DEFAULT_SALE_RECIPIENT_GSTIN
    ).slice(0, FIELD_CONSTRAINTS.recipientGstin.maxLength);

    const rawBillNo = sanitizeCodeOrBillNo(get('billNo')).slice(
      0,
      FIELD_CONSTRAINTS.billNo.maxLength
    );
    const invoiceDate = normalizeDateString(get('invoiceDate'));
    const rawChallanDate = normalizeDateString(get('challanDate'));
    const challanDate = rawChallanDate || invoiceDate;
    const work = stripFormulaPrefix(get('work')).slice(
      0,
      FIELD_CONSTRAINTS.work.maxLength
    );

    const rawTaxable = cleanNumberString(get('taxableValue'));
    const rawGstRate = cleanNumberString(get('gstRate'));
    const rawCgst = cleanNumberString(get('cgst'));
    const rawSgst = cleanNumberString(get('sgst'));
    const rawIgst = cleanNumberString(get('igst'));
    const rawPaid = cleanNumberString(get('paidAmount'));
    const rawLastPaymentDate = normalizeDateString(get('lastPaymentDate'));

    const hasExplicitTaxAmounts =
      (rawCgst !== '' && Number(rawCgst) > 0) ||
      (rawSgst !== '' && Number(rawSgst) > 0) ||
      (rawIgst !== '' && Number(rawIgst) > 0);

    const taxMode = parseTaxMode(get('taxMode'), hasExplicitTaxAmounts && rawGstRate === '');
    const status = parseRegistrationStatus(get('status'));
    const parsedPaymentStatus = parsePaymentStatus(get('paymentStatus'));

    const formState: RegistrationFormState = {
      district: canonicalDistrict,
      branchCode: rawBranchCode,
      branchName,
      rbo,
      recipientName,
      recipientGstin,
      billNo: rawBillNo,
      invoiceDate,
      challanDate,
      work,
      taxMode,
      gstRate: rawGstRate !== '' ? rawGstRate : taxMode === 'manual' ? '0' : '18',
      taxableValue: rawTaxable,
      cgst: rawCgst !== '' ? rawCgst : '0',
      sgst: rawSgst !== '' ? rawSgst : '0',
      igst: rawIgst !== '' ? rawIgst : '0',
    };

    const validationErrors = validateRegistrationForm(formState);
    const errorMessages = Object.values(validationErrors).filter(
      (msg): msg is string => Boolean(msg)
    );

    if (
      !canonicalDistrict &&
      !errorMessages.some((m) => m.toLowerCase().includes('district'))
    ) {
      errorMessages.push(
        'District is required (include a District column or save this Branch Code first).'
      );
    }

    const calc = calculateTaxBreakdown(formState);

    let paymentStatus: PaymentStatus = parsedPaymentStatus;
    let paidAmount = 0;
    let remainingAmount = calc.totalValue;

    if (parsedPaymentStatus === 'paid') {
      paidAmount = calc.totalValue;
      remainingAmount = 0;
    } else if (parsedPaymentStatus === 'partial' || (rawPaid !== '' && Number(rawPaid) > 0)) {
      const parsedPaid = Number(rawPaid);
      if (!Number.isFinite(parsedPaid) || parsedPaid < 0) {
        errorMessages.push('Paid amount must be a valid non-negative number.');
      } else if (parsedPaid > calc.totalValue + 0.02) {
        errorMessages.push('Paid amount cannot exceed total bill value.');
      } else {
        paidAmount = roundCurrency(Math.min(calc.totalValue, parsedPaid));
        remainingAmount = roundCurrency(Math.max(0, calc.totalValue - paidAmount));
        if (remainingAmount <= 0.01 && calc.totalValue > 0) {
          paymentStatus = 'paid';
          paidAmount = calc.totalValue;
          remainingAmount = 0;
        } else if (paidAmount > 0.01) {
          paymentStatus = 'partial';
        } else {
          paymentStatus = 'pending';
        }
      }
    }

    let validLastPaymentDate: string | undefined;
    if (rawLastPaymentDate) {
      if (FIELD_CONSTRAINTS.date.pattern.test(rawLastPaymentDate)) {
        validLastPaymentDate = rawLastPaymentDate;
      } else {
        errorMessages.push('Last payment date must be YYYY-MM-DD or DD/MM/YYYY.');
      }
    }

    let isDuplicate = false;
    let duplicateReason: string | undefined;
    const billKey = formState.billNo.trim().toUpperCase();
    if (billKey) {
      if (existingBillNos.has(billKey)) {
        isDuplicate = true;
        duplicateReason = 'Already exists in Registration Ledger';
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
        previewDate: invoiceDate || '—',
        previewBillNo: formState.billNo || '—',
        previewBranchCode: formState.branchCode || '—',
        previewBranchName: formState.branchName || '—',
        previewDistrict: formState.district || '—',
        previewWork: formState.work || '—',
        previewTotal: roundCurrency(calc.totalValue),
        previewPaymentStatus: paymentStatus,
        previewStatus: status,
        autoFilledFromBranchDirectory,
        errors: errorMessages,
        isDuplicate,
        duplicateReason,
      };
    }

    return {
      rowNumber,
      payload: {
        district: formState.district.trim(),
        branchCode: formState.branchCode.trim().toUpperCase(),
        branchName: formState.branchName.trim(),
        rbo: formState.rbo.trim(),
        recipientName: formState.recipientName.trim(),
        recipientGstin: formState.recipientGstin.trim().toUpperCase(),
        billNo: formState.billNo.trim().toUpperCase(),
        invoiceDate: formState.invoiceDate.trim(),
        challanDate: formState.challanDate.trim(),
        work: formState.work.trim(),
        taxMode: formState.taxMode,
        gstRate: calc.gstRate,
        taxableValue: calc.taxableValue,
        cgst: calc.cgst,
        sgst: calc.sgst,
        igst: calc.igst,
        totalValue: calc.totalValue,
        status,
        paymentStatus,
        paidAmount,
        remainingAmount,
        ...(validLastPaymentDate ? { lastPaymentDate: validLastPaymentDate } : {}),
      },
      previewDate: formState.invoiceDate.trim(),
      previewBillNo: formState.billNo.trim().toUpperCase(),
      previewBranchCode: formState.branchCode.trim().toUpperCase(),
      previewBranchName: formState.branchName.trim(),
      previewDistrict: formState.district.trim(),
      previewWork: formState.work.trim(),
      previewTotal: calc.totalValue,
      previewPaymentStatus: paymentStatus,
      previewStatus: status,
      autoFilledFromBranchDirectory,
      errors: [],
      isDuplicate,
      duplicateReason,
    };
  });

  return { rows, missingRequiredHeaders: [] };
}

export function downloadRegistrationImportTemplate(): void {
  const headers = [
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
    'STATUS',
    'PAYMENT STATUS',
    'PAID AMOUNT',
    'LAST PAYMENT DATE',
  ];

  const sampleRows = [
    [
      'Jaipur',
      '00656',
      'Jaipur',
      'Sanganeri Gate Jaipur',
      'RAJASTHAN GRAMIN BANK',
      '08AAMAR4795G1ZV',
      'SES/2026-27/101',
      '29/12/2026',
      '29/12/2026',
      'CCTV',
      'intra',
      '18',
      '15000',
      '',
      '',
      '',
      'submitted',
      'pending',
      '0',
      '',
    ],
    [
      'Jodhpur',
      '01234',
      'Jodhpur',
      'Paota Circle Jodhpur',
      'RAJASTHAN GRAMIN BANK',
      '08AAMAR4795G1ZV',
      'SES/2026-27/102',
      '28/12/2026',
      '28/12/2026',
      'ALARM',
      'intra',
      '18',
      '10000',
      '',
      '',
      '',
      'verified',
      'partial',
      '5000',
      '29/12/2026',
    ],
    [
      'Udaipur',
      '04567',
      'Udaipur',
      'Fatehpura Branch Udaipur',
      'RAJASTHAN GRAMIN BANK',
      '08AAMAR4795G1ZV',
      'SES/2026-27/103',
      '27/12/2026',
      '27/12/2026',
      'FIRE EXIT',
      'inter',
      '18',
      '12000',
      '',
      '',
      '',
      'verified',
      'paid',
      '14160',
      '28/12/2026',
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
  link.download = 'registration-bill-import-template.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
