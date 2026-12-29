'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileCheck2,
  RotateCcw,
  Save,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import {
  billLockDocId,
  checkBillNoDuplicate,
  normalizeBillNo,
} from '@/lib/billUniqueness';
import {
  type BranchRecord,
  fetchAllBranches,
  findBranchByCode,
  normalizeBranchCode,
} from '@/lib/branchDirectory';
import { useAdminAuth } from '@/components/AdminAuthProvider';
import { BranchCodeCombobox } from '@/components/BranchCodeCombobox';
import { DateInput } from '@/components/DateInput';
import { DistrictCombobox } from '@/components/DistrictCombobox';
import { WorkCombobox } from '@/components/WorkCombobox';
import {
  calculateTaxBreakdown,
  createInitialFormState,
  DEFAULT_SALE_RECIPIENT_GSTIN,
  DEFAULT_SALE_RECIPIENT_NAME,
  FIELD_CONSTRAINTS,
  formatCurrency,
  GST_RATE_PRESETS,
  type RegistrationFormState,
  type TaxMode,
  type ValidationErrors,
  validateRegistrationForm,
} from '@/lib/registrationSchema';
import { useAsyncError } from '@/hooks/use-async-error';

interface RegistrationFormProps {
  onOpenUserDashboard?: () => void;
  onOpenAdmin?: () => void;
}

interface SubmittedReceipt {
  id: string;
  billNo: string;
  branchName: string;
  totalValue: number;
}

function generateDocumentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `reg_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `reg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function RegistrationForm({
  onOpenUserDashboard,
  onOpenAdmin,
}: RegistrationFormProps) {
  const {
    currentUser,
    isUserAuthenticated,
    isAuthenticated: isAdminAuthenticated,
    adminUsername,
  } = useAdminAuth();
  const throwAsyncError = useAsyncError();

  const [form, setForm] = useState<RegistrationFormState>(() =>
    createInitialFormState({
      district: currentUser?.district || '',
      branchCode: currentUser?.branchCode || '',
    })
  );
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [duplicateBillNoError, setDuplicateBillNoError] = useState<string | null>(null);
  const [checkingBillNo, setCheckingBillNo] = useState(false);
  const [branches, setBranches] = useState<BranchRecord[]>([]);
  const [matchedBranch, setMatchedBranch] = useState<BranchRecord | null>(null);
  const [receipt, setReceipt] = useState<SubmittedReceipt | null>(null);
  const latestBillNoRef = useRef(form.billNo);
  const latestBranchCodeRef = useRef(form.branchCode);

  useEffect(() => {
    let active = true;
    fetchAllBranches()
      .then((rows) => {
        if (!active) return;
        setBranches(rows);
        const currentCode = normalizeBranchCode(latestBranchCodeRef.current);
        if (currentCode) {
          const hit =
            rows.find((b) => normalizeBranchCode(b.branchCode) === currentCode) ?? null;
          if (hit) {
            setMatchedBranch(hit);
            setForm((prev) => ({
              ...prev,
              branchCode: hit.branchCode,
              branchName: prev.branchName.trim() ? prev.branchName : hit.branchName,
              district: prev.district.trim() ? prev.district : hit.district,
              rbo: prev.rbo.trim() ? prev.rbo : hit.rbo || '',
            }));
          }
        }
      })
      .catch(() => {
        // Branch auto-fill directory is optional; manual entry remains available
      });
    return () => {
      active = false;
    };
  }, []);

  const calculation = useMemo(() => calculateTaxBreakdown(form), [form]);
  const allErrors = useMemo(() => validateRegistrationForm(form), [form]);

  const showError = (field: keyof ValidationErrors): string | undefined => {
    if (field === 'billNo' && duplicateBillNoError) {
      return duplicateBillNoError;
    }
    if (submitAttempted || touched[field]) {
      return allErrors[field];
    }
    return undefined;
  };

  const handleFieldChange = (
    field: keyof RegistrationFormState,
    value: string
  ) => {
    setSubmitError(null);
    if (field === 'billNo') {
      latestBillNoRef.current = value;
      setDuplicateBillNoError(null);
    }
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleBranchCodeChange = (
    nextCode: string,
    matched: BranchRecord | null
  ) => {
    setSubmitError(null);
    latestBranchCodeRef.current = nextCode;
    setMatchedBranch(matched);
    setForm((prev) => ({
      ...prev,
      branchCode: nextCode,
      ...(matched
        ? {
            branchName: matched.branchName,
            district: matched.district,
            rbo: matched.rbo || '',
          }
        : {}),
    }));
  };

  const handleBlur = (field: keyof RegistrationFormState) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const handleBranchCodeBlur = async () => {
    handleBlur('branchCode');
    const candidate = form.branchCode.trim();
    if (!candidate) return;
    try {
      const hit = await findBranchByCode(candidate, branches);
      if (hit && normalizeBranchCode(latestBranchCodeRef.current) === normalizeBranchCode(candidate)) {
        setMatchedBranch(hit);
        setForm((prev) => ({
          ...prev,
          branchCode: hit.branchCode,
          branchName: hit.branchName,
          district: hit.district,
          rbo: hit.rbo || prev.rbo,
        }));
      }
    } catch {
      // Manual entry fallback remains enabled
    }
  };

  const handleBillNoBlur = async () => {
    handleBlur('billNo');
    const candidate = form.billNo.trim();
    if (!candidate || allErrors.billNo) return;
    setCheckingBillNo(true);
    try {
      const isDup = await checkBillNoDuplicate(candidate);
      if (latestBillNoRef.current.trim() === candidate && isDup) {
        setDuplicateBillNoError(
          `Bill No. "${candidate}" is already registered. Duplicate Bill Nos. are not allowed.`
        );
      }
    } catch {
      // Non-blocking on blur; submit enforces uniqueness authoritatively
    } finally {
      setCheckingBillNo(false);
    }
  };

  const handleTaxModeChange = (mode: TaxMode) => {
    setSubmitError(null);
    setForm((prev) => {
      const next: RegistrationFormState = { ...prev, taxMode: mode };
      if (mode === 'manual') {
        const currentCalc = calculateTaxBreakdown(prev);
        next.cgst = currentCalc.cgst.toFixed(2);
        next.sgst = currentCalc.sgst.toFixed(2);
        next.igst = currentCalc.igst.toFixed(2);
      }
      return next;
    });
  };

  const handleReset = () => {
    latestBillNoRef.current = '';
    const defaultCode = currentUser?.branchCode || '';
    latestBranchCodeRef.current = defaultCode;
    const defaultHit = defaultCode
      ? branches.find((b) => normalizeBranchCode(b.branchCode) === normalizeBranchCode(defaultCode)) ?? null
      : null;
    setMatchedBranch(defaultHit);
    setForm(
      createInitialFormState({
        district: defaultHit?.district || currentUser?.district || '',
        branchCode: defaultHit?.branchCode || defaultCode,
      })
    );
    if (defaultHit) {
      setForm((prev) => ({
        ...prev,
        branchName: defaultHit.branchName,
        rbo: defaultHit.rbo || '',
      }));
    }
    setTouched({});
    setSubmitAttempted(false);
    setSubmitError(null);
    setDuplicateBillNoError(null);
    setReceipt(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    setSubmitError(null);

    const errors = validateRegistrationForm(form);
    if (Object.keys(errors).length > 0) {
      setSubmitError('Please resolve the highlighted validation errors before submitting.');
      return;
    }

    setSubmitting(true);
    const docId = generateDocumentId();
    const collectionPath = 'registrations';

    const submittedByUsername =
      isUserAuthenticated && currentUser
        ? currentUser.username
        : isAdminAuthenticated && adminUsername
        ? adminUsername.toLowerCase()
        : 'guest';

    const submittedByName =
      isUserAuthenticated && currentUser
        ? currentUser.displayName
        : isAdminAuthenticated && adminUsername
        ? adminUsername
        : 'Guest';

    const cleanBillNo = form.billNo.trim().slice(0, FIELD_CONSTRAINTS.billNo.maxLength);

    const payload = {
      district: form.district.trim().slice(0, FIELD_CONSTRAINTS.district.maxLength),
      branchCode: form.branchCode.trim().slice(0, FIELD_CONSTRAINTS.branchCode.maxLength),
      branchName: form.branchName.trim().slice(0, FIELD_CONSTRAINTS.branchName.maxLength),
      rbo: form.rbo.trim().slice(0, FIELD_CONSTRAINTS.rbo.maxLength),
      recipientName: (form.recipientName.trim() || DEFAULT_SALE_RECIPIENT_NAME).slice(
        0,
        FIELD_CONSTRAINTS.recipientName.maxLength
      ),
      recipientGstin: (
        form.recipientGstin.trim().toUpperCase() || DEFAULT_SALE_RECIPIENT_GSTIN
      ).slice(0, FIELD_CONSTRAINTS.recipientGstin.maxLength),
      billNo: cleanBillNo,
      invoiceDate: form.invoiceDate.trim(),
      challanDate: form.challanDate.trim(),
      work: form.work.trim().slice(0, FIELD_CONSTRAINTS.work.maxLength),
      taxMode: form.taxMode,
      gstRate: calculation.gstRate,
      taxableValue: calculation.taxableValue,
      cgst: calculation.cgst,
      sgst: calculation.sgst,
      igst: calculation.igst,
      totalValue: calculation.totalValue,
      submittedByUsername: submittedByUsername.slice(0, 64),
      submittedByName: submittedByName.slice(0, 120),
      status: 'submitted' as const,
      paymentStatus: 'pending' as const,
      paidAmount: 0,
      remainingAmount: calculation.totalValue,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      const isDuplicate = await checkBillNoDuplicate(cleanBillNo);
      if (isDuplicate) {
        const msg = `Bill No. "${cleanBillNo}" is already registered. Duplicate Bill Nos. are not allowed.`;
        setDuplicateBillNoError(msg);
        setSubmitError(msg);
        return;
      }

      const batch = writeBatch(db);
      batch.set(doc(db, collectionPath, docId), payload);
      batch.set(doc(db, 'billNumbers', billLockDocId(cleanBillNo)), {
        billNo: normalizeBillNo(cleanBillNo),
        registrationId: docId,
        createdAt: serverTimestamp(),
      });
      await batch.commit();

      setReceipt({
        id: docId,
        billNo: payload.billNo,
        branchName: payload.branchName,
        totalValue: payload.totalValue,
      });
      latestBillNoRef.current = '';
      setDuplicateBillNoError(null);
      const nextDefaultCode = currentUser?.branchCode || '';
      latestBranchCodeRef.current = nextDefaultCode;
      const nextDefaultHit = nextDefaultCode
        ? branches.find((b) => normalizeBranchCode(b.branchCode) === normalizeBranchCode(nextDefaultCode)) ?? null
        : null;
      setMatchedBranch(nextDefaultHit);
      setForm({
        ...createInitialFormState({
          district: nextDefaultHit?.district || currentUser?.district || '',
          branchCode: nextDefaultHit?.branchCode || nextDefaultCode,
        }),
        branchName: nextDefaultHit?.branchName || '',
        rbo: nextDefaultHit?.rbo || '',
      });
      setTouched({});
      setSubmitAttempted(false);
    } catch (err) {
      try {
        const dupAfterFailure = await checkBillNoDuplicate(cleanBillNo);
        if (dupAfterFailure) {
          const msg = `Bill No. "${cleanBillNo}" is already registered. Duplicate Bill Nos. are not allowed.`;
          setDuplicateBillNoError(msg);
          setSubmitError(msg);
          return;
        }
      } catch {
        // Fall through to standard Firestore error handler
      }
      try {
        handleFirestoreError(err, OperationType.CREATE, `${collectionPath}/${docId}`);
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const identityReady =
    !allErrors.district &&
    !allErrors.branchCode &&
    !allErrors.branchName &&
    !allErrors.rbo &&
    !allErrors.billNo &&
    !duplicateBillNoError;
  const scheduleWorkReady =
    !allErrors.invoiceDate && !allErrors.challanDate && !allErrors.work;
  const valuationReady =
    !allErrors.taxableValue &&
    !allErrors.gstRate &&
    !allErrors.cgst &&
    !allErrors.sgst &&
    !allErrors.igst &&
    !allErrors.totalValue;

  const displayCgst =
    form.taxMode === 'manual' ? form.cgst : calculation.cgst.toFixed(2);
  const displaySgst =
    form.taxMode === 'manual' ? form.sgst : calculation.sgst.toFixed(2);
  const displayIgst =
    form.taxMode === 'manual' ? form.igst : calculation.igst.toFixed(2);

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Page Header */}
      <div className="mb-8 flex flex-col md:flex-row md:items-end md:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500 tracking-wide">
            SES Portal / Add Invoice
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Add Invoice
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            Select a district of Rajasthan and enter branch, invoice, challan, and work particulars. CGST, SGST, IGST, and total bill value calculate automatically.
          </p>
        </div>

        {!isUserAuthenticated && onOpenUserDashboard && (
          <button
            type="button"
            onClick={onOpenUserDashboard}
            className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Sign in to track submissions
          </button>
        )}
      </div>

      {/* Submission Receipt Notice */}
      {receipt && (
        <div
          role="status"
          className="mb-6 bg-white border border-emerald-200 rounded-xl px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-slate-900">
                Invoice saved to database
              </p>
              <p className="text-xs text-slate-600 mt-0.5 tabular-nums">
                Bill No. {receipt.billNo} · {receipt.branchName} · Total{' '}
                <span className="font-mono font-medium text-slate-900">
                  {formatCurrency(receipt.totalValue)}
                </span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {isUserAuthenticated && onOpenUserDashboard && (
              <button
                type="button"
                onClick={onOpenUserDashboard}
                className="px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                View in User Dashboard
              </button>
            )}
            {isAdminAuthenticated && onOpenAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open Admin Dashboard
              </button>
            )}
            <button
              type="button"
              onClick={() => setReceipt(null)}
              className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Main Form Surface */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 sm:p-8"
        >
          {/* Section 1: Branch & Invoice Identity */}
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              01. Branch & Document Identity
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Core branch identifiers, Rajasthan district selection, and bill reference details.
            </p>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* BRANCH CODE (Auto-fills Branch Name & District) */}
              <div>
                <label
                  htmlFor="reg-branchCode"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Branch Code <span className="text-red-600">*</span>
                </label>
                <BranchCodeCombobox
                  id="reg-branchCode"
                  value={form.branchCode}
                  branches={branches}
                  maxLength={FIELD_CONSTRAINTS.branchCode.maxLength}
                  hasError={Boolean(showError('branchCode'))}
                  onChange={handleBranchCodeChange}
                  onBlur={() => void handleBranchCodeBlur()}
                />
                {matchedBranch && !showError('branchCode') && (
                  <p className="mt-1.5 text-xs text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Auto-filled: {matchedBranch.rbo ? `${matchedBranch.rbo} · ` : ''}
                      {matchedBranch.branchName} · {matchedBranch.district}
                    </span>
                  </p>
                )}
                {showError('branchCode') && (
                  <p className="mt-1.5 text-xs text-red-700 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{showError('branchCode')}</span>
                  </p>
                )}
              </div>

              {/* RBO */}
              <div>
                <label
                  htmlFor="reg-rbo"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  RBO
                </label>
                <DistrictCombobox
                  id="reg-rbo"
                  value={form.rbo}
                  onChange={(nextRbo) => handleFieldChange('rbo', nextRbo)}
                  onBlur={() => handleBlur('rbo')}
                  placeholder="Select RBO district..."
                  hasError={Boolean(showError('rbo'))}
                />
                {showError('rbo') && (
                  <p className="mt-1.5 text-xs text-red-700 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{showError('rbo')}</span>
                  </p>
                )}
              </div>

              {/* BRANCH NAME */}
              <div>
                <label
                  htmlFor="reg-branchName"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Branch Name <span className="text-red-600">*</span>
                </label>
                <input
                  id="reg-branchName"
                  type="text"
                  value={form.branchName}
                  onChange={(e) => handleFieldChange('branchName', e.target.value)}
                  onBlur={() => handleBlur('branchName')}
                  maxLength={FIELD_CONSTRAINTS.branchName.maxLength}
                  placeholder="e.g. MI Road Main Branch"
                  aria-invalid={Boolean(showError('branchName'))}
                  className={`w-full px-3.5 py-2.5 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 transition-colors ${
                    showError('branchName')
                      ? 'border-red-500 focus:ring-red-200'
                      : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                  }`}
                />
                {showError('branchName') && (
                  <p className="mt-1.5 text-xs text-red-700 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{showError('branchName')}</span>
                  </p>
                )}
              </div>

              {/* DISTRICT (Searchable Rajasthan Districts) */}
              <div>
                <label
                  htmlFor="reg-district"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  District (Rajasthan) <span className="text-red-600">*</span>
                </label>
                <DistrictCombobox
                  id="reg-district"
                  value={form.district}
                  onChange={(nextDistrict) =>
                    handleFieldChange('district', nextDistrict)
                  }
                  onBlur={() => handleBlur('district')}
                  placeholder="Search Rajasthan district..."
                  hasError={Boolean(showError('district'))}
                />
                {showError('district') && (
                  <p className="mt-1.5 text-xs text-red-700 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{showError('district')}</span>
                  </p>
                )}
              </div>

              {/* BILL NO. */}
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="reg-billNo"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Bill No. <span className="text-red-600">*</span>
                  </label>
                  {checkingBillNo && (
                    <span className="text-[11px] text-slate-500">Checking uniqueness...</span>
                  )}
                </div>
                <input
                  id="reg-billNo"
                  type="text"
                  value={form.billNo}
                  onChange={(e) => handleFieldChange('billNo', e.target.value)}
                  onBlur={() => void handleBillNoBlur()}
                  maxLength={FIELD_CONSTRAINTS.billNo.maxLength}
                  placeholder="e.g. INV-2026-089"
                  aria-invalid={Boolean(showError('billNo'))}
                  className={`w-full px-3.5 py-2.5 text-sm font-mono bg-white border rounded-lg focus:outline-none focus:ring-2 transition-colors ${
                    showError('billNo')
                      ? 'border-red-500 focus:ring-red-200'
                      : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                  }`}
                />
                {showError('billNo') && (
                  <p className="mt-1.5 text-xs text-red-700 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{showError('billNo')}</span>
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Section 2: Dates & Work Particulars */}
          <div className="mt-8 pt-8 border-t border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">
              02. Dates & Work Particulars
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Invoice and challan dates along with work execution summary.
            </p>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-5">
              {/* INVOICE DATE */}
              <div>
                <label
                  htmlFor="reg-invoiceDate"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Invoice Date <span className="text-red-600">*</span>
                </label>
                <DateInput
                  id="reg-invoiceDate"
                  value={form.invoiceDate}
                  onChange={(iso) => handleFieldChange('invoiceDate', iso)}
                  onBlur={() => handleBlur('invoiceDate')}
                  ariaInvalid={Boolean(showError('invoiceDate'))}
                  className={`w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border rounded-lg focus:outline-none focus:ring-2 transition-colors ${
                    showError('invoiceDate')
                      ? 'border-red-500 focus:ring-red-200'
                      : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                  }`}
                />
                {showError('invoiceDate') && (
                  <p className="mt-1.5 text-xs text-red-700 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{showError('invoiceDate')}</span>
                  </p>
                )}
              </div>

              {/* CHALLAN DATE */}
              <div>
                <label
                  htmlFor="reg-challanDate"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Challan Date <span className="text-red-600">*</span>
                </label>
                <DateInput
                  id="reg-challanDate"
                  value={form.challanDate}
                  onChange={(iso) => handleFieldChange('challanDate', iso)}
                  onBlur={() => handleBlur('challanDate')}
                  ariaInvalid={Boolean(showError('challanDate'))}
                  className={`w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border rounded-lg focus:outline-none focus:ring-2 transition-colors ${
                    showError('challanDate')
                      ? 'border-red-500 focus:ring-red-200'
                      : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                  }`}
                />
                {showError('challanDate') && (
                  <p className="mt-1.5 text-xs text-red-700 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{showError('challanDate')}</span>
                  </p>
                )}
              </div>

              {/* WORK */}
              <div className="sm:col-span-2">
                <label
                  htmlFor="reg-work"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Work <span className="text-red-600">*</span>
                </label>
                <WorkCombobox
                  id="reg-work"
                  value={form.work}
                  onChange={(nextWork) => handleFieldChange('work', nextWork)}
                  onBlur={() => handleBlur('work')}
                  hasError={Boolean(showError('work'))}
                />
                {showError('work') && (
                  <p className="mt-1.5 text-xs text-red-700 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{showError('work')}</span>
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Section 3: Valuation & Automatic GST Calculation */}
          <div className="mt-8 pt-8 border-t border-slate-200">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  03. Valuation & GST Calculation
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Choose intra-state, inter-state, or manual GST to compute tax and total value automatically.
                </p>
              </div>

              {/* Tax Mode Segmented Control */}
              <div
                role="group"
                aria-label="GST calculation mode"
                className="inline-flex items-center p-1 bg-slate-100 rounded-lg self-start"
              >
                <button
                  type="button"
                  onClick={() => handleTaxModeChange('intra')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    form.taxMode === 'intra'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  CGST + SGST
                </button>
                <button
                  type="button"
                  onClick={() => handleTaxModeChange('inter')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    form.taxMode === 'inter'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  IGST
                </button>
                <button
                  type="button"
                  onClick={() => handleTaxModeChange('manual')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    form.taxMode === 'manual'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Manual
                </button>
              </div>
            </div>

            {/* Taxable Value + Rate */}
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label
                  htmlFor="reg-taxableValue"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Taxable Value (INR) <span className="text-red-600">*</span>
                </label>
                <input
                  id="reg-taxableValue"
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.taxableValue}
                  onChange={(e) => handleFieldChange('taxableValue', e.target.value)}
                  onBlur={() => handleBlur('taxableValue')}
                  placeholder="0.00"
                  aria-invalid={Boolean(showError('taxableValue'))}
                  className={`w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border rounded-lg focus:outline-none focus:ring-2 transition-colors ${
                    showError('taxableValue')
                      ? 'border-red-500 focus:ring-red-200'
                      : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                  }`}
                />
                {showError('taxableValue') && (
                  <p className="mt-1.5 text-xs text-red-700 flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{showError('taxableValue')}</span>
                  </p>
                )}
              </div>

              {form.taxMode !== 'manual' ? (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="reg-gstRate"
                      className="block text-xs font-medium text-slate-700"
                    >
                      GST Rate (%) <span className="text-red-600">*</span>
                    </label>
                    <div className="flex items-center gap-1">
                      {GST_RATE_PRESETS.map((rate) => (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => handleFieldChange('gstRate', String(rate))}
                          className={`px-2 py-0.5 text-[11px] font-mono tabular-nums rounded transition-colors cursor-pointer ${
                            Number(form.gstRate) === rate
                              ? 'bg-blue-700 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {rate}%
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    id="reg-gstRate"
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={form.gstRate}
                    onChange={(e) => handleFieldChange('gstRate', e.target.value)}
                    onBlur={() => handleBlur('gstRate')}
                    aria-invalid={Boolean(showError('gstRate'))}
                    className={`w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-white border rounded-lg focus:outline-none focus:ring-2 transition-colors ${
                      showError('gstRate')
                        ? 'border-red-500 focus:ring-red-200'
                        : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                    }`}
                  />
                  {showError('gstRate') && (
                    <p className="mt-1.5 text-xs text-red-700 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{showError('gstRate')}</span>
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex items-end pb-2.5">
                  <p className="text-xs text-slate-600">
                    Manual mode active: enter exact CGST, SGST, and IGST amounts below. Total Value updates automatically.
                  </p>
                </div>
              )}
            </div>

            {/* CGST, SGST, IGST, TOTAL VALUE */}
            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label
                  htmlFor="reg-cgst"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  CGST {form.taxMode === 'intra' ? `(${calculation.gstRate / 2}%)` : ''}
                </label>
                <input
                  id="reg-cgst"
                  type="number"
                  step="0.01"
                  min="0"
                  readOnly={form.taxMode !== 'manual'}
                  value={displayCgst}
                  onChange={(e) => handleFieldChange('cgst', e.target.value)}
                  onBlur={() => handleBlur('cgst')}
                  aria-invalid={Boolean(showError('cgst'))}
                  className={`w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border rounded-lg focus:outline-none transition-colors ${
                    form.taxMode !== 'manual'
                      ? 'bg-slate-50 border-slate-200 text-slate-700 cursor-default'
                      : showError('cgst')
                      ? 'bg-white border-red-500 focus:ring-2 focus:ring-red-200'
                      : 'bg-white border-slate-300 focus:border-blue-700 focus:ring-2 focus:ring-blue-100'
                  }`}
                />
                {showError('cgst') && (
                  <p className="mt-1 text-xs text-red-700">{showError('cgst')}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="reg-sgst"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  SGST {form.taxMode === 'intra' ? `(${calculation.gstRate / 2}%)` : ''}
                </label>
                <input
                  id="reg-sgst"
                  type="number"
                  step="0.01"
                  min="0"
                  readOnly={form.taxMode !== 'manual'}
                  value={displaySgst}
                  onChange={(e) => handleFieldChange('sgst', e.target.value)}
                  onBlur={() => handleBlur('sgst')}
                  aria-invalid={Boolean(showError('sgst'))}
                  className={`w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border rounded-lg focus:outline-none transition-colors ${
                    form.taxMode !== 'manual'
                      ? 'bg-slate-50 border-slate-200 text-slate-700 cursor-default'
                      : showError('sgst')
                      ? 'bg-white border-red-500 focus:ring-2 focus:ring-red-200'
                      : 'bg-white border-slate-300 focus:border-blue-700 focus:ring-2 focus:ring-blue-100'
                  }`}
                />
                {showError('sgst') && (
                  <p className="mt-1 text-xs text-red-700">{showError('sgst')}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="reg-igst"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  IGST {form.taxMode === 'inter' ? `(${calculation.gstRate}%)` : ''}
                </label>
                <input
                  id="reg-igst"
                  type="number"
                  step="0.01"
                  min="0"
                  readOnly={form.taxMode !== 'manual'}
                  value={displayIgst}
                  onChange={(e) => handleFieldChange('igst', e.target.value)}
                  onBlur={() => handleBlur('igst')}
                  aria-invalid={Boolean(showError('igst'))}
                  className={`w-full px-3.5 py-2.5 text-sm font-mono tabular-nums border rounded-lg focus:outline-none transition-colors ${
                    form.taxMode !== 'manual'
                      ? 'bg-slate-50 border-slate-200 text-slate-700 cursor-default'
                      : showError('igst')
                      ? 'bg-white border-red-500 focus:ring-2 focus:ring-red-200'
                      : 'bg-white border-slate-300 focus:border-blue-700 focus:ring-2 focus:ring-blue-100'
                  }`}
                />
                {showError('igst') && (
                  <p className="mt-1 text-xs text-red-700">{showError('igst')}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="reg-totalValue"
                  className="block text-xs font-semibold text-slate-900 mb-1.5"
                >
                  Total Value (Auto)
                </label>
                <input
                  id="reg-totalValue"
                  type="text"
                  readOnly
                  value={calculation.totalValue.toFixed(2)}
                  className="w-full px-3.5 py-2.5 text-sm font-mono font-semibold tabular-nums bg-slate-900 text-white border border-slate-900 rounded-lg cursor-default"
                />
              </div>
            </div>
          </div>

          {/* Submit Error Summary */}
          {submitError && (
            <div
              role="alert"
              className="mt-6 px-4 py-3 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2.5 text-xs text-red-800"
            >
              <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          {/* Action Bar */}
          <div className="mt-8 pt-6 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <button
              type="button"
              onClick={handleReset}
              disabled={submitting}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Reset Form
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              {submitting ? 'Saving Invoice...' : 'Submit Invoice'}
            </button>
          </div>
        </form>

        {/* Right Sticky Summary Column */}
        <aside className="lg:col-span-4 lg:sticky lg:top-24 bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div>
            <p className="text-xs font-medium text-slate-500">Live Calculation</p>
            <h3 className="mt-1 text-lg font-semibold text-slate-900">
              Bill Summary
            </h3>
          </div>

          <dl className="space-y-3 text-sm border-t border-slate-200 pt-4">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-600">Taxable Value</dt>
              <dd className="font-mono tabular-nums text-slate-900">
                {formatCurrency(calculation.taxableValue)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-600">CGST</dt>
              <dd className="font-mono tabular-nums text-slate-900">
                {formatCurrency(calculation.cgst)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-600">SGST</dt>
              <dd className="font-mono tabular-nums text-slate-900">
                {formatCurrency(calculation.sgst)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-slate-600">IGST</dt>
              <dd className="font-mono tabular-nums text-slate-900">
                {formatCurrency(calculation.igst)}
              </dd>
            </div>
            <div className="pt-3 border-t border-slate-200 flex items-baseline justify-between gap-4">
              <dt className="font-semibold text-slate-900">Total Value</dt>
              <dd className="text-xl font-bold font-mono tabular-nums text-blue-700">
                {formatCurrency(calculation.totalValue)}
              </dd>
            </div>
          </dl>

          <div className="border-t border-slate-200 pt-5 space-y-2.5">
            <p className="text-xs font-medium text-slate-700">
              Validation Checklist
            </p>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Branch & Bill Identity</span>
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    identityReady ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  {identityReady ? 'Ready' : 'Incomplete'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Dates & Work Particulars</span>
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    scheduleWorkReady ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  {scheduleWorkReady ? 'Ready' : 'Incomplete'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Taxable & GST Valuation</span>
                <span
                  className={`inline-flex items-center gap-1 font-medium ${
                    valuationReady ? 'text-emerald-700' : 'text-slate-500'
                  }`}
                >
                  <FileCheck2 className="w-3.5 h-3.5" />
                  {valuationReady ? 'Ready' : 'Incomplete'}
                </span>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 text-xs text-slate-500 leading-relaxed">
            {isUserAuthenticated && currentUser
              ? `Recording under user ${currentUser.displayName} (${currentUser.username}). View anytime in User Dashboard.`
              : isAdminAuthenticated && adminUsername
              ? `Recording under administrator ${adminUsername}.`
              : 'Entries save directly to Firestore. Sign in via User Login to track submissions in your User Dashboard.'}
          </div>
        </aside>
      </div>
    </div>
  );
}
