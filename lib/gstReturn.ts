import { type PurchaseRecord } from '@/lib/purchaseSchema';
import {
  DEFAULT_SALE_RECIPIENT_GSTIN,
  DEFAULT_SALE_RECIPIENT_NAME,
  type RegistrationRecord,
  roundCurrency,
} from '@/lib/registrationSchema';

export const INDIAN_STATE_CODES: Array<{ code: string; name: string }> = [
  { code: '01', name: 'Jammu & Kashmir' },
  { code: '02', name: 'Himachal Pradesh' },
  { code: '03', name: 'Punjab' },
  { code: '04', name: 'Chandigarh' },
  { code: '05', name: 'Uttarakhand' },
  { code: '06', name: 'Haryana' },
  { code: '07', name: 'Delhi' },
  { code: '08', name: 'Rajasthan' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '10', name: 'Bihar' },
  { code: '11', name: 'Sikkim' },
  { code: '12', name: 'Arunachal Pradesh' },
  { code: '13', name: 'Nagaland' },
  { code: '14', name: 'Manipur' },
  { code: '15', name: 'Mizoram' },
  { code: '16', name: 'Tripura' },
  { code: '17', name: 'Meghalaya' },
  { code: '18', name: 'Assam' },
  { code: '19', name: 'West Bengal' },
  { code: '20', name: 'Jharkhand' },
  { code: '21', name: 'Odisha' },
  { code: '22', name: 'Chhattisgarh' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '24', name: 'Gujarat' },
  { code: '26', name: 'Dadra & Nagar Haveli and Daman & Diu' },
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '30', name: 'Goa' },
  { code: '32', name: 'Kerala' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '34', name: 'Puducherry' },
  { code: '36', name: 'Telangana' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '38', name: 'Ladakh' },
];

export const GST_MONTHS = [
  { value: '01', label: 'January' },
  { value: '02', label: 'February' },
  { value: '03', label: 'March' },
  { value: '04', label: 'April' },
  { value: '05', label: 'May' },
  { value: '06', label: 'June' },
  { value: '07', label: 'July' },
  { value: '08', label: 'August' },
  { value: '09', label: 'September' },
  { value: '10', label: 'October' },
  { value: '11', label: 'November' },
  { value: '12', label: 'December' },
] as const;

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export interface GstBusinessProfile {
  gstin: string;
  legalName: string;
  stateCode: string; // e.g. '08' for Rajasthan
  defaultRecipientGstin: string; // Optional B2B client GSTIN (e.g. bank LHO GSTIN)
  classifySalesAs: 'b2b' | 'b2cs';
  defaultHsn: string;
}

export const DEFAULT_GST_PROFILE: GstBusinessProfile = {
  gstin: '',
  legalName: 'SES Portal',
  stateCode: '08',
  defaultRecipientGstin: DEFAULT_SALE_RECIPIENT_GSTIN,
  classifySalesAs: 'b2b',
  defaultHsn: '9985',
};

export function isValidGstin(gstin: string): boolean {
  const clean = gstin.trim().toUpperCase();
  if (!clean) return false;
  return GSTIN_REGEX.test(clean);
}

/** Converts YYYY-MM-DD to official GSTN JSON date format DD-MM-YYYY */
export function isoToGstnDate(iso: string): string {
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/** Formats MMYYYY return period (e.g. month='12', year='2026' -> '122026') */
export function formatReturnPeriod(month: string, year: string): string {
  return `${month.padStart(2, '0')}${year}`;
}

export const GST_QUARTERS = [
  {
    value: 'Q1',
    label: 'Q1 (Apr – Jun)',
    shortMonths: 'Apr, May & Jun',
    months: ['04', '05', '06'],
    endMonth: '06',
    yearOffset: 0,
  },
  {
    value: 'Q2',
    label: 'Q2 (Jul – Sep)',
    shortMonths: 'Jul, Aug & Sep',
    months: ['07', '08', '09'],
    endMonth: '09',
    yearOffset: 0,
  },
  {
    value: 'Q3',
    label: 'Q3 (Oct – Dec)',
    shortMonths: 'Oct, Nov & Dec',
    months: ['10', '11', '12'],
    endMonth: '12',
    yearOffset: 0,
  },
  {
    value: 'Q4',
    label: 'Q4 (Jan – Mar)',
    shortMonths: 'Jan, Feb & Mar',
    months: ['01', '02', '03'],
    endMonth: '03',
    yearOffset: 1,
  },
] as const;

export type GstQuarterKey = (typeof GST_QUARTERS)[number]['value'];

export function getQuarterForMonth(month01to12: string): GstQuarterKey {
  if (month01to12 === '01' || month01to12 === '02' || month01to12 === '03') return 'Q4';
  if (month01to12 === '04' || month01to12 === '05' || month01to12 === '06') return 'Q1';
  if (month01to12 === '07' || month01to12 === '08' || month01to12 === '09') return 'Q2';
  return 'Q3';
}

export function getFinancialYearStart(year: number, month1to12: number): number {
  return month1to12 >= 4 ? year : year - 1;
}

export function formatFinancialYearLabel(fyStartYear: number): string {
  const nextShort = String(fyStartYear + 1).slice(-2);
  return `FY ${fyStartYear}-${nextShort}`;
}

/** GSTN QRMP quarterly filing period (MMYYYY) uses the ending month of the quarter. */
export function formatQuarterReturnPeriod(
  fyStartYear: number,
  quarter: GstQuarterKey
): string {
  const def = GST_QUARTERS.find((q) => q.value === quarter) ?? GST_QUARTERS[0];
  return `${def.endMonth}${fyStartYear + def.yearOffset}`;
}

export function normalizeDateToIso(rawDate: string | undefined | null): string {
  const trimmed = (rawDate || '').trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  const dmy = trimmed.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  return trimmed;
}

/** Checks if an ISO date (YYYY-MM-DD) falls inside the selected Indian FY quarter. */
export function matchesQuarterPeriod(
  isoDate: string,
  fyStartYear: number,
  quarter: GstQuarterKey
): boolean {
  const normalized = normalizeDateToIso(isoDate);
  if (!normalized || normalized.length < 7) return false;
  const def = GST_QUARTERS.find((q) => q.value === quarter) ?? GST_QUARTERS[0];
  const targetYear = String(fyStartYear + def.yearOffset);
  const year = normalized.slice(0, 4);
  const month = normalized.slice(5, 7);
  return year === targetYear && (def.months as readonly string[]).includes(month);
}

/** Filters ISO dates belonging to a specific YYYY-MM month or entire year */
export function matchesReturnPeriod(
  isoDate: string,
  year: string,
  month: string
): boolean {
  const normalized = normalizeDateToIso(isoDate);
  if (!normalized) return false;
  if (month === 'ALL') {
    return normalized.startsWith(`${year}-`);
  }
  return normalized.startsWith(`${year}-${month}-`);
}

function getWorkHsn(work: string, fallbackHsn: string): { hsn: string; desc: string } {
  const upper = (work || '').toUpperCase();
  if (upper.includes('CCTV')) {
    return { hsn: '8525', desc: 'CCTV & Surveillance Systems' };
  }
  if (upper.includes('ALARM')) {
    return { hsn: '8531', desc: 'Security & Alarm Systems' };
  }
  if (upper.includes('FIRE')) {
    return { hsn: '8424', desc: 'Fire Safety & Exit Equipment' };
  }
  return { hsn: fallbackHsn || '9985', desc: 'Security & Support Services' };
}

export interface TaxBucket {
  txval: number;
  iamt: number;
  camt: number;
  samt: number;
  csamt: number;
}

export interface DocIssuedRow {
  num: number;
  from: string;
  to: string;
  totnum: number;
  cancel: number;
  net_issue: number;
}

export interface Gstr1Summary {
  invoiceCount: number;
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  totalTax: number;
  totalValue: number;
  b2bInvoices: RegistrationRecord[];
  b2csGroups: Array<{
    sply_ty: 'INTRA' | 'INTER';
    pos: string;
    rt: number;
    txval: number;
    iamt: number;
    camt: number;
    samt: number;
    csamt: number;
    count: number;
  }>;
  hsnRows: Array<{
    num: number;
    hsn_sc: string;
    desc: string;
    uqc: string;
    qty: number;
    val: number;
    txval: number;
    iamt: number;
    camt: number;
    samt: number;
    csamt: number;
    rt: number;
  }>;
  docIssuedRows: DocIssuedRow[];
  docIssuedTotals: {
    totnum: number;
    cancel: number;
    net_issue: number;
  };
  docIssuedGaps: string[];
  docIssuedDuplicateCount: number;
  docIssuedMissingCount: number;
  jsonPayload: Record<string, unknown>;
}

export interface ItcOffsetSummary {
  payable: { igst: number; cgst: number; sgst: number };
  itcAvailable: { igst: number; cgst: number; sgst: number };
  offsetByIgst: { igst: number; cgst: number; sgst: number };
  offsetByCgst: { igst: number; cgst: number };
  offsetBySgst: { igst: number; sgst: number };
  cashPayable: { igst: number; cgst: number; sgst: number; total: number };
  creditCarryForward: { igst: number; cgst: number; sgst: number; total: number };
}

export interface Gstr3bSummary {
  outwardTaxable: TaxBucket;
  outwardNilExempt: TaxBucket;
  itcWithGstin: TaxBucket;
  itcWithoutGstin: TaxBucket;
  itcTotal: TaxBucket;
  inwardNilExempt: { intra: number; inter: number };
  eligiblePurchaseCount: number;
  missingGstinPurchaseCount: number;
  offset: ItcOffsetSummary;
  jsonPayload: Record<string, unknown>;
}

export interface Gstr2bSummary {
  eligiblePurchases: PurchaseRecord[];
  missingGstinPurchases: PurchaseRecord[];
  totalTaxable: number;
  totalIgst: number;
  totalCgst: number;
  totalSgst: number;
  totalValue: number;
  jsonPayload: Record<string, unknown>;
}

/**
 * Official GST Rule 88A / Section 49 cross-utilization offset logic.
 * 1) IGST ITC -> IGST -> CGST -> SGST
 * 2) CGST ITC -> CGST -> IGST
 * 3) SGST ITC -> SGST -> IGST
 */
export function computeItcOffset(
  payable: { igst: number; cgst: number; sgst: number },
  itc: { igst: number; cgst: number; sgst: number }
): ItcOffsetSummary {
  let remPayIgst = roundCurrency(Math.max(0, payable.igst));
  let remPayCgst = roundCurrency(Math.max(0, payable.cgst));
  let remPaySgst = roundCurrency(Math.max(0, payable.sgst));

  let remItcIgst = roundCurrency(Math.max(0, itc.igst));
  let remItcCgst = roundCurrency(Math.max(0, itc.cgst));
  let remItcSgst = roundCurrency(Math.max(0, itc.sgst));

  // Step 1: Utilize IGST credit
  const igstToIgst = roundCurrency(Math.min(remItcIgst, remPayIgst));
  remItcIgst = roundCurrency(remItcIgst - igstToIgst);
  remPayIgst = roundCurrency(remPayIgst - igstToIgst);

  const igstToCgst = roundCurrency(Math.min(remItcIgst, remPayCgst));
  remItcIgst = roundCurrency(remItcIgst - igstToCgst);
  remPayCgst = roundCurrency(remPayCgst - igstToCgst);

  const igstToSgst = roundCurrency(Math.min(remItcIgst, remPaySgst));
  remItcIgst = roundCurrency(remItcIgst - igstToSgst);
  remPaySgst = roundCurrency(remPaySgst - igstToSgst);

  // Step 2: Utilize CGST credit (CGST first, then IGST; never SGST)
  const cgstToCgst = roundCurrency(Math.min(remItcCgst, remPayCgst));
  remItcCgst = roundCurrency(remItcCgst - cgstToCgst);
  remPayCgst = roundCurrency(remPayCgst - cgstToCgst);

  const cgstToIgst = roundCurrency(Math.min(remItcCgst, remPayIgst));
  remItcCgst = roundCurrency(remItcCgst - cgstToIgst);
  remPayIgst = roundCurrency(remPayIgst - cgstToIgst);

  // Step 3: Utilize SGST credit (SGST first, then IGST; never CGST)
  const sgstToSgst = roundCurrency(Math.min(remItcSgst, remPaySgst));
  remItcSgst = roundCurrency(remItcSgst - sgstToSgst);
  remPaySgst = roundCurrency(remPaySgst - sgstToSgst);

  const sgstToIgst = roundCurrency(Math.min(remItcSgst, remPayIgst));
  remItcSgst = roundCurrency(remItcSgst - sgstToIgst);
  remPayIgst = roundCurrency(remPayIgst - sgstToIgst);

  return {
    payable: {
      igst: roundCurrency(payable.igst),
      cgst: roundCurrency(payable.cgst),
      sgst: roundCurrency(payable.sgst),
    },
    itcAvailable: {
      igst: roundCurrency(itc.igst),
      cgst: roundCurrency(itc.cgst),
      sgst: roundCurrency(itc.sgst),
    },
    offsetByIgst: { igst: igstToIgst, cgst: igstToCgst, sgst: igstToSgst },
    offsetByCgst: { igst: cgstToIgst, cgst: cgstToCgst },
    offsetBySgst: { igst: sgstToIgst, sgst: sgstToSgst },
    cashPayable: {
      igst: remPayIgst,
      cgst: remPayCgst,
      sgst: remPaySgst,
      total: roundCurrency(remPayIgst + remPayCgst + remPaySgst),
    },
    creditCarryForward: {
      igst: remItcIgst,
      cgst: remItcCgst,
      sgst: remItcSgst,
      total: roundCurrency(remItcIgst + remItcCgst + remItcSgst),
    },
  };
}

interface ParsedInvoiceSerial {
  raw: string;
  seriesKey: string;
  seriesLabel: string;
  serial: number | null;
}

const FY_SUFFIX_SERIAL_RE = /^(.*?)(\d+)([\/\-](?:20\d{2}|\d{2})-(?:20\d{2}|\d{2}))$/;
const TRAILING_DIGITS_RE = /^(.*?)(\d+)$/;

function isValidFinancialYearSuffix(suffix: string): boolean {
  const m = suffix.match(/(\d{2,4})-(\d{2,4})$/);
  if (!m) return false;
  const startYr = Number.parseInt(m[1], 10);
  const endYr = Number.parseInt(m[2], 10);
  if (!Number.isFinite(startYr) || !Number.isFinite(endYr)) return false;
  const startTwo = startYr % 100;
  const endTwo = endYr % 100;
  return endTwo === (startTwo + 1) % 100;
}

function parseInvoiceSerial(rawBillNo: string): ParsedInvoiceSerial {
  const raw = rawBillNo.trim();
  const fyMatch = raw.match(FY_SUFFIX_SERIAL_RE);
  if (fyMatch && fyMatch[2].length <= 15 && isValidFinancialYearSuffix(fyMatch[3])) {
    const prefix = fyMatch[1];
    const numStr = fyMatch[2];
    const suffix = fyMatch[3];
    return {
      raw,
      seriesKey: `${prefix.toUpperCase()}\0${suffix.toUpperCase()}`,
      seriesLabel: `${prefix}#${suffix}`,
      serial: Number.parseInt(numStr, 10),
    };
  }

  const trailingMatch = raw.match(TRAILING_DIGITS_RE);
  if (trailingMatch && trailingMatch[2].length <= 15) {
    const prefix = trailingMatch[1];
    const numStr = trailingMatch[2];
    return {
      raw,
      seriesKey: `${prefix.toUpperCase()}\0`,
      seriesLabel: prefix ? `${prefix}#` : '#',
      serial: Number.parseInt(numStr, 10),
    };
  }

  return {
    raw,
    seriesKey: `NONNUM\0${raw.toUpperCase()}`,
    seriesLabel: raw,
    serial: null,
  };
}

function buildDocIssuedDetails(rawBillNos: Array<string | undefined | null>): {
  rows: DocIssuedRow[];
  totals: { totnum: number; cancel: number; net_issue: number };
  gaps: string[];
  duplicateCount: number;
  missingCount: number;
} {
  let missingCount = 0;
  let duplicateCount = 0;
  const seenExact = new Set<string>();
  const seriesMap = new Map<string, { label: string; items: ParsedInvoiceSerial[] }>();

  for (const entry of rawBillNos) {
    const cleaned = (entry || '').trim();
    if (!cleaned) {
      missingCount += 1;
      continue;
    }

    const dedupeKey = cleaned.toUpperCase();
    if (seenExact.has(dedupeKey)) {
      duplicateCount += 1;
      continue;
    }
    seenExact.add(dedupeKey);

    const parsed = parseInvoiceSerial(cleaned);
    const existing = seriesMap.get(parsed.seriesKey);
    if (existing) {
      existing.items.push(parsed);
    } else {
      seriesMap.set(parsed.seriesKey, {
        label: parsed.seriesLabel,
        items: [parsed],
      });
    }
  }

  const rows: DocIssuedRow[] = [];
  const gaps: string[] = [];

  const sortedSeries = Array.from(seriesMap.entries()).sort(([keyA], [keyB]) =>
    keyA.localeCompare(keyB)
  );

  for (const [, group] of sortedSeries) {
    const numericItems = group.items.filter((i) => i.serial !== null);
    const nonNumericItems = group.items.filter((i) => i.serial === null);

    numericItems.sort((a, b) => {
      const diff = (a.serial as number) - (b.serial as number);
      if (diff !== 0) return diff;
      return a.raw.localeCompare(b.raw);
    });

    if (numericItems.length > 0) {
      let rangeStart = numericItems[0];
      let rangeEnd = numericItems[0];
      let count = 1;

      for (let i = 1; i < numericItems.length; i++) {
        const curr = numericItems[i];
        const prevNum = rangeEnd.serial as number;
        const currNum = curr.serial as number;

        if (currNum === prevNum + 1) {
          rangeEnd = curr;
          count += 1;
        } else {
          rows.push({
            num: rows.length + 1,
            from: rangeStart.raw,
            to: rangeEnd.raw,
            totnum: count,
            cancel: 0,
            net_issue: count,
          });

          if (currNum > prevNum + 1) {
            const gapFrom = prevNum + 1;
            const gapTo = currNum - 1;
            const missingQty = gapTo - gapFrom + 1;
            const gapDesc =
              gapFrom === gapTo ? `#${gapFrom}` : `#${gapFrom}–#${gapTo} (${missingQty} numbers)`;
            gaps.push(`Missing in series "${group.label}": ${gapDesc}`);
          } else {
            gaps.push(
              `Duplicate serial #${currNum} in series "${group.label}" (${rangeEnd.raw} and ${curr.raw})`
            );
          }

          rangeStart = curr;
          rangeEnd = curr;
          count = 1;
        }
      }

      rows.push({
        num: rows.length + 1,
        from: rangeStart.raw,
        to: rangeEnd.raw,
        totnum: count,
        cancel: 0,
        net_issue: count,
      });
    }

    for (const item of nonNumericItems) {
      rows.push({
        num: rows.length + 1,
        from: item.raw,
        to: item.raw,
        totnum: 1,
        cancel: 0,
        net_issue: 1,
      });
    }
  }

  const totals = rows.reduce(
    (acc, r) => ({
      totnum: acc.totnum + r.totnum,
      cancel: acc.cancel + r.cancel,
      net_issue: acc.net_issue + r.net_issue,
    }),
    { totnum: 0, cancel: 0, net_issue: 0 }
  );

  return { rows, totals, gaps, duplicateCount, missingCount };
}

export function buildGstr1Summary(
  sales: RegistrationRecord[],
  profile: GstBusinessProfile,
  fp: string
): Gstr1Summary {
  let taxableValue = 0;
  let igst = 0;
  let cgst = 0;
  let sgst = 0;
  let totalValue = 0;

  const sortedSales = [...sales].sort((a, b) => {
    const dCmp = (a.invoiceDate || '').localeCompare(b.invoiceDate || '');
    if (dCmp !== 0) return dCmp;
    return (a.billNo || '').localeCompare(b.billNo || '');
  });

  const defaultRecipientGstin = profile.defaultRecipientGstin.trim().toUpperCase();
  const fallbackB2bGstin =
    profile.classifySalesAs === 'b2b' && isValidGstin(defaultRecipientGstin)
      ? defaultRecipientGstin
      : '';

  const b2bInvoices: RegistrationRecord[] = [];
  const b2bByGstin = new Map<string, RegistrationRecord[]>();
  const b2csMap = new Map<
    string,
    {
      sply_ty: 'INTRA' | 'INTER';
      pos: string;
      rt: number;
      txval: number;
      iamt: number;
      camt: number;
      samt: number;
      csamt: number;
      count: number;
    }
  >();

  const hsnMap = new Map<
    string,
    {
      hsn_sc: string;
      desc: string;
      uqc: string;
      qty: number;
      val: number;
      txval: number;
      iamt: number;
      camt: number;
      samt: number;
      csamt: number;
      rt: number;
    }
  >();

  for (const inv of sortedSales) {
    const tx = inv.taxableValue || 0;
    const i = inv.igst || 0;
    const c = inv.cgst || 0;
    const s = inv.sgst || 0;
    const v = inv.totalValue || 0;
    const rt = Number.isFinite(inv.gstRate) ? roundCurrency(inv.gstRate) : 0;
    const isInter = inv.taxMode === 'inter' || (i > 0 && c === 0 && s === 0);

    taxableValue += tx;
    igst += i;
    cgst += c;
    sgst += s;
    totalValue += v;

    const invGstin = (inv.recipientGstin || '').trim().toUpperCase();
    const resolvedCtin = isValidGstin(invGstin) ? invGstin : fallbackB2bGstin;

    if (resolvedCtin) {
      b2bInvoices.push(inv);
      const bucket = b2bByGstin.get(resolvedCtin);
      if (bucket) {
        bucket.push(inv);
      } else {
        b2bByGstin.set(resolvedCtin, [inv]);
      }
    } else {
      const sply_ty: 'INTRA' | 'INTER' = isInter ? 'INTER' : 'INTRA';
      const pos = profile.stateCode || '08';
      const key = `${sply_ty}_${pos}_${rt}`;
      const existing = b2csMap.get(key);
      if (!existing) {
        b2csMap.set(key, {
          sply_ty,
          pos,
          rt,
          txval: tx,
          iamt: i,
          camt: c,
          samt: s,
          csamt: 0,
          count: 1,
        });
      } else {
        existing.txval += tx;
        existing.iamt += i;
        existing.camt += c;
        existing.samt += s;
        existing.count += 1;
      }
    }

    const { hsn, desc } = getWorkHsn(inv.work, profile.defaultHsn);
    const hsnKey = `${hsn}_${rt}`;
    const existingHsn = hsnMap.get(hsnKey);
    if (!existingHsn) {
      hsnMap.set(hsnKey, {
        hsn_sc: hsn,
        desc,
        uqc: 'NOS',
        qty: 1,
        val: v,
        txval: tx,
        iamt: i,
        camt: c,
        samt: s,
        csamt: 0,
        rt,
      });
    } else {
      existingHsn.qty += 1;
      existingHsn.val += v;
      existingHsn.txval += tx;
      existingHsn.iamt += i;
      existingHsn.camt += c;
      existingHsn.samt += s;
    }
  }

  const b2csGroups = Array.from(b2csMap.values()).map((g) => ({
    ...g,
    txval: roundCurrency(g.txval),
    iamt: roundCurrency(g.iamt),
    camt: roundCurrency(g.camt),
    samt: roundCurrency(g.samt),
    csamt: 0,
  }));

  const hsnRows = Array.from(hsnMap.values())
    .sort((a, b) => a.hsn_sc.localeCompare(b.hsn_sc) || a.rt - b.rt)
    .map((h, idx) => ({
      num: idx + 1,
      hsn_sc: h.hsn_sc,
      desc: h.desc,
      uqc: h.uqc,
      qty: h.qty,
      val: roundCurrency(h.val),
      txval: roundCurrency(h.txval),
      iamt: roundCurrency(h.iamt),
      camt: roundCurrency(h.camt),
      samt: roundCurrency(h.samt),
      csamt: 0,
      rt: h.rt,
    }));

  const docIssuedDetails = buildDocIssuedDetails(sortedSales.map((s) => s.billNo));

  const b2bJson = Array.from(b2bByGstin.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([ctin, invs]) => ({
      ctin,
      inv: invs.map((inv) => {
        const isInter =
          inv.taxMode === 'inter' || (inv.igst > 0 && inv.cgst === 0 && inv.sgst === 0);
        const pos = profile.stateCode || '08';
        return {
          inum: inv.billNo,
          idt: isoToGstnDate(inv.invoiceDate),
          val: roundCurrency(inv.totalValue),
          pos,
          rchrg: 'N',
          inv_typ: 'R',
          itms: [
            {
              num: Math.round((inv.gstRate || 0) * 100) + 1 || 1,
              itm_det: {
                txval: roundCurrency(inv.taxableValue),
                rt: roundCurrency(inv.gstRate || 0),
                ...(isInter
                  ? { iamt: roundCurrency(inv.igst) }
                  : {
                      camt: roundCurrency(inv.cgst),
                      samt: roundCurrency(inv.sgst),
                    }),
                csamt: 0,
              },
            },
          ],
        };
      }),
    }));

  const b2csJson = b2csGroups.map((g) => ({
    sply_ty: g.sply_ty,
    rt: g.rt,
    typ: 'OE',
    pos: g.pos,
    txval: g.txval,
    ...(g.sply_ty === 'INTER'
      ? { iamt: g.iamt }
      : { camt: g.camt, samt: g.samt }),
    csamt: 0,
  }));

  const ownGstin = profile.gstin.trim().toUpperCase() || '08XXXXXXXXXX1Z5';

  const jsonPayload: Record<string, unknown> = {
    gstin: ownGstin,
    fp,
    gt: roundCurrency(totalValue),
    cur_gt: roundCurrency(totalValue),
    ...(b2bJson.length > 0 ? { b2b: b2bJson } : {}),
    ...(b2csJson.length > 0 ? { b2cs: b2csJson } : {}),
    hsn: {
      data: hsnRows,
    },
    ...(docIssuedDetails.rows.length > 0
      ? {
          doc_issue: {
            doc_det: [
              {
                doc_num: 1,
                doc_typ: 'Invoices for outward supply',
                docs: docIssuedDetails.rows.map((row) => ({
                  num: row.num,
                  from: row.from,
                  to: row.to,
                  totnum: row.totnum,
                  cancel: row.cancel,
                  net_issue: row.net_issue,
                })),
              },
            ],
          },
        }
      : {}),
  };

  const rTaxable = roundCurrency(taxableValue);
  const rIgst = roundCurrency(igst);
  const rCgst = roundCurrency(cgst);
  const rSgst = roundCurrency(sgst);
  const rTotalTax = roundCurrency(rIgst + rCgst + rSgst);
  const rTotalValue = roundCurrency(totalValue);

  return {
    invoiceCount: sortedSales.length,
    taxableValue: rTaxable,
    igst: rIgst,
    cgst: rCgst,
    sgst: rSgst,
    totalTax: rTotalTax,
    totalValue: rTotalValue,
    b2bInvoices,
    b2csGroups,
    hsnRows,
    docIssuedRows: docIssuedDetails.rows,
    docIssuedTotals: docIssuedDetails.totals,
    docIssuedGaps: docIssuedDetails.gaps,
    docIssuedDuplicateCount: docIssuedDetails.duplicateCount,
    docIssuedMissingCount: docIssuedDetails.missingCount,
    jsonPayload,
  };
}

export function buildGstr3bSummary(
  sales: RegistrationRecord[],
  purchases: PurchaseRecord[],
  profile: GstBusinessProfile,
  fp: string
): Gstr3bSummary {
  const outwardTaxable: TaxBucket = { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
  const outwardNilExempt: TaxBucket = { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };

  for (const inv of sales) {
    const taxSum = (inv.igst || 0) + (inv.cgst || 0) + (inv.sgst || 0);
    if ((inv.gstRate || 0) === 0 && taxSum === 0) {
      outwardNilExempt.txval += inv.taxableValue || 0;
    } else {
      outwardTaxable.txval += inv.taxableValue || 0;
      outwardTaxable.iamt += inv.igst || 0;
      outwardTaxable.camt += inv.cgst || 0;
      outwardTaxable.samt += inv.sgst || 0;
    }
  }

  outwardTaxable.txval = roundCurrency(outwardTaxable.txval);
  outwardTaxable.iamt = roundCurrency(outwardTaxable.iamt);
  outwardTaxable.camt = roundCurrency(outwardTaxable.camt);
  outwardTaxable.samt = roundCurrency(outwardTaxable.samt);
  outwardNilExempt.txval = roundCurrency(outwardNilExempt.txval);

  const itcWithGstin: TaxBucket = { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
  const itcWithoutGstin: TaxBucket = { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };
  const inwardNilExempt = { intra: 0, inter: 0 };
  let eligiblePurchaseCount = 0;
  let missingGstinPurchaseCount = 0;

  for (const p of purchases) {
    const taxSum = (p.igst || 0) + (p.cgst || 0) + (p.sgst || 0);
    const hasValidGstin = isValidGstin(p.vendorGstin || '');
    if ((p.gstRate || 0) === 0 && taxSum === 0) {
      if (p.taxMode === 'inter') {
        inwardNilExempt.inter += p.taxableValue || 0;
      } else {
        inwardNilExempt.intra += p.taxableValue || 0;
      }
      continue;
    }

    if (hasValidGstin) {
      eligiblePurchaseCount += 1;
      itcWithGstin.txval += p.taxableValue || 0;
      itcWithGstin.iamt += p.igst || 0;
      itcWithGstin.camt += p.cgst || 0;
      itcWithGstin.samt += p.sgst || 0;
    } else {
      missingGstinPurchaseCount += 1;
      itcWithoutGstin.txval += p.taxableValue || 0;
      itcWithoutGstin.iamt += p.igst || 0;
      itcWithoutGstin.camt += p.cgst || 0;
      itcWithoutGstin.samt += p.sgst || 0;
    }
  }

  itcWithGstin.txval = roundCurrency(itcWithGstin.txval);
  itcWithGstin.iamt = roundCurrency(itcWithGstin.iamt);
  itcWithGstin.camt = roundCurrency(itcWithGstin.camt);
  itcWithGstin.samt = roundCurrency(itcWithGstin.samt);

  itcWithoutGstin.txval = roundCurrency(itcWithoutGstin.txval);
  itcWithoutGstin.iamt = roundCurrency(itcWithoutGstin.iamt);
  itcWithoutGstin.camt = roundCurrency(itcWithoutGstin.camt);
  itcWithoutGstin.samt = roundCurrency(itcWithoutGstin.samt);

  inwardNilExempt.intra = roundCurrency(inwardNilExempt.intra);
  inwardNilExempt.inter = roundCurrency(inwardNilExempt.inter);

  // Use total eligible ITC (GSTIN-verified purchases) for official GSTR-3B offset
  const itcTotal: TaxBucket = {
    txval: roundCurrency(itcWithGstin.txval + itcWithoutGstin.txval),
    iamt: roundCurrency(itcWithGstin.iamt + itcWithoutGstin.iamt),
    camt: roundCurrency(itcWithGstin.camt + itcWithoutGstin.camt),
    samt: roundCurrency(itcWithGstin.samt + itcWithoutGstin.samt),
    csamt: 0,
  };

  const offset = computeItcOffset(
    {
      igst: outwardTaxable.iamt,
      cgst: outwardTaxable.camt,
      sgst: outwardTaxable.samt,
    },
    {
      igst: itcWithGstin.iamt,
      cgst: itcWithGstin.camt,
      sgst: itcWithGstin.samt,
    }
  );

  const ownGstin = profile.gstin.trim().toUpperCase() || '08XXXXXXXXXX1Z5';
  const zero = { txval: 0, iamt: 0, camt: 0, samt: 0, csamt: 0 };

  const jsonPayload: Record<string, unknown> = {
    gstin: ownGstin,
    ret_period: fp,
    sup_details: {
      osup_det: outwardTaxable,
      osup_zero: zero,
      osup_nil_exmp: outwardNilExempt,
      isup_rev: zero,
      osup_nongst: zero,
    },
    itc_elg: {
      itc_avl: [
        { ty: 'IMPG', iamt: 0, camt: 0, samt: 0, csamt: 0 },
        { ty: 'IMPS', iamt: 0, camt: 0, samt: 0, csamt: 0 },
        { ty: 'ISRC', iamt: 0, camt: 0, samt: 0, csamt: 0 },
        { ty: 'ISD', iamt: 0, camt: 0, samt: 0, csamt: 0 },
        {
          ty: 'OTH',
          iamt: itcWithGstin.iamt,
          camt: itcWithGstin.camt,
          samt: itcWithGstin.samt,
          csamt: 0,
        },
      ],
      itc_rev: [
        { ty: 'RUL', iamt: 0, camt: 0, samt: 0, csamt: 0 },
        { ty: 'OTH', iamt: 0, camt: 0, samt: 0, csamt: 0 },
      ],
      itc_net: {
        iamt: itcWithGstin.iamt,
        camt: itcWithGstin.camt,
        samt: itcWithGstin.samt,
        csamt: 0,
      },
      itc_inelg: [
        { ty: 'RUL', iamt: 0, camt: 0, samt: 0, csamt: 0 },
        {
          ty: 'OTH',
          iamt: itcWithoutGstin.iamt,
          camt: itcWithoutGstin.camt,
          samt: itcWithoutGstin.samt,
          csamt: 0,
        },
      ],
    },
    inward_sup: {
      isup_details: [
        { ty: 'GST', inter: inwardNilExempt.inter, intra: inwardNilExempt.intra },
        { ty: 'NONGST', inter: 0, intra: 0 },
      ],
    },
    tx_pmt: {
      tx_py: [
        {
          trans_typ: 30002,
          tran_desc: 'Other than reverse charge',
          liab_ldg_id: 0,
          sgst: { tx: offset.payable.sgst, intr: 0, fee: 0 },
          cgst: { tx: offset.payable.cgst, intr: 0, fee: 0 },
          igst: { tx: offset.payable.igst, intr: 0, fee: 0 },
          cess: { tx: 0, intr: 0, fee: 0 },
        },
      ],
      pdcash: [
        {
          liab_ldg_id: 0,
          trans_typ: 30002,
          ipd: offset.cashPayable.igst,
          cpd: offset.cashPayable.cgst,
          spd: offset.cashPayable.sgst,
          cspd: 0,
        },
      ],
      pditc: {
        liab_ldg_id: 0,
        trans_typ: 30002,
        i_pdi: offset.offsetByIgst.igst,
        i_pdc: offset.offsetByIgst.cgst,
        i_pds: offset.offsetByIgst.sgst,
        c_pdi: offset.offsetByCgst.igst,
        c_pdc: offset.offsetByCgst.cgst,
        s_pdi: offset.offsetBySgst.igst,
        s_pds: offset.offsetBySgst.sgst,
        cs_pdcs: 0,
      },
    },
  };

  return {
    outwardTaxable,
    outwardNilExempt,
    itcWithGstin,
    itcWithoutGstin,
    itcTotal,
    inwardNilExempt,
    eligiblePurchaseCount,
    missingGstinPurchaseCount,
    offset,
    jsonPayload,
  };
}

export function buildGstr2bSummary(
  purchases: PurchaseRecord[],
  profile: GstBusinessProfile,
  fp: string
): Gstr2bSummary {
  const eligiblePurchases: PurchaseRecord[] = [];
  const missingGstinPurchases: PurchaseRecord[] = [];
  let totalTaxable = 0;
  let totalIgst = 0;
  let totalCgst = 0;
  let totalSgst = 0;
  let totalValue = 0;

  const byCtin = new Map<string, PurchaseRecord[]>();

  for (const p of purchases) {
    totalTaxable += p.taxableValue || 0;
    totalIgst += p.igst || 0;
    totalCgst += p.cgst || 0;
    totalSgst += p.sgst || 0;
    totalValue += p.totalValue || 0;

    const cleanGstin = (p.vendorGstin || '').trim().toUpperCase();
    if (isValidGstin(cleanGstin)) {
      eligiblePurchases.push(p);
      const list = byCtin.get(cleanGstin) || [];
      list.push(p);
      byCtin.set(cleanGstin, list);
    } else {
      missingGstinPurchases.push(p);
    }
  }

  const ownGstin = profile.gstin.trim().toUpperCase() || '08XXXXXXXXXX1Z5';

  const b2bDocs = Array.from(byCtin.entries()).map(([ctin, invs]) => ({
    ctin,
    trdnm: invs[0]?.vendorName || '',
    inv: invs.map((p) => ({
      inum: p.billNo,
      typ: 'R',
      dt: isoToGstnDate(p.purchaseDate),
      val: roundCurrency(p.totalValue),
      pos: profile.stateCode || '08',
      rev: 'N',
      itcavl: 'Y',
      items: [
        {
          rt: roundCurrency(p.gstRate || 0),
          txval: roundCurrency(p.taxableValue),
          igst: roundCurrency(p.igst),
          cgst: roundCurrency(p.cgst),
          sgst: roundCurrency(p.sgst),
          cess: 0,
        },
      ],
    })),
  }));

  const jsonPayload: Record<string, unknown> = {
    gstin: ownGstin,
    rtnprd: fp,
    version: '1.0',
    docdata: {
      b2b: b2bDocs,
    },
    missing_gstin_entries: missingGstinPurchases.map((p) => ({
      vendorName: p.vendorName,
      billNo: p.billNo,
      purchaseDate: isoToGstnDate(p.purchaseDate),
      taxableValue: roundCurrency(p.taxableValue),
      igst: roundCurrency(p.igst),
      cgst: roundCurrency(p.cgst),
      sgst: roundCurrency(p.sgst),
      totalValue: roundCurrency(p.totalValue),
    })),
  };

  return {
    eligiblePurchases,
    missingGstinPurchases,
    totalTaxable: roundCurrency(totalTaxable),
    totalIgst: roundCurrency(totalIgst),
    totalCgst: roundCurrency(totalCgst),
    totalSgst: roundCurrency(totalSgst),
    totalValue: roundCurrency(totalValue),
    jsonPayload,
  };
}

export function downloadJsonFile(payload: Record<string, unknown>, filename: string): void {
  const jsonText = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const formulaSafe =
    typeof value === 'string' && /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

function downloadCsvRows(rows: Array<Array<string | number>>, filename: string): void {
  const csvContent =
    '\uFEFF' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function fmtMoney(val: number): string {
  return roundCurrency(val).toFixed(2);
}

export function exportGstr1ToCsv(
  gstr1: Gstr1Summary,
  profile: GstBusinessProfile,
  fp: string,
  filename: string
): void {
  const rows: Array<Array<string | number>> = [];
  const ownGstin = profile.gstin.trim().toUpperCase() || 'UNREGISTERED';
  const defaultGstin = profile.defaultRecipientGstin.trim().toUpperCase();

  rows.push(['GSTR-1 SUMMARY']);
  rows.push(['GSTIN', ownGstin, 'Legal Name', profile.legalName, 'Return Period', fp]);
  rows.push([
    'Total Invoices',
    gstr1.invoiceCount,
    'Taxable Value',
    fmtMoney(gstr1.taxableValue),
    'IGST',
    fmtMoney(gstr1.igst),
    'CGST',
    fmtMoney(gstr1.cgst),
    'SGST',
    fmtMoney(gstr1.sgst),
    'Total Tax',
    fmtMoney(gstr1.totalTax),
    'Total Invoice Value',
    fmtMoney(gstr1.totalValue),
  ]);

  if (gstr1.b2bInvoices.length > 0) {
    rows.push([]);
    rows.push(['TABLE 4A — B2B REGULAR INVOICES']);
    rows.push([
      'Invoice No.',
      'Invoice Date',
      'Recipient Name',
      'Recipient GSTIN',
      'Branch Code',
      'Branch Name',
      'Supply Type',
      'Place of Supply',
      'GST Rate (%)',
      'Taxable Value',
      'IGST',
      'CGST',
      'SGST',
      'Invoice Value',
    ]);
    for (const inv of gstr1.b2bInvoices) {
      const invGstin = (inv.recipientGstin || '').trim().toUpperCase();
      const displayGstin = isValidGstin(invGstin) ? invGstin : defaultGstin;
      const displayRecipient =
        (inv.recipientName || '').trim() ||
        (displayGstin === DEFAULT_SALE_RECIPIENT_GSTIN
          ? DEFAULT_SALE_RECIPIENT_NAME
          : inv.branchName);
      const isInter =
        inv.taxMode === 'inter' || (inv.igst > 0 && inv.cgst === 0 && inv.sgst === 0);
      rows.push([
        inv.billNo,
        isoToGstnDate(inv.invoiceDate),
        displayRecipient,
        displayGstin,
        inv.branchCode,
        inv.branchName,
        isInter ? 'INTER' : 'INTRA',
        profile.stateCode || '08',
        roundCurrency(inv.gstRate || 0).toFixed(2),
        fmtMoney(inv.taxableValue),
        fmtMoney(inv.igst),
        fmtMoney(inv.cgst),
        fmtMoney(inv.sgst),
        fmtMoney(inv.totalValue),
      ]);
    }
    const b2bTotals = gstr1.b2bInvoices.reduce(
      (acc, inv) => ({
        tx: acc.tx + (Number(inv.taxableValue) || 0),
        i: acc.i + (Number(inv.igst) || 0),
        c: acc.c + (Number(inv.cgst) || 0),
        s: acc.s + (Number(inv.sgst) || 0),
        v: acc.v + (Number(inv.totalValue) || 0),
      }),
      { tx: 0, i: 0, c: 0, s: 0, v: 0 }
    );
    rows.push([
      'TOTAL',
      '',
      `${gstr1.b2bInvoices.length} invoices`,
      '',
      '',
      '',
      '',
      '',
      '',
      fmtMoney(b2bTotals.tx),
      fmtMoney(b2bTotals.i),
      fmtMoney(b2bTotals.c),
      fmtMoney(b2bTotals.s),
      fmtMoney(b2bTotals.v),
    ]);
  }

  if (gstr1.b2csGroups.length > 0) {
    rows.push([]);
    rows.push(['TABLE 7 — B2CS (UNREGISTERED / SUMMARY SUPPLIES)']);
    rows.push([
      'Supply Type',
      'Place of Supply',
      'GST Rate (%)',
      'Invoices',
      'Taxable Value',
      'IGST',
      'CGST',
      'SGST',
    ]);
    for (const g of gstr1.b2csGroups) {
      rows.push([
        g.sply_ty,
        g.pos,
        roundCurrency(g.rt).toFixed(2),
        g.count,
        fmtMoney(g.txval),
        fmtMoney(g.iamt),
        fmtMoney(g.camt),
        fmtMoney(g.samt),
      ]);
    }
    const b2csTotals = gstr1.b2csGroups.reduce(
      (acc, g) => ({
        count: acc.count + g.count,
        tx: acc.tx + g.txval,
        i: acc.i + g.iamt,
        c: acc.c + g.camt,
        s: acc.s + g.samt,
      }),
      { count: 0, tx: 0, i: 0, c: 0, s: 0 }
    );
    rows.push([
      'TOTAL',
      '',
      '',
      b2csTotals.count,
      fmtMoney(b2csTotals.tx),
      fmtMoney(b2csTotals.i),
      fmtMoney(b2csTotals.c),
      fmtMoney(b2csTotals.s),
    ]);
  }

  rows.push([]);
  rows.push(['TABLE 12 — HSN-WISE SUMMARY OF OUTWARD SUPPLIES']);
  rows.push([
    'Sr. No.',
    'HSN/SAC',
    'Description',
    'UQC',
    'Total Quantity',
    'GST Rate (%)',
    'Taxable Value',
    'IGST',
    'CGST',
    'SGST',
    'Total Value',
  ]);
  for (const h of gstr1.hsnRows) {
    rows.push([
      h.num,
      h.hsn_sc,
      h.desc,
      h.uqc,
      h.qty,
      roundCurrency(h.rt).toFixed(2),
      fmtMoney(h.txval),
      fmtMoney(h.iamt),
      fmtMoney(h.camt),
      fmtMoney(h.samt),
      fmtMoney(h.val),
    ]);
  }
  const hsnTotals = gstr1.hsnRows.reduce(
    (acc, h) => ({
      qty: acc.qty + h.qty,
      tx: acc.tx + h.txval,
      i: acc.i + h.iamt,
      c: acc.c + h.camt,
      s: acc.s + h.samt,
      v: acc.v + h.val,
    }),
    { qty: 0, tx: 0, i: 0, c: 0, s: 0, v: 0 }
  );
  rows.push([
    '',
    'TOTAL',
    '',
    '',
    hsnTotals.qty,
    '',
    fmtMoney(hsnTotals.tx),
    fmtMoney(hsnTotals.i),
    fmtMoney(hsnTotals.c),
    fmtMoney(hsnTotals.s),
    fmtMoney(hsnTotals.v),
  ]);

  rows.push([]);
  rows.push(['TABLE 13 — DOCUMENTS ISSUED DURING THE TAX PERIOD']);
  rows.push([
    'Sr. No.',
    'Nature of Document',
    'Sr. No. From',
    'Sr. No. To',
    'Total Number',
    'Cancelled',
    'Net Issued',
  ]);
  for (const d of gstr1.docIssuedRows) {
    rows.push([
      d.num,
      'Invoices for outward supply',
      d.from,
      d.to,
      d.totnum,
      d.cancel,
      d.net_issue,
    ]);
  }
  rows.push([
    '',
    'TOTAL',
    '',
    '',
    gstr1.docIssuedTotals.totnum,
    gstr1.docIssuedTotals.cancel,
    gstr1.docIssuedTotals.net_issue,
  ]);

  downloadCsvRows(rows, filename);
}

export function exportGstr3bToCsv(
  gstr3b: Gstr3bSummary,
  profile: GstBusinessProfile,
  fp: string,
  filename: string
): void {
  const rows: Array<Array<string | number>> = [];
  const ownGstin = profile.gstin.trim().toUpperCase() || 'UNREGISTERED';

  rows.push(['GSTR-3B SUMMARY']);
  rows.push(['GSTIN', ownGstin, 'Legal Name', profile.legalName, 'Return Period', fp]);

  rows.push([]);
  rows.push(['TABLE 3.1 — OUTWARD SUPPLIES & INWARD SUPPLIES LIABLE TO REVERSE CHARGE']);
  rows.push([
    'Nature of Supplies',
    'Total Taxable',
    'Integrated Tax (IGST)',
    'Central Tax (CGST)',
    'State/UT Tax (SGST)',
    'Cess',
  ]);
  rows.push([
    '(a) Outward taxable supplies (other than zero rated, nil rated & exempted)',
    fmtMoney(gstr3b.outwardTaxable.txval),
    fmtMoney(gstr3b.outwardTaxable.iamt),
    fmtMoney(gstr3b.outwardTaxable.camt),
    fmtMoney(gstr3b.outwardTaxable.samt),
    fmtMoney(0),
  ]);
  rows.push([
    '(c) Other outward supplies (Nil rated, exempted)',
    fmtMoney(gstr3b.outwardNilExempt.txval),
    fmtMoney(0),
    fmtMoney(0),
    fmtMoney(0),
    fmtMoney(0),
  ]);

  rows.push([]);
  rows.push(['TABLE 4 — ELIGIBLE ITC']);
  rows.push([
    'Details',
    'Invoices',
    'Taxable Value',
    'Integrated Tax (IGST)',
    'Central Tax (CGST)',
    'State/UT Tax (SGST)',
    'Cess',
  ]);
  rows.push([
    '(A)(5) All other ITC (purchases with valid supplier GSTIN)',
    gstr3b.eligiblePurchaseCount,
    fmtMoney(gstr3b.itcWithGstin.txval),
    fmtMoney(gstr3b.itcWithGstin.iamt),
    fmtMoney(gstr3b.itcWithGstin.camt),
    fmtMoney(gstr3b.itcWithGstin.samt),
    fmtMoney(0),
  ]);
  rows.push([
    'Excluded (missing or invalid supplier GSTIN)',
    gstr3b.missingGstinPurchaseCount,
    fmtMoney(gstr3b.itcWithoutGstin.txval),
    fmtMoney(gstr3b.itcWithoutGstin.iamt),
    fmtMoney(gstr3b.itcWithoutGstin.camt),
    fmtMoney(gstr3b.itcWithoutGstin.samt),
    fmtMoney(0),
  ]);
  rows.push([
    'Total Recorded Purchase ITC',
    gstr3b.eligiblePurchaseCount + gstr3b.missingGstinPurchaseCount,
    fmtMoney(gstr3b.itcTotal.txval),
    fmtMoney(gstr3b.itcTotal.iamt),
    fmtMoney(gstr3b.itcTotal.camt),
    fmtMoney(gstr3b.itcTotal.samt),
    fmtMoney(0),
  ]);

  rows.push([]);
  rows.push(['TABLE 5 — EXEMPT, NIL & NON-GST INWARD SUPPLIES']);
  rows.push(['Nature of Supplies', 'Inter-State', 'Intra-State']);
  rows.push([
    'From a supplier under composition scheme, Exempt and Nil rated supply',
    fmtMoney(gstr3b.inwardNilExempt.inter),
    fmtMoney(gstr3b.inwardNilExempt.intra),
  ]);

  rows.push([]);
  rows.push(['TABLE 6.1 — PAYMENT OF TAX & ITC OFFSET (RULE 88A)']);
  rows.push([
    'Tax Head',
    'Tax Payable',
    'ITC Available',
    'Paid via IGST ITC',
    'Paid via CGST ITC',
    'Paid via SGST ITC',
    'Tax Paid in Cash',
    'ITC Carry Forward',
  ]);
  rows.push([
    'IGST',
    fmtMoney(gstr3b.offset.payable.igst),
    fmtMoney(gstr3b.offset.itcAvailable.igst),
    fmtMoney(gstr3b.offset.offsetByIgst.igst),
    fmtMoney(gstr3b.offset.offsetByCgst.igst),
    fmtMoney(gstr3b.offset.offsetBySgst.igst),
    fmtMoney(gstr3b.offset.cashPayable.igst),
    fmtMoney(gstr3b.offset.creditCarryForward.igst),
  ]);
  rows.push([
    'CGST',
    fmtMoney(gstr3b.offset.payable.cgst),
    fmtMoney(gstr3b.offset.itcAvailable.cgst),
    fmtMoney(gstr3b.offset.offsetByIgst.cgst),
    fmtMoney(gstr3b.offset.offsetByCgst.cgst),
    fmtMoney(0),
    fmtMoney(gstr3b.offset.cashPayable.cgst),
    fmtMoney(gstr3b.offset.creditCarryForward.cgst),
  ]);
  rows.push([
    'SGST',
    fmtMoney(gstr3b.offset.payable.sgst),
    fmtMoney(gstr3b.offset.itcAvailable.sgst),
    fmtMoney(gstr3b.offset.offsetByIgst.sgst),
    fmtMoney(0),
    fmtMoney(gstr3b.offset.offsetBySgst.sgst),
    fmtMoney(gstr3b.offset.cashPayable.sgst),
    fmtMoney(gstr3b.offset.creditCarryForward.sgst),
  ]);
  rows.push([
    'TOTAL',
    fmtMoney(
      gstr3b.offset.payable.igst +
        gstr3b.offset.payable.cgst +
        gstr3b.offset.payable.sgst
    ),
    fmtMoney(
      gstr3b.offset.itcAvailable.igst +
        gstr3b.offset.itcAvailable.cgst +
        gstr3b.offset.itcAvailable.sgst
    ),
    fmtMoney(
      gstr3b.offset.offsetByIgst.igst +
        gstr3b.offset.offsetByIgst.cgst +
        gstr3b.offset.offsetByIgst.sgst
    ),
    fmtMoney(gstr3b.offset.offsetByCgst.igst + gstr3b.offset.offsetByCgst.cgst),
    fmtMoney(gstr3b.offset.offsetBySgst.igst + gstr3b.offset.offsetBySgst.sgst),
    fmtMoney(gstr3b.offset.cashPayable.total),
    fmtMoney(gstr3b.offset.creditCarryForward.total),
  ]);

  downloadCsvRows(rows, filename);
}

export function exportGstr2bToCsv(
  gstr2b: Gstr2bSummary,
  profile: GstBusinessProfile,
  fp: string,
  filename: string
): void {
  const rows: Array<Array<string | number>> = [];
  const ownGstin = profile.gstin.trim().toUpperCase() || 'UNREGISTERED';

  rows.push(['GSTR-2B / ITC PURCHASE REGISTER']);
  rows.push(['GSTIN', ownGstin, 'Legal Name', profile.legalName, 'Return Period', fp]);
  rows.push([
    'Eligible Invoices',
    gstr2b.eligiblePurchases.length,
    'Missing GSTIN Invoices',
    gstr2b.missingGstinPurchases.length,
    'Total Taxable',
    fmtMoney(gstr2b.totalTaxable),
    'IGST',
    fmtMoney(gstr2b.totalIgst),
    'CGST',
    fmtMoney(gstr2b.totalCgst),
    'SGST',
    fmtMoney(gstr2b.totalSgst),
    'Total Value',
    fmtMoney(gstr2b.totalValue),
  ]);

  const header = [
    'Eligibility',
    'Vendor Name',
    'Vendor GSTIN',
    'Invoice No.',
    'Purchase Date',
    'District',
    'Description',
    'GST Rate (%)',
    'Taxable Value',
    'IGST',
    'CGST',
    'SGST',
    'Total Value',
    'Payment Status',
  ];

  rows.push([]);
  rows.push(header);

  for (const p of gstr2b.eligiblePurchases) {
    rows.push([
      'ELIGIBLE',
      p.vendorName,
      (p.vendorGstin || '').trim().toUpperCase(),
      p.billNo,
      isoToGstnDate(p.purchaseDate),
      p.district || '',
      p.itemDescription || '',
      roundCurrency(p.gstRate || 0).toFixed(2),
      fmtMoney(p.taxableValue),
      fmtMoney(p.igst),
      fmtMoney(p.cgst),
      fmtMoney(p.sgst),
      fmtMoney(p.totalValue),
      (p.paymentStatus || '').toUpperCase(),
    ]);
  }

  for (const p of gstr2b.missingGstinPurchases) {
    rows.push([
      'MISSING/INVALID GSTIN',
      p.vendorName,
      (p.vendorGstin || '').trim().toUpperCase(),
      p.billNo,
      isoToGstnDate(p.purchaseDate),
      p.district || '',
      p.itemDescription || '',
      roundCurrency(p.gstRate || 0).toFixed(2),
      fmtMoney(p.taxableValue),
      fmtMoney(p.igst),
      fmtMoney(p.cgst),
      fmtMoney(p.sgst),
      fmtMoney(p.totalValue),
      (p.paymentStatus || '').toUpperCase(),
    ]);
  }

  downloadCsvRows(rows, filename);
}
