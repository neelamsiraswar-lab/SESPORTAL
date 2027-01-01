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
  Calculator,
  CheckCircle2,
  Download,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { fetchAllCollectionDocs } from '@/lib/firestoreFetch';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { DateInput } from '@/components/DateInput';
import { DistrictCombobox } from '@/components/DistrictCombobox';
import { DeleteConfirmDialog } from '@/components/DeleteConfirmDialog';
import { PurchaseImportModal } from '@/components/PurchaseImportModal';
import { SupplierCombobox, type SupplierSuggestion } from '@/components/SupplierCombobox';
import { TablePagination } from '@/components/TablePagination';
import { RAJASTHAN_DISTRICTS } from '@/lib/rajasthanDistricts';
import {
  formatCurrency,
  GST_RATE_PRESETS,
  type PaymentStatus,
  roundCurrency,
  type TaxMode,
} from '@/lib/registrationSchema';
import {
  calculatePurchaseTotals,
  createInitialPurchaseForm,
  exportPurchasesToCsv,
  PURCHASE_CONSTRAINTS,
  type PurchaseFormState,
  type PurchaseRecord,
  type PurchaseValidationErrors,
  type RoundOffMode,
  validatePurchaseForm,
} from '@/lib/purchaseSchema';
import {
  buildCombinedSuppliers,
  normalizeSupplierName,
  SUPPLIER_CONSTRAINTS,
  supplierDocId,
  type SupplierRecord,
} from '@/lib/supplierSchema';
import { useAsyncError } from '@/hooks/use-async-error';

export interface AdminPurchasesSectionHandle {
  openAddModal: () => void;
}

interface AdminPurchasesSectionProps {
  adminToken: string | null;
  adminUsername: string;
  onUnauthorized: () => void;
}

type PurchaseSortKey = 'createdAt_desc' | 'purchaseDate_desc' | 'totalValue_desc';

function generatePurchaseId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pur_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `pur_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export const AdminPurchasesSection = forwardRef<
  AdminPurchasesSectionHandle,
  AdminPurchasesSectionProps
>(function AdminPurchasesSection(
  { adminToken, adminUsername, onUnauthorized },
  ref
) {
  const throwAsyncError = useAsyncError();

  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [savedSuppliers, setSavedSuppliers] = useState<SupplierRecord[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingPaymentId, setUpdatingPaymentId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Filters & sorting
  const [search, setSearch] = useState('');
  const [districtFilter, setDistrictFilter] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentStatus>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<PurchaseSortKey>('createdAt_desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Add / Edit Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<PurchaseRecord | null>(null);
  const [form, setForm] = useState<PurchaseFormState>(() => createInitialPurchaseForm());
  const [errors, setErrors] = useState<PurchaseValidationErrors>({});
  const [saving, setSaving] = useState(false);

  // Import & Delete modals
  const [importOpen, setImportOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PurchaseRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [bulkRounding, setBulkRounding] = useState<'auto' | 'up' | null>(null);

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

  const fetchPurchases = useCallback(async () => {
    if (!adminToken) return;
    setRefreshing(true);
    try {
      const ok = await verifyAdminSession();
      if (!ok) return;
      const [rows, supRows] = await Promise.all([
        fetchAllCollectionDocs<PurchaseRecord>('purchases'),
        fetchAllCollectionDocs<SupplierRecord>('suppliers'),
      ]);
      rows.sort((a, b) => {
        const aMs = a.createdAt?.toMillis?.() ?? 0;
        const bMs = b.createdAt?.toMillis?.() ?? 0;
        if (bMs !== aMs) return bMs - aMs;
        const dateCmp = (b.purchaseDate || '').localeCompare(a.purchaseDate || '');
        if (dateCmp !== 0) return dateCmp;
        return (b.billNo || '').localeCompare(a.billNo || '');
      });
      supRows.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      setPurchases(rows);
      setSavedSuppliers(supRows);
      setHasLoaded(true);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, 'purchases');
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
      fetchAllCollectionDocs<PurchaseRecord>('purchases'),
      fetchAllCollectionDocs<SupplierRecord>('suppliers'),
    ])
      .then(([rows, supRows]) => {
        if (!active) return;
        rows.sort((a, b) => {
          const aMs = a.createdAt?.toMillis?.() ?? 0;
          const bMs = b.createdAt?.toMillis?.() ?? 0;
          if (bMs !== aMs) return bMs - aMs;
          const dateCmp = (b.purchaseDate || '').localeCompare(a.purchaseDate || '');
          if (dateCmp !== 0) return dateCmp;
          return (b.billNo || '').localeCompare(a.billNo || '');
        });
        supRows.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
        setPurchases(rows);
        setSavedSuppliers(supRows);
        setHasLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        try {
          handleFirestoreError(err, OperationType.LIST, 'purchases');
        } catch (wrapped) {
          throwAsyncError(wrapped);
        }
      });
    return () => {
      active = false;
    };
  }, [adminToken, throwAsyncError]);

  useEffect(() => {
    if (!modalOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) setModalOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [modalOpen, saving]);

  const openAddModal = useCallback(() => {
    setEditingPurchase(null);
    setForm(createInitialPurchaseForm());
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

  const openEditModal = (record: PurchaseRecord) => {
    setEditingPurchase(record);
    setForm({
      vendorName: record.vendorName,
      vendorGstin: record.vendorGstin || '',
      billNo: record.billNo,
      purchaseDate: record.purchaseDate,
      district: record.district || '',
      itemDescription: record.itemDescription,
      taxMode: record.taxMode,
      gstRate: String(record.gstRate),
      taxableValue: String(record.taxableValue),
      cgst: String(record.cgst),
      sgst: String(record.sgst),
      igst: String(record.igst),
      roundOffMode:
        record.roundOffMode ?? (record.roundOff && Math.abs(record.roundOff) >= 0.005 ? 'manual' : 'none'),
      roundOff: (record.roundOff ?? 0).toFixed(2),
      paymentStatus: record.paymentStatus,
      paidAmount: String(record.paidAmount),
      notes: record.notes || '',
    });
    setErrors({});
    setFeedback(null);
    setModalOpen(true);
  };

  const totalsPreview = useMemo(() => calculatePurchaseTotals(form), [form]);

  const supplierSuggestions = useMemo<SupplierSuggestion[]>(() => {
    return buildCombinedSuppliers(savedSuppliers, purchases).map((r) => ({
      name: r.name,
      gstin: r.gstin,
      district: r.district,
      phone: r.phone,
      saved: r.saved,
      invoiceCount: r.stats.invoiceCount,
    }));
  }, [savedSuppliers, purchases]);

  const updateField = <K extends keyof PurchaseFormState>(
    key: K,
    value: PurchaseFormState[K]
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

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErrors = validatePurchaseForm(form);
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors);
      return;
    }

    setSaving(true);
    const calc = calculatePurchaseTotals(form);
    const safeActor =
      (adminUsername || 'admin').replace(/[^a-zA-Z0-9_.\-]/g, '').slice(0, 64) || 'admin';
    const purchaseId = editingPurchase ? editingPurchase.id : generatePurchaseId();
    const docPath = `purchases/${purchaseId}`;

    const sharedPayload = {
      vendorName: form.vendorName.trim(),
      vendorGstin: form.vendorGstin.trim().toUpperCase(),
      billNo: form.billNo.trim().toUpperCase(),
      purchaseDate: form.purchaseDate.trim(),
      district: form.district.trim(),
      itemDescription: form.itemDescription.trim(),
      taxMode: form.taxMode,
      gstRate: calc.gstRate,
      taxableValue: calc.taxableValue,
      cgst: calc.cgst,
      sgst: calc.sgst,
      igst: calc.igst,
      roundOff: calc.roundOff,
      roundOffMode: calc.roundOffMode,
      totalValue: calc.totalValue,
      paymentStatus: calc.paymentStatus,
      paidAmount: calc.paidAmount,
      remainingAmount: calc.remainingAmount,
      notes: form.notes.trim(),
      updatedAt: serverTimestamp(),
    };

    try {
      const ok = await verifyAdminSession();
      if (!ok) return;

      if (editingPurchase) {
        await updateDoc(doc(db, 'purchases', editingPurchase.id), sharedPayload);
        setFeedback({
          type: 'success',
          message: `Purchase "${sharedPayload.billNo}" from ${sharedPayload.vendorName} updated.`,
        });
      } else {
        await setDoc(doc(db, 'purchases', purchaseId), {
          ...sharedPayload,
          createdBy: safeActor,
          createdAt: serverTimestamp(),
        });
        setFeedback({
          type: 'success',
          message: `Purchase "${sharedPayload.billNo}" from ${sharedPayload.vendorName} added.`,
        });
      }

      // Auto-sync supplier to /suppliers if new, or fill missing GSTIN/district if blank
      const cleanVendor = sharedPayload.vendorName
        .trim()
        .slice(0, SUPPLIER_CONSTRAINTS.name.maxLength);
      if (cleanVendor.length >= SUPPLIER_CONSTRAINTS.name.minLength) {
        const normKey = normalizeSupplierName(cleanVendor);
        const existingSup = savedSuppliers.find(
          (s) => normalizeSupplierName(s.name) === normKey
        );
        if (!existingSup) {
          const supRef = doc(db, 'suppliers', supplierDocId(cleanVendor));
          const existingSnap = await getDoc(supRef);
          if (!existingSnap.exists()) {
            await setDoc(supRef, {
              name: cleanVendor,
              gstin: sharedPayload.vendorGstin
                .replace(/[^A-Z0-9]/g, '')
                .slice(0, SUPPLIER_CONSTRAINTS.gstin.maxLength),
              phone: '',
              email: '',
              district: sharedPayload.district.slice(
                0,
                SUPPLIER_CONSTRAINTS.district.maxLength
              ),
              address: '',
              notes: '',
              source: 'purchase_sync',
              createdBy: safeActor,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } else {
          const nextGstin = existingSup.gstin || sharedPayload.vendorGstin;
          const nextDistrict = existingSup.district || sharedPayload.district;
          if (
            nextGstin !== existingSup.gstin ||
            nextDistrict !== existingSup.district
          ) {
            await updateDoc(doc(db, 'suppliers', existingSup.id), {
              name: existingSup.name,
              gstin: nextGstin
                .replace(/[^A-Z0-9]/g, '')
                .slice(0, SUPPLIER_CONSTRAINTS.gstin.maxLength),
              phone: existingSup.phone,
              email: existingSup.email,
              district: nextDistrict.slice(0, SUPPLIER_CONSTRAINTS.district.maxLength),
              address: existingSup.address,
              notes: existingSup.notes,
              source: existingSup.source,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      setModalOpen(false);
      setEditingPurchase(null);
      await fetchPurchases();
    } catch (err) {
      try {
        handleFirestoreError(
          err,
          editingPurchase ? OperationType.UPDATE : OperationType.CREATE,
          docPath
        );
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setSaving(false);
    }
  };

  const handlePaymentStatusChange = async (
    record: PurchaseRecord,
    nextStatus: PaymentStatus
  ) => {
    if (nextStatus === 'partial') {
      openEditModal({ ...record, paymentStatus: 'partial' });
      return;
    }
    if (record.paymentStatus === nextStatus) return;

    setUpdatingPaymentId(record.id);
    const total = roundCurrency(Math.max(0, record.totalValue || 0));
    const nextPaid = nextStatus === 'paid' ? total : 0;
    const nextRem = nextStatus === 'paid' ? 0 : total;

    try {
      const ok = await verifyAdminSession();
      if (!ok) return;
      await updateDoc(doc(db, 'purchases', record.id), {
        paymentStatus: nextStatus,
        paidAmount: nextPaid,
        remainingAmount: nextRem,
        updatedAt: serverTimestamp(),
      });
      setPurchases((prev) =>
        prev.map((item) =>
          item.id === record.id
            ? {
                ...item,
                paymentStatus: nextStatus,
                paidAmount: nextPaid,
                remainingAmount: nextRem,
              }
            : item
        )
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `purchases/${record.id}`);
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setUpdatingPaymentId((curr) => (curr === record.id ? null : curr));
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const docPath = `purchases/${deleteTarget.id}`;
    try {
      const ok = await verifyAdminSession();
      if (!ok) return;
      await deleteDoc(doc(db, 'purchases', deleteTarget.id));
      setPurchases((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      setFeedback({
        type: 'success',
        message: `Purchase "${deleteTarget.billNo}" deleted.`,
      });
      setDeleteTarget(null);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, docPath);
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setDeleting(false);
    }
  };

  const districtOptions = useMemo(() => {
    const set = new Set<string>(RAJASTHAN_DISTRICTS);
    purchases.forEach((p) => {
      if (p.district) set.add(p.district);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [purchases]);

  const filteredPurchases = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = purchases.filter((p) => {
      if (districtFilter !== 'all' && p.district !== districtFilter) return false;
      if (paymentFilter !== 'all' && p.paymentStatus !== paymentFilter) return false;
      if (dateFrom && p.purchaseDate < dateFrom) return false;
      if (dateTo && p.purchaseDate > dateTo) return false;
      if (q) {
        const hay = [
          p.vendorName,
          p.vendorGstin,
          p.billNo,
          p.district,
          p.itemDescription,
          p.notes,
          p.createdBy,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'purchaseDate_desc') {
        return b.purchaseDate.localeCompare(a.purchaseDate);
      }
      if (sortBy === 'totalValue_desc') {
        return b.totalValue - a.totalValue;
      }
      const aMs = a.createdAt?.toMillis?.() ?? 0;
      const bMs = b.createdAt?.toMillis?.() ?? 0;
      if (bMs !== aMs) return bMs - aMs;
      const dateCmp = (b.purchaseDate || '').localeCompare(a.purchaseDate || '');
      if (dateCmp !== 0) return dateCmp;
      return (b.billNo || '').localeCompare(a.billNo || '');
    });
    return sorted;
  }, [purchases, search, districtFilter, paymentFilter, dateFrom, dateTo, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredPurchases.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const paginatedPurchases = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredPurchases.slice(start, start + pageSize);
  }, [filteredPurchases, safePage, pageSize]);

  const kpis = useMemo(() => {
    let taxable = 0;
    let totalGst = 0;
    let totalRoundOff = 0;
    let total = 0;
    let paidAmount = 0;
    let remainingAmount = 0;
    let paidCount = 0;
    let partialCount = 0;
    let pendingCount = 0;

    for (const p of filteredPurchases) {
      taxable += Number(p.taxableValue) || 0;
      totalGst += (Number(p.cgst) || 0) + (Number(p.sgst) || 0) + (Number(p.igst) || 0);
      totalRoundOff += Number(p.roundOff) || 0;
      total += Number(p.totalValue) || 0;
      paidAmount += Number(p.paidAmount) || 0;
      remainingAmount += Number(p.remainingAmount) || 0;
      if (p.paymentStatus === 'paid') paidCount += 1;
      else if (p.paymentStatus === 'partial') partialCount += 1;
      else pendingCount += 1;
    }

    return {
      count: filteredPurchases.length,
      taxable: roundCurrency(taxable),
      totalGst: roundCurrency(totalGst),
      totalRoundOff: roundCurrency(totalRoundOff),
      total: roundCurrency(total),
      paidAmount: roundCurrency(paidAmount),
      remainingAmount: roundCurrency(remainingAmount),
      paidCount,
      partialCount,
      pendingCount,
    };
  }, [filteredPurchases]);

  const unroundedPurchases = useMemo(() => {
    return filteredPurchases.filter((p) => {
      const subTotal = roundCurrency(
        (Number(p.taxableValue) || 0) +
          (Number(p.cgst) || 0) +
          (Number(p.sgst) || 0) +
          (Number(p.igst) || 0)
      );
      const frac = Math.abs(subTotal - Math.round(subTotal));
      return frac >= 0.005 || Math.abs((Number(p.totalValue) || 0) - Math.round(Number(p.totalValue) || 0)) >= 0.005;
    });
  }, [filteredPurchases]);

  const handleBulkRoundOff = async (mode: 'auto' | 'up') => {
    if (unroundedPurchases.length === 0 || bulkRounding) return;
    setBulkRounding(mode);
    setFeedback(null);

    try {
      const ok = await verifyAdminSession();
      if (!ok) return;

      const MAX_OPS = 400;
      let batch = writeBatch(db);
      let opCount = 0;
      let updatedCount = 0;

      for (const p of unroundedPurchases) {
        const subTotal = roundCurrency(
          (Number(p.taxableValue) || 0) +
            (Number(p.cgst) || 0) +
            (Number(p.sgst) || 0) +
            (Number(p.igst) || 0)
        );
        const targetTotal =
          mode === 'auto'
            ? Math.round(subTotal)
            : Math.ceil(subTotal - 1e-9);
        const nextRoundOff = roundCurrency(targetTotal - subTotal);
        if (Math.abs(nextRoundOff) > 10) continue;

        const nextTotal = roundCurrency(Math.max(0, subTotal + nextRoundOff));
        let nextPaid = Number(p.paidAmount) || 0;
        let nextRemaining = roundCurrency(Math.max(0, nextTotal - nextPaid));
        let nextStatus: PaymentStatus = p.paymentStatus;

        if (p.paymentStatus === 'paid') {
          nextPaid = nextTotal;
          nextRemaining = 0;
          nextStatus = 'paid';
        } else if (p.paymentStatus === 'pending') {
          nextPaid = 0;
          nextRemaining = nextTotal;
          nextStatus = 'pending';
        } else {
          nextPaid = roundCurrency(Math.min(nextTotal, Math.max(0, nextPaid)));
          nextRemaining = roundCurrency(Math.max(0, nextTotal - nextPaid));
          nextStatus =
            nextRemaining <= 0.01 ? 'paid' : nextPaid > 0.01 ? 'partial' : 'pending';
          if (nextStatus === 'paid') {
            nextPaid = nextTotal;
            nextRemaining = 0;
          }
        }

        if (
          Math.abs(nextTotal - (Number(p.totalValue) || 0)) < 0.005 &&
          Math.abs(nextRoundOff - (Number(p.roundOff) || 0)) < 0.005 &&
          p.roundOffMode === mode
        ) {
          continue;
        }

        if (opCount >= MAX_OPS) {
          await batch.commit();
          batch = writeBatch(db);
          opCount = 0;
        }

        batch.update(doc(db, 'purchases', p.id), {
          roundOff: nextRoundOff,
          roundOffMode: mode,
          totalValue: nextTotal,
          paidAmount: nextPaid,
          remainingAmount: nextRemaining,
          paymentStatus: nextStatus,
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
        updatedCount += 1;
      }

      if (opCount > 0) {
        await batch.commit();
      }

      if (updatedCount > 0) {
        setFeedback({
          type: 'success',
          message: `Applied ${mode === 'auto' ? 'Auto Round Off' : 'Round + (Up)'} to ${updatedCount} purchase invoice${updatedCount === 1 ? '' : 's'}.`,
        });
        await fetchPurchases();
      } else {
        setFeedback({
          type: 'success',
          message: 'All filtered purchase invoices are already rounded.',
        });
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, 'purchases');
      } catch (wrapped) {
        setFeedback({
          type: 'error',
          message:
            wrapped instanceof Error
              ? wrapped.message
              : 'Unable to apply bulk round-off.',
        });
      }
    } finally {
      setBulkRounding(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <section
        aria-label="Purchase summary metrics"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Total Purchases</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {kpis.count}
            </p>
            <p className="mt-1 text-xs text-slate-500">Showing filtered entries</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Taxable Purchase Value</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatCurrency(kpis.taxable)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Base vendor bill amount</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">
              Input GST (CGST + SGST + IGST)
            </p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatCurrency(kpis.totalGst)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Combined input tax</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Grand Total Purchases</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-blue-700">
              {formatCurrency(kpis.total)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Taxable + Input GST</p>
          </div>
        </div>
        <div className="border-t border-slate-200 bg-slate-50/60 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="px-5 py-3 flex items-center justify-between gap-4">
            <span className="text-xs font-medium text-slate-700">
              Total Paid ({kpis.paidCount} settled)
            </span>
            <span className="text-sm font-mono font-semibold tabular-nums text-emerald-700">
              {formatCurrency(kpis.paidAmount)}
            </span>
          </div>
          <div className="px-5 py-3 flex items-center justify-between gap-4">
            <span className="text-xs font-medium text-slate-700">Partial Payments</span>
            <span className="text-sm font-mono font-semibold tabular-nums text-blue-700">
              {kpis.partialCount}
            </span>
          </div>
          <div className="px-5 py-3 flex items-center justify-between gap-4">
            <span className="text-xs font-medium text-slate-700">
              Remaining Payable ({kpis.pendingCount} pending)
            </span>
            <span className="text-sm font-mono font-semibold tabular-nums text-amber-700">
              {formatCurrency(kpis.remainingAmount)}
            </span>
          </div>
        </div>
      </section>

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
            aria-label="Dismiss notice"
            className="p-1 hover:bg-black/5 rounded cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Filters & Action Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search Vendor, Bill No., GSTIN, Item..."
              className="w-full pl-10 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <div className="md:col-span-2">
            <select
              aria-label="Filter purchases by district"
              value={districtFilter}
              onChange={(e) => {
                setDistrictFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
            >
              <option value="all">All Districts</option>
              {districtOptions.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-4 flex items-center gap-2">
            <DateInput
              ariaLabel="Purchase date from"
              value={dateFrom}
              onChange={(iso) => {
                setDateFrom(iso);
                setPage(1);
              }}
              className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
            />
            <span className="text-xs text-slate-400 shrink-0">to</span>
            <DateInput
              ariaLabel="Purchase date to"
              value={dateTo}
              onChange={(iso) => {
                setDateTo(iso);
                setPage(1);
              }}
              className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
            />
          </div>

          <div className="md:col-span-2 relative">
            <ArrowDownUp className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <select
              aria-label="Sort purchases"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as PurchaseSortKey);
                setPage(1);
              }}
              className="w-full pl-8 pr-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
            >
              <option value="createdAt_desc">Newest First</option>
              <option value="purchaseDate_desc">Purchase Date</option>
              <option value="totalValue_desc">Highest Value</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="group"
              aria-label="Filter purchases by payment status"
              className="inline-flex items-center p-1 bg-slate-100 rounded-lg"
            >
              {(['all', 'pending', 'partial', 'paid'] as const).map((ps) => (
                <button
                  key={ps}
                  type="button"
                  onClick={() => {
                    setPaymentFilter(ps);
                    setPage(1);
                  }}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    paymentFilter === ps
                      ? ps === 'paid'
                        ? 'bg-white text-emerald-700 shadow-xs'
                        : ps === 'partial'
                        ? 'bg-white text-blue-700 shadow-xs'
                        : ps === 'pending'
                        ? 'bg-white text-amber-700 shadow-xs'
                        : 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {ps === 'all'
                    ? 'All Payments'
                    : ps === 'paid'
                    ? 'Paid'
                    : ps === 'partial'
                    ? 'Partial'
                    : 'Pending'}
                </button>
              ))}
            </div>

            {(search ||
              districtFilter !== 'all' ||
              paymentFilter !== 'all' ||
              dateFrom ||
              dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setDistrictFilter('all');
                  setPaymentFilter('all');
                  setDateFrom('');
                  setDateTo('');
                  setPage(1);
                }}
                className="text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handleBulkRoundOff('auto')}
              disabled={bulkRounding !== null || unroundedPurchases.length === 0 || loading}
              title="Round all unrounded purchase invoices to nearest ₹1"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 disabled:opacity-45 cursor-pointer"
            >
              <Calculator className="w-3.5 h-3.5" />
              {bulkRounding === 'auto'
                ? 'Rounding...'
                : `Auto Round${unroundedPurchases.length > 0 ? ` (${unroundedPurchases.length})` : ''}`}
            </button>

            <button
              type="button"
              onClick={() => void handleBulkRoundOff('up')}
              disabled={bulkRounding !== null || unroundedPurchases.length === 0 || loading}
              title="Round up all unrounded purchase invoices to next ₹1"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 disabled:opacity-45 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {bulkRounding === 'up'
                ? 'Rounding...'
                : `Round +${unroundedPurchases.length > 0 ? ` (${unroundedPurchases.length})` : ''}`}
            </button>

            <button
              type="button"
              onClick={() => void fetchPurchases()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CSV
            </button>

            <button
              type="button"
              onClick={() => exportPurchasesToCsv(filteredPurchases)}
              disabled={filteredPurchases.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>
      </section>

      {/* Purchases Data Grid */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredPurchases.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-11 h-11 mx-auto rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center">
              <ShoppingBag className="w-5 h-5" />
            </div>
            <h2 className="text-base font-semibold text-slate-900">
              {purchases.length === 0
                ? 'No purchases recorded yet'
                : 'No matching purchases found'}
            </h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {purchases.length === 0
                ? 'Record vendor invoices with automatic GST breakdown and payment tracking.'
                : 'Try adjusting your search query, district, payment status, or date filters.'}
            </p>
            {purchases.length === 0 && (
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={openAddModal}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add First Purchase
                </button>
                <button
                  type="button"
                  onClick={() => setImportOpen(true)}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import CSV
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
                    <th className="py-3 px-4 whitespace-nowrap">#</th>
                    <th className="py-3 px-4 whitespace-nowrap">Date</th>
                    <th className="py-3 px-4 whitespace-nowrap">Bill No.</th>
                    <th className="py-3 px-4 whitespace-nowrap">Vendor</th>
                    <th className="py-3 px-4 whitespace-nowrap">District</th>
                    <th className="py-3 px-4 whitespace-nowrap">Description</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Taxable</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">GST</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Round Off</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Total</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Paid</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Remaining</th>
                    <th className="py-3 px-4 whitespace-nowrap">Payment</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                  {paginatedPurchases.map((p, idx) => {
                    const gstTotal = roundCurrency(
                      (p.cgst || 0) + (p.sgst || 0) + (p.igst || 0)
                    );
                    const rowNum = (safePage - 1) * pageSize + idx + 1;
                    return (
                      <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                          {rowNum}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">
                          {p.purchaseDate}
                        </td>
                        <td className="py-3 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                          {p.billNo}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-medium text-slate-900">{p.vendorName}</div>
                          {p.vendorGstin && (
                            <div className="text-[11px] font-mono text-slate-500">
                              {p.vendorGstin}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-slate-600">
                          {p.district || '—'}
                        </td>
                        <td className="py-3 px-4 max-w-[240px]">
                          <p className="truncate text-slate-800" title={p.itemDescription}>
                            {p.itemDescription}
                          </p>
                          {p.notes && (
                            <p className="text-[11px] text-slate-500 truncate" title={p.notes}>
                              {p.notes}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(p.taxableValue)}
                        </td>
                        <td
                          className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap"
                          title={`CGST: ${formatCurrency(p.cgst)} · SGST: ${formatCurrency(p.sgst)} · IGST: ${formatCurrency(p.igst)} (${p.gstRate}%)`}
                        >
                          {formatCurrency(gstTotal)}
                        </td>
                        <td
                          className={`py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                            typeof p.roundOff === 'number' && p.roundOff > 0.004
                              ? 'text-emerald-700'
                              : typeof p.roundOff === 'number' && p.roundOff < -0.004
                              ? 'text-amber-700'
                              : 'text-slate-400'
                          }`}
                          title={
                            p.roundOffMode
                              ? `Mode: ${p.roundOffMode === 'up' ? 'Round +' : p.roundOffMode.toUpperCase()}`
                              : 'No round off'
                          }
                        >
                          {typeof p.roundOff === 'number' && Math.abs(p.roundOff) >= 0.005
                            ? `${p.roundOff > 0 ? '+' : ''}${p.roundOff.toFixed(2)}`
                            : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                          {formatCurrency(p.totalValue)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                          {formatCurrency(p.paidAmount)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-amber-700 whitespace-nowrap">
                          {formatCurrency(p.remainingAmount)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <select
                            aria-label={`Payment status for purchase ${p.billNo}`}
                            value={p.paymentStatus}
                            disabled={updatingPaymentId === p.id}
                            onChange={(e) =>
                              void handlePaymentStatusChange(
                                p,
                                e.target.value as PaymentStatus
                              )
                            }
                            className={`px-2 py-1 text-xs font-medium rounded-md border bg-white focus:outline-none cursor-pointer disabled:opacity-50 ${
                              p.paymentStatus === 'paid'
                                ? 'border-emerald-300 text-emerald-700'
                                : p.paymentStatus === 'partial'
                                ? 'border-blue-300 text-blue-700'
                                : 'border-amber-300 text-amber-700'
                            }`}
                          >
                            <option value="pending">Pending</option>
                            <option value="partial">Partial...</option>
                            <option value="paid">Paid</option>
                          </select>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              title="Edit purchase"
                              aria-label={`Edit purchase ${p.billNo}`}
                              className="p-1.5 text-blue-700 hover:text-blue-900 hover:bg-blue-50 rounded transition-colors cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(p)}
                              title="Delete purchase"
                              aria-label={`Delete purchase ${p.billNo}`}
                              className="p-1.5 text-red-700 hover:text-red-900 hover:bg-red-50 rounded transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-50 border-t border-slate-200 text-xs font-semibold text-slate-900">
                  <tr>
                    <td colSpan={6} className="py-3 px-4 whitespace-nowrap">
                      Total ({kpis.count} purchase{kpis.count === 1 ? '' : 's'})
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatCurrency(kpis.taxable)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatCurrency(kpis.totalGst)}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap ${
                        kpis.totalRoundOff > 0.004
                          ? 'text-emerald-700'
                          : kpis.totalRoundOff < -0.004
                          ? 'text-amber-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {Math.abs(kpis.totalRoundOff) >= 0.005
                        ? `${kpis.totalRoundOff > 0 ? '+' : ''}${kpis.totalRoundOff.toFixed(2)}`
                        : '—'}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap text-blue-700">
                      {formatCurrency(kpis.total)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap text-emerald-700">
                      {formatCurrency(kpis.paidAmount)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap text-amber-700">
                      {formatCurrency(kpis.remainingAmount)}
                    </td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
            <TablePagination
              currentPage={safePage}
              totalItems={filteredPurchases.length}
              pageSize={pageSize}
              pageSizeOptions={[10, 25, 50]}
              itemLabel="purchases"
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </>
        )}
      </section>

      {/* Add / Edit Purchase Modal */}
      <AnimatePresence>
        {modalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="purchase-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                if (!saving) setModalOpen(false);
              }}
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.97, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, y: 8 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              className="relative z-10 bg-white border border-slate-200 rounded-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
            >
              <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                    <ShoppingBag className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Purchase Invoice</p>
                    <h2
                      id="purchase-modal-title"
                      className="text-base font-semibold text-slate-900"
                    >
                      {editingPurchase
                        ? `Edit Purchase · ${editingPurchase.billNo}`
                        : 'Add New Purchase'}
                    </h2>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                  aria-label="Close purchase dialog"
                  className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form
                onSubmit={handleSavePurchase}
                noValidate
                className="flex-1 overflow-y-auto p-6 space-y-5"
              >
                {/* Vendor & Invoice Details */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="pur-vendor"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Vendor / Supplier Name <span className="text-red-600">*</span>
                    </label>
                    <SupplierCombobox
                      id="pur-vendor"
                      value={form.vendorName}
                      suggestions={supplierSuggestions}
                      hasError={Boolean(errors.vendorName)}
                      onChange={(name) => updateField('vendorName', name)}
                      onSelectSuggestion={(item) => {
                        setForm((prev) => ({
                          ...prev,
                          vendorName: item.name,
                          vendorGstin: item.gstin || prev.vendorGstin,
                          district: item.district || prev.district,
                        }));
                        setErrors((prev) => {
                          const next = { ...prev };
                          delete next.vendorName;
                          if (item.gstin) delete next.vendorGstin;
                          if (item.district) delete next.district;
                          return next;
                        });
                      }}
                      placeholder="Search or type supplier name..."
                    />
                    {errors.vendorName && (
                      <p className="mt-1 text-xs text-red-700">{errors.vendorName}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="pur-gstin"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Vendor GSTIN
                    </label>
                    <input
                      id="pur-gstin"
                      type="text"
                      maxLength={PURCHASE_CONSTRAINTS.vendorGstin.maxLength}
                      value={form.vendorGstin}
                      onChange={(e) =>
                        updateField('vendorGstin', e.target.value.toUpperCase())
                      }
                      placeholder="Optional 15-character GSTIN"
                      className="w-full px-3.5 py-2 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                    />
                    {errors.vendorGstin && (
                      <p className="mt-1 text-xs text-red-700">{errors.vendorGstin}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="pur-billno"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Bill / Invoice No. <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="pur-billno"
                      type="text"
                      maxLength={PURCHASE_CONSTRAINTS.billNo.maxLength}
                      value={form.billNo}
                      onChange={(e) =>
                        updateField('billNo', e.target.value.toUpperCase())
                      }
                      placeholder="e.g. PUR-2026/041"
                      className="w-full px-3.5 py-2 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                    />
                    {errors.billNo && (
                      <p className="mt-1 text-xs text-red-700">{errors.billNo}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="pur-date"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Purchase Date <span className="text-red-600">*</span>
                    </label>
                    <DateInput
                      id="pur-date"
                      value={form.purchaseDate}
                      onChange={(iso) => updateField('purchaseDate', iso)}
                      className="w-full px-3.5 py-2 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                    />
                    {errors.purchaseDate && (
                      <p className="mt-1 text-xs text-red-700">{errors.purchaseDate}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="pur-district"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      District (Optional)
                    </label>
                    <DistrictCombobox
                      id="pur-district"
                      value={form.district}
                      onChange={(d) => updateField('district', d)}
                      placeholder="Select Rajasthan district..."
                    />
                    {errors.district && (
                      <p className="mt-1 text-xs text-red-700">{errors.district}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="pur-desc"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Item / Service Description <span className="text-red-600">*</span>
                    </label>
                    <input
                      id="pur-desc"
                      type="text"
                      maxLength={PURCHASE_CONSTRAINTS.itemDescription.maxLength}
                      value={form.itemDescription}
                      onChange={(e) => updateField('itemDescription', e.target.value)}
                      placeholder="e.g. CCTV cameras, DVR & CAT6 cable"
                      className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                    />
                    {errors.itemDescription && (
                      <p className="mt-1 text-xs text-red-700">{errors.itemDescription}</p>
                    )}
                  </div>
                </div>

                {/* GST Calculation Section */}
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-slate-800">
                      Amount & GST Calculation
                    </h3>
                    <div className="inline-flex items-center p-1 bg-slate-200/80 rounded-lg">
                      {(
                        [
                          { id: 'intra', label: 'Intra (CGST+SGST)' },
                          { id: 'inter', label: 'Inter (IGST)' },
                          { id: 'manual', label: 'Manual' },
                        ] as { id: TaxMode; label: string }[]
                      ).map((mode) => (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => updateField('taxMode', mode.id)}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                            form.taxMode === mode.id
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {mode.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="pur-taxable"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Taxable Value (INR) <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="pur-taxable"
                        type="number"
                        step="0.01"
                        min="0"
                        value={form.taxableValue}
                        onChange={(e) => updateField('taxableValue', e.target.value)}
                        placeholder="0.00"
                        className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                      />
                      {errors.taxableValue && (
                        <p className="mt-1 text-xs text-red-700">{errors.taxableValue}</p>
                      )}
                    </div>

                    {form.taxMode !== 'manual' && (
                      <div>
                        <label
                          htmlFor="pur-gstrate"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          GST Rate (%)
                        </label>
                        <div className="flex items-center gap-1.5">
                          {GST_RATE_PRESETS.map((rate) => (
                            <button
                              key={rate}
                              type="button"
                              onClick={() => updateField('gstRate', String(rate))}
                              className={`px-2 py-2 text-xs font-mono font-medium rounded-lg border cursor-pointer ${
                                Number(form.gstRate) === rate
                                  ? 'bg-blue-700 border-blue-700 text-white'
                                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {rate}%
                            </button>
                          ))}
                          <input
                            id="pur-gstrate"
                            type="number"
                            step="0.01"
                            min="0"
                            max="100"
                            value={form.gstRate}
                            onChange={(e) => updateField('gstRate', e.target.value)}
                            className="w-16 px-2 py-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                          />
                        </div>
                        {errors.gstRate && (
                          <p className="mt-1 text-xs text-red-700">{errors.gstRate}</p>
                        )}
                      </div>
                    )}
                  </div>

                  {form.taxMode === 'manual' && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label
                          htmlFor="pur-cgst"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          CGST (INR)
                        </label>
                        <input
                          id="pur-cgst"
                          type="number"
                          step="0.01"
                          min="0"
                          value={form.cgst}
                          onChange={(e) => updateField('cgst', e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                        />
                        {errors.cgst && (
                          <p className="mt-1 text-xs text-red-700">{errors.cgst}</p>
                        )}
                      </div>
                      <div>
                        <label
                          htmlFor="pur-sgst"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          SGST (INR)
                        </label>
                        <input
                          id="pur-sgst"
                          type="number"
                          step="0.01"
                          min="0"
                          value={form.sgst}
                          onChange={(e) => updateField('sgst', e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                        />
                        {errors.sgst && (
                          <p className="mt-1 text-xs text-red-700">{errors.sgst}</p>
                        )}
                      </div>
                      <div>
                        <label
                          htmlFor="pur-igst"
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          IGST (INR)
                        </label>
                        <input
                          id="pur-igst"
                          type="number"
                          step="0.01"
                          min="0"
                          value={form.igst}
                          onChange={(e) => updateField('igst', e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg"
                        />
                        {errors.igst && (
                          <p className="mt-1 text-xs text-red-700">{errors.igst}</p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Round Off Controls */}
                  <div className="bg-white border border-slate-200 rounded-lg p-3 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold text-slate-800">
                          Round Off Option
                        </span>
                        <p className="text-[11px] text-slate-500">
                          Auto rounds to nearest ₹1; Round + always rounds up to next ₹1.
                        </p>
                      </div>
                      <div className="inline-flex flex-wrap items-center p-1 bg-slate-100 rounded-lg gap-0.5">
                        {(
                          [
                            { id: 'auto', label: 'Auto Round Off' },
                            { id: 'up', label: 'Round + (Up)' },
                            { id: 'manual', label: 'Manual' },
                            { id: 'none', label: 'None' },
                          ] as { id: RoundOffMode; label: string }[]
                        ).map((mode) => (
                          <button
                            key={mode.id}
                            type="button"
                            onClick={() => {
                              updateField('roundOffMode', mode.id);
                              if (mode.id === 'manual' && form.roundOffMode !== 'manual') {
                                updateField('roundOff', totalsPreview.roundOff.toFixed(2));
                              }
                            }}
                            className={`px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer ${
                              form.roundOffMode === mode.id
                                ? 'bg-blue-700 text-white shadow-xs'
                                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
                            }`}
                          >
                            {mode.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {form.roundOffMode === 'manual' && (
                      <div className="max-w-[200px]">
                        <label
                          htmlFor="pur-roundoff"
                          className="block text-[11px] font-medium text-slate-600 mb-1"
                        >
                          Manual Round Off (INR)
                        </label>
                        <input
                          id="pur-roundoff"
                          type="number"
                          step="0.01"
                          min={PURCHASE_CONSTRAINTS.minRoundOff}
                          max={PURCHASE_CONSTRAINTS.maxRoundOff}
                          value={form.roundOff}
                          onChange={(e) => updateField('roundOff', e.target.value)}
                          placeholder="e.g. -0.42 or 0.58"
                          className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                        />
                        {errors.roundOff && (
                          <p className="mt-1 text-xs text-red-700">{errors.roundOff}</p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-2 border-t border-slate-200 text-xs">
                    <div>
                      <p className="text-slate-500">CGST</p>
                      <p className="font-mono font-medium tabular-nums text-slate-900">
                        {formatCurrency(totalsPreview.cgst)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">SGST</p>
                      <p className="font-mono font-medium tabular-nums text-slate-900">
                        {formatCurrency(totalsPreview.sgst)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">IGST</p>
                      <p className="font-mono font-medium tabular-nums text-slate-900">
                        {formatCurrency(totalsPreview.igst)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Sub Total</p>
                      <p className="font-mono font-medium tabular-nums text-slate-900">
                        {formatCurrency(totalsPreview.subTotal)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">
                        Round Off
                        {form.roundOffMode === 'up'
                          ? ' (+)'
                          : form.roundOffMode === 'auto'
                          ? ' (Auto)'
                          : ''}
                      </p>
                      <p
                        className={`font-mono font-medium tabular-nums ${
                          totalsPreview.roundOff > 0
                            ? 'text-emerald-700'
                            : totalsPreview.roundOff < 0
                            ? 'text-amber-700'
                            : 'text-slate-600'
                        }`}
                      >
                        {totalsPreview.roundOff > 0 ? '+' : ''}
                        {totalsPreview.roundOff.toFixed(2)}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Total Value</p>
                      <p className="font-mono font-bold tabular-nums text-blue-700">
                        {formatCurrency(totalsPreview.totalValue)}
                      </p>
                    </div>
                  </div>
                  {errors.totalValue && (
                    <p className="text-xs text-red-700">{errors.totalValue}</p>
                  )}
                </div>

                {/* Payment Tracking & Notes */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="pur-paystatus"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Payment Status
                    </label>
                    <select
                      id="pur-paystatus"
                      value={form.paymentStatus}
                      onChange={(e) => {
                        const next = e.target.value as PaymentStatus;
                        updateField('paymentStatus', next);
                        if (next === 'pending') updateField('paidAmount', '0');
                        if (next === 'paid') {
                          updateField('paidAmount', totalsPreview.totalValue.toFixed(2));
                        }
                      }}
                      className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                    >
                      <option value="pending">Pending (Unpaid)</option>
                      <option value="partial">Partial Payment</option>
                      <option value="paid">Paid (Settled)</option>
                    </select>
                  </div>

                  {form.paymentStatus === 'partial' ? (
                    <div>
                      <label
                        htmlFor="pur-paid"
                        className="block text-xs font-medium text-slate-700 mb-1"
                      >
                        Paid Amount (INR) <span className="text-red-600">*</span>
                      </label>
                      <input
                        id="pur-paid"
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={form.paidAmount}
                        onChange={(e) => updateField('paidAmount', e.target.value)}
                        placeholder={`Max ${totalsPreview.totalValue.toFixed(2)}`}
                        className="w-full px-3.5 py-2 text-sm font-mono tabular-nums bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                      />
                      {errors.paidAmount && (
                        <p className="mt-1 text-xs text-red-700">{errors.paidAmount}</p>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-end pb-1.5 text-xs text-slate-600 gap-4">
                      <span>
                        Paid:{' '}
                        <strong className="font-mono tabular-nums text-emerald-700">
                          {formatCurrency(totalsPreview.paidAmount)}
                        </strong>
                      </span>
                      <span>
                        Remaining:{' '}
                        <strong className="font-mono tabular-nums text-amber-700">
                          {formatCurrency(totalsPreview.remainingAmount)}
                        </strong>
                      </span>
                    </div>
                  )}

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="pur-notes"
                      className="block text-xs font-medium text-slate-700 mb-1"
                    >
                      Notes / Remarks
                    </label>
                    <input
                      id="pur-notes"
                      type="text"
                      maxLength={PURCHASE_CONSTRAINTS.notes.maxLength}
                      value={form.notes}
                      onChange={(e) => updateField('notes', e.target.value)}
                      placeholder="Optional payment reference, PO number, or remark"
                      className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                    />
                    {errors.notes && (
                      <p className="mt-1 text-xs text-red-700">{errors.notes}</p>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-200">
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
                    className="inline-flex items-center gap-2 px-5 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {saving
                      ? 'Saving...'
                      : editingPurchase
                      ? 'Update Purchase'
                      : 'Save Purchase'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Purchase Confirmation */}
      <DeleteConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete purchase entry?"
        description="Are you sure you want to permanently remove this purchase from the ledger?"
        details={
          deleteTarget
            ? [
                { label: 'Bill No.', value: deleteTarget.billNo, mono: true },
                { label: 'Vendor', value: deleteTarget.vendorName },
                { label: 'Date', value: deleteTarget.purchaseDate, mono: true },
                {
                  label: 'Total Value',
                  value: formatCurrency(deleteTarget.totalValue),
                  mono: true,
                },
                {
                  label: 'Paid',
                  value: formatCurrency(deleteTarget.paidAmount),
                  mono: true,
                },
                {
                  label: 'Remaining',
                  value: formatCurrency(deleteTarget.remainingAmount),
                  mono: true,
                },
              ]
            : []
        }
        warningNote="This permanently deletes the vendor purchase record. This action cannot be undone."
        confirmLabel="Delete Purchase"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />

      {/* Import Purchase Invoices CSV Modal */}
      <PurchaseImportModal
        open={importOpen}
        adminToken={adminToken}
        adminUsername={adminUsername}
        existingBillNos={purchases.map((p) => p.billNo)}
        onClose={() => setImportOpen(false)}
        onUnauthorized={onUnauthorized}
        onImported={(importedCount, skippedCount) => {
          setFeedback({
            type: 'success',
            message:
              skippedCount > 0
                ? `Imported ${importedCount} purchase invoice${importedCount === 1 ? '' : 's'} (${skippedCount} skipped).`
                : `Imported ${importedCount} purchase invoice${importedCount === 1 ? '' : 's'} successfully.`,
          });
          setPage(1);
          void fetchPurchases();
        }}
      />
    </div>
  );
});
