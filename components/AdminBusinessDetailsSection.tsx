'use client';

import React, { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Landmark,
  Link2,
  MapPin,
  ReceiptText,
  RefreshCw,
  RotateCcw,
  Save,
} from 'lucide-react';
import { DistrictCombobox } from '@/components/DistrictCombobox';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { INDIAN_STATE_CODES, isValidGstin } from '@/lib/gstReturn';
import {
  BUSINESS_DETAILS_COLLECTION,
  BUSINESS_DETAILS_CONSTRAINTS,
  BUSINESS_DETAILS_DOC_ID,
  type BusinessDetailsFormState,
  type BusinessDetailsRecord,
  type BusinessDetailsValidationErrors,
  createDefaultBusinessDetails,
  extractPanFromGstin,
  extractStateCodeFromGstin,
  fetchBusinessDetails,
  GST_PROFILE_STORAGE_KEY,
  mergeProfileIntoBusinessDetails,
  parseStoredGstProfile,
  saveBusinessDetails,
  validateBusinessDetailsForm,
} from '@/lib/businessDetailsSchema';
import { useAsyncError } from '@/hooks/use-async-error';

interface AdminBusinessDetailsSectionProps {
  adminToken: string | null;
  adminUsername: string;
  initialRecord: BusinessDetailsRecord | null;
  initialLoaded: boolean;
  onUnauthorized: () => void;
  onSaved: (record: BusinessDetailsRecord) => void;
  onOpenGstReturn: () => void;
}

function recordToFormState(record: BusinessDetailsRecord): BusinessDetailsFormState {
  return {
    legalName: record.legalName,
    tradeName: record.tradeName,
    gstin: record.gstin,
    pan: record.pan,
    stateCode: record.stateCode,
    district: record.district,
    address: record.address,
    pincode: record.pincode,
    phone: record.phone,
    email: record.email,
    website: record.website,
    defaultRecipientName: record.defaultRecipientName,
    defaultRecipientGstin: record.defaultRecipientGstin,
    classifySalesAs: record.classifySalesAs,
    defaultHsn: record.defaultHsn,
    bankName: record.bankName,
    accountHolder: record.accountHolder,
    accountNumber: record.accountNumber,
    ifscCode: record.ifscCode,
    branchName: record.branchName,
  };
}

function areFormsEqual(a: BusinessDetailsFormState, b: BusinessDetailsFormState): boolean {
  const keys = Object.keys(a) as Array<keyof BusinessDetailsFormState>;
  return keys.every((k) => a[k] === b[k]);
}

export function AdminBusinessDetailsSection({
  adminToken,
  adminUsername,
  initialRecord,
  initialLoaded,
  onUnauthorized,
  onSaved,
  onOpenGstReturn,
}: AdminBusinessDetailsSectionProps) {
  const throwAsyncError = useAsyncError();

  const cacheListenersRef = useRef(new Set<() => void>());
  const subscribeCache = useCallback((listener: () => void) => {
    const listeners = cacheListenersRef.current;
    listeners.add(listener);
    window.addEventListener('storage', listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('storage', listener);
    };
  }, []);
  const rawCachedProfile = useSyncExternalStore(
    subscribeCache,
    () => {
      try {
        return window.localStorage.getItem(GST_PROFILE_STORAGE_KEY);
      } catch {
        return null;
      }
    },
    () => null
  );

  const [overrideRecord, setOverrideRecord] = useState<BusinessDetailsRecord | null | undefined>(
    undefined
  );
  const [draftForm, setDraftForm] = useState<BusinessDetailsFormState | null>(null);
  const [refreshedOnce, setRefreshedOnce] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<BusinessDetailsValidationErrors>({});
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const savedRecord = overrideRecord !== undefined ? overrideRecord : initialRecord;
  const hasLoaded = initialLoaded || refreshedOnce;

  const baseline = useMemo<BusinessDetailsFormState>(() => {
    if (savedRecord) return recordToFormState(savedRecord);
    if (!rawCachedProfile) return createDefaultBusinessDetails();
    return mergeProfileIntoBusinessDetails(
      createDefaultBusinessDetails(),
      parseStoredGstProfile(rawCachedProfile)
    );
  }, [savedRecord, rawCachedProfile]);

  const form = draftForm ?? baseline;
  const isDirty = useMemo(() => draftForm !== null && !areFormsEqual(draftForm, baseline), [draftForm, baseline]);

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

  const loadFromServer = useCallback(async () => {
    if (!adminToken) return;
    setRefreshing(true);
    setFeedback(null);
    try {
      const ok = await verifyAdminSession();
      if (!ok) return;
      const rec = await fetchBusinessDetails();
      if (rec) {
        setOverrideRecord(rec);
        setDraftForm(null);
        cacheListenersRef.current.forEach((l) => l());
        onSaved(rec);
      } else {
        setOverrideRecord(null);
        setDraftForm(null);
      }
      setErrors({});
      setRefreshedOnce(true);
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          OperationType.GET,
          `${BUSINESS_DETAILS_COLLECTION}/${BUSINESS_DETAILS_DOC_ID}`
        );
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setRefreshing(false);
    }
  }, [adminToken, verifyAdminSession, onSaved, throwAsyncError]);

  const updateField = <K extends keyof BusinessDetailsFormState>(
    key: K,
    value: BusinessDetailsFormState[K]
  ) => {
    setFeedback(null);
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setDraftForm((prev) => {
      const current = prev ?? baseline;
      const next: BusinessDetailsFormState = { ...current, [key]: value };
      if (key === 'gstin' && typeof value === 'string') {
        const clean = value.toUpperCase();
        const derivedState = extractStateCodeFromGstin(clean);
        if (derivedState && INDIAN_STATE_CODES.some((s) => s.code === derivedState)) {
          next.stateCode = derivedState;
        }
        const derivedPan = extractPanFromGstin(clean);
        if (derivedPan && !current.pan.trim()) {
          next.pan = derivedPan;
        }
      }
      return next;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const validationErrors = validateBusinessDetailsForm(form);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      setFeedback({
        type: 'error',
        message: 'Please fix the highlighted fields before saving.',
      });
      return;
    }

    setSaving(true);
    try {
      const ok = await verifyAdminSession();
      if (!ok) return;

      const saved = await saveBusinessDetails(
        form,
        adminUsername,
        savedRecord !== null
      );
      setOverrideRecord(saved);
      setDraftForm(null);
      setErrors({});
      cacheListenersRef.current.forEach((l) => l());
      onSaved(saved);
      setFeedback({
        type: 'success',
        message: 'Business details saved and synced with your GST Profile.',
      });
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          OperationType.WRITE,
          `${BUSINESS_DETAILS_COLLECTION}/${BUSINESS_DETAILS_DOC_ID}`
        );
      } catch (wrapped) {
        const msg = wrapped instanceof Error ? wrapped.message : 'Unable to save business details.';
        setFeedback({ type: 'error', message: msg });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleResetChanges = () => {
    setDraftForm(null);
    setErrors({});
    setFeedback(null);
  };

  const loading = refreshing || !hasLoaded;
  const gstinClean = form.gstin.trim().toUpperCase();
  const gstinValid = !gstinClean || isValidGstin(gstinClean);
  const selectedStateName =
    INDIAN_STATE_CODES.find((s) => s.code === form.stateCode)?.name || 'Rajasthan';

  return (
    <div className="space-y-6">
      {/* Top Link & Status Strip */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <Building2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
                {form.legalName.trim() || 'Business Profile'}
              </h2>
              <span
                className={`text-[11px] font-mono px-2 py-0.5 rounded-md border ${
                  gstinClean && gstinValid
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {gstinClean || 'UNREGISTERED'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 flex flex-wrap items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-blue-700 shrink-0" />
              <span>
                Linked live to <strong>GST Profile</strong> ({form.stateCode} — {selectedStateName},{' '}
                {form.classifySalesAs.toUpperCase()}, HSN {form.defaultHsn || '9985'})
              </span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadFromServer()}
            disabled={loading || saving}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={onOpenGstReturn}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
          >
            Open GST Return
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`px-4 py-3 rounded-xl border flex items-center gap-2.5 text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {!savedRecord && hasLoaded && !feedback && (
        <div className="px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5 text-xs text-amber-900">
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>
            Business Details have not been saved to the cloud yet. Review the fields below and click{' '}
            <strong>Save Business Details</strong> so they stay synced across devices and inside GST
            Return Filing.
          </span>
        </div>
      )}

      <form onSubmit={handleSave} noValidate className="space-y-6">
        {/* 1. Business Identity & Tax Registration */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <Building2 className="w-4 h-4 text-blue-700 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Business Identity &amp; Registration
              </h3>
              <p className="text-xs text-slate-500">
                Core legal identity, GSTIN, PAN, and contact details used on returns and records.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="sm:col-span-2 lg:col-span-2">
              <label
                htmlFor="bd-legal-name"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Legal Name <span className="text-red-600">*</span>
              </label>
              <input
                id="bd-legal-name"
                type="text"
                maxLength={BUSINESS_DETAILS_CONSTRAINTS.legalName.max}
                value={form.legalName}
                onChange={(e) => updateField('legalName', e.target.value)}
                placeholder="e.g. Shree Enterprises Security"
                className={`w-full px-3.5 py-2 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700 ${
                  errors.legalName ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {errors.legalName && (
                <p className="mt-1 text-[11px] text-red-700">{errors.legalName}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="bd-trade-name"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Trade / Brand Name
              </label>
              <input
                id="bd-trade-name"
                type="text"
                maxLength={BUSINESS_DETAILS_CONSTRAINTS.tradeName.max}
                value={form.tradeName}
                onChange={(e) => updateField('tradeName', e.target.value)}
                placeholder="Optional trade name"
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700"
              />
            </div>

            <div>
              <label
                htmlFor="bd-gstin"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Business GSTIN <span className="text-[11px] font-normal text-blue-700">(GST Profile)</span>
              </label>
              <input
                id="bd-gstin"
                type="text"
                maxLength={15}
                value={form.gstin}
                onChange={(e) =>
                  updateField('gstin', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                }
                placeholder="e.g. 08ABCDE1234F1Z5"
                className={`w-full px-3.5 py-2 text-sm font-mono uppercase bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700 ${
                  errors.gstin || !gstinValid ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {errors.gstin ? (
                <p className="mt-1 text-[11px] text-red-700">{errors.gstin}</p>
              ) : (
                <p className="mt-1 text-[11px] text-slate-400">
                  Auto-fills State Code &amp; PAN when valid.
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="bd-pan"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                PAN Number
              </label>
              <input
                id="bd-pan"
                type="text"
                maxLength={10}
                value={form.pan}
                onChange={(e) =>
                  updateField('pan', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                }
                placeholder="e.g. ABCDE1234F"
                className={`w-full px-3.5 py-2 text-sm font-mono uppercase bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700 ${
                  errors.pan ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {errors.pan && <p className="mt-1 text-[11px] text-red-700">{errors.pan}</p>}
            </div>

            <div>
              <label
                htmlFor="bd-phone"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Phone Number
              </label>
              <input
                id="bd-phone"
                type="tel"
                maxLength={BUSINESS_DETAILS_CONSTRAINTS.phone.max}
                value={form.phone}
                onChange={(e) => updateField('phone', e.target.value)}
                placeholder="e.g. +91 98765 43210"
                className={`w-full px-3.5 py-2 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700 ${
                  errors.phone ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {errors.phone && <p className="mt-1 text-[11px] text-red-700">{errors.phone}</p>}
            </div>

            <div className="sm:col-span-2 lg:col-span-2">
              <label
                htmlFor="bd-email"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Email Address
              </label>
              <input
                id="bd-email"
                type="email"
                maxLength={BUSINESS_DETAILS_CONSTRAINTS.email.max}
                value={form.email}
                onChange={(e) => updateField('email', e.target.value)}
                placeholder="e.g. accounts@yourbusiness.in"
                className={`w-full px-3.5 py-2 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700 ${
                  errors.email ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {errors.email && <p className="mt-1 text-[11px] text-red-700">{errors.email}</p>}
            </div>

            <div>
              <label
                htmlFor="bd-website"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Website
              </label>
              <input
                id="bd-website"
                type="text"
                maxLength={BUSINESS_DETAILS_CONSTRAINTS.website.max}
                value={form.website}
                onChange={(e) => updateField('website', e.target.value)}
                placeholder="https://example.in"
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700"
              />
            </div>
          </div>
        </section>

        {/* 2. Registered Address */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <MapPin className="w-4 h-4 text-blue-700 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Registered Address</h3>
              <p className="text-xs text-slate-500">
                Business location and State / Place of Supply synced with GST returns.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="sm:col-span-2 lg:col-span-3">
              <label
                htmlFor="bd-address"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Street Address
              </label>
              <textarea
                id="bd-address"
                rows={2}
                maxLength={BUSINESS_DETAILS_CONSTRAINTS.address.max}
                value={form.address}
                onChange={(e) => updateField('address', e.target.value)}
                placeholder="Office / shop number, building, street, locality"
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700 resize-y"
              />
            </div>

            <div>
              <label
                htmlFor="bd-district"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                District
              </label>
              <DistrictCombobox
                id="bd-district"
                value={form.district}
                onChange={(val) => updateField('district', val)}
                placeholder="Select district"
                hasError={Boolean(errors.district)}
              />
              {errors.district && (
                <p className="mt-1 text-[11px] text-red-700">{errors.district}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="bd-state-code"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                State / Place of Supply{' '}
                <span className="text-[11px] font-normal text-blue-700">(GST Profile)</span>
              </label>
              <select
                id="bd-state-code"
                value={form.stateCode}
                onChange={(e) => updateField('stateCode', e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700"
              >
                {INDIAN_STATE_CODES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </select>
              {errors.stateCode && (
                <p className="mt-1 text-[11px] text-red-700">{errors.stateCode}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="bd-pincode"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                PIN Code
              </label>
              <input
                id="bd-pincode"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={form.pincode}
                onChange={(e) => updateField('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="e.g. 302001"
                className={`w-full px-3.5 py-2 text-sm font-mono bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700 ${
                  errors.pincode ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {errors.pincode && (
                <p className="mt-1 text-[11px] text-red-700">{errors.pincode}</p>
              )}
            </div>
          </div>
        </section>

        {/* 3. GST Return Defaults (Linked to GST Profile) */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <ReceiptText className="w-4 h-4 text-blue-700 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  GST Return Defaults (Linked to GST Profile)
                </h3>
                <p className="text-xs text-slate-500">
                  Updates here immediately synchronize with the GST Profile inside GST Return Filing.
                </p>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-1 rounded-md self-start sm:self-center">
              <Link2 className="w-3 h-3" />
              Two-way sync enabled
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="bd-classify-sales"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                GSTR-1 Sale Classification
              </label>
              <select
                id="bd-classify-sales"
                value={form.classifySalesAs}
                onChange={(e) =>
                  updateField('classifySalesAs', e.target.value === 'b2cs' ? 'b2cs' : 'b2b')
                }
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700"
              >
                <option value="b2b">B2B Regular (Table 4A — GSTIN)</option>
                <option value="b2cs">B2CS (Table 7 — Summary)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="bd-default-hsn"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Default HSN / SAC Code
              </label>
              <input
                id="bd-default-hsn"
                type="text"
                inputMode="numeric"
                maxLength={8}
                value={form.defaultHsn}
                onChange={(e) =>
                  updateField('defaultHsn', e.target.value.replace(/\D/g, '').slice(0, 8))
                }
                placeholder="9985"
                className={`w-full px-3.5 py-2 text-sm font-mono bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700 ${
                  errors.defaultHsn ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {errors.defaultHsn && (
                <p className="mt-1 text-[11px] text-red-700">{errors.defaultHsn}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="bd-recipient-name"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Default Recipient Name
              </label>
              <input
                id="bd-recipient-name"
                type="text"
                maxLength={BUSINESS_DETAILS_CONSTRAINTS.defaultRecipientName.max}
                value={form.defaultRecipientName}
                onChange={(e) => updateField('defaultRecipientName', e.target.value)}
                placeholder="e.g. RAJASTHAN GRAMIN BANK"
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700"
              />
            </div>

            <div>
              <label
                htmlFor="bd-recipient-gstin"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Default Recipient GSTIN (for B2B Table 4A)
              </label>
              <input
                id="bd-recipient-gstin"
                type="text"
                maxLength={15}
                value={form.defaultRecipientGstin}
                onChange={(e) =>
                  updateField(
                    'defaultRecipientGstin',
                    e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '')
                  )
                }
                placeholder="e.g. 08AAMAR4795G1ZV"
                className={`w-full px-3.5 py-2 text-sm font-mono uppercase bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700 ${
                  errors.defaultRecipientGstin ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {errors.defaultRecipientGstin && (
                <p className="mt-1 text-[11px] text-red-700">{errors.defaultRecipientGstin}</p>
              )}
            </div>
          </div>
        </section>

        {/* 4. Bank Account Details */}
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
            <Landmark className="w-4 h-4 text-blue-700 shrink-0" />
            <div>
              <h3 className="text-sm font-semibold text-slate-900">Bank Account Details</h3>
              <p className="text-xs text-slate-500">
                Settlement bank information for your business records and invoicing.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="bd-bank-name"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Bank Name
              </label>
              <input
                id="bd-bank-name"
                type="text"
                maxLength={BUSINESS_DETAILS_CONSTRAINTS.bankName.max}
                value={form.bankName}
                onChange={(e) => updateField('bankName', e.target.value)}
                placeholder="e.g. State Bank of India"
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700"
              />
            </div>

            <div>
              <label
                htmlFor="bd-account-holder"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Account Holder Name
              </label>
              <input
                id="bd-account-holder"
                type="text"
                maxLength={BUSINESS_DETAILS_CONSTRAINTS.accountHolder.max}
                value={form.accountHolder}
                onChange={(e) => updateField('accountHolder', e.target.value)}
                placeholder="Name as on bank account"
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700"
              />
            </div>

            <div>
              <label
                htmlFor="bd-account-number"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Account Number
              </label>
              <input
                id="bd-account-number"
                type="text"
                maxLength={BUSINESS_DETAILS_CONSTRAINTS.accountNumber.max}
                value={form.accountNumber}
                onChange={(e) => updateField('accountNumber', e.target.value)}
                placeholder="e.g. 123456789012"
                className={`w-full px-3.5 py-2 text-sm font-mono bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700 ${
                  errors.accountNumber ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {errors.accountNumber && (
                <p className="mt-1 text-[11px] text-red-700">{errors.accountNumber}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="bd-ifsc"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                IFSC Code
              </label>
              <input
                id="bd-ifsc"
                type="text"
                maxLength={11}
                value={form.ifscCode}
                onChange={(e) =>
                  updateField('ifscCode', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                }
                placeholder="e.g. SBIN0001234"
                className={`w-full px-3.5 py-2 text-sm font-mono uppercase bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700 ${
                  errors.ifscCode ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {errors.ifscCode && (
                <p className="mt-1 text-[11px] text-red-700">{errors.ifscCode}</p>
              )}
            </div>

            <div className="sm:col-span-2 lg:col-span-2">
              <label
                htmlFor="bd-branch-name"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Bank Branch Name
              </label>
              <input
                id="bd-branch-name"
                type="text"
                maxLength={BUSINESS_DETAILS_CONSTRAINTS.branchName.max}
                value={form.branchName}
                onChange={(e) => updateField('branchName', e.target.value)}
                placeholder="e.g. MI Road, Jaipur"
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-100 focus:border-blue-700"
              />
            </div>
          </div>
        </section>

        {/* Save Footer Bar */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs text-slate-500">
            {isDirty ? (
              <span className="font-medium text-amber-700">
                You have unsaved changes. Click Save to update Business Details &amp; GST Profile.
              </span>
            ) : savedRecord ? (
              <span>
                Last saved by <strong className="text-slate-700">{savedRecord.updatedBy}</strong>{' '}
                and synced with GST Profile.
              </span>
            ) : (
              <span>Not yet saved to cloud database.</span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetChanges}
              disabled={!isDirty || saving}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
            <button
              type="submit"
              disabled={saving || loading}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Saving...' : 'Save Business Details'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
