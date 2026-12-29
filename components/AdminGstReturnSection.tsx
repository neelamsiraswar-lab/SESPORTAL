'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  FileJson,
  FileSpreadsheet,
  Link2,
  RefreshCw,
  Save,
  Settings2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { fetchAllCollectionDocs } from '@/lib/firestoreFetch';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import {
  BUSINESS_DETAILS_COLLECTION,
  BUSINESS_DETAILS_DOC_ID,
  type BusinessDetailsRecord,
  createDefaultBusinessDetails,
  extractStateCodeFromGstin,
  GST_PROFILE_STORAGE_KEY,
  mergeProfileIntoBusinessDetails,
  parseStoredGstProfile,
  saveBusinessDetails,
  toGstProfile,
  writeCachedGstProfile,
} from '@/lib/businessDetailsSchema';
import { isoToDMY } from '@/components/DateInput';
import {
  DEFAULT_SALE_RECIPIENT_GSTIN,
  DEFAULT_SALE_RECIPIENT_NAME,
  formatCurrency,
  type RegistrationRecord,
  roundCurrency,
} from '@/lib/registrationSchema';
import { type PurchaseRecord } from '@/lib/purchaseSchema';
import {
  buildGstr1Summary,
  buildGstr2bSummary,
  buildGstr3bSummary,
  DEFAULT_GST_PROFILE,
  downloadJsonFile,
  exportGstr1ToCsv,
  exportGstr2bToCsv,
  exportGstr3bToCsv,
  formatFinancialYearLabel,
  formatQuarterReturnPeriod,
  formatReturnPeriod,
  GST_MONTHS,
  GST_QUARTERS,
  type GstBusinessProfile,
  type GstQuarterKey,
  getFinancialYearStart,
  getQuarterForMonth,
  INDIAN_STATE_CODES,
  isValidGstin,
  matchesQuarterPeriod,
  matchesReturnPeriod,
  normalizeDateToIso,
} from '@/lib/gstReturn';
import { useAsyncError } from '@/hooks/use-async-error';

interface AdminGstReturnSectionProps {
  adminToken: string | null;
  adminUsername?: string;
  businessDetails?: BusinessDetailsRecord | null;
  businessDetailsLoaded?: boolean;
  onUnauthorized: () => void;
  onBusinessDetailsSaved?: (record: BusinessDetailsRecord) => void;
  onOpenBusinessDetails?: () => void;
}

type ReturnTab = 'gstr1' | 'gstr3b' | 'gstr2b';

export function AdminGstReturnSection({
  adminToken,
  adminUsername = 'admin',
  businessDetails = null,
  businessDetailsLoaded = false,
  onUnauthorized,
  onBusinessDetailsSaved,
  onOpenBusinessDetails,
}: AdminGstReturnSectionProps) {
  const throwAsyncError = useAsyncError();
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth1to12 = now.getMonth() + 1;
  const defaultMonth = String(currentMonth1to12).padStart(2, '0');
  const defaultYear = String(currentYear);
  const defaultFyStart = getFinancialYearStart(currentYear, currentMonth1to12);
  const defaultQuarter = getQuarterForMonth(defaultMonth);

  const [sales, setSales] = useState<RegistrationRecord[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const [filingFrequency, setFilingFrequency] = useState<'monthly' | 'quarterly'>('monthly');
  const [selectedYear, setSelectedYear] = useState(defaultYear);
  const [selectedMonth, setSelectedMonth] = useState(defaultMonth);
  const [selectedFyStart, setSelectedFyStart] = useState(defaultFyStart);
  const [selectedQuarter, setSelectedQuarter] = useState<GstQuarterKey>(defaultQuarter);
  const [activeTab, setActiveTab] = useState<ReturnTab>('gstr1');
  const [showProfileSettings, setShowProfileSettings] = useState(false);
  const profileListenersRef = useRef(new Set<() => void>());
  const subscribeProfile = useCallback((listener: () => void) => {
    const listeners = profileListenersRef.current;
    listeners.add(listener);
    window.addEventListener('storage', listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('storage', listener);
    };
  }, []);
  const rawStoredProfile = useSyncExternalStore(
    subscribeProfile,
    () => {
      try {
        return window.localStorage.getItem(GST_PROFILE_STORAGE_KEY);
      } catch {
        return null;
      }
    },
    () => null
  );
  const cachedProfile = useMemo(
    () => parseStoredGstProfile(rawStoredProfile),
    [rawStoredProfile]
  );
  const profile = useMemo<GstBusinessProfile>(
    () => (businessDetails ? toGstProfile(businessDetails) : cachedProfile),
    [businessDetails, cachedProfile]
  );

  // Draft editing state inside GST Profile panel (saved to Firestore on button click)
  const [profileDraftOverride, setProfileDraftOverride] =
    useState<GstBusinessProfile | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const profileDraft = profileDraftOverride ?? profile;

  // JSON Preview Modal
  const [previewState, setPreviewState] = useState<{
    title: string;
    filename: string;
    payload: Record<string, unknown>;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  const loading = refreshing || !hasLoaded;

  const updateProfileDraft = <K extends keyof GstBusinessProfile>(
    key: K,
    value: GstBusinessProfile[K]
  ) => {
    setProfileFeedback(null);
    setProfileDraftOverride((prev) => {
      const current = prev ?? profile;
      const next = { ...current, [key]: value };
      if (key === 'gstin' && typeof value === 'string') {
        const derivedState = extractStateCodeFromGstin(value);
        if (derivedState && INDIAN_STATE_CODES.some((s) => s.code === derivedState)) {
          next.stateCode = derivedState;
        }
      }
      return next;
    });
  };

  const handleSaveProfile = async () => {
    const cleanGstin = profileDraft.gstin.trim().toUpperCase();
    const cleanRecipientGstin = profileDraft.defaultRecipientGstin.trim().toUpperCase();
    if (cleanGstin && !isValidGstin(cleanGstin)) {
      setProfileFeedback({
        type: 'error',
        message: 'Enter a valid 15-character Business GSTIN before saving.',
      });
      return;
    }
    if (cleanRecipientGstin && !isValidGstin(cleanRecipientGstin)) {
      setProfileFeedback({
        type: 'error',
        message: 'Enter a valid 15-character Recipient GSTIN before saving.',
      });
      return;
    }
    if (!profileDraft.legalName.trim()) {
      setProfileFeedback({
        type: 'error',
        message: 'Legal / Trade Name is required.',
      });
      return;
    }

    setSavingProfile(true);
    setProfileFeedback(null);
    try {
      const ok = await verifyAdminSession();
      if (!ok) return;

      const baseForm = businessDetails
        ? {
            legalName: businessDetails.legalName,
            tradeName: businessDetails.tradeName,
            gstin: businessDetails.gstin,
            pan: businessDetails.pan,
            stateCode: businessDetails.stateCode,
            district: businessDetails.district,
            address: businessDetails.address,
            pincode: businessDetails.pincode,
            phone: businessDetails.phone,
            email: businessDetails.email,
            website: businessDetails.website,
            defaultRecipientName: businessDetails.defaultRecipientName,
            defaultRecipientGstin: businessDetails.defaultRecipientGstin,
            classifySalesAs: businessDetails.classifySalesAs,
            defaultHsn: businessDetails.defaultHsn,
            bankName: businessDetails.bankName,
            accountHolder: businessDetails.accountHolder,
            accountNumber: businessDetails.accountNumber,
            ifscCode: businessDetails.ifscCode,
            branchName: businessDetails.branchName,
          }
        : createDefaultBusinessDetails();

      const merged = mergeProfileIntoBusinessDetails(baseForm, {
        ...profileDraft,
        gstin: cleanGstin,
        defaultRecipientGstin: cleanRecipientGstin,
        legalName: profileDraft.legalName.trim(),
      });

      const saved = await saveBusinessDetails(
        merged,
        adminUsername,
        businessDetails !== null
      );
      writeCachedGstProfile(toGstProfile(saved));
      setProfileDraftOverride(null);
      profileListenersRef.current.forEach((l) => l());
      onBusinessDetailsSaved?.(saved);
      setProfileFeedback({
        type: 'success',
        message: 'GST Profile saved and synced with Business Details.',
      });
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          OperationType.WRITE,
          `${BUSINESS_DETAILS_COLLECTION}/${BUSINESS_DETAILS_DOC_ID}`
        );
      } catch (wrapped) {
        setProfileFeedback({
          type: 'error',
          message:
            wrapped instanceof Error ? wrapped.message : 'Unable to save GST Profile.',
        });
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const verifyAdminSession = useCallback(async (): Promise<boolean> => {
    if (!adminToken) {
      onUnauthorized();
      return false;
    }
    const res = await fetch('/api/admin/verify', {
      method: 'GET',
      headers: { Authorization: `Bearer ${adminToken}` },
      cache: 'no-store',
    });
    if (!res.ok) {
      onUnauthorized();
      return false;
    }
    return true;
  }, [adminToken, onUnauthorized]);

  const fetchAllData = useCallback(async () => {
    if (!adminToken) return;
    setRefreshing(true);
    try {
      const ok = await verifyAdminSession();
      if (!ok) return;
      const [salesRows, purRows] = await Promise.all([
        fetchAllCollectionDocs<RegistrationRecord>('registrations'),
        fetchAllCollectionDocs<PurchaseRecord>('purchases'),
      ]);
      setSales(salesRows);
      setPurchases(purRows);
      setHasLoaded(true);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'registrations');
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setRefreshing(false);
    }
  }, [adminToken, verifyAdminSession, throwAsyncError]);

  useEffect(() => {
    if (!adminToken) return;
    let active = true;
    Promise.all([
      fetchAllCollectionDocs<RegistrationRecord>('registrations'),
      fetchAllCollectionDocs<PurchaseRecord>('purchases'),
    ])
      .then(([salesRows, purRows]) => {
        if (!active) return;
        setSales(salesRows);
        setPurchases(purRows);
        setHasLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        try {
          handleFirestoreError(err, OperationType.LIST, 'registrations');
        } catch (wrapped) {
          throwAsyncError(wrapped);
        }
      });
    return () => {
      active = false;
    };
  }, [adminToken, throwAsyncError]);

  useEffect(() => {
    if (!previewState) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewState(null);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [previewState]);

  const yearOptions = useMemo(() => {
    const years = new Set<string>([
      String(currentYear - 2),
      String(currentYear - 1),
      String(currentYear),
      String(currentYear + 1),
    ]);
    sales.forEach((s) => {
      const iso = normalizeDateToIso(s.invoiceDate);
      if (iso.length >= 4 && /^\d{4}/.test(iso)) years.add(iso.slice(0, 4));
    });
    purchases.forEach((p) => {
      const iso = normalizeDateToIso(p.purchaseDate);
      if (iso.length >= 4 && /^\d{4}/.test(iso)) years.add(iso.slice(0, 4));
    });
    return Array.from(years).sort((a, b) => b.localeCompare(a));
  }, [sales, purchases, currentYear]);

  const fyOptions = useMemo(() => {
    const starts = new Set<number>([
      defaultFyStart - 2,
      defaultFyStart - 1,
      defaultFyStart,
      defaultFyStart + 1,
    ]);
    sales.forEach((s) => {
      const iso = normalizeDateToIso(s.invoiceDate);
      if (iso.length >= 7) {
        const y = Number(iso.slice(0, 4));
        const m = Number(iso.slice(5, 7));
        if (Number.isFinite(y) && Number.isFinite(m) && m >= 1 && m <= 12) {
          starts.add(getFinancialYearStart(y, m));
        }
      }
    });
    purchases.forEach((p) => {
      const iso = normalizeDateToIso(p.purchaseDate);
      if (iso.length >= 7) {
        const y = Number(iso.slice(0, 4));
        const m = Number(iso.slice(5, 7));
        if (Number.isFinite(y) && Number.isFinite(m) && m >= 1 && m <= 12) {
          starts.add(getFinancialYearStart(y, m));
        }
      }
    });
    return Array.from(starts).sort((a, b) => b - a);
  }, [sales, purchases, defaultFyStart]);

  const activeQuarterDef = useMemo(
    () => GST_QUARTERS.find((q) => q.value === selectedQuarter) ?? GST_QUARTERS[0],
    [selectedQuarter]
  );

  const fp = useMemo(() => {
    if (filingFrequency === 'quarterly') {
      return formatQuarterReturnPeriod(selectedFyStart, selectedQuarter);
    }
    return selectedMonth === 'ALL'
      ? `FY${selectedYear}`
      : formatReturnPeriod(selectedMonth, selectedYear);
  }, [filingFrequency, selectedFyStart, selectedQuarter, selectedMonth, selectedYear]);

  const filePeriodLabel = useMemo(() => {
    if (filingFrequency === 'quarterly') {
      return `${selectedQuarter}_${fp}`;
    }
    return fp;
  }, [filingFrequency, selectedQuarter, fp]);

  const periodSales = useMemo(
    () =>
      sales.filter((s) =>
        filingFrequency === 'quarterly'
          ? matchesQuarterPeriod(s.invoiceDate, selectedFyStart, selectedQuarter)
          : matchesReturnPeriod(s.invoiceDate, selectedYear, selectedMonth)
      ),
    [sales, filingFrequency, selectedFyStart, selectedQuarter, selectedYear, selectedMonth]
  );

  const periodPurchases = useMemo(
    () =>
      purchases.filter((p) =>
        filingFrequency === 'quarterly'
          ? matchesQuarterPeriod(p.purchaseDate, selectedFyStart, selectedQuarter)
          : matchesReturnPeriod(p.purchaseDate, selectedYear, selectedMonth)
      ),
    [purchases, filingFrequency, selectedFyStart, selectedQuarter, selectedYear, selectedMonth]
  );

  const gstr1 = useMemo(
    () => buildGstr1Summary(periodSales, profile, fp),
    [periodSales, profile, fp]
  );

  const gstr3b = useMemo(
    () => buildGstr3bSummary(periodSales, periodPurchases, profile, fp),
    [periodSales, periodPurchases, profile, fp]
  );

  const gstr2b = useMemo(
    () => buildGstr2bSummary(periodPurchases, profile, fp),
    [periodPurchases, profile, fp]
  );

  const b2bTotals = useMemo(() => {
    let taxableValue = 0;
    let igst = 0;
    let cgst = 0;
    let sgst = 0;
    let totalValue = 0;
    for (const inv of gstr1.b2bInvoices) {
      taxableValue += Number(inv.taxableValue) || 0;
      igst += Number(inv.igst) || 0;
      cgst += Number(inv.cgst) || 0;
      sgst += Number(inv.sgst) || 0;
      totalValue += Number(inv.totalValue) || 0;
    }
    return {
      taxableValue: roundCurrency(taxableValue),
      igst: roundCurrency(igst),
      cgst: roundCurrency(cgst),
      sgst: roundCurrency(sgst),
      totalValue: roundCurrency(totalValue),
    };
  }, [gstr1.b2bInvoices]);

  const b2csTotals = useMemo(() => {
    let count = 0;
    let txval = 0;
    let iamt = 0;
    let camt = 0;
    let samt = 0;
    for (const g of gstr1.b2csGroups) {
      count += g.count;
      txval += g.txval;
      iamt += g.iamt;
      camt += g.camt;
      samt += g.samt;
    }
    return {
      count,
      txval: roundCurrency(txval),
      iamt: roundCurrency(iamt),
      camt: roundCurrency(camt),
      samt: roundCurrency(samt),
    };
  }, [gstr1.b2csGroups]);

  const hsnTotals = useMemo(() => {
    let qty = 0;
    let txval = 0;
    let iamt = 0;
    let camt = 0;
    let samt = 0;
    let val = 0;
    for (const h of gstr1.hsnRows) {
      qty += h.qty;
      txval += h.txval;
      iamt += h.iamt;
      camt += h.camt;
      samt += h.samt;
      val += h.val;
    }
    return {
      qty,
      txval: roundCurrency(txval),
      iamt: roundCurrency(iamt),
      camt: roundCurrency(camt),
      samt: roundCurrency(samt),
      val: roundCurrency(val),
    };
  }, [gstr1.hsnRows]);

  const gstr2bEligibleTotals = useMemo(() => {
    let taxableValue = 0;
    let igst = 0;
    let cgst = 0;
    let sgst = 0;
    let totalValue = 0;
    for (const p of gstr2b.eligiblePurchases) {
      taxableValue += Number(p.taxableValue) || 0;
      igst += Number(p.igst) || 0;
      cgst += Number(p.cgst) || 0;
      sgst += Number(p.sgst) || 0;
      totalValue += Number(p.totalValue) || 0;
    }
    return {
      taxableValue: roundCurrency(taxableValue),
      igst: roundCurrency(igst),
      cgst: roundCurrency(cgst),
      sgst: roundCurrency(sgst),
      totalValue: roundCurrency(totalValue),
    };
  }, [gstr2b.eligiblePurchases]);

  const gstr2bMissingTotals = useMemo(() => {
    let taxableValue = 0;
    let totalTax = 0;
    let totalValue = 0;
    for (const p of gstr2b.missingGstinPurchases) {
      taxableValue += Number(p.taxableValue) || 0;
      totalTax += (Number(p.igst) || 0) + (Number(p.cgst) || 0) + (Number(p.sgst) || 0);
      totalValue += Number(p.totalValue) || 0;
    }
    return {
      taxableValue: roundCurrency(taxableValue),
      totalTax: roundCurrency(totalTax),
      totalValue: roundCurrency(totalValue),
    };
  }, [gstr2b.missingGstinPurchases]);

  const gstinTag = profile.gstin.trim().toUpperCase() || 'UNREGISTERED';
  const ownGstinValid = !profileDraft.gstin.trim() || isValidGstin(profileDraft.gstin);
  const recipientGstinValid =
    !profileDraft.defaultRecipientGstin.trim() ||
    isValidGstin(profileDraft.defaultRecipientGstin);
  const profileDirty =
    profileDraft.gstin !== profile.gstin ||
    profileDraft.legalName !== profile.legalName ||
    profileDraft.stateCode !== profile.stateCode ||
    profileDraft.classifySalesAs !== profile.classifySalesAs ||
    profileDraft.defaultRecipientGstin !== profile.defaultRecipientGstin ||
    profileDraft.defaultHsn !== profile.defaultHsn;

  const currentDownloadMeta = useMemo(() => {
    if (activeTab === 'gstr1') {
      return {
        label: 'GSTR-1 JSON',
        title: `GSTR-1 Return JSON (${filingFrequency === 'quarterly' ? `${selectedQuarter} · ` : ''}${fp})`,
        filename: `GSTR1_${gstinTag}_${filePeriodLabel}.json`,
        payload: gstr1.jsonPayload,
      };
    }
    if (activeTab === 'gstr3b') {
      return {
        label: 'GSTR-3B JSON',
        title: `GSTR-3B Return JSON (${filingFrequency === 'quarterly' ? `${selectedQuarter} · ` : ''}${fp})`,
        filename: `GSTR3B_${gstinTag}_${filePeriodLabel}.json`,
        payload: gstr3b.jsonPayload,
      };
    }
    return {
      label: 'GSTR-2B / ITC JSON',
      title: `GSTR-2B / ITC JSON (${filingFrequency === 'quarterly' ? `${selectedQuarter} · ` : ''}${fp})`,
      filename: `GSTR2B_ITC_${gstinTag}_${filePeriodLabel}.json`,
      payload: gstr2b.jsonPayload,
    };
  }, [
    activeTab,
    filingFrequency,
    selectedQuarter,
    fp,
    gstinTag,
    filePeriodLabel,
    gstr1.jsonPayload,
    gstr3b.jsonPayload,
    gstr2b.jsonPayload,
  ]);

  const handleDownloadCsv = (tab: ReturnTab) => {
    if (tab === 'gstr1') {
      exportGstr1ToCsv(gstr1, profile, fp, `GSTR1_${gstinTag}_${filePeriodLabel}.csv`);
    } else if (tab === 'gstr3b') {
      exportGstr3bToCsv(gstr3b, profile, fp, `GSTR3B_${gstinTag}_${filePeriodLabel}.csv`);
    } else {
      exportGstr2bToCsv(gstr2b, profile, fp, `GSTR2B_ITC_${gstinTag}_${filePeriodLabel}.csv`);
    }
  };

  const handleCopyJson = async () => {
    if (!previewState) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(previewState.payload, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div className="space-y-6">
      {/* Period Selector & Actions Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <span className="block text-[11px] font-medium text-slate-500 mb-1">
                Filing Frequency
              </span>
              <div className="inline-flex items-center p-0.5 bg-slate-100 border border-slate-200 rounded-lg">
                <button
                  type="button"
                  onClick={() => setFilingFrequency('monthly')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    filingFrequency === 'monthly'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Monthly
                </button>
                <button
                  type="button"
                  onClick={() => setFilingFrequency('quarterly')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    filingFrequency === 'quarterly'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Quarterly (QRMP)
                </button>
              </div>
            </div>

            {filingFrequency === 'monthly' ? (
              <>
                <div>
                  <label
                    htmlFor="gst-month"
                    className="block text-[11px] font-medium text-slate-500 mb-1"
                  >
                    Return Month
                  </label>
                  <select
                    id="gst-month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
                  >
                    {GST_MONTHS.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                    <option value="ALL">Full Year (All Months)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="gst-year"
                    className="block text-[11px] font-medium text-slate-500 mb-1"
                  >
                    Year
                  </label>
                  <select
                    id="gst-year"
                    value={selectedYear}
                    onChange={(e) => setSelectedYear(e.target.value)}
                    className="px-3 py-2 text-xs font-mono font-medium bg-white border border-slate-300 rounded-lg"
                  >
                    {yearOptions.map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="gst-quarter"
                    className="block text-[11px] font-medium text-slate-500 mb-1"
                  >
                    Quarter
                  </label>
                  <select
                    id="gst-quarter"
                    value={selectedQuarter}
                    onChange={(e) =>
                      setSelectedQuarter(e.target.value as GstQuarterKey)
                    }
                    className="px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
                  >
                    {GST_QUARTERS.map((q) => (
                      <option key={q.value} value={q.value}>
                        {q.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="gst-fy"
                    className="block text-[11px] font-medium text-slate-500 mb-1"
                  >
                    Financial Year
                  </label>
                  <select
                    id="gst-fy"
                    value={selectedFyStart}
                    onChange={(e) => setSelectedFyStart(Number(e.target.value))}
                    className="px-3 py-2 text-xs font-mono font-medium bg-white border border-slate-300 rounded-lg"
                  >
                    {fyOptions.map((fy) => (
                      <option key={fy} value={fy}>
                        {formatFinancialYearLabel(fy)}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}

            <div className="flex flex-col gap-0.5 pb-0.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono bg-slate-100 text-slate-700 rounded-lg">
                FP: <strong>{fp}</strong>
              </span>
              {filingFrequency === 'quarterly' && (
                <span className="text-[10px] text-slate-500 px-0.5">
                  {activeQuarterDef.shortMonths}{' '}
                  {selectedFyStart + activeQuarterDef.yearOffset}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowProfileSettings((p) => !p)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                showProfileSettings
                  ? 'bg-blue-50 border-blue-300 text-blue-700'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              GST Profile
            </button>
            <button
              type="button"
              onClick={() => void fetchAllData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() =>
                setPreviewState({
                  title: currentDownloadMeta.title,
                  filename: currentDownloadMeta.filename,
                  payload: currentDownloadMeta.payload,
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              Preview JSON
            </button>
            <button
              type="button"
              onClick={() => handleDownloadCsv(activeTab)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-emerald-700 bg-white border border-emerald-200 rounded-lg hover:bg-emerald-50 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Download {currentDownloadMeta.label.replace(' JSON', ' CSV')}
            </button>
            <button
              type="button"
              onClick={() =>
                downloadJsonFile(
                  currentDownloadMeta.payload,
                  currentDownloadMeta.filename
                )
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download {currentDownloadMeta.label}
            </button>
          </div>
        </div>

        {/* GST Business Profile Config (linked to Business Details) */}
        {showProfileSettings && (
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-3.5 py-2.5 bg-blue-50/70 border border-blue-200 rounded-lg">
              <div className="flex items-center gap-2 text-xs text-blue-900">
                <Link2 className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                <span>
                  Linked to <strong>Business Details</strong>
                  {businessDetailsLoaded && !businessDetails ? ' (not saved to cloud yet)' : ''}.
                  Saving here updates both GST Profile and Business Details.
                </span>
              </div>
              {onOpenBusinessDetails && (
                <button
                  type="button"
                  onClick={onOpenBusinessDetails}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-900 whitespace-nowrap self-start sm:self-center cursor-pointer"
                >
                  Edit full details
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="gst-own-gstin"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Your Business GSTIN
                </label>
                <input
                  id="gst-own-gstin"
                  type="text"
                  maxLength={15}
                  value={profileDraft.gstin}
                  onChange={(e) =>
                    updateProfileDraft(
                      'gstin',
                      e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                    )
                  }
                  placeholder="e.g. 08ABCDE1234F1Z5"
                  className={`w-full px-3 py-2 text-xs font-mono uppercase bg-white border rounded-lg ${
                    ownGstinValid ? 'border-slate-300' : 'border-red-500'
                  }`}
                />
                {!ownGstinValid && (
                  <p className="mt-1 text-[11px] text-red-700">
                    Enter a valid 15-character GSTIN format.
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="gst-legal-name"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Legal / Trade Name
                </label>
                <input
                  id="gst-legal-name"
                  type="text"
                  value={profileDraft.legalName}
                  onChange={(e) => updateProfileDraft('legalName', e.target.value)}
                  placeholder="Business legal name"
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label
                  htmlFor="gst-state"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  State / Place of Supply
                </label>
                <select
                  id="gst-state"
                  value={profileDraft.stateCode}
                  onChange={(e) => updateProfileDraft('stateCode', e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  {INDIAN_STATE_CODES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} — {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="gst-classify"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  GSTR-1 Sale Classification
                </label>
                <select
                  id="gst-classify"
                  value={profileDraft.classifySalesAs}
                  onChange={(e) =>
                    updateProfileDraft(
                      'classifySalesAs',
                      e.target.value === 'b2b' ? 'b2b' : 'b2cs'
                    )
                  }
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="b2cs">B2CS (Table 7 — Summary)</option>
                  <option value="b2b">B2B Regular (Table 4A — GSTIN)</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="gst-recipient-gstin"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Recipient GSTIN (for B2B Table 4A)
                </label>
                <input
                  id="gst-recipient-gstin"
                  type="text"
                  maxLength={15}
                  value={profileDraft.defaultRecipientGstin}
                  onChange={(e) =>
                    updateProfileDraft(
                      'defaultRecipientGstin',
                      e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                    )
                  }
                  placeholder="e.g. Bank / Client GSTIN"
                  className={`w-full px-3 py-2 text-xs font-mono uppercase bg-white border rounded-lg ${
                    recipientGstinValid ? 'border-slate-300' : 'border-red-500'
                  }`}
                />
                {!recipientGstinValid && (
                  <p className="mt-1 text-[11px] text-red-700">
                    Enter a valid 15-character recipient GSTIN.
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="gst-hsn"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Default HSN / SAC Code
                </label>
                <input
                  id="gst-hsn"
                  type="text"
                  maxLength={8}
                  value={profileDraft.defaultHsn}
                  onChange={(e) =>
                    updateProfileDraft(
                      'defaultHsn',
                      e.target.value.replace(/\D/g, '').slice(0, 8)
                    )
                  }
                  placeholder="9985"
                  className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pt-2">
              <div className="text-xs">
                {profileFeedback ? (
                  <span
                    role={profileFeedback.type === 'error' ? 'alert' : 'status'}
                    className={`inline-flex items-center gap-1.5 font-medium ${
                      profileFeedback.type === 'success'
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    {profileFeedback.type === 'success' ? (
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    )}
                    {profileFeedback.message}
                  </span>
                ) : profileDirty ? (
                  <span className="text-amber-700 font-medium">
                    Unsaved changes — click Save GST Profile to apply &amp; sync.
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {profileDirty && (
                  <button
                    type="button"
                    onClick={() => {
                      setProfileDraftOverride(null);
                      setProfileFeedback(null);
                    }}
                    disabled={savingProfile}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                  >
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSaveProfile()}
                  disabled={savingProfile}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingProfile ? 'Saving...' : 'Save GST Profile'}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {!profile.gstin.trim() && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-amber-900">
          <div className="flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <span>
              Set your 15-character <strong>Business GSTIN</strong> in <strong>GST Profile</strong> before uploading the downloaded JSON to the GST Portal (gst.gov.in).
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowProfileSettings(true)}
            className="text-xs font-semibold text-amber-800 underline whitespace-nowrap self-start sm:self-center cursor-pointer"
          >
            Configure GSTIN
          </button>
        </div>
      )}

      {/* 4-Column KPI Summary Strip */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Output Tax (GSTR-1)</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatCurrency(gstr1.totalTax)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {gstr1.invoiceCount} sale invoice{gstr1.invoiceCount === 1 ? '' : 's'} · Taxable {formatCurrency(gstr1.taxableValue)}
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Eligible ITC (GSTIN)</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {formatCurrency(
                gstr3b.itcWithGstin.iamt +
                  gstr3b.itcWithGstin.camt +
                  gstr3b.itcWithGstin.samt
              )}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {gstr3b.eligiblePurchaseCount} valid · {gstr3b.missingGstinPurchaseCount} missing GSTIN
            </p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Net Cash Payable (3B)</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-blue-700">
              {formatCurrency(gstr3b.offset.cashPayable.total)}
            </p>
            <p className="mt-1 text-xs text-slate-500">After Rule 88A ITC offset</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">ITC Carry Forward</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatCurrency(gstr3b.offset.creditCarryForward.total)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Unused input tax balance</p>
          </div>
        </div>
      </section>

      {/* Return Type Tabs + Quick Download Buttons */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-slate-200/80 rounded-lg self-start">
          {(
            [
              { id: 'gstr1', label: 'GSTR-1 (Sales)' },
              { id: 'gstr3b', label: 'GSTR-3B (Summary)' },
              { id: 'gstr2b', label: 'GSTR-2B / ITC' },
            ] as { id: ReturnTab; label: string }[]
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() =>
              downloadJsonFile(gstr1.jsonPayload, `GSTR1_${gstinTag}_${filePeriodLabel}.json`)
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5 text-blue-700" />
            GSTR-1 JSON
          </button>
          <button
            type="button"
            onClick={() => handleDownloadCsv('gstr1')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            GSTR-1 CSV
          </button>
          <button
            type="button"
            onClick={() =>
              downloadJsonFile(gstr3b.jsonPayload, `GSTR3B_${gstinTag}_${filePeriodLabel}.json`)
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5 text-blue-700" />
            GSTR-3B JSON
          </button>
          <button
            type="button"
            onClick={() => handleDownloadCsv('gstr3b')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            GSTR-3B CSV
          </button>
          <button
            type="button"
            onClick={() =>
              downloadJsonFile(gstr2b.jsonPayload, `GSTR2B_ITC_${gstinTag}_${filePeriodLabel}.json`)
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5 text-blue-700" />
            2B / ITC JSON
          </button>
          <button
            type="button"
            onClick={() => handleDownloadCsv('gstr2b')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            2B / ITC CSV
          </button>
        </div>
      </div>

      {/* Loading skeleton */}
      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
          ))}
        </div>
      ) : activeTab === 'gstr1' ? (
        <div className="space-y-6">
          {/* Table 4A — B2B Regular Invoices */}
          {gstr1.b2bInvoices.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Table 4A — B2B Regular Invoices
                  </h2>
                  <p className="text-xs text-slate-500">
                    Grouped in GSTR-1 JSON by each invoice&apos;s Recipient GSTIN (or GST Profile default when set).
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
                  {gstr1.b2bInvoices.length} invoice{gstr1.b2bInvoices.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                    <tr>
                      <th className="py-2.5 px-4 whitespace-nowrap">Invoice No.</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Date</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Recipient</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">GSTIN</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Rate (%)</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Taxable</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">IGST</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">CGST</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">SGST</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Invoice Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {gstr1.b2bInvoices.map((inv) => {
                      const invGstin = (inv.recipientGstin || '').trim().toUpperCase();
                      const displayGstin = isValidGstin(invGstin)
                        ? invGstin
                        : profile.defaultRecipientGstin.trim().toUpperCase();
                      return (
                        <tr key={inv.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                            {inv.billNo}
                          </td>
                          <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                            {isoToDMY(inv.invoiceDate) || inv.invoiceDate}
                          </td>
                          <td
                            className="py-2.5 px-4 max-w-[180px] truncate"
                            title={
                              inv.recipientName ||
                              (displayGstin === DEFAULT_SALE_RECIPIENT_GSTIN
                                ? DEFAULT_SALE_RECIPIENT_NAME
                                : inv.branchName)
                            }
                          >
                            {inv.recipientName ||
                              (displayGstin === DEFAULT_SALE_RECIPIENT_GSTIN
                                ? DEFAULT_SALE_RECIPIENT_NAME
                                : `${inv.branchCode} · ${inv.branchName}`)}
                          </td>
                          <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                            {displayGstin || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {inv.gstRate}%
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {formatCurrency(inv.taxableValue)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {formatCurrency(inv.igst)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {formatCurrency(inv.cgst)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {formatCurrency(inv.sgst)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                            {formatCurrency(inv.totalValue)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900">
                    <tr>
                      <td colSpan={5} className="py-2.5 px-4 whitespace-nowrap">
                        Total ({gstr1.b2bInvoices.length} invoice{gstr1.b2bInvoices.length === 1 ? '' : 's'})
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(b2bTotals.taxableValue)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(b2bTotals.igst)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(b2bTotals.cgst)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(b2bTotals.sgst)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(b2bTotals.totalValue)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          )}

          {/* Table 7 — B2CS (Unregistered / Summary Supplies) */}
          {(gstr1.invoiceCount === 0 || gstr1.b2csGroups.length > 0) && (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Table 7 — B2CS (Unregistered / Summary Supplies)
                  </h2>
                  <p className="text-xs text-slate-500">
                    Grouped by Supply Type (INTRA/INTER), Place of Supply, and GST Rate (%). Add a Recipient GSTIN on a sale invoice or configure GST Profile to classify it as Table 4A B2B.
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500 whitespace-nowrap">
                  {gstr1.b2csGroups.reduce((s, g) => s + g.count, 0)} invoice
                  {gstr1.b2csGroups.reduce((s, g) => s + g.count, 0) === 1 ? '' : 's'}
                </span>
              </div>

              {gstr1.invoiceCount === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 space-y-1">
                  <p>No sale invoices recorded for {fp}.</p>
                  {sales.length > 0 && (
                    <p className="text-slate-600">
                      Found <strong className="font-mono">{sales.length}</strong> total sale invoice
                      {sales.length === 1 ? '' : 's'} in other periods — switch Month, Quarter, or Financial Year above to view them.
                    </p>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                      <tr>
                        <th className="py-2.5 px-4 whitespace-nowrap">Supply Type</th>
                        <th className="py-2.5 px-4 whitespace-nowrap">POS</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Rate (%)</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Invoices</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">Taxable Value</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">IGST</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">CGST</th>
                        <th className="py-2.5 px-4 text-right whitespace-nowrap">SGST</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-slate-700">
                      {gstr1.b2csGroups.map((g, idx) => (
                        <tr key={idx}>
                          <td className="py-2.5 px-4 font-mono font-medium">{g.sply_ty}</td>
                          <td className="py-2.5 px-4 font-mono">{g.pos}</td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {g.rt}%
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {g.count}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium">
                            {formatCurrency(g.txval)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {formatCurrency(g.iamt)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {formatCurrency(g.camt)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                            {formatCurrency(g.samt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900">
                      <tr>
                        <td colSpan={3} className="py-2.5 px-4 whitespace-nowrap">
                          Total
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          {b2csTotals.count}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(b2csTotals.txval)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(b2csTotals.iamt)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(b2csTotals.camt)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(b2csTotals.samt)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* Table 12 — HSN Summary */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Table 12 — HSN-wise Summary of Outward Supplies
              </h2>
              <p className="text-xs text-slate-500">
                Automatically mapped by work category (CCTV → 8525, Alarm → 8531, Fire Exit → 8424, Other → {profile.defaultHsn || '9985'}).
              </p>
            </div>
            {gstr1.hsnRows.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">No HSN entries for {fp}.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                    <tr>
                      <th className="py-2.5 px-4 whitespace-nowrap">HSN / SAC</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Description</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Qty</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Rate (%)</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Taxable Value</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">IGST</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">CGST</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">SGST</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Total Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {gstr1.hsnRows.map((h) => (
                      <tr key={h.num}>
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-900">
                          {h.hsn_sc}
                        </td>
                        <td className="py-2.5 px-4">{h.desc}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {h.qty} {h.uqc}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {h.rt}%
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(h.txval)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(h.iamt)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(h.camt)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(h.samt)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                          {formatCurrency(h.val)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900">
                    <tr>
                      <td colSpan={2} className="py-2.5 px-4 whitespace-nowrap">
                        Total ({gstr1.hsnRows.length} HSN row{gstr1.hsnRows.length === 1 ? '' : 's'})
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {hsnTotals.qty}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono text-slate-400">—</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(hsnTotals.txval)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(hsnTotals.iamt)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(hsnTotals.camt)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(hsnTotals.samt)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(hsnTotals.val)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>

          {/* Table 13 — Documents Issued */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">
                Table 13 — Documents Issued During the Tax Period
              </h2>
              {gstr1.docIssuedRows.length > 0 && (
                <span className="text-xs text-slate-500">
                  {gstr1.docIssuedRows.length}{' '}
                  {gstr1.docIssuedRows.length === 1 ? 'series range' : 'series ranges'}
                </span>
              )}
            </div>
            {gstr1.docIssuedRows.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-500">
                No sale invoice serial numbers found in this tax period.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                    <tr>
                      <th className="py-2.5 px-4">Nature of Document</th>
                      <th className="py-2.5 px-4">Sr. No. From</th>
                      <th className="py-2.5 px-4">Sr. No. To</th>
                      <th className="py-2.5 px-4 text-right">Total Number</th>
                      <th className="py-2.5 px-4 text-right">Cancelled</th>
                      <th className="py-2.5 px-4 text-right">Net Issued</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {gstr1.docIssuedRows.map((row) => (
                      <tr key={`${row.num}-${row.from}-${row.to}`}>
                        <td className="py-2.5 px-4 font-medium">
                          Invoices for outward supply
                          {gstr1.docIssuedRows.length > 1 && (
                            <span className="ml-2 text-slate-400 font-normal">
                              #{row.num}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono">{row.from}</td>
                        <td className="py-2.5 px-4 font-mono">{row.to}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {row.totnum}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {row.cancel}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                          {row.net_issue}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {gstr1.docIssuedRows.length > 1 && (
                    <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900">
                      <tr>
                        <td className="py-2.5 px-4" colSpan={3}>
                          Total Documents Issued
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {gstr1.docIssuedTotals.totnum}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {gstr1.docIssuedTotals.cancel}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {gstr1.docIssuedTotals.net_issue}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}
            {(gstr1.docIssuedGaps.length > 0 ||
              gstr1.docIssuedDuplicateCount > 0 ||
              gstr1.docIssuedMissingCount > 0) && (
              <div className="px-5 py-3 bg-amber-50 border-t border-amber-200 text-xs text-amber-900 space-y-1">
                {gstr1.docIssuedGaps.length > 0 && (
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600" />
                    <div>
                      <span className="font-medium">
                        Non-contiguous ranges split for GSTN validation:
                      </span>{' '}
                      {gstr1.docIssuedGaps.slice(0, 5).join('; ')}
                      {gstr1.docIssuedGaps.length > 5 &&
                        ` (+${gstr1.docIssuedGaps.length - 5} more)`}
                    </div>
                  </div>
                )}
                {gstr1.docIssuedDuplicateCount > 0 && (
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600" />
                    <div>
                      <span className="font-medium">
                        {gstr1.docIssuedDuplicateCount} duplicate invoice{' '}
                        {gstr1.docIssuedDuplicateCount === 1 ? 'number' : 'numbers'}
                      </span>{' '}
                      excluded from Table 13 serial count (period has {gstr1.invoiceCount} sale{' '}
                      {gstr1.invoiceCount === 1 ? 'record' : 'records'}).
                    </div>
                  </div>
                )}
                {gstr1.docIssuedMissingCount > 0 && (
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-600" />
                    <div>
                      <span className="font-medium">
                        {gstr1.docIssuedMissingCount}{' '}
                        {gstr1.docIssuedMissingCount === 1 ? 'invoice is' : 'invoices are'} missing a
                        bill number
                      </span>{' '}
                      and could not be included in Table 13.
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      ) : activeTab === 'gstr3b' ? (
        <div className="space-y-6">
          {/* Table 3.1 */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Table 3.1 — Outward Supplies &amp; Inward Supplies Liable to Reverse Charge
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                  <tr>
                    <th className="py-2.5 px-4">Nature of Supplies</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Total Taxable</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Integrated Tax</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Central Tax</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">State/UT Tax</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Cess</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  <tr>
                    <td className="py-2.5 px-4 font-medium">
                      (a) Outward taxable supplies (other than zero rated, nil rated &amp; exempted)
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(gstr3b.outwardTaxable.txval)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.outwardTaxable.iamt)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.outwardTaxable.camt)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.outwardTaxable.samt)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(0)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4">
                      (c) Other outward supplies (Nil rated, exempted)
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.outwardNilExempt.txval)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">—</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">—</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">—</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">—</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Table 4 — Eligible ITC */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Table 4 — Eligible Input Tax Credit (ITC)
              </h2>
              <p className="text-xs text-slate-500">
                Only Purchase Invoices with a valid 15-character Supplier GSTIN are included in Net Eligible ITC; others are reported as ineligible until GSTIN is added.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                  <tr>
                    <th className="py-2.5 px-4">Details</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Integrated Tax</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Central Tax</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">State/UT Tax</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Cess</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  <tr className="bg-emerald-50/30">
                    <td className="py-2.5 px-4 font-semibold text-emerald-900">
                      (A)(5) All other ITC (Net Eligible — {gstr3b.eligiblePurchaseCount} bills)
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(gstr3b.itcWithGstin.iamt)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(gstr3b.itcWithGstin.camt)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatCurrency(gstr3b.itcWithGstin.samt)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(0)}
                    </td>
                  </tr>
                  {gstr3b.missingGstinPurchaseCount > 0 && (
                    <tr className="bg-amber-50/40">
                      <td className="py-2.5 px-4 font-medium text-amber-900">
                        (D)(2) Ineligible / Missing Supplier GSTIN ({gstr3b.missingGstinPurchaseCount} bills)
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-800">
                        {formatCurrency(gstr3b.itcWithoutGstin.iamt)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-800">
                        {formatCurrency(gstr3b.itcWithoutGstin.camt)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-800">
                        {formatCurrency(gstr3b.itcWithoutGstin.samt)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-800">
                        {formatCurrency(0)}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Table 6.1 — Payment of Tax (Official Rule 88A Cross-Utilization) */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Table 6.1 — Payment of Tax (Rule 88A ITC Cross-Utilization)
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                  <tr>
                    <th className="py-2.5 px-4">Tax Head</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Tax Payable</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Paid via IGST ITC</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Paid via CGST ITC</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Paid via SGST ITC</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">Cash Payable</th>
                    <th className="py-2.5 px-4 text-right whitespace-nowrap">ITC Carry Fwd</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700">
                  <tr>
                    <td className="py-2.5 px-4 font-semibold">Integrated Tax (IGST)</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.offset.payable.igst)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.offset.offsetByIgst.igst)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.offset.offsetByCgst.igst)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.offset.offsetBySgst.igst)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-blue-700">
                      {formatCurrency(gstr3b.offset.cashPayable.igst)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {formatCurrency(gstr3b.offset.creditCarryForward.igst)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-semibold">Central Tax (CGST)</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.offset.payable.cgst)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.offset.offsetByIgst.cgst)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.offset.offsetByCgst.cgst)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-400">
                      —
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-blue-700">
                      {formatCurrency(gstr3b.offset.cashPayable.cgst)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {formatCurrency(gstr3b.offset.creditCarryForward.cgst)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-4 font-semibold">State / UT Tax (SGST)</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.offset.payable.sgst)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.offset.offsetByIgst.sgst)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-400">
                      —
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(gstr3b.offset.offsetBySgst.sgst)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-blue-700">
                      {formatCurrency(gstr3b.offset.cashPayable.sgst)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {formatCurrency(gstr3b.offset.creditCarryForward.sgst)}
                    </td>
                  </tr>
                  <tr className="bg-slate-50 font-semibold text-slate-900">
                    <td className="py-2.5 px-4">Total</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatCurrency(
                        gstr3b.offset.payable.igst +
                          gstr3b.offset.payable.cgst +
                          gstr3b.offset.payable.sgst
                      )}
                    </td>
                    <td colSpan={3} />
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-blue-700">
                      {formatCurrency(gstr3b.offset.cashPayable.total)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                      {formatCurrency(gstr3b.offset.creditCarryForward.total)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : (
        /* GSTR-2B / ITC Purchase Register */
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Eligible ITC Purchases (Valid Supplier GSTIN)
                </h2>
                <p className="text-xs text-slate-500">
                  Included in GSTR-3B Table 4(A)(5) and GSTR-2B B2B JSON.
                </p>
              </div>
              <span className="text-xs font-mono text-emerald-700 font-semibold">
                {gstr2b.eligiblePurchases.length} bills
              </span>
            </div>
            {gstr2b.eligiblePurchases.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                No GSTIN-verified purchase invoices found for {fp}.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                    <tr>
                      <th className="py-2.5 px-4 whitespace-nowrap">Date</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Bill No.</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Supplier</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Supplier GSTIN</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Taxable</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">IGST</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">CGST</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">SGST</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {gstr2b.eligiblePurchases.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                          {isoToDMY(p.purchaseDate) || p.purchaseDate}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-medium">{p.billNo}</td>
                        <td className="py-2.5 px-4 max-w-[180px] truncate">{p.vendorName}</td>
                        <td className="py-2.5 px-4 font-mono uppercase text-emerald-700">
                          {p.vendorGstin}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(p.taxableValue)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(p.igst)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(p.cgst)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(p.sgst)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                          {formatCurrency(p.totalValue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold text-slate-900">
                    <tr>
                      <td colSpan={4} className="py-2.5 px-4 whitespace-nowrap">
                        Total ({gstr2b.eligiblePurchases.length} bill{gstr2b.eligiblePurchases.length === 1 ? '' : 's'})
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(gstr2bEligibleTotals.taxableValue)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(gstr2bEligibleTotals.igst)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(gstr2bEligibleTotals.cgst)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(gstr2bEligibleTotals.sgst)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(gstr2bEligibleTotals.totalValue)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>

          {gstr2b.missingGstinPurchases.length > 0 && (
            <section className="bg-white border border-amber-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 bg-amber-50/70 border-b border-amber-200 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-amber-900">
                    Action Needed — Missing Valid Supplier GSTIN
                  </h2>
                  <p className="text-xs text-amber-800">
                    Add a valid 15-character GSTIN on these purchase invoices to claim ITC in GSTR-3B.
                  </p>
                </div>
                <span className="text-xs font-mono font-semibold text-amber-900">
                  {gstr2b.missingGstinPurchases.length} bills
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                    <tr>
                      <th className="py-2.5 px-4 whitespace-nowrap">Date</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Bill No.</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Supplier</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Taxable</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Total Tax</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-700">
                    {gstr2b.missingGstinPurchases.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2.5 px-4 font-mono tabular-nums whitespace-nowrap">
                          {isoToDMY(p.purchaseDate) || p.purchaseDate}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-medium">{p.billNo}</td>
                        <td className="py-2.5 px-4 max-w-[220px] truncate">{p.vendorName}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatCurrency(p.taxableValue)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-800 font-medium">
                          {formatCurrency((p.igst || 0) + (p.cgst || 0) + (p.sgst || 0))}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                          {formatCurrency(p.totalValue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-amber-50/70 border-t border-amber-200 font-semibold text-amber-950">
                    <tr>
                      <td colSpan={3} className="py-2.5 px-4 whitespace-nowrap">
                        Total ({gstr2b.missingGstinPurchases.length} bill{gstr2b.missingGstinPurchases.length === 1 ? '' : 's'})
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(gstr2bMissingTotals.taxableValue)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-900 whitespace-nowrap">
                        {formatCurrency(gstr2bMissingTotals.totalTax)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatCurrency(gstr2bMissingTotals.totalValue)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* JSON Preview Modal */}
      <AnimatePresence>
        {previewState && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="gst-json-preview-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setPreviewState(null)}
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="relative z-10 bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden shadow-xl"
            >
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-mono text-slate-500 truncate">
                    {previewState.filename}
                  </p>
                  <h2
                    id="gst-json-preview-title"
                    className="text-base font-semibold text-slate-900"
                  >
                    {previewState.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewState(null)}
                  aria-label="Close JSON preview"
                  className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex-1 overflow-auto bg-slate-950 p-4">
                <pre className="text-xs font-mono text-emerald-300 leading-relaxed whitespace-pre">
                  {JSON.stringify(previewState.payload, null, 2)}
                </pre>
              </div>

              <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs text-slate-500 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <span>Formatted using official GSTN return schema &amp; DD-MM-YYYY dates.</span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyJson()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy JSON
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadJsonFile(previewState.payload, previewState.filename)
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download JSON
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
