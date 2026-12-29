'use client';

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useState,
} from 'react';
import {
  AlertCircle,
  ArrowDownUp,
  CheckCircle2,
  Download,
  Mail,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { isoToDMY } from '@/components/DateInput';
import { DistrictCombobox } from '@/components/DistrictCombobox';
import { DeleteConfirmDialog } from '@/components/DeleteConfirmDialog';
import { TablePagination } from '@/components/TablePagination';
import { formatCurrency } from '@/lib/registrationSchema';
import { type PurchaseRecord } from '@/lib/purchaseSchema';
import {
  buildCombinedSuppliers,
  type CombinedSupplierRow,
  createInitialSupplierForm,
  exportSuppliersToCsv,
  SUPPLIER_CONSTRAINTS,
  supplierDocId,
  type SupplierFormState,
  type SupplierRecord,
  type SupplierValidationErrors,
  validateSupplierForm,
} from '@/lib/supplierSchema';
import { useAsyncError } from '@/hooks/use-async-error';

export interface AdminSuppliersSectionHandle {
  openAddModal: () => void;
}

interface AdminSuppliersSectionProps {
  adminToken: string | null;
  adminUsername: string;
  onUnauthorized: () => void;
  onCountChange?: (count: number) => void;
}

type SupplierSortKey = 'name_asc' | 'total_desc' | 'bills_desc' | 'due_desc';
type SourceFilter = 'all' | 'saved' | 'unsynced';

export const AdminSuppliersSection = forwardRef<
  AdminSuppliersSectionHandle,
  AdminSuppliersSectionProps
>(function AdminSuppliersSection(
  { adminToken, adminUsername, onUnauthorized, onCountChange },
  ref
) {
  const throwAsyncError = useAsyncError();

  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [districtFilter, setDistrictFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [sortBy, setSortBy] = useState<SupplierSortKey>('name_asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Add / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<SupplierRecord | null>(null);
  const [promotingFromPurchase, setPromotingFromPurchase] = useState(false);
  const [form, setForm] = useState<SupplierFormState>(() => createInitialSupplierForm());
  const [errors, setErrors] = useState<SupplierValidationErrors>({});
  const [saving, setSaving] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<SupplierRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loading = refreshing || !hasLoaded;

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
      const [supSnap, purSnap] = await Promise.all([
        getDocs(query(collection(db, 'suppliers'), orderBy('name', 'asc'), limit(200))),
        getDocs(
          query(collection(db, 'purchases'), orderBy('createdAt', 'desc'), limit(200))
        ),
      ]);
      const supRows: SupplierRecord[] = supSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SupplierRecord, 'id'>),
      }));
      const purRows: PurchaseRecord[] = purSnap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<PurchaseRecord, 'id'>),
      }));
      setSuppliers(supRows);
      setPurchases(purRows);
      setHasLoaded(true);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'suppliers');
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
      getDocs(query(collection(db, 'suppliers'), orderBy('name', 'asc'), limit(200))),
      getDocs(
        query(collection(db, 'purchases'), orderBy('createdAt', 'desc'), limit(200))
      ),
    ])
      .then(([supSnap, purSnap]) => {
        if (!active) return;
        const supRows: SupplierRecord[] = supSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<SupplierRecord, 'id'>),
        }));
        const purRows: PurchaseRecord[] = purSnap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<PurchaseRecord, 'id'>),
        }));
        setSuppliers(supRows);
        setPurchases(purRows);
        setHasLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        try {
          handleFirestoreError(err, OperationType.LIST, 'suppliers');
        } catch (wrapped) {
          throwAsyncError(wrapped);
        }
      });
    return () => {
      active = false;
    };
  }, [adminToken, throwAsyncError]);

  const combinedRows = useMemo(
    () => buildCombinedSuppliers(suppliers, purchases),
    [suppliers, purchases]
  );

  useEffect(() => {
    if (hasLoaded) {
      onCountChange?.(combinedRows.length);
    }
  }, [hasLoaded, combinedRows.length, onCountChange]);

  const unsyncedRows = useMemo(
    () => combinedRows.filter((r) => !r.saved),
    [combinedRows]
  );

  const districtOptions = useMemo(() => {
    const set = new Set<string>();
    combinedRows.forEach((r) => {
      if (r.district) set.add(r.district);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [combinedRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = combinedRows.filter((r) => {
      if (districtFilter !== 'all' && r.district !== districtFilter) return false;
      if (sourceFilter === 'saved' && !r.saved) return false;
      if (sourceFilter === 'unsynced' && r.saved) return false;
      if (q) {
        const hay = [r.name, r.gstin, r.phone, r.email, r.district, r.address, r.notes]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'total_desc') return b.stats.totalAmount - a.stats.totalAmount;
      if (sortBy === 'bills_desc') return b.stats.invoiceCount - a.stats.invoiceCount;
      if (sortBy === 'due_desc') return b.stats.remainingAmount - a.stats.remainingAmount;
      return a.name.localeCompare(b.name);
    });
    return sorted;
  }, [combinedRows, search, districtFilter, sourceFilter, sortBy]);

  const kpis = useMemo(() => {
    let savedCount = 0;
    let unsyncedCount = 0;
    let totalDue = 0;
    let totalPurchased = 0;
    for (const r of combinedRows) {
      if (r.saved) savedCount += 1;
      else unsyncedCount += 1;
      totalDue += r.stats.remainingAmount;
      totalPurchased += r.stats.totalAmount;
    }
    return {
      total: combinedRows.length,
      savedCount,
      unsyncedCount,
      totalDue,
      totalPurchased,
    };
  }, [combinedRows]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRows.slice(start, start + pageSize);
  }, [filteredRows, safePage, pageSize]);

  useEffect(() => {
    if (!modalOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) setModalOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [modalOpen, saving]);

  const openAddModal = useCallback(() => {
    setEditingSupplier(null);
    setPromotingFromPurchase(false);
    setForm(createInitialSupplierForm());
    setErrors({});
    setFeedback(null);
    setModalOpen(true);
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      openAddModal,
    }),
    [openAddModal]
  );

  const openEditModal = (row: CombinedSupplierRow) => {
    if (row.saved && row.savedRecord) {
      setEditingSupplier(row.savedRecord);
      setPromotingFromPurchase(false);
      setForm(
        createInitialSupplierForm({
          name: row.savedRecord.name,
          gstin: row.savedRecord.gstin || row.stats.latestGstin,
          phone: row.savedRecord.phone,
          email: row.savedRecord.email,
          district: row.savedRecord.district || row.stats.latestDistrict,
          address: row.savedRecord.address,
          notes: row.savedRecord.notes,
        })
      );
    } else {
      setEditingSupplier(null);
      setPromotingFromPurchase(true);
      setForm(
        createInitialSupplierForm({
          name: row.name,
          gstin: row.gstin,
          district: row.district,
        })
      );
    }
    setErrors({});
    setFeedback(null);
    setModalOpen(true);
  };

  const updateField = <K extends keyof SupplierFormState>(
    key: K,
    value: SupplierFormState[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const safeActor =
    (adminUsername || 'admin').replace(/[^a-zA-Z0-9_.\-]/g, '').slice(0, 64) || 'admin';

  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors = validateSupplierForm(form);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    setSaving(true);
    try {
      const ok = await verifyAdminSession();
      if (!ok) return;

      const cleanName = form.name.trim().slice(0, SUPPLIER_CONSTRAINTS.name.maxLength);
      const cleanGstin = form.gstin
        .trim()
        .toUpperCase()
        .slice(0, SUPPLIER_CONSTRAINTS.gstin.maxLength);
      const cleanPhone = form.phone.trim().slice(0, SUPPLIER_CONSTRAINTS.phone.maxLength);
      const cleanEmail = form.email.trim().slice(0, SUPPLIER_CONSTRAINTS.email.maxLength);
      const cleanDistrict = form.district
        .trim()
        .slice(0, SUPPLIER_CONSTRAINTS.district.maxLength);
      const cleanAddress = form.address
        .trim()
        .slice(0, SUPPLIER_CONSTRAINTS.address.maxLength);
      const cleanNotes = form.notes.trim().slice(0, SUPPLIER_CONSTRAINTS.notes.maxLength);

      if (editingSupplier) {
        const refDoc = doc(db, 'suppliers', editingSupplier.id);
        await updateDoc(refDoc, {
          name: cleanName,
          gstin: cleanGstin,
          phone: cleanPhone,
          email: cleanEmail,
          district: cleanDistrict,
          address: cleanAddress,
          notes: cleanNotes,
          source: editingSupplier.source,
          updatedAt: serverTimestamp(),
        });
        setFeedback({
          type: 'success',
          message: `Updated supplier "${cleanName}".`,
        });
      } else {
        const id = supplierDocId(cleanName);
        await setDoc(doc(db, 'suppliers', id), {
          name: cleanName,
          gstin: cleanGstin,
          phone: cleanPhone,
          email: cleanEmail,
          district: cleanDistrict,
          address: cleanAddress,
          notes: cleanNotes,
          source: promotingFromPurchase ? 'purchase_sync' : 'manual',
          createdBy: safeActor,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setFeedback({
          type: 'success',
          message: `Saved supplier "${cleanName}" to directory.`,
        });
      }

      setModalOpen(false);
      await fetchAllData();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'suppliers');
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleQuickSaveRow = async (row: CombinedSupplierRow) => {
    setSavingId(row.key);
    try {
      const ok = await verifyAdminSession();
      if (!ok) return;
      const id = supplierDocId(row.name);
      await setDoc(doc(db, 'suppliers', id), {
        name: row.name.trim().slice(0, SUPPLIER_CONSTRAINTS.name.maxLength),
        gstin: row.gstin.trim().toUpperCase().slice(0, SUPPLIER_CONSTRAINTS.gstin.maxLength),
        phone: '',
        email: '',
        district: row.district.trim().slice(0, SUPPLIER_CONSTRAINTS.district.maxLength),
        address: '',
        notes: '',
        source: 'purchase_sync',
        createdBy: safeActor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setFeedback({
        type: 'success',
        message: `Added "${row.name}" from purchase invoices to Suppliers.`,
      });
      await fetchAllData();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'suppliers');
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setSavingId(null);
    }
  };

  const handleSyncAllFromPurchases = async () => {
    if (unsyncedRows.length === 0) return;
    setSyncing(true);
    setFeedback(null);
    try {
      const ok = await verifyAdminSession();
      if (!ok) return;

      const batch = writeBatch(db);
      const toSync = unsyncedRows.slice(0, 200);
      for (const row of toSync) {
        const cleanName = row.name.trim().slice(0, SUPPLIER_CONSTRAINTS.name.maxLength);
        if (cleanName.length < SUPPLIER_CONSTRAINTS.name.minLength) continue;
        const id = supplierDocId(cleanName);
        batch.set(doc(db, 'suppliers', id), {
          name: cleanName,
          gstin: row.gstin
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
            .slice(0, SUPPLIER_CONSTRAINTS.gstin.maxLength),
          phone: '',
          email: '',
          district: row.district
            .trim()
            .slice(0, SUPPLIER_CONSTRAINTS.district.maxLength),
          address: '',
          notes: '',
          source: 'purchase_sync',
          createdBy: safeActor,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setFeedback({
        type: 'success',
        message: `Synced ${toSync.length} supplier${toSync.length === 1 ? '' : 's'} from purchase invoices.`,
      });
      await fetchAllData();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'suppliers');
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setSyncing(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const ok = await verifyAdminSession();
      if (!ok) return;
      await deleteDoc(doc(db, 'suppliers', deleteTarget.id));
      setFeedback({
        type: 'success',
        message: `Removed supplier "${deleteTarget.name}" from directory.`,
      });
      setDeleteTarget(null);
      await fetchAllData();
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          OperationType.DELETE,
          `suppliers/${deleteTarget.id}`
        );
      } catch (wrapped) {
        throwAsyncError(wrapped);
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
            aria-label="Dismiss message"
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Auto-fetch notice when purchase invoices contain unsaved suppliers */}
      {hasLoaded && unsyncedRows.length > 0 && (
        <div className="px-4 py-3 bg-blue-50 border border-blue-200 rounded-xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-blue-900">
            <Store className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
            <span>
              Auto-fetched <strong>{unsyncedRows.length}</strong> supplier
              {unsyncedRows.length === 1 ? '' : 's'} from your Purchase Invoices. Save
              them to the directory so you can add phone, email, and address details.
            </span>
          </div>
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncAllFromPurchases()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            {syncing ? 'Syncing...' : `Sync All (${unsyncedRows.length})`}
          </button>
        </div>
      )}

      {/* 4-Column KPI Strip */}
      <section
        aria-label="Supplier summary metrics"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Total Suppliers</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {kpis.total}
            </p>
            <p className="mt-1 text-xs text-slate-500">Saved &amp; purchase-linked</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Saved in Directory</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-700">
              {kpis.savedCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">With full profile support</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">From Purchases (Unsynced)</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-blue-700">
              {kpis.unsyncedCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">Auto-fetched from bills</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Total Payable Due</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatCurrency(kpis.totalDue)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Out of {formatCurrency(kpis.totalPurchased)} billed
            </p>
          </div>
        </div>
      </section>

      {/* Filter & Actions Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search supplier name, GSTIN, phone, email, district..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter suppliers by district"
              value={districtFilter}
              onChange={(e) => {
                setDistrictFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="all">All Districts</option>
              {districtOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter suppliers by source"
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value as SourceFilter);
                setPage(1);
              }}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
            >
              <option value="all">All Sources</option>
              <option value="saved">Saved Directory</option>
              <option value="unsynced">From Purchases</option>
            </select>
          </div>

          <div className="md:col-span-3 relative">
            <ArrowDownUp className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              aria-label="Sort suppliers"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as SupplierSortKey);
                setPage(1);
              }}
              className="w-full pl-8 pr-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
            >
              <option value="name_asc">Name (A–Z)</option>
              <option value="total_desc">Highest Total Spend</option>
              <option value="bills_desc">Most Purchase Bills</option>
              <option value="due_desc">Highest Balance Due</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <p className="text-xs text-slate-500">
            Showing <strong className="font-mono text-slate-800">{filteredRows.length}</strong>{' '}
            of <strong className="font-mono text-slate-800">{combinedRows.length}</strong>{' '}
            suppliers
          </p>

          <div className="flex flex-wrap items-center gap-2">
            {(search || districtFilter !== 'all' || sourceFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setDistrictFilter('all');
                  setSourceFilter('all');
                  setPage(1);
                }}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Clear filters
              </button>
            )}
            <button
              type="button"
              onClick={() => void fetchAllData()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => exportSuppliersToCsv(filteredRows)}
              disabled={filteredRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>
      </section>

      {/* Suppliers Table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="h-11 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-11 h-11 mx-auto rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center">
              <Store className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              {combinedRows.length === 0
                ? 'No suppliers recorded yet'
                : 'No suppliers match your filters'}
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              {combinedRows.length === 0
                ? 'Add suppliers manually here or record purchase invoices—vendors from purchase bills appear automatically.'
                : 'Adjust or clear your filters to view other suppliers.'}
            </p>
            {combinedRows.length === 0 && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add First Supplier
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
                  <tr>
                    <th className="py-3 px-4 whitespace-nowrap">#</th>
                    <th className="py-3 px-4 whitespace-nowrap">Supplier</th>
                    <th className="py-3 px-4 whitespace-nowrap">GSTIN</th>
                    <th className="py-3 px-4 whitespace-nowrap">Contact</th>
                    <th className="py-3 px-4 whitespace-nowrap">District</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Bills</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Total Purchased</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Balance Due</th>
                    <th className="py-3 px-4 whitespace-nowrap">Last Bill</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {paginatedRows.map((row, idx) => {
                    const rowNum = (safePage - 1) * pageSize + idx + 1;
                    return (
                      <tr key={row.key} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          {rowNum}
                        </td>
                        <td className="py-3 px-4 min-w-[200px]">
                          <div className="font-semibold text-slate-900">{row.name}</div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {row.saved
                              ? row.source === 'purchase_sync'
                                ? 'Saved · Synced from purchases'
                                : 'Saved · Directory'
                              : 'Auto-fetched from purchase bills'}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono uppercase text-slate-700 whitespace-nowrap">
                          {row.gstin || '—'}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {row.phone || row.email ? (
                            <div className="space-y-0.5">
                              {row.phone && (
                                <div className="flex items-center gap-1.5 font-mono text-slate-700">
                                  <Phone className="w-3 h-3 text-slate-400 shrink-0" />
                                  {row.phone}
                                </div>
                              )}
                              {row.email && (
                                <div className="flex items-center gap-1.5 text-slate-600">
                                  <Mail className="w-3 h-3 text-slate-400 shrink-0" />
                                  <span className="truncate max-w-[160px]">{row.email}</span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {row.district || <span className="text-slate-400">—</span>}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          {row.stats.invoiceCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                          {formatCurrency(row.stats.totalAmount)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          <span
                            className={
                              row.stats.remainingAmount > 0.01
                                ? 'font-semibold text-amber-700'
                                : 'text-emerald-700'
                            }
                          >
                            {formatCurrency(row.stats.remainingAmount)}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {row.stats.lastPurchaseDate
                            ? isoToDMY(row.stats.lastPurchaseDate) || row.stats.lastPurchaseDate
                            : '—'}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {!row.saved && (
                              <button
                                type="button"
                                disabled={savingId === row.key}
                                onClick={() => void handleQuickSaveRow(row)}
                                className="px-2.5 py-1 text-[11px] font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer disabled:opacity-50"
                              >
                                {savingId === row.key ? 'Saving...' : 'Save'}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(row)}
                              title={row.saved ? 'Edit supplier' : 'Save & edit details'}
                              aria-label={row.saved ? `Edit ${row.name}` : `Save and edit ${row.name}`}
                              className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-md cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {row.saved && row.savedRecord && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(row.savedRecord)}
                                title="Delete supplier"
                                aria-label={`Delete ${row.name}`}
                                className="p-1.5 text-slate-500 hover:text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <TablePagination
              currentPage={safePage}
              totalItems={filteredRows.length}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </>
        )}
      </section>

      {/* Add / Edit Supplier Modal */}
      <AnimatePresence>
        {modalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="supplier-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !saving && setModalOpen(false)}
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="relative z-10 bg-white border border-slate-200 rounded-xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
            >
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500">Supplier Directory</p>
                  <h2
                    id="supplier-modal-title"
                    className="text-base font-semibold text-slate-900"
                  >
                    {editingSupplier
                      ? 'Edit Supplier'
                      : promotingFromPurchase
                      ? 'Save Supplier Details'
                      : 'Add New Supplier'}
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                  aria-label="Close supplier modal"
                  className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={(e) => void handleSaveSupplier(e)} className="flex-1 overflow-y-auto p-6 space-y-4">
                <div>
                  <label
                    htmlFor="sup-name"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Supplier / Vendor Name <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="sup-name"
                    type="text"
                    maxLength={SUPPLIER_CONSTRAINTS.name.maxLength}
                    value={form.name}
                    onChange={(e) => updateField('name', e.target.value)}
                    placeholder="e.g. Rajasthan Security Systems Pvt. Ltd."
                    className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                  />
                  {errors.name && (
                    <p className="mt-1 text-xs text-red-700">{errors.name}</p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="sup-gstin"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      GSTIN
                    </label>
                    <input
                      id="sup-gstin"
                      type="text"
                      maxLength={SUPPLIER_CONSTRAINTS.gstin.maxLength}
                      value={form.gstin}
                      onChange={(e) => updateField('gstin', e.target.value.toUpperCase())}
                      placeholder="15-character GSTIN"
                      className="w-full px-3.5 py-2 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                    />
                    {errors.gstin && (
                      <p className="mt-1 text-xs text-red-700">{errors.gstin}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="sup-phone"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Phone Number
                    </label>
                    <input
                      id="sup-phone"
                      type="tel"
                      maxLength={SUPPLIER_CONSTRAINTS.phone.maxLength}
                      value={form.phone}
                      onChange={(e) => updateField('phone', e.target.value)}
                      placeholder="+91 98XXXXXXXX"
                      className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                    />
                    {errors.phone && (
                      <p className="mt-1 text-xs text-red-700">{errors.phone}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="sup-email"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Email
                    </label>
                    <input
                      id="sup-email"
                      type="email"
                      maxLength={SUPPLIER_CONSTRAINTS.email.maxLength}
                      value={form.email}
                      onChange={(e) => updateField('email', e.target.value)}
                      placeholder="accounts@supplier.com"
                      className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                    />
                    {errors.email && (
                      <p className="mt-1 text-xs text-red-700">{errors.email}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="sup-district"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      District
                    </label>
                    <DistrictCombobox
                      id="sup-district"
                      value={form.district}
                      onChange={(d) => updateField('district', d)}
                      placeholder="Select Rajasthan district..."
                    />
                    {errors.district && (
                      <p className="mt-1 text-xs text-red-700">{errors.district}</p>
                    )}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="sup-address"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Address
                  </label>
                  <textarea
                    id="sup-address"
                    rows={2}
                    maxLength={SUPPLIER_CONSTRAINTS.address.maxLength}
                    value={form.address}
                    onChange={(e) => updateField('address', e.target.value)}
                    placeholder="Street, area, city, pincode..."
                    className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                  />
                  {errors.address && (
                    <p className="mt-1 text-xs text-red-700">{errors.address}</p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="sup-notes"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Notes
                  </label>
                  <textarea
                    id="sup-notes"
                    rows={2}
                    maxLength={SUPPLIER_CONSTRAINTS.notes.maxLength}
                    value={form.notes}
                    onChange={(e) => updateField('notes', e.target.value)}
                    placeholder="Payment terms, contact person, or remarks..."
                    className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                  />
                  {errors.notes && (
                    <p className="mt-1 text-xs text-red-700">{errors.notes}</p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setModalOpen(false)}
                    className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                  >
                    {saving
                      ? 'Saving...'
                      : editingSupplier
                      ? 'Update Supplier'
                      : 'Save Supplier'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirmation */}
      <DeleteConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete supplier?"
        description="Are you sure you want to remove this supplier from the saved directory?"
        details={
          deleteTarget
            ? [
                { label: 'Supplier Name', value: deleteTarget.name },
                ...(deleteTarget.gstin
                  ? [{ label: 'GSTIN', value: deleteTarget.gstin, mono: true }]
                  : []),
                ...(deleteTarget.district
                  ? [{ label: 'District', value: deleteTarget.district }]
                  : []),
              ]
            : []
        }
        warningNote="Existing purchase invoices will not be deleted. If a supplier still appears on purchase bills, they will remain visible as auto-fetched from purchases."
        confirmLabel="Delete Supplier"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
});
