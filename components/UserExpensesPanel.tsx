'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { isoToDMY } from '@/components/DateInput';
import { DeleteConfirmDialog } from '@/components/DeleteConfirmDialog';
import { ExpenseFormModal } from '@/components/ExpenseFormModal';
import { TablePagination } from '@/components/TablePagination';
import {
  computeExpenseTotals,
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_PAYMENT_MODE_LABELS,
  EXPENSE_STATUS_LABELS,
  type ExpenseCategory,
  type ExpenseRecord,
  EXPENSES_COLLECTION,
  type ExpenseStatus,
  exportExpensesToCsv,
} from '@/lib/expenseSchema';
import { formatCurrency } from '@/lib/registrationSchema';
import { useAsyncError } from '@/hooks/use-async-error';

interface UserExpensesPanelProps {
  userToken: string | null;
  username: string;
  displayName: string;
  defaultDistrict: string;
  defaultBranchCode: string;
  onUnauthorized: () => void;
  onSummaryChange?: (counts: { total: number; pending: number }) => void;
}

export function UserExpensesPanel({
  userToken,
  username,
  displayName,
  defaultDistrict,
  defaultBranchCode,
  onUnauthorized,
  onSummaryChange,
}: UserExpensesPanelProps) {
  const throwAsyncError = useAsyncError();
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ExpenseStatus>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [formModal, setFormModal] = useState<{
    mode: 'add' | 'edit';
    record: ExpenseRecord | null;
  } | null>(null);
  const [viewRecord, setViewRecord] = useState<ExpenseRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExpenseRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loading = refreshing || (Boolean(username) && !hasLoaded);

  const sortExpenses = (rows: ExpenseRecord[]) => {
    rows.sort((a, b) => {
      const dateCmp = (b.expenseDate || '').localeCompare(a.expenseDate || '');
      if (dateCmp !== 0) return dateCmp;
      const aMs = a.createdAt?.toMillis?.() ?? 0;
      const bMs = b.createdAt?.toMillis?.() ?? 0;
      return bMs - aMs;
    });
    return rows;
  };

  const fetchExpenses = useCallback(async () => {
    if (!username) return;
    setRefreshing(true);
    try {
      if (userToken) {
        const verifyRes = await fetch('/api/user/verify', {
          method: 'GET',
          headers: { Authorization: `Bearer ${userToken}` },
          cache: 'no-store',
        });
        if (!verifyRes.ok) {
          onUnauthorized();
          return;
        }
      }
      const q = query(
        collection(db, EXPENSES_COLLECTION),
        where('submittedByUsername', '==', username),
        limit(200)
      );
      const snap = await getDocs(q);
      const rows: ExpenseRecord[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ExpenseRecord, 'id'>),
      }));
      sortExpenses(rows);
      setExpenses(rows);
      setHasLoaded(true);
      onSummaryChange?.({
        total: rows.length,
        pending: rows.filter((r) => r.status === 'pending').length,
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, EXPENSES_COLLECTION);
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setRefreshing(false);
    }
  }, [username, userToken, onUnauthorized, onSummaryChange, throwAsyncError]);

  useEffect(() => {
    if (!username) return;
    let active = true;
    const q = query(
      collection(db, EXPENSES_COLLECTION),
      where('submittedByUsername', '==', username),
      limit(200)
    );
    getDocs(q)
      .then((snap) => {
        if (!active) return;
        const rows: ExpenseRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<ExpenseRecord, 'id'>),
        }));
        sortExpenses(rows);
        setExpenses(rows);
        setHasLoaded(true);
        onSummaryChange?.({
          total: rows.length,
          pending: rows.filter((r) => r.status === 'pending').length,
        });
      })
      .catch((err) => {
        if (!active) return;
        try {
          handleFirestoreError(err, OperationType.LIST, EXPENSES_COLLECTION);
        } catch (wrapped) {
          throwAsyncError(wrapped);
        }
      });
    return () => {
      active = false;
    };
  }, [username, onSummaryChange, throwAsyncError]);

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((r) => {
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (q) {
        const hay = [
          r.title,
          EXPENSE_CATEGORY_LABELS[r.category] || r.category,
          r.district,
          r.branchCode,
          r.referenceNo,
          r.description,
          r.reviewNote,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [expenses, search, categoryFilter, statusFilter]);

  const totals = useMemo(() => computeExpenseTotals(filteredExpenses), [filteredExpenses]);
  const totalPages = Math.max(1, Math.ceil(filteredExpenses.length / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginated = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredExpenses.slice(start, start + pageSize);
  }, [filteredExpenses, safePage, pageSize]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteDoc(doc(db, EXPENSES_COLLECTION, deleteTarget.id));
      const title = deleteTarget.title;
      setDeleteTarget(null);
      setFeedback({ type: 'success', message: `Deleted expense "${title}".` });
      await fetchExpenses();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, EXPENSES_COLLECTION);
      } catch {
        setDeleteError('Failed to delete expense. Please try again.');
      }
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border flex items-center justify-between gap-3 text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <section
        aria-label="My expenses summary"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Total Submitted</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatCurrency(totals.totalAmount)}
            </p>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {totals.count} {totals.count === 1 ? 'expense' : 'expenses'}
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Pending Approval</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-700">
              {formatCurrency(totals.pendingAmount)}
            </p>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {totals.pendingCount} awaiting review
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Approved</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {formatCurrency(totals.approvedAmount)}
            </p>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {totals.approvedCount} approved
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Rejected</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-red-700">
              {formatCurrency(totals.rejectedAmount)}
            </p>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {totals.rejectedCount} rejected
            </p>
          </div>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search title, reference, district, branch..."
                className="w-full pl-10 pr-4 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <select
              aria-label="Filter by expense category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value as 'all' | ExpenseCategory);
                setCurrentPage(1);
              }}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 sm:w-52"
            >
              <option value="all">All Categories</option>
              {EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {EXPENSE_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void fetchExpenses()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() =>
                exportExpensesToCsv(filteredExpenses, `ses-expenses-${username}`)
              }
              disabled={filteredExpenses.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => setFormModal({ mode: 'add', record: null })}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Expense
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 flex-wrap pt-2 border-t border-slate-100">
          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
            {(['all', 'pending', 'approved', 'rejected'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st);
                  setCurrentPage(1);
                }}
                className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
          <p className="text-xs text-slate-500">
            Expenses stay editable while <span className="font-medium text-amber-700">Pending</span> admin approval.
          </p>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredExpenses.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Wallet className="w-7 h-7 text-slate-300 mx-auto" />
            <h2 className="text-base font-semibold text-slate-900">
              {expenses.length === 0
                ? 'No expenses submitted yet'
                : 'No matching expenses found'}
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              {expenses.length === 0
                ? 'Record travel, fuel, office, or site expenses here for administrator review and approval.'
                : 'Try adjusting your search query, category, or status filter.'}
            </p>
            {expenses.length === 0 && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setFormModal({ mode: 'add', record: null })}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add First Expense
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                    <th className="py-3 px-4 whitespace-nowrap">Date</th>
                    <th className="py-3 px-4 whitespace-nowrap">Title &amp; Reference</th>
                    <th className="py-3 px-4 whitespace-nowrap">Category</th>
                    <th className="py-3 px-4 whitespace-nowrap">Location</th>
                    <th className="py-3 px-4 whitespace-nowrap">Mode</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Amount</th>
                    <th className="py-3 px-4 whitespace-nowrap">Status</th>
                    <th className="py-3 px-4 whitespace-nowrap">Admin Remark</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {paginated.map((exp) => (
                    <tr key={exp.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap text-slate-700">
                        {isoToDMY(exp.expenseDate) || exp.expenseDate}
                      </td>
                      <td className="py-3 px-4 max-w-[240px]">
                        <p className="font-medium text-slate-900 truncate" title={exp.title}>
                          {exp.title}
                        </p>
                        {exp.referenceNo && (
                          <p className="text-[11px] font-mono text-slate-500 truncate">
                            Ref: {exp.referenceNo}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                        {EXPENSE_CATEGORY_LABELS[exp.category] || exp.category}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                        {exp.district || exp.branchCode
                          ? [exp.district, exp.branchCode].filter(Boolean).join(' · ')
                          : '—'}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                        {EXPENSE_PAYMENT_MODE_LABELS[exp.paymentMode] || exp.paymentMode}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatCurrency(exp.amount)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 font-medium ${
                            exp.status === 'approved'
                              ? 'text-emerald-700'
                              : exp.status === 'rejected'
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {exp.status === 'approved' ? (
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          ) : exp.status === 'rejected' ? (
                            <XCircle className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                          )}
                          {EXPENSE_STATUS_LABELS[exp.status] || exp.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 max-w-[200px]">
                        {exp.reviewNote ? (
                          <p className="text-slate-600 truncate" title={exp.reviewNote}>
                            {exp.reviewNote}
                          </p>
                        ) : exp.reviewedBy ? (
                          <p className="text-slate-500 truncate">
                            By {exp.reviewedBy}
                            {exp.reviewedAt ? ` · ${isoToDMY(exp.reviewedAt)}` : ''}
                          </p>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setViewRecord(exp)}
                            title="View expense details"
                            className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          {exp.status === 'pending' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setFormModal({ mode: 'edit', record: exp })}
                                title="Edit pending expense"
                                className="p-1.5 text-blue-700 hover:text-blue-900 hover:bg-blue-50 rounded transition-colors cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeleteTarget(exp);
                                }}
                                title="Delete pending expense"
                                className="p-1.5 text-red-700 hover:text-red-900 hover:bg-red-50 rounded transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination
              currentPage={safePage}
              totalItems={filteredExpenses.length}
              pageSize={pageSize}
              pageSizeOptions={[10, 25, 50]}
              itemLabel="expenses"
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
            />
          </>
        )}
      </section>

      {formModal && (
        <ExpenseFormModal
          mode={formModal.mode}
          initialRecord={formModal.record}
          submittedByUsername={username}
          submittedByName={displayName}
          defaultDistrict={defaultDistrict}
          defaultBranchCode={defaultBranchCode}
          onClose={() => setFormModal(null)}
          onSaved={(message) => {
            setFormModal(null);
            setFeedback({ type: 'success', message });
            void fetchExpenses();
          }}
        />
      )}

      <AnimatePresence>
        {viewRecord && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Expense details"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={(e) => {
              if (e.target === e.currentTarget) setViewRecord(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-xs"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              className="bg-white border border-slate-200 rounded-xl shadow-xl max-w-lg w-full overflow-hidden"
            >
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">{viewRecord.title}</h2>
                  <p className="text-xs text-slate-500">
                    {isoToDMY(viewRecord.expenseDate)} ·{' '}
                    {EXPENSE_CATEGORY_LABELS[viewRecord.category] || viewRecord.category}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setViewRecord(null)}
                  aria-label="Close details"
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <dl className="divide-y divide-slate-100 text-xs">
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Amount</dt>
                    <dd className="font-mono font-bold tabular-nums text-slate-900 text-sm">
                      {formatCurrency(viewRecord.amount)}
                    </dd>
                  </div>
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Approval Status</dt>
                    <dd
                      className={`font-semibold capitalize ${
                        viewRecord.status === 'approved'
                          ? 'text-emerald-700'
                          : viewRecord.status === 'rejected'
                          ? 'text-red-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {EXPENSE_STATUS_LABELS[viewRecord.status]}
                    </dd>
                  </div>
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Payment Mode</dt>
                    <dd className="text-slate-900">
                      {EXPENSE_PAYMENT_MODE_LABELS[viewRecord.paymentMode]}
                    </dd>
                  </div>
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">District / Branch</dt>
                    <dd className="text-slate-900">
                      {[viewRecord.district, viewRecord.branchCode].filter(Boolean).join(' · ') || '—'}
                    </dd>
                  </div>
                  <div className="py-2 flex justify-between gap-4">
                    <dt className="text-slate-500">Reference No.</dt>
                    <dd className="font-mono text-slate-900">{viewRecord.referenceNo || '—'}</dd>
                  </div>
                  <div className="py-2 flex flex-col gap-1">
                    <dt className="text-slate-500">Notes</dt>
                    <dd className="text-slate-800 leading-relaxed whitespace-pre-wrap">
                      {viewRecord.description || '—'}
                    </dd>
                  </div>
                  {viewRecord.reviewedBy && (
                    <div className="py-2 flex flex-col gap-1">
                      <dt className="text-slate-500">
                        Admin Review ({viewRecord.reviewedBy}
                        {viewRecord.reviewedAt ? ` · ${isoToDMY(viewRecord.reviewedAt)}` : ''})
                      </dt>
                      <dd className="text-slate-800 leading-relaxed">
                        {viewRecord.reviewNote || 'No remark provided.'}
                      </dd>
                    </div>
                  )}
                </dl>
              </div>
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex justify-end">
                <button
                  type="button"
                  onClick={() => setViewRecord(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 cursor-pointer"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <DeleteConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete pending expense?"
        description="This removes your submitted expense before it is reviewed."
        details={
          deleteTarget
            ? [
                { label: 'Title', value: deleteTarget.title },
                { label: 'Date', value: isoToDMY(deleteTarget.expenseDate), mono: true },
                { label: 'Amount', value: formatCurrency(deleteTarget.amount), mono: true },
              ]
            : []
        }
        loading={deleting}
        errorMessage={deleteError}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
