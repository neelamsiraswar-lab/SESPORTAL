'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  History,
  IndianRupee,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { DateInput } from '@/components/DateInput';
import {
  type BillSettlementRecord,
  formatCurrency,
  getBillSettlement,
  type PaymentStatus,
  type RegistrationRecord,
  roundCurrency,
  SETTLEMENT_MODE_LABELS,
  type SettlementPaymentMode,
} from '@/lib/registrationSchema';
import { useAsyncError } from '@/hooks/use-async-error';

export interface SettlementPatch {
  paidAmount: number;
  remainingAmount: number;
  paymentStatus: PaymentStatus;
  lastPaymentDate?: string;
}

interface BillSettlementModalProps {
  record: RegistrationRecord;
  canEdit: boolean;
  recordedBy: string;
  onClose: () => void;
  onSettled: (recordId: string, patch: SettlementPatch) => void;
}

function generateSettlementId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `stl_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `stl_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function isValidDateString(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function BillSettlementModal({
  record,
  canEdit,
  recordedBy,
  onClose,
  onSettled,
}: BillSettlementModalProps) {
  const throwAsyncError = useAsyncError();
  const initialSummary = useMemo(() => getBillSettlement(record), [record]);

  const [paidAmount, setPaidAmount] = useState<number>(initialSummary.paidAmount);
  const [lastPaymentDate, setLastPaymentDate] = useState<string | undefined>(
    record.lastPaymentDate
  );

  // Payment entry form state
  const today = new Date().toISOString().slice(0, 10);
  const [amountInput, setAmountInput] = useState('');
  const [paidDate, setPaidDate] = useState(today);
  const [paymentMode, setPaymentMode] = useState<SettlementPaymentMode>('bank');
  const [referenceNo, setReferenceNo] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Settlement history state
  const [history, setHistory] = useState<BillSettlementRecord[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [confirmReverseId, setConfirmReverseId] = useState<string | null>(null);
  const [reversingId, setReversingId] = useState<string | null>(null);

  const totalValue = roundCurrency(Math.max(0, record.totalValue || 0));
  const currentPaid = roundCurrency(Math.min(totalValue, Math.max(0, paidAmount)));
  const remainingAmount = roundCurrency(Math.max(0, totalValue - currentPaid));
  const currentStatus: PaymentStatus =
    totalValue === 0
      ? initialSummary.paymentStatus
      : remainingAmount <= 0.01
      ? 'paid'
      : currentPaid > 0.01
      ? 'partial'
      : 'pending';
  const progressPercent =
    totalValue > 0
      ? Math.min(100, Math.round((currentPaid / totalValue) * 100))
      : currentStatus === 'paid'
      ? 100
      : 0;

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    setHistoryError(null);
    const subPath = `registrations/${record.id}/settlements`;
    try {
      const q = query(collection(db, subPath), limit(50));
      const snap = await getDocs(q);
      const rows: BillSettlementRecord[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<BillSettlementRecord, 'id'>),
      }));
      rows.sort((a, b) => {
        const dateDiff = b.paidDate.localeCompare(a.paidDate);
        if (dateDiff !== 0) return dateDiff;
        const aMs = a.createdAt?.toMillis?.() ?? 0;
        const bMs = b.createdAt?.toMillis?.() ?? 0;
        return bMs - aMs;
      });
      setHistory(rows);
    } catch {
      setHistoryError('Unable to load payment history right now.');
    } finally {
      setHistoryLoading(false);
    }
  }, [record.id]);

  useEffect(() => {
    let cancelled = false;
    const subPath = `registrations/${record.id}/settlements`;
    const fetchInitial = async () => {
      try {
        const q = query(collection(db, subPath), limit(50));
        const snap = await getDocs(q);
        if (cancelled) return;
        const rows: BillSettlementRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<BillSettlementRecord, 'id'>),
        }));
        rows.sort((a, b) => {
          const dateDiff = b.paidDate.localeCompare(a.paidDate);
          if (dateDiff !== 0) return dateDiff;
          const aMs = a.createdAt?.toMillis?.() ?? 0;
          const bMs = b.createdAt?.toMillis?.() ?? 0;
          return bMs - aMs;
        });
        setHistory(rows);
        setHistoryError(null);
      } catch {
        if (!cancelled) {
          setHistoryError('Unable to load payment history right now.');
        }
      } finally {
        if (!cancelled) {
          setHistoryLoading(false);
        }
      }
    };
    void fetchInitial();
    return () => {
      cancelled = true;
    };
  }, [record.id]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !reversingId) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, saving, reversingId]);

  const derivePatch = (nextPaidRaw: number, nextDate?: string): SettlementPatch => {
    const clampedPaid = roundCurrency(Math.min(totalValue, Math.max(0, nextPaidRaw)));
    const nextRem = roundCurrency(Math.max(0, totalValue - clampedPaid));
    const nextStatus: PaymentStatus =
      nextRem <= 0.01 && totalValue > 0
        ? 'paid'
        : clampedPaid > 0.01
        ? 'partial'
        : 'pending';
    return {
      paidAmount: nextStatus === 'paid' ? totalValue : clampedPaid,
      remainingAmount: nextStatus === 'paid' ? 0 : nextRem,
      paymentStatus: nextStatus,
      ...(nextDate ? { lastPaymentDate: nextDate } : {}),
    };
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSuccessMsg(null);

    const parsed = Number(amountInput);
    if (!amountInput.trim() || !Number.isFinite(parsed) || parsed <= 0) {
      setFormError('Enter a valid payment amount greater than 0.');
      return;
    }

    const cleanAmount = roundCurrency(parsed);
    if (cleanAmount > remainingAmount + 0.01) {
      setFormError(
        `Amount cannot exceed remaining balance of ${formatCurrency(remainingAmount)}.`
      );
      return;
    }

    const cleanDate = paidDate.trim();
    if (!isValidDateString(cleanDate)) {
      setFormError('Enter a valid payment date (YYYY-MM-DD).');
      return;
    }

    const cleanRef = referenceNo.trim().slice(0, 64);
    const cleanNote = note.trim().slice(0, 250);
    const safeActor = recordedBy.replace(/[^a-zA-Z0-9_.\-]/g, '').slice(0, 64) || 'admin';

    setSaving(true);
    const settlementId = generateSettlementId();
    const regRef = doc(db, 'registrations', record.id);
    const settlementRef = doc(db, 'registrations', record.id, 'settlements', settlementId);
    const patch = derivePatch(currentPaid + cleanAmount, cleanDate);

    try {
      const batch = writeBatch(db);
      batch.set(settlementRef, {
        amount: cleanAmount,
        paidDate: cleanDate,
        paymentMode,
        referenceNo: cleanRef,
        note: cleanNote,
        recordedBy: safeActor,
        createdAt: serverTimestamp(),
      });
      batch.update(regRef, {
        paidAmount: patch.paidAmount,
        remainingAmount: patch.remainingAmount,
        paymentStatus: patch.paymentStatus,
        lastPaymentDate: cleanDate,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      setPaidAmount(patch.paidAmount);
      setLastPaymentDate(cleanDate);
      setAmountInput('');
      setReferenceNo('');
      setNote('');
      setSuccessMsg(
        patch.paymentStatus === 'paid'
          ? `Recorded ${formatCurrency(cleanAmount)}. Bill is now fully settled.`
          : `Recorded ${formatCurrency(cleanAmount)}. Remaining balance: ${formatCurrency(patch.remainingAmount)}.`
      );
      onSettled(record.id, patch);
      void loadHistory();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `registrations/${record.id}/settlements/${settlementId}`);
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReverseEntry = async (entry: BillSettlementRecord) => {
    setFormError(null);
    setSuccessMsg(null);
    setReversingId(entry.id);

    const remainingEntries = history.filter((h) => h.id !== entry.id);
    const latestDate = remainingEntries[0]?.paidDate;
    const patch = derivePatch(currentPaid - entry.amount, latestDate);

    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'registrations', record.id, 'settlements', entry.id));
      const updatePayload: Record<string, unknown> = {
        paidAmount: patch.paidAmount,
        remainingAmount: patch.remainingAmount,
        paymentStatus: patch.paymentStatus,
        updatedAt: serverTimestamp(),
      };
      if (latestDate) {
        updatePayload.lastPaymentDate = latestDate;
      }
      batch.update(doc(db, 'registrations', record.id), updatePayload);
      await batch.commit();

      setHistory(remainingEntries);
      setPaidAmount(patch.paidAmount);
      if (latestDate) setLastPaymentDate(latestDate);
      setConfirmReverseId(null);
      setSuccessMsg(
        `Reversed payment of ${formatCurrency(entry.amount)}. Updated remaining balance: ${formatCurrency(patch.remainingAmount)}.`
      );
      onSettled(record.id, patch);
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          OperationType.DELETE,
          `registrations/${record.id}/settlements/${entry.id}`
        );
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setReversingId(null);
    }
  };

  const handleMarkFullOrPending = async (target: 'paid' | 'pending') => {
    setFormError(null);
    setSuccessMsg(null);
    setSaving(true);
    const nextDate = target === 'paid' ? today : lastPaymentDate;
    const patch =
      target === 'paid'
        ? derivePatch(totalValue, today)
        : derivePatch(0, undefined);

    try {
      const batch = writeBatch(db);
      if (target === 'paid' && remainingAmount > 0.01) {
        const settlementId = generateSettlementId();
        const safeActor = recordedBy.replace(/[^a-zA-Z0-9_.\-]/g, '').slice(0, 64) || 'admin';
        batch.set(doc(db, 'registrations', record.id, 'settlements', settlementId), {
          amount: remainingAmount,
          paidDate: today,
          paymentMode,
          referenceNo: referenceNo.trim().slice(0, 64),
          note: note.trim().slice(0, 250) || 'Marked fully settled',
          recordedBy: safeActor,
          createdAt: serverTimestamp(),
        });
      }
      const updatePayload: Record<string, unknown> = {
        paidAmount: patch.paidAmount,
        remainingAmount: patch.remainingAmount,
        paymentStatus: patch.paymentStatus,
        updatedAt: serverTimestamp(),
      };
      if (target === 'paid') {
        updatePayload.lastPaymentDate = today;
      }
      batch.update(doc(db, 'registrations', record.id), updatePayload);
      await batch.commit();

      setPaidAmount(patch.paidAmount);
      if (nextDate && target === 'paid') setLastPaymentDate(nextDate);
      setAmountInput('');
      setReferenceNo('');
      setNote('');
      setSuccessMsg(
        target === 'paid'
          ? 'Bill marked fully settled.'
          : 'Bill reset to Pending (0 paid).'
      );
      onSettled(record.id, patch);
      if (target === 'paid') void loadHistory();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `registrations/${record.id}`);
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settlement-modal-heading"
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
      >
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => {
            if (!saving && !reversingId) onClose();
          }}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
          className="relative z-10 bg-white border border-slate-200 rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
        >
          {/* Header */}
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <IndianRupee className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-slate-500">Bill Settlement</p>
                <h2
                  id="settlement-modal-heading"
                  className="text-base font-semibold text-slate-900 truncate"
                >
                  Bill No. {record.billNo} — {record.branchName}
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={saving || Boolean(reversingId)}
              aria-label="Close settlement dialog"
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-6 overflow-y-auto space-y-6">
            {/* Summary Strip */}
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Total Bill Value</p>
                  <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-slate-900">
                    {formatCurrency(totalValue)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-emerald-700">Paid / Settled</p>
                  <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-emerald-700">
                    {formatCurrency(currentPaid)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-amber-700">Remaining Due</p>
                  <p className="mt-0.5 text-lg font-bold font-mono tabular-nums text-amber-700">
                    {formatCurrency(remainingAmount)}
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">
                    Settlement Status:{' '}
                    <span
                      className={
                        currentStatus === 'paid'
                          ? 'text-emerald-700'
                          : currentStatus === 'partial'
                          ? 'text-blue-700'
                          : 'text-amber-700'
                      }
                    >
                      {currentStatus === 'paid'
                        ? 'Paid (Settled)'
                        : currentStatus === 'partial'
                        ? 'Partially Paid'
                        : 'Pending'}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {progressPercent}%
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-300 ${
                      currentStatus === 'paid'
                        ? 'bg-emerald-600'
                        : currentStatus === 'partial'
                        ? 'bg-blue-600'
                        : 'bg-amber-400'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>
                {lastPaymentDate && (
                  <p className="text-[11px] text-slate-500">
                    Last payment date:{' '}
                    <span className="font-mono tabular-nums text-slate-700">
                      {lastPaymentDate}
                    </span>
                  </p>
                )}
              </div>
            </div>

            {/* Record Payment Form */}
            {canEdit && (
              <form
                onSubmit={handleRecordPayment}
                className="border border-slate-200 rounded-xl p-5 space-y-4"
                noValidate
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    Record Settlement Payment
                  </h3>
                  {remainingAmount > 0.01 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setAmountInput(roundCurrency(remainingAmount * 0.25).toFixed(2))
                        }
                        className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                      >
                        25%
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setAmountInput(roundCurrency(remainingAmount * 0.5).toFixed(2))
                        }
                        className="px-2 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                      >
                        50%
                      </button>
                      <button
                        type="button"
                        onClick={() => setAmountInput(remainingAmount.toFixed(2))}
                        className="px-2 py-1 text-[11px] font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded cursor-pointer"
                      >
                        Full Remaining
                      </button>
                    </div>
                  )}
                </div>

                {remainingAmount <= 0.01 ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-xs text-emerald-800">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>This bill is fully settled with no remaining balance.</span>
                    </div>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleMarkFullOrPending('pending')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-amber-800 bg-white border border-amber-300 rounded-md hover:bg-amber-50 cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset to Pending
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="stl-amount"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Amount Paid (INR) <span className="text-red-600">*</span>
                        </label>
                        <input
                          id="stl-amount"
                          type="number"
                          step="0.01"
                          min="0.01"
                          max={remainingAmount}
                          value={amountInput}
                          onChange={(e) => {
                            setFormError(null);
                            setAmountInput(e.target.value);
                          }}
                          placeholder={`Max ${remainingAmount.toFixed(2)}`}
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="stl-date"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Payment Date <span className="text-red-600">*</span>
                        </label>
                        <DateInput
                          id="stl-date"
                          value={paidDate}
                          onChange={(iso) => {
                            setFormError(null);
                            setPaidDate(iso);
                          }}
                          className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="stl-mode"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Payment Mode
                        </label>
                        <select
                          id="stl-mode"
                          value={paymentMode}
                          onChange={(e) =>
                            setPaymentMode(e.target.value as SettlementPaymentMode)
                          }
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                        >
                          {(
                            Object.entries(SETTLEMENT_MODE_LABELS) as [
                              SettlementPaymentMode,
                              string,
                            ][]
                          ).map(([val, label]) => (
                            <option key={val} value={val}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="stl-ref"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Reference / UTR / Cheque No.
                        </label>
                        <input
                          id="stl-ref"
                          type="text"
                          maxLength={64}
                          value={referenceNo}
                          onChange={(e) => setReferenceNo(e.target.value)}
                          placeholder="Optional reference number"
                          className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor="stl-note"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Note / Remarks
                        </label>
                        <input
                          id="stl-note"
                          type="text"
                          maxLength={250}
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          placeholder="Optional note (e.g. 1st installment, TDS adjusted)"
                          className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleMarkFullOrPending('paid')}
                        className="px-3.5 py-2 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-50 cursor-pointer"
                      >
                        Settle Full Balance ({formatCurrency(remainingAmount)})
                      </button>

                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex items-center gap-2 px-5 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                      >
                        <IndianRupee className="w-3.5 h-3.5" />
                        {saving ? 'Recording...' : 'Record Payment'}
                      </button>
                    </div>
                  </>
                )}

                {formError && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-xs text-red-800"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{formError}</span>
                  </div>
                )}

                {successMsg && (
                  <div
                    role="status"
                    className="px-3.5 py-2.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2 text-xs text-emerald-800"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{successMsg}</span>
                  </div>
                )}
              </form>
            )}

            {/* Settlement History */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-slate-500" />
                <h3 className="text-sm font-semibold text-slate-900">
                  Payment History ({history.length})
                </h3>
              </div>

              {historyError && (
                <div className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                  {historyError}
                </div>
              )}

              {historyLoading ? (
                <div className="space-y-2">
                  {[0, 1].map((i) => (
                    <div key={i} className="h-12 bg-slate-100 rounded-lg animate-pulse" />
                  ))}
                </div>
              ) : history.length === 0 ? (
                <div className="px-4 py-6 text-center bg-slate-50 border border-dashed border-slate-200 rounded-lg text-xs text-slate-500">
                  {currentPaid > 0
                    ? 'Marked settled directly with no itemized payment logs yet.'
                    : 'No settlement payments recorded for this bill yet.'}
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                  {history.map((entry) => (
                    <div
                      key={entry.id}
                      className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 bg-white hover:bg-slate-50/70"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono tabular-nums font-medium text-slate-900">
                            {entry.paidDate}
                          </span>
                          <span className="text-slate-300">·</span>
                          <span className="text-slate-700">
                            {SETTLEMENT_MODE_LABELS[entry.paymentMode] || entry.paymentMode}
                          </span>
                          {entry.referenceNo && (
                            <>
                              <span className="text-slate-300">·</span>
                              <span className="font-mono text-slate-600">
                                Ref: {entry.referenceNo}
                              </span>
                            </>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 truncate">
                          {entry.note ? `${entry.note} · ` : ''}Recorded by {entry.recordedBy}
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-sm font-mono font-semibold tabular-nums text-emerald-700">
                          {formatCurrency(entry.amount)}
                        </span>
                        {canEdit &&
                          (confirmReverseId === entry.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={reversingId === entry.id}
                                onClick={() => void handleReverseEntry(entry)}
                                className="px-2 py-1 text-[11px] font-medium text-white bg-red-600 hover:bg-red-700 rounded cursor-pointer disabled:opacity-50"
                              >
                                {reversingId === entry.id ? 'Reversing...' : 'Confirm'}
                              </button>
                              <button
                                type="button"
                                disabled={reversingId === entry.id}
                                onClick={() => setConfirmReverseId(null)}
                                className="px-2 py-1 text-[11px] font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmReverseId(entry.id)}
                              title="Reverse payment entry"
                              className="p-1.5 text-slate-400 hover:text-red-700 hover:bg-red-50 rounded transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-4">
            <p className="text-[11px] text-slate-500">
              {record.branchCode} · {record.district}
              {record.rbo ? ` · ${record.rbo}` : ''}
            </p>
            <button
              type="button"
              onClick={onClose}
              disabled={saving || Boolean(reversingId)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              Close
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
