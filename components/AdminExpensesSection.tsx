'use client';

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { fetchAllCollectionDocs } from '@/lib/firestoreFetch';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { isoToDMY } from '@/components/DateInput';
import { DeleteConfirmDialog } from '@/components/DeleteConfirmDialog';
import { ExpenseFormModal } from '@/components/ExpenseFormModal';
import { TablePagination } from '@/components/TablePagination';
import {
  computeExpenseTotals,
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  EXPENSE_CONSTRAINTS,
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

export interface AdminExpensesSectionHandle {
  openAddModal: () => void;
}

interface AdminExpensesSectionProps {
  adminToken: string | null;
  adminUsername: string;
  onUnauthorized: () => void;
  onPendingCountChange?: (count: number) => void;
}

const MAX_BATCH_OPS = 400;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export const AdminExpensesSection = forwardRef<
  AdminExpensesSectionHandle,
  AdminExpensesSectionProps
>(function AdminExpensesSection(
  { adminToken, adminUsername, onUnauthorized, onPendingCountChange },
  ref
) {
  const throwAsyncError = useAsyncError();
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const [search, setSearch] = useState('');
  const [userFilter, setUserFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ExpenseStatus>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const selectAllRef = useRef<HTMLInputElement | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  const [formModal, setFormModal] = useState<{
    mode: 'add' | 'edit';
    record: ExpenseRecord | null;
  } | null>(null);

  const [reviewTarget, setReviewTarget] = useState<ExpenseRecord | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ExpenseRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useImperativeHandle(ref, () => ({
    openAddModal: () => setFormModal({ mode: 'add', record: null }),
  }));

  const loading = refreshing || (Boolean(adminToken) && !hasLoaded);

  const sortRows = (rows: ExpenseRecord[]) => {
    rows.sort((a, b) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (a.status !== 'pending' && b.status === 'pending') return 1;
      const dateCmp = (b.expenseDate || '').localeCompare(a.expenseDate || '');
      if (dateCmp !== 0) return dateCmp;
      const aMs = a.createdAt?.toMillis?.() ?? 0;
      const bMs = b.createdAt?.toMillis?.() ?? 0;
      return bMs - aMs;
    });
    return rows;
  };

  const fetchExpenses = useCallback(async () => {
    if (!adminToken) return;
    setRefreshing(true);
    try {
      const verifyRes = await fetch('/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
      });
      if (!verifyRes.ok) {
        onUnauthorized();
        return;
      }
      const docs = await fetchAllCollectionDocs<ExpenseRecord>(EXPENSES_COLLECTION);
      sortRows(docs);
      setExpenses(docs);
      setHasLoaded(true);
      onPendingCountChange?.(docs.filter((d) => d.status === 'pending').length);
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev;
        const valid = new Set(docs.map((d) => d.id));
        const next = new Set<string>();
        prev.forEach((id) => {
          if (valid.has(id)) next.add(id);
        });
        return next;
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
  }, [adminToken, onUnauthorized, onPendingCountChange, throwAsyncError]);

  useEffect(() => {
    if (!adminToken) return;
    let active = true;
    fetchAllCollectionDocs<ExpenseRecord>(EXPENSES_COLLECTION)
      .then((docs) => {
        if (!active) return;
        sortRows(docs);
        setExpenses(docs);
        setHasLoaded(true);
        onPendingCountChange?.(docs.filter((d) => d.status === 'pending').length);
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
  }, [adminToken, onPendingCountChange, throwAsyncError]);

  const userOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of expenses) {
      if (e.submittedByUsername && !map.has(e.submittedByUsername)) {
        map.set(e.submittedByUsername, e.submittedByName || e.submittedByUsername);
      }
    }
    return Array.from(map.entries())
      .map(([username, displayName]) => ({ username, displayName }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [expenses]);

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((r) => {
      if (userFilter !== 'all' && r.submittedByUsername !== userFilter) return false;
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (q) {
        const hay = [
          r.title,
          r.submittedByName,
          r.submittedByUsername,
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
  }, [expenses, search, userFilter, categoryFilter, statusFilter]);

  const overallTotals = useMemo(() => computeExpenseTotals(expenses), [expenses]);
  const filteredTotals = useMemo(
    () => computeExpenseTotals(filteredExpenses),
    [filteredExpenses]
  );

  const totalPages = Math.max(1, Math.ceil(filteredExpenses.length / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginated = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredExpenses.slice(start, start + pageSize);
  }, [filteredExpenses, safePage, pageSize]);

  const pageSelectedCount = paginated.filter((r) => selectedIds.has(r.id)).length;
  const allPageSelected = paginated.length > 0 && pageSelectedCount === paginated.length;
  const somePageSelected = pageSelectedCount > 0 && !allPageSelected;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = somePageSelected;
    }
  }, [somePageSelected]);

  const toggleSelectAllOnPage = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        paginated.forEach((r) => next.delete(r.id));
      } else {
        paginated.forEach((r) => next.add(r.id));
      }
      return next;
    });
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const applyStatusUpdate = async (
    record: ExpenseRecord,
    nextStatus: ExpenseStatus,
    noteText: string
  ): Promise<boolean> => {
    const cleanNote = noteText.trim().slice(0, EXPENSE_CONSTRAINTS.reviewNote.maxLength);
    const ref = doc(db, EXPENSES_COLLECTION, record.id);
    const isPendingReset = nextStatus === 'pending';
    await updateDoc(ref, {
      status: nextStatus,
      reviewedBy: isPendingReset ? '' : adminUsername || 'admin',
      reviewNote: isPendingReset ? '' : cleanNote,
      reviewedAt: isPendingReset ? '' : todayIso(),
      updatedAt: serverTimestamp(),
    });
    return true;
  };

  const handleQuickStatus = async (record: ExpenseRecord, nextStatus: ExpenseStatus) => {
    setActionBusyId(record.id);
    setFeedback(null);
    try {
      await applyStatusUpdate(record, nextStatus, record.reviewNote || '');
      const label =
        nextStatus === 'approved'
          ? 'Approved'
          : nextStatus === 'rejected'
          ? 'Rejected'
          : 'Moved back to Pending';
      setFeedback({
        type: 'success',
        message: `${label} expense "${record.title}" (${formatCurrency(record.amount)}).`,
      });
      await fetchExpenses();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, EXPENSES_COLLECTION);
      } catch {
        setFeedback({ type: 'error', message: 'Failed to update expense status.' });
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const openReviewModal = (record: ExpenseRecord) => {
    setReviewTarget(record);
    setReviewNote(record.reviewNote || '');
    setReviewError(null);
  };

  const handleModalDecision = async (nextStatus: ExpenseStatus) => {
    if (!reviewTarget) return;
    setReviewBusy(true);
    setReviewError(null);
    try {
      await applyStatusUpdate(reviewTarget, nextStatus, reviewNote);
      const verb =
        nextStatus === 'approved'
          ? 'Approved'
          : nextStatus === 'rejected'
          ? 'Rejected'
          : 'Reset to Pending';
      setFeedback({
        type: 'success',
        message: `${verb} "${reviewTarget.title}" by ${reviewTarget.submittedByName}.`,
      });
      setReviewTarget(null);
      await fetchExpenses();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, EXPENSES_COLLECTION);
      } catch {
        setReviewError('Could not save decision. Please try again.');
      }
    } finally {
      setReviewBusy(false);
    }
  };

  const handleBulkStatus = async (nextStatus: 'approved' | 'rejected') => {
    const targets = expenses.filter((e) => selectedIds.has(e.id));
    if (targets.length === 0) return;
    setBulkBusy(true);
    setFeedback(null);
    try {
      const reviewer = adminUsername || 'admin';
      const reviewDate = todayIso();
      for (let i = 0; i < targets.length; i += MAX_BATCH_OPS) {
        const batch = writeBatch(db);
        const chunk = targets.slice(i, i + MAX_BATCH_OPS);
        for (const item of chunk) {
          batch.update(doc(db, EXPENSES_COLLECTION, item.id), {
            status: nextStatus,
            reviewedBy: reviewer,
            reviewNote: item.reviewNote || (nextStatus === 'approved' ? 'Bulk approved' : 'Bulk rejected'),
            reviewedAt: reviewDate,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      setSelectedIds(new Set());
      setFeedback({
        type: 'success',
        message: `${nextStatus === 'approved' ? 'Approved' : 'Rejected'} ${targets.length} selected ${
          targets.length === 1 ? 'expense' : 'expenses'
        }.`,
      });
      await fetchExpenses();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, EXPENSES_COLLECTION);
      } catch {
        setFeedback({ type: 'error', message: 'Bulk update failed. Please try again.' });
      }
    } finally {
      setBulkBusy(false);
    }
  };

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
        aria-label="All user expenses summary"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Total Expenses</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatCurrency(overallTotals.totalAmount)}
            </p>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {overallTotals.count} entries across {userOptions.length}{' '}
              {userOptions.length === 1 ? 'user' : 'users'}
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Pending Approval</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-700">
              {formatCurrency(overallTotals.pendingAmount)}
            </p>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {overallTotals.pendingCount}{' '}
              {overallTotals.pendingCount === 1 ? 'request' : 'requests'} awaiting review
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Approved</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {formatCurrency(overallTotals.approvedAmount)}
            </p>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {overallTotals.approvedCount} approved
            </p>
          </div>

          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Rejected</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-red-700">
              {formatCurrency(overallTotals.rejectedAmount)}
            </p>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {overallTotals.rejectedCount} rejected
            </p>
          </div>
        </div>
      </section>

      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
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
                placeholder="Search title, user, reference, district, branch..."
                className="w-full pl-10 pr-4 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <select
              aria-label="Filter by submitted user"
              value={userFilter}
              onChange={(e) => {
                setUserFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 sm:w-48"
            >
              <option value="all">All Users</option>
              {userOptions.map((u) => (
                <option key={u.username} value={u.username}>
                  {u.displayName} ({u.username})
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value as 'all' | ExpenseCategory);
                setCurrentPage(1);
              }}
              className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 sm:w-48"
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
              onClick={() => exportExpensesToCsv(filteredExpenses, 'ses-all-expenses')}
              disabled={filteredExpenses.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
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
                {st === 'pending' && overallTotals.pendingCount > 0
                  ? ` (${overallTotals.pendingCount})`
                  : ''}
              </button>
            ))}
          </div>

          <p className="text-xs text-slate-500 font-mono tabular-nums">
            Filtered: {filteredTotals.count} · {formatCurrency(filteredTotals.totalAmount)}
          </p>
        </div>

        {selectedIds.size > 0 && (
          <div className="pt-3 border-t border-blue-100 flex flex-wrap items-center justify-between gap-3 bg-blue-50/70 -mx-4 -mb-4 px-4 py-3 rounded-b-xl">
            <div className="flex items-center gap-3 text-xs text-blue-900 font-medium">
              <span>{selectedIds.size} selected</span>
              {selectedIds.size < filteredExpenses.length && (
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set(filteredExpenses.map((e) => e.id)))}
                  className="text-blue-700 underline underline-offset-2 hover:text-blue-900 cursor-pointer"
                >
                  Select all {filteredExpenses.length} matching
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Clear
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkStatus('approved')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
              >
                {bulkBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                Approve Selected
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkStatus('rejected')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-60 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Reject Selected
              </button>
            </div>
          </div>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2, 3, 4].map((row) => (
              <div key={row} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredExpenses.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <Wallet className="w-7 h-7 text-slate-300 mx-auto" />
            <h2 className="text-base font-semibold text-slate-900">
              {expenses.length === 0
                ? 'No user expenses submitted yet'
                : 'No expenses match your filters'}
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              {expenses.length === 0
                ? 'When users submit expenses from their dashboard, they will appear here for your approval.'
                : 'Try clearing the search query or changing the user, category, or status filter.'}
            </p>
            {expenses.length === 0 && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setFormModal({ mode: 'add', record: null })}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add Expense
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
                    <th className="py-3 px-3 w-10">
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        aria-label="Select all expenses on this page"
                        checked={allPageSelected}
                        onChange={toggleSelectAllOnPage}
                        className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700 cursor-pointer"
                      />
                    </th>
                    <th className="py-3 px-3.5 whitespace-nowrap">Date</th>
                    <th className="py-3 px-3.5 whitespace-nowrap">Submitted By</th>
                    <th className="py-3 px-3.5 whitespace-nowrap">Expense &amp; Ref</th>
                    <th className="py-3 px-3.5 whitespace-nowrap">Category</th>
                    <th className="py-3 px-3.5 whitespace-nowrap">Location</th>
                    <th className="py-3 px-3.5 whitespace-nowrap">Mode</th>
                    <th className="py-3 px-3.5 text-right whitespace-nowrap">Amount</th>
                    <th className="py-3 px-3.5 whitespace-nowrap">Status</th>
                    <th className="py-3 px-3.5 whitespace-nowrap">Review</th>
                    <th className="py-3 px-3.5 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {paginated.map((exp) => {
                    const isSelected = selectedIds.has(exp.id);
                    const isBusy = actionBusyId === exp.id;
                    return (
                      <tr
                        key={exp.id}
                        className={`transition-colors ${
                          isSelected ? 'bg-blue-50/50' : 'hover:bg-slate-50/80'
                        }`}
                      >
                        <td className="py-3 px-3">
                          <input
                            type="checkbox"
                            aria-label={`Select expense ${exp.title}`}
                            checked={isSelected}
                            onChange={() => toggleSelectRow(exp.id)}
                            className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700 cursor-pointer"
                          />
                        </td>
                        <td className="py-3 px-3.5 font-mono tabular-nums whitespace-nowrap">
                          {isoToDMY(exp.expenseDate) || exp.expenseDate}
                        </td>
                        <td className="py-3 px-3.5 max-w-[160px]">
                          <p className="font-medium text-slate-900 truncate" title={exp.submittedByName}>
                            {exp.submittedByName}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 truncate">
                            {exp.submittedByUsername}
                          </p>
                        </td>
                        <td className="py-3 px-3.5 max-w-[230px]">
                          <p className="font-medium text-slate-900 truncate" title={exp.title}>
                            {exp.title}
                          </p>
                          {(exp.referenceNo || exp.description) && (
                            <p
                              className="text-[11px] text-slate-500 truncate"
                              title={exp.referenceNo ? `Ref: ${exp.referenceNo} · ${exp.description}` : exp.description}
                            >
                              {exp.referenceNo ? `Ref: ${exp.referenceNo}` : exp.description}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3.5 whitespace-nowrap text-slate-600">
                          {EXPENSE_CATEGORY_LABELS[exp.category] || exp.category}
                        </td>
                        <td className="py-3 px-3.5 whitespace-nowrap text-slate-600">
                          {exp.district || exp.branchCode
                            ? [exp.district, exp.branchCode].filter(Boolean).join(' · ')
                            : '—'}
                        </td>
                        <td className="py-3 px-3.5 whitespace-nowrap text-slate-600">
                          {EXPENSE_PAYMENT_MODE_LABELS[exp.paymentMode] || exp.paymentMode}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                          {formatCurrency(exp.amount)}
                        </td>
                        <td className="py-3 px-3.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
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
                            {EXPENSE_STATUS_LABELS[exp.status]}
                          </span>
                        </td>
                        <td className="py-3 px-3.5 max-w-[170px]">
                          {exp.reviewedBy ? (
                            <div className="min-w-0">
                              <p className="text-[11px] font-medium text-slate-700 truncate">
                                {exp.reviewedBy}
                                {exp.reviewedAt ? ` · ${isoToDMY(exp.reviewedAt)}` : ''}
                              </p>
                              {exp.reviewNote && (
                                <p className="text-[11px] text-slate-500 truncate" title={exp.reviewNote}>
                                  {exp.reviewNote}
                                </p>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">Awaiting review</span>
                          )}
                        </td>
                        <td className="py-3 px-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {exp.status !== 'approved' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleQuickStatus(exp, 'approved')}
                                title="Approve expense"
                                aria-label={`Approve ${exp.title}`}
                                className="p-1.5 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded transition-colors disabled:opacity-40 cursor-pointer"
                              >
                                {isBusy ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : (
                                  <Check className="w-4 h-4" />
                                )}
                              </button>
                            )}
                            {exp.status !== 'rejected' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => openReviewModal(exp)}
                                title="Review or reject with remark"
                                aria-label={`Reject or review ${exp.title}`}
                                className="p-1.5 text-red-700 hover:text-red-900 hover:bg-red-50 rounded transition-colors disabled:opacity-40 cursor-pointer"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openReviewModal(exp)}
                              title="Inspect & review details"
                              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setFormModal({ mode: 'edit', record: exp })}
                              title="Edit expense"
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
                              title="Delete expense"
                              className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-50 border-t-2 border-slate-200 text-xs font-bold text-slate-900">
                    <td colSpan={7} className="py-3 px-4">
                      Filtered Total ({filteredTotals.count}{' '}
                      {filteredTotals.count === 1 ? 'expense' : 'expenses'})
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono tabular-nums">
                      {formatCurrency(filteredTotals.totalAmount)}
                    </td>
                    <td colSpan={3} className="py-3 px-3.5 text-right font-normal text-slate-500">
                      Approved: {formatCurrency(filteredTotals.approvedAmount)} · Pending:{' '}
                      {formatCurrency(filteredTotals.pendingAmount)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <TablePagination
              currentPage={safePage}
              totalItems={filteredExpenses.length}
              pageSize={pageSize}
              pageSizeOptions={[15, 25, 50, 100]}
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
          submittedByUsername={
            formModal.mode === 'edit' && formModal.record
              ? formModal.record.submittedByUsername
              : adminUsername || 'admin'
          }
          submittedByName={
            formModal.mode === 'edit' && formModal.record
              ? formModal.record.submittedByName
              : `${adminUsername || 'admin'} (Admin)`
          }
          onClose={() => setFormModal(null)}
          onSaved={(message) => {
            setFormModal(null);
            setFeedback({ type: 'success', message });
            void fetchExpenses();
          }}
        />
      )}

      <AnimatePresence>
        {reviewTarget && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Review expense"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={(e) => {
              if (e.target === e.currentTarget && !reviewBusy) setReviewTarget(null);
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
              <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">
                    Review Expense · {reviewTarget.submittedByName} ({reviewTarget.submittedByUsername})
                  </p>
                  <h2 className="mt-0.5 text-base font-semibold text-slate-900 truncate">
                    {reviewTarget.title}
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={reviewBusy}
                  onClick={() => setReviewTarget(null)}
                  aria-label="Close review modal"
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <dl className="bg-slate-50 border border-slate-200 rounded-lg divide-y divide-slate-200/80 text-xs">
                  <div className="px-4 py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Amount</dt>
                    <dd className="font-mono font-bold tabular-nums text-slate-900 text-sm">
                      {formatCurrency(reviewTarget.amount)}
                    </dd>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Date &amp; Category</dt>
                    <dd className="text-slate-900">
                      {isoToDMY(reviewTarget.expenseDate)} ·{' '}
                      {EXPENSE_CATEGORY_LABELS[reviewTarget.category]}
                    </dd>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Payment Mode</dt>
                    <dd className="text-slate-900">
                      {EXPENSE_PAYMENT_MODE_LABELS[reviewTarget.paymentMode]}
                      {reviewTarget.referenceNo ? ` · Ref: ${reviewTarget.referenceNo}` : ''}
                    </dd>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">District / Branch</dt>
                    <dd className="text-slate-900">
                      {[reviewTarget.district, reviewTarget.branchCode].filter(Boolean).join(' · ') || '—'}
                    </dd>
                  </div>
                  <div className="px-4 py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">Current Status</dt>
                    <dd
                      className={`font-semibold ${
                        reviewTarget.status === 'approved'
                          ? 'text-emerald-700'
                          : reviewTarget.status === 'rejected'
                          ? 'text-red-700'
                          : 'text-amber-700'
                      }`}
                    >
                      {EXPENSE_STATUS_LABELS[reviewTarget.status]}
                    </dd>
                  </div>
                  {reviewTarget.description && (
                    <div className="px-4 py-2.5 space-y-1">
                      <dt className="text-slate-500">User Notes</dt>
                      <dd className="text-slate-800 whitespace-pre-wrap leading-relaxed">
                        {reviewTarget.description}
                      </dd>
                    </div>
                  )}
                </dl>

                <div>
                  <label
                    htmlFor="admin-expense-review-note"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Approval / Rejection Remark (Optional)
                  </label>
                  <textarea
                    id="admin-expense-review-note"
                    rows={3}
                    maxLength={EXPENSE_CONSTRAINTS.reviewNote.maxLength}
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                    placeholder="Add a note for the user (e.g. Approved for reimbursement, missing bill photo...)"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100 resize-y"
                  />
                  <p className="mt-1 text-right text-[11px] font-mono text-slate-400">
                    {reviewNote.length}/{EXPENSE_CONSTRAINTS.reviewNote.maxLength}
                  </p>
                </div>

                {reviewError && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-xs text-red-800"
                  >
                    <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                    <span>{reviewError}</span>
                  </div>
                )}
              </div>

              <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  {reviewTarget.status !== 'pending' && (
                    <button
                      type="button"
                      disabled={reviewBusy}
                      onClick={() => void handleModalDecision('pending')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset to Pending
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={reviewBusy}
                    onClick={() => void handleModalDecision('rejected')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-red-700 rounded-lg hover:bg-red-800 disabled:opacity-60 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    Reject
                  </button>
                  <button
                    type="button"
                    disabled={reviewBusy}
                    onClick={() => void handleModalDecision('approved')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 cursor-pointer"
                  >
                    {reviewBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Check className="w-3.5 h-3.5" />
                    )}
                    Approve
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <DeleteConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete expense record?"
        description="This permanently deletes the expense submission."
        details={
          deleteTarget
            ? [
                { label: 'Title', value: deleteTarget.title },
                { label: 'User', value: `${deleteTarget.submittedByName} (${deleteTarget.submittedByUsername})` },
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
});
