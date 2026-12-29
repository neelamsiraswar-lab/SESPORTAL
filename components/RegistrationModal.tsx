'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Save, X } from 'lucide-react';
import { doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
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
} from '@/lib/branchDirectory';
import {
  calculateTaxBreakdown,
  DEFAULT_SALE_RECIPIENT_GSTIN,
  DEFAULT_SALE_RECIPIENT_NAME,
  FIELD_CONSTRAINTS,
  formatCurrency,
  getBillSettlement,
  GST_RATE_PRESETS,
  getPaymentStatus,
  type PaymentStatus,
  type RegistrationFormState,
  type RegistrationRecord,
  type RegistrationStatus,
  roundCurrency,
  type TaxMode,
  validateRegistrationForm,
} from '@/lib/registrationSchema';
import { BranchCodeCombobox } from '@/components/BranchCodeCombobox';
import { DateInput } from '@/components/DateInput';
import { DistrictCombobox } from '@/components/DistrictCombobox';
import { WorkCombobox } from '@/components/WorkCombobox';
import { useAsyncError } from '@/hooks/use-async-error';

interface RegistrationModalProps {
  record: RegistrationRecord;
  mode: 'view' | 'edit';
  canChangeStatus: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function RegistrationModal({
  record,
  mode,
  canChangeStatus,
  onClose,
  onSaved,
}: RegistrationModalProps) {
  const throwAsyncError = useAsyncError();
  const [form, setForm] = useState<RegistrationFormState>({
    district: record.district,
    branchCode: record.branchCode,
    branchName: record.branchName,
    rbo: record.rbo || '',
    recipientName: record.recipientName || '',
    recipientGstin: record.recipientGstin || '',
    billNo: record.billNo,
    invoiceDate: record.invoiceDate,
    challanDate: record.challanDate,
    work: record.work,
    taxMode: record.taxMode,
    gstRate: String(record.gstRate),
    taxableValue: String(record.taxableValue),
    cgst: String(record.cgst),
    sgst: String(record.sgst),
    igst: String(record.igst),
  });
  const [status, setStatus] = useState<RegistrationStatus>(record.status);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>(
    getPaymentStatus(record)
  );
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [branches, setBranches] = useState<BranchRecord[]>([]);

  useEffect(() => {
    if (mode !== 'edit') return;
    let active = true;
    fetchAllBranches()
      .then((rows) => {
        if (active) setBranches(rows);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mode]);

  const calculation = useMemo(() => calculateTaxBreakdown(form), [form]);
  const errors = useMemo(() => validateRegistrationForm(form), [form]);

  const handleTaxModeChange = (nextMode: TaxMode) => {
    setForm((prev) => {
      const next: RegistrationFormState = { ...prev, taxMode: nextMode };
      if (nextMode === 'manual') {
        const calc = calculateTaxBreakdown(prev);
        next.cgst = calc.cgst.toFixed(2);
        next.sgst = calc.sgst.toFixed(2);
        next.igst = calc.igst.toFixed(2);
      }
      return next;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitAttempted(true);
    setErrorMsg(null);

    if (Object.keys(errors).length > 0) {
      setErrorMsg('Please correct the highlighted validation errors.');
      return;
    }

    setSaving(true);
    const docPath = `registrations/${record.id}`;
    const cleanBillNo = form.billNo.trim().slice(0, FIELD_CONSTRAINTS.billNo.maxLength);

    try {
      const isDuplicate = await checkBillNoDuplicate(cleanBillNo, record.id);
      if (isDuplicate) {
        setErrorMsg(
          `Bill No. "${cleanBillNo}" is already registered. Duplicate Bill Nos. are not allowed.`
        );
        return;
      }

      const updates: Record<string, unknown> = {
        district: form.district.trim().slice(0, FIELD_CONSTRAINTS.district.maxLength),
        branchCode: form.branchCode.trim().slice(0, FIELD_CONSTRAINTS.branchCode.maxLength),
        branchName: form.branchName.trim().slice(0, FIELD_CONSTRAINTS.branchName.maxLength),
        rbo: form.rbo.trim().slice(0, FIELD_CONSTRAINTS.rbo.maxLength),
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
        updatedAt: serverTimestamp(),
      };

      if (canChangeStatus) {
        updates.recipientName = form.recipientName
          .trim()
          .slice(0, FIELD_CONSTRAINTS.recipientName.maxLength);
        updates.recipientGstin = form.recipientGstin
          .trim()
          .toUpperCase()
          .slice(0, FIELD_CONSTRAINTS.recipientGstin.maxLength);
        updates.status = status;
        const currentSummary = getBillSettlement(record);
        const nextTotal = calculation.totalValue;
        let nextPaid = currentSummary.paidAmount;
        if (paymentStatus === 'paid') {
          nextPaid = nextTotal;
        } else if (paymentStatus === 'pending') {
          nextPaid = 0;
        } else {
          nextPaid = roundCurrency(Math.min(nextTotal, Math.max(0, currentSummary.paidAmount)));
        }
        const nextRemaining = roundCurrency(Math.max(0, nextTotal - nextPaid));
        const derivedStatus: PaymentStatus =
          nextTotal === 0
            ? paymentStatus
            : nextRemaining <= 0.01
            ? 'paid'
            : nextPaid > 0.01
            ? 'partial'
            : 'pending';
        updates.paymentStatus = derivedStatus;
        updates.paidAmount = derivedStatus === 'paid' ? nextTotal : nextPaid;
        updates.remainingAmount = derivedStatus === 'paid' ? 0 : nextRemaining;
      } else if (
        typeof record.paidAmount === 'number' ||
        typeof record.remainingAmount === 'number'
      ) {
        const currentSummary = getBillSettlement(record);
        const nextTotal = calculation.totalValue;
        const nextPaid = roundCurrency(Math.min(nextTotal, Math.max(0, currentSummary.paidAmount)));
        const nextRemaining = roundCurrency(Math.max(0, nextTotal - nextPaid));
        updates.paidAmount = nextPaid;
        updates.remainingAmount = nextRemaining;
      }

      const oldBillKey = billLockDocId(record.billNo);
      const newBillKey = billLockDocId(cleanBillNo);

      if (oldBillKey !== newBillKey) {
        const batch = writeBatch(db);
        batch.update(doc(db, 'registrations', record.id), updates);
        batch.delete(doc(db, 'billNumbers', oldBillKey));
        batch.set(doc(db, 'billNumbers', newBillKey), {
          billNo: normalizeBillNo(cleanBillNo),
          registrationId: record.id,
          createdAt: serverTimestamp(),
        });
        await batch.commit();
      } else {
        await updateDoc(doc(db, 'registrations', record.id), updates);
      }

      onSaved();
      onClose();
    } catch (err) {
      try {
        const dupAfterFailure = await checkBillNoDuplicate(cleanBillNo, record.id);
        if (dupAfterFailure) {
          setErrorMsg(
            `Bill No. "${cleanBillNo}" is already registered. Duplicate Bill Nos. are not allowed.`
          );
          return;
        }
      } catch {
        // Fall through to standard handler
      }
      try {
        handleFirestoreError(err, OperationType.UPDATE, docPath);
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-heading"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
    >
      <div className="bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <p className="text-xs text-slate-500">
              {mode === 'view' ? 'Registration Record' : 'Edit Registration'}
            </p>
            <h2 id="modal-heading" className="text-lg font-semibold text-slate-900">
              Bill No. {record.billNo} — {record.branchName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {mode === 'view' ? (
          <div className="p-6 overflow-y-auto space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">District</p>
                <p className="mt-0.5 font-medium text-slate-900">{record.district}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Branch Code</p>
                <p className="mt-0.5 font-mono font-medium text-slate-900">{record.branchCode}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">RBO</p>
                <p className="mt-0.5 font-medium text-slate-900">{record.rbo || '—'}</p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-xs text-slate-500">Branch Name</p>
                <p className="mt-0.5 font-medium text-slate-900">{record.branchName}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Bill No.</p>
                <p className="mt-0.5 font-mono font-medium text-slate-900">{record.billNo}</p>
              </div>
              {(canChangeStatus || record.recipientName || record.recipientGstin) && (
                <>
                  <div className="sm:col-span-2">
                    <p className="text-xs text-slate-500">Recipient Name</p>
                    <p className="mt-0.5 font-medium text-slate-900">
                      {record.recipientName || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">GST Number</p>
                    <p className="mt-0.5 font-mono font-medium text-slate-900">
                      {record.recipientGstin || '—'}
                    </p>
                  </div>
                </>
              )}
              <div>
                <p className="text-xs text-slate-500">Invoice Date</p>
                <p className="mt-0.5 font-mono tabular-nums text-slate-900">{record.invoiceDate}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Challan Date</p>
                <p className="mt-0.5 font-mono tabular-nums text-slate-900">{record.challanDate}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Status</p>
                <p className="mt-0.5 font-medium capitalize text-slate-900">{record.status}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Payment Status</p>
                <p
                  className={`mt-0.5 font-medium capitalize ${
                    getPaymentStatus(record) === 'paid'
                      ? 'text-emerald-700'
                      : getPaymentStatus(record) === 'partial'
                      ? 'text-blue-700'
                      : 'text-amber-700'
                  }`}
                >
                  {getPaymentStatus(record)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Paid / Settled</p>
                <p className="mt-0.5 font-mono tabular-nums font-medium text-emerald-700">
                  {formatCurrency(getBillSettlement(record).paidAmount)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Remaining Due</p>
                <p
                  className={`mt-0.5 font-mono tabular-nums font-medium ${
                    getBillSettlement(record).remainingAmount > 0.01
                      ? 'text-amber-700'
                      : 'text-slate-500'
                  }`}
                >
                  {formatCurrency(getBillSettlement(record).remainingAmount)}
                </p>
              </div>
              {record.lastPaymentDate && (
                <div>
                  <p className="text-xs text-slate-500">Last Payment Date</p>
                  <p className="mt-0.5 font-mono tabular-nums text-slate-900">
                    {record.lastPaymentDate}
                  </p>
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200">
              <p className="text-xs text-slate-500">Work Particulars</p>
              <p className="mt-1 text-sm text-slate-900 leading-relaxed whitespace-pre-wrap">
                {record.work}
              </p>
            </div>

            <div className="pt-4 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-5 gap-4">
              <div>
                <p className="text-xs text-slate-500">Taxable Value</p>
                <p className="mt-0.5 font-mono tabular-nums text-sm font-medium text-slate-900">
                  {formatCurrency(record.taxableValue)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">CGST</p>
                <p className="mt-0.5 font-mono tabular-nums text-sm text-slate-900">
                  {formatCurrency(record.cgst)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">SGST</p>
                <p className="mt-0.5 font-mono tabular-nums text-sm text-slate-900">
                  {formatCurrency(record.sgst)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">IGST</p>
                <p className="mt-0.5 font-mono tabular-nums text-sm text-slate-900">
                  {formatCurrency(record.igst)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Total Value</p>
                <p className="mt-0.5 font-mono tabular-nums text-sm font-bold text-blue-700">
                  {formatCurrency(record.totalValue)}
                </p>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                Submitted by {record.submittedByName || 'Guest'} ({record.submittedByUsername || 'guest'}) · Status: {record.status.toUpperCase()}
              </span>
              <span className="font-mono">
                GST Mode: {record.taxMode.toUpperCase()} ({record.gstRate}%)
              </span>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSave} className="p-6 overflow-y-auto space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">District (Rajasthan)</label>
                <DistrictCombobox
                  value={form.district}
                  onChange={(nextDistrict) =>
                    setForm((p) => ({ ...p, district: nextDistrict }))
                  }
                  hasError={Boolean(submitAttempted && errors.district)}
                  allowClear={false}
                />
                {submitAttempted && errors.district && (
                  <p className="mt-1 text-xs text-red-700">{errors.district}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Branch Code</label>
                <BranchCodeCombobox
                  value={form.branchCode}
                  branches={branches}
                  maxLength={FIELD_CONSTRAINTS.branchCode.maxLength}
                  hasError={Boolean(submitAttempted && errors.branchCode)}
                  onChange={(nextCode, matched) =>
                    setForm((p) => ({
                      ...p,
                      branchCode: nextCode,
                      ...(matched
                        ? {
                            branchName: matched.branchName,
                            district: matched.district,
                            rbo: matched.rbo || '',
                          }
                        : {}),
                    }))
                  }
                />
                {submitAttempted && errors.branchCode && (
                  <p className="mt-1 text-xs text-red-700">{errors.branchCode}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">RBO</label>
                <DistrictCombobox
                  value={form.rbo}
                  onChange={(nextRbo) => setForm((p) => ({ ...p, rbo: nextRbo }))}
                  placeholder="Select RBO district..."
                  hasError={Boolean(submitAttempted && errors.rbo)}
                />
                {submitAttempted && errors.rbo && (
                  <p className="mt-1 text-xs text-red-700">{errors.rbo}</p>
                )}
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-700 mb-1">Branch Name</label>
                <input
                  type="text"
                  value={form.branchName}
                  onChange={(e) => setForm((p) => ({ ...p, branchName: e.target.value }))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                {submitAttempted && errors.branchName && (
                  <p className="mt-1 text-xs text-red-700">{errors.branchName}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Bill No.</label>
                <input
                  type="text"
                  value={form.billNo}
                  onChange={(e) => setForm((p) => ({ ...p, billNo: e.target.value }))}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
                {submitAttempted && errors.billNo && (
                  <p className="mt-1 text-xs text-red-700">{errors.billNo}</p>
                )}
              </div>
              {canChangeStatus && (
                <>
                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-xs font-medium text-slate-700">
                        Recipient Name
                      </label>
                      {(!form.recipientName.trim() || !form.recipientGstin.trim()) && (
                        <button
                          type="button"
                          onClick={() =>
                            setForm((p) => ({
                              ...p,
                              recipientName: p.recipientName.trim() || DEFAULT_SALE_RECIPIENT_NAME,
                              recipientGstin:
                                p.recipientGstin.trim().toUpperCase() || DEFAULT_SALE_RECIPIENT_GSTIN,
                            }))
                          }
                          className="text-[11px] font-medium text-blue-700 hover:underline cursor-pointer"
                        >
                          Fill {DEFAULT_SALE_RECIPIENT_NAME} ({DEFAULT_SALE_RECIPIENT_GSTIN})
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      value={form.recipientName}
                      maxLength={FIELD_CONSTRAINTS.recipientName.maxLength}
                      placeholder={DEFAULT_SALE_RECIPIENT_NAME}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, recipientName: e.target.value }))
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    />
                    {submitAttempted && errors.recipientName && (
                      <p className="mt-1 text-xs text-red-700">{errors.recipientName}</p>
                    )}
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      GST Number (GSTIN)
                    </label>
                    <input
                      type="text"
                      value={form.recipientGstin}
                      maxLength={FIELD_CONSTRAINTS.recipientGstin.maxLength}
                      placeholder={DEFAULT_SALE_RECIPIENT_GSTIN}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          recipientGstin: e.target.value.toUpperCase(),
                        }))
                      }
                      className="w-full px-3 py-2 text-sm font-mono uppercase border border-slate-300 rounded-lg"
                    />
                    {submitAttempted && errors.recipientGstin && (
                      <p className="mt-1 text-xs text-red-700">{errors.recipientGstin}</p>
                    )}
                  </div>
                </>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Invoice Date</label>
                <DateInput
                  value={form.invoiceDate}
                  onChange={(iso) => setForm((p) => ({ ...p, invoiceDate: iso }))}
                  ariaLabel="Invoice Date"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
                {submitAttempted && errors.invoiceDate && (
                  <p className="mt-1 text-xs text-red-700">{errors.invoiceDate}</p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Challan Date</label>
                <DateInput
                  value={form.challanDate}
                  onChange={(iso) => setForm((p) => ({ ...p, challanDate: iso }))}
                  ariaLabel="Challan Date"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                />
                {submitAttempted && errors.challanDate && (
                  <p className="mt-1 text-xs text-red-700">{errors.challanDate}</p>
                )}
              </div>
              {canChangeStatus && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Status</label>
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as RegistrationStatus)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="submitted">Submitted</option>
                      <option value="verified">Verified</option>
                      <option value="archived">Archived</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Payment Status</label>
                    <select
                      value={paymentStatus}
                      onChange={(e) => setPaymentStatus(e.target.value as PaymentStatus)}
                      className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                    >
                      <option value="pending">Pending</option>
                      <option value="partial">Partial</option>
                      <option value="paid">Paid</option>
                    </select>
                  </div>
                </>
              )}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Work</label>
              <WorkCombobox
                value={form.work}
                onChange={(nextWork) => setForm((p) => ({ ...p, work: nextWork }))}
                hasError={Boolean(submitAttempted && errors.work)}
                allowClear={false}
              />
              {submitAttempted && errors.work && (
                <p className="mt-1 text-xs text-red-700">{errors.work}</p>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-700">Tax Mode & Rate</span>
                <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                  {(['intra', 'inter', 'manual'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleTaxModeChange(m)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                        form.taxMode === m
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      {m === 'intra' ? 'CGST + SGST' : m === 'inter' ? 'IGST' : 'Manual'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                <div className="col-span-2 sm:col-span-1">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Taxable</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.taxableValue}
                    onChange={(e) => setForm((p) => ({ ...p, taxableValue: e.target.value }))}
                    className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-lg"
                  />
                </div>
                {form.taxMode !== 'manual' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">GST %</label>
                    <select
                      value={GST_RATE_PRESETS.includes(Number(form.gstRate) as 0 | 5 | 12 | 18 | 28) ? form.gstRate : 'custom'}
                      onChange={(e) => {
                        if (e.target.value !== 'custom') {
                          setForm((p) => ({ ...p, gstRate: e.target.value }));
                        }
                      }}
                      className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                    >
                      {GST_RATE_PRESETS.map((r) => (
                        <option key={r} value={String(r)}>
                          {r}%
                        </option>
                      ))}
                      {!GST_RATE_PRESETS.includes(Number(form.gstRate) as 0 | 5 | 12 | 18 | 28) && (
                        <option value="custom">{form.gstRate}%</option>
                      )}
                    </select>
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">CGST</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    readOnly={form.taxMode !== 'manual'}
                    value={form.taxMode === 'manual' ? form.cgst : calculation.cgst.toFixed(2)}
                    onChange={(e) => setForm((p) => ({ ...p, cgst: e.target.value }))}
                    className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-lg bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">SGST</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    readOnly={form.taxMode !== 'manual'}
                    value={form.taxMode === 'manual' ? form.sgst : calculation.sgst.toFixed(2)}
                    onChange={(e) => setForm((p) => ({ ...p, sgst: e.target.value }))}
                    className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-lg bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">IGST</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    readOnly={form.taxMode !== 'manual'}
                    value={form.taxMode === 'manual' ? form.igst : calculation.igst.toFixed(2)}
                    onChange={(e) => setForm((p) => ({ ...p, igst: e.target.value }))}
                    className="w-full px-2.5 py-2 text-xs font-mono tabular-nums border border-slate-300 rounded-lg bg-slate-50"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-900 mb-1">Total</label>
                  <input
                    type="text"
                    readOnly
                    value={calculation.totalValue.toFixed(2)}
                    className="w-full px-2.5 py-2 text-xs font-mono font-semibold tabular-nums bg-slate-900 text-white border border-slate-900 rounded-lg"
                  />
                </div>
              </div>
            </div>

            {errorMsg && (
              <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-xs text-red-800">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                <Save className="w-4 h-4" />
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
