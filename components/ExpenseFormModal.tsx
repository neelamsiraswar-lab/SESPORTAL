'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Wallet, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { collection, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { DateInput } from '@/components/DateInput';
import { DistrictCombobox } from '@/components/DistrictCombobox';
import {
  createInitialExpenseForm,
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_CONSTRAINTS,
  EXPENSE_PAYMENT_MODE_LABELS,
  EXPENSE_PAYMENT_MODES,
  type ExpenseCategory,
  type ExpenseFormState,
  type ExpensePaymentMode,
  type ExpenseRecord,
  expenseRecordToForm,
  EXPENSES_COLLECTION,
  type ExpenseValidationErrors,
  validateExpenseForm,
} from '@/lib/expenseSchema';

interface ExpenseFormModalProps {
  mode: 'add' | 'edit';
  initialRecord?: ExpenseRecord | null;
  submittedByUsername: string;
  submittedByName: string;
  defaultDistrict?: string;
  defaultBranchCode?: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}

export function ExpenseFormModal({
  mode,
  initialRecord,
  submittedByUsername,
  submittedByName,
  defaultDistrict = '',
  defaultBranchCode = '',
  onClose,
  onSaved,
}: ExpenseFormModalProps) {
  const [form, setForm] = useState<ExpenseFormState>(() =>
    mode === 'edit' && initialRecord
      ? expenseRecordToForm(initialRecord)
      : createInitialExpenseForm({
          district: defaultDistrict,
          branchCode: defaultBranchCode,
        })
  );
  const [errors, setErrors] = useState<ExpenseValidationErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [saving, onClose]);

  const updateField = <K extends keyof ExpenseFormState>(
    key: K,
    value: ExpenseFormState[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setSubmitError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const { isValid, errors: nextErrors, sanitized } = validateExpenseForm(form);
    if (!isValid) {
      setErrors(nextErrors);
      return;
    }

    setSaving(true);
    try {
      if (mode === 'edit' && initialRecord) {
        const ref = doc(db, EXPENSES_COLLECTION, initialRecord.id);
        await updateDoc(ref, {
          ...sanitized,
          updatedAt: serverTimestamp(),
        });
        onSaved(`Expense "${sanitized.title}" updated.`);
      } else {
        const newRef = doc(collection(db, EXPENSES_COLLECTION));
        await setDoc(newRef, {
          ...sanitized,
          submittedByUsername: submittedByUsername.trim(),
          submittedByName: submittedByName.trim() || submittedByUsername.trim(),
          status: 'pending',
          reviewedBy: '',
          reviewNote: '',
          reviewedAt: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        onSaved(`Expense "${sanitized.title}" submitted for approval.`);
      }
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          mode === 'edit' ? OperationType.UPDATE : OperationType.CREATE,
          EXPENSES_COLLECTION
        );
      } catch {
        setSubmitError(
          err instanceof Error
            ? 'Could not save expense. Please verify all fields and try again.'
            : 'Unable to save expense.'
        );
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-labelledby="expense-modal-title"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.14 }}
        onClick={(e) => {
          if (e.target === e.currentTarget && !saving) onClose();
        }}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs overflow-y-auto"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 4 }}
          transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-xl w-full overflow-hidden my-auto"
        >
          {/* Header */}
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <Wallet className="w-4.5 h-4.5" />
              </div>
              <div className="min-w-0">
                <h2
                  id="expense-modal-title"
                  className="text-base font-semibold text-slate-900 truncate"
                >
                  {mode === 'edit' ? 'Edit Expense' : 'Add Expense'}
                </h2>
                <p className="text-xs text-slate-500 truncate">
                  {mode === 'edit'
                    ? 'Update expense details before admin review.'
                    : `Submitting as ${submittedByName || submittedByUsername} · Starts as Pending approval`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              aria-label="Close modal"
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors disabled:opacity-40 cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate className="p-6 space-y-4">
            <div>
              <label
                htmlFor="exp-title"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Expense Title <span className="text-red-600">*</span>
              </label>
              <input
                id="exp-title"
                type="text"
                maxLength={EXPENSE_CONSTRAINTS.title.maxLength}
                value={form.title}
                onChange={(e) => updateField('title', e.target.value)}
                placeholder="e.g. Travel to Ajmer Branch, Printer Ink, Fuel"
                className={`w-full px-3 py-2 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                  errors.title
                    ? 'border-red-400 focus:border-red-600 focus:ring-red-100'
                    : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                }`}
              />
              {errors.title && (
                <p className="mt-1 text-xs text-red-700">{errors.title}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="exp-category"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Category <span className="text-red-600">*</span>
                </label>
                <select
                  id="exp-category"
                  value={form.category}
                  onChange={(e) =>
                    updateField('category', e.target.value as ExpenseCategory)
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                >
                  {EXPENSE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {EXPENSE_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="exp-amount"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Amount (INR) <span className="text-red-600">*</span>
                </label>
                <input
                  id="exp-amount"
                  type="number"
                  step="0.01"
                  min="0.01"
                  inputMode="decimal"
                  value={form.amount}
                  onChange={(e) => updateField('amount', e.target.value)}
                  placeholder="0.00"
                  className={`w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                    errors.amount
                      ? 'border-red-400 focus:border-red-600 focus:ring-red-100'
                      : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                  }`}
                />
                {errors.amount && (
                  <p className="mt-1 text-xs text-red-700">{errors.amount}</p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="exp-date"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Expense Date <span className="text-red-600">*</span>
                </label>
                <DateInput
                  id="exp-date"
                  value={form.expenseDate}
                  onChange={(iso) => updateField('expenseDate', iso)}
                  ariaInvalid={Boolean(errors.expenseDate)}
                  className={`w-full pl-3 pr-9 py-2 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                    errors.expenseDate
                      ? 'border-red-400 focus:border-red-600 focus:ring-red-100'
                      : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                  }`}
                />
                {errors.expenseDate && (
                  <p className="mt-1 text-xs text-red-700">{errors.expenseDate}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="exp-payment-mode"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Payment Mode <span className="text-red-600">*</span>
                </label>
                <select
                  id="exp-payment-mode"
                  value={form.paymentMode}
                  onChange={(e) =>
                    updateField('paymentMode', e.target.value as ExpensePaymentMode)
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                >
                  {EXPENSE_PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {EXPENSE_PAYMENT_MODE_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="exp-district"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  District
                </label>
                <DistrictCombobox
                  id="exp-district"
                  value={form.district}
                  onChange={(val) => updateField('district', val)}
                  placeholder="Optional district"
                />
                {errors.district && (
                  <p className="mt-1 text-xs text-red-700">{errors.district}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="exp-branch"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Branch Code
                </label>
                <input
                  id="exp-branch"
                  type="text"
                  maxLength={EXPENSE_CONSTRAINTS.branchCode.maxLength}
                  value={form.branchCode}
                  onChange={(e) => updateField('branchCode', e.target.value.toUpperCase())}
                  placeholder="Optional branch code"
                  className={`w-full px-3 py-2 text-sm font-mono uppercase bg-white border rounded-lg focus:outline-none focus:ring-2 ${
                    errors.branchCode
                      ? 'border-red-400 focus:border-red-600 focus:ring-red-100'
                      : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                  }`}
                />
                {errors.branchCode && (
                  <p className="mt-1 text-xs text-red-700">{errors.branchCode}</p>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="exp-ref"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Bill / Receipt / UTR Reference No.
              </label>
              <input
                id="exp-ref"
                type="text"
                maxLength={EXPENSE_CONSTRAINTS.referenceNo.maxLength}
                value={form.referenceNo}
                onChange={(e) => updateField('referenceNo', e.target.value)}
                placeholder="Optional bill or transaction reference"
                className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
              />
              {errors.referenceNo && (
                <p className="mt-1 text-xs text-red-700">{errors.referenceNo}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="exp-desc"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Details / Notes
              </label>
              <textarea
                id="exp-desc"
                rows={3}
                maxLength={EXPENSE_CONSTRAINTS.description.maxLength}
                value={form.description}
                onChange={(e) => updateField('description', e.target.value)}
                placeholder="Optional purpose, route, vendor name, or extra remarks..."
                className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100 resize-y"
              />
              <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  {errors.description ? (
                    <span className="text-red-700">{errors.description}</span>
                  ) : (
                    'Keep notes concise for quick approval.'
                  )}
                </span>
                <span className="font-mono tabular-nums">
                  {form.description.length}/{EXPENSE_CONSTRAINTS.description.maxLength}
                </span>
              </div>
            </div>

            {submitError && (
              <div
                role="alert"
                className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-xs text-red-800"
              >
                <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Saving...
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {mode === 'edit' ? 'Save Changes' : 'Submit Expense'}
                  </>
                )}
              </button>
            </div>
          </form>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
