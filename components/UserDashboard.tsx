'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  IndianRupee,
  LogIn,
  LogOut,
  Pencil,
  RefreshCw,
  Search,
  UserCheck,
  Wallet,
} from 'lucide-react';
import {
  collection,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { useAdminAuth } from '@/components/AdminAuthProvider';
import { RAJASTHAN_DISTRICTS } from '@/lib/rajasthanDistricts';
import {
  exportRegistrationsToCsv,
  formatCurrency,
  getBillSettlement,
  getPaymentStatus,
  type RegistrationRecord,
  type RegistrationStatus,
} from '@/lib/registrationSchema';
import { BillSettlementModal } from '@/components/BillSettlementModal';
import { RegistrationModal } from '@/components/RegistrationModal';
import { TablePagination } from '@/components/TablePagination';
import { UserExpensesPanel } from '@/components/UserExpensesPanel';
import { useAsyncError } from '@/hooks/use-async-error';

export type UserDashboardTab = 'registrations' | 'expenses';

interface UserDashboardProps {
  onNavigateRegister: () => void;
  activeSection?: UserDashboardTab;
  onSectionChange?: (section: UserDashboardTab) => void;
}

export function UserDashboard({
  onNavigateRegister,
  activeSection,
  onSectionChange,
}: UserDashboardProps) {
  const {
    userToken,
    currentUser,
    isUserAuthenticated,
    loginUser,
    logoutUser,
  } = useAdminAuth();
  const throwAsyncError = useAsyncError();

  // User login form state
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Submissions state
  const [records, setRecords] = useState<RegistrationRecord[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [districtFilter, setDistrictFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | RegistrationStatus>('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [modalState, setModalState] = useState<{
    record: RegistrationRecord;
    mode: 'view' | 'edit';
  } | null>(null);
  const [settlementTarget, setSettlementTarget] = useState<RegistrationRecord | null>(null);
  const [internalTab, setInternalTab] = useState<UserDashboardTab>('registrations');
  const [expenseCounts, setExpenseCounts] = useState<{ total: number; pending: number }>({
    total: 0,
    pending: 0,
  });

  const currentTab: UserDashboardTab = activeSection ?? internalTab;
  const handleSelectTab = useCallback(
    (next: UserDashboardTab) => {
      if (onSectionChange) {
        onSectionChange(next);
      } else {
        setInternalTab(next);
      }
    },
    [onSectionChange]
  );

  const handleExpenseSummaryChange = useCallback(
    (next: { total: number; pending: number }) => {
      setExpenseCounts((prev) =>
        prev.total === next.total && prev.pending === next.pending ? prev : next
      );
    },
    []
  );

  const username = currentUser?.username ?? null;
  const loading = refreshing || (isUserAuthenticated && Boolean(username) && !hasLoaded);

  const fetchUserSubmissions = useCallback(async () => {
    if (!isUserAuthenticated || !userToken || !username) return;
    setRefreshing(true);
    const collectionPath = 'registrations';
    try {
      const verifyRes = await fetch('/api/user/verify', {
        method: 'GET',
        headers: { Authorization: `Bearer ${userToken}` },
        cache: 'no-store',
      });
      if (!verifyRes.ok) {
        logoutUser();
        return;
      }

      const q = query(
        collection(db, collectionPath),
        where('submittedByUsername', '==', username),
        limit(100)
      );
      const snap = await getDocs(q);
      const rows: RegistrationRecord[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<RegistrationRecord, 'id'>),
      }));
      rows.sort((a, b) => {
        const aMs = a.createdAt?.toMillis?.() ?? 0;
        const bMs = b.createdAt?.toMillis?.() ?? 0;
        return bMs - aMs;
      });
      setRecords(rows);
      setHasLoaded(true);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, collectionPath);
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setRefreshing(false);
    }
  }, [isUserAuthenticated, userToken, username, logoutUser, throwAsyncError]);

  useEffect(() => {
    if (!isUserAuthenticated || !userToken || !username) return;
    let active = true;
    const collectionPath = 'registrations';
    const q = query(
      collection(db, collectionPath),
      where('submittedByUsername', '==', username),
      limit(100)
    );
    getDocs(q)
      .then((snap) => {
        if (!active) return;
        const rows: RegistrationRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<RegistrationRecord, 'id'>),
        }));
        rows.sort((a, b) => {
          const aMs = a.createdAt?.toMillis?.() ?? 0;
          const bMs = b.createdAt?.toMillis?.() ?? 0;
          return bMs - aMs;
        });
        setRecords(rows);
        setHasLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        try {
          handleFirestoreError(err, OperationType.LIST, collectionPath);
        } catch (wrapped) {
          throwAsyncError(wrapped);
        }
      });
    return () => {
      active = false;
    };
  }, [isUserAuthenticated, userToken, username, throwAsyncError]);

  const handleUserLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    if (!usernameInput.trim() || !passwordInput) {
      setLoginError('Enter both username and password.');
      return;
    }
    setLoginLoading(true);
    const res = await loginUser(usernameInput.trim(), passwordInput);
    setLoginLoading(false);
    if (!res.ok) {
      setLoginError(res.error || 'Invalid username or password.');
    } else {
      setPasswordInput('');
      setHasLoaded(false);
    }
  };

  const districtFilterOptions = useMemo(() => {
    const set = new Set<string>(RAJASTHAN_DISTRICTS);
    records.forEach((r) => {
      if (r.district) set.add(r.district);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (districtFilter !== 'all' && r.district !== districtFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (q) {
        const haystack = [r.district, r.branchCode, r.branchName, r.rbo || '', r.billNo, r.work]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [records, search, districtFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedRecords = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [filteredRecords, safePage, pageSize]);

  const kpis = useMemo(() => {
    let taxable = 0;
    let gst = 0;
    let total = 0;
    let totalPaid = 0;
    let totalRemaining = 0;
    let paidCount = 0;
    let partialCount = 0;
    let pendingCount = 0;
    for (const r of filteredRecords) {
      const settlement = getBillSettlement(r);
      taxable += r.taxableValue || 0;
      gst += (r.cgst || 0) + (r.sgst || 0) + (r.igst || 0);
      total += r.totalValue || 0;
      totalPaid += settlement.paidAmount;
      totalRemaining += settlement.remainingAmount;
      if (settlement.paymentStatus === 'paid') paidCount += 1;
      else if (settlement.paymentStatus === 'partial') partialCount += 1;
      else pendingCount += 1;
    }
    return {
      count: filteredRecords.length,
      taxable,
      gst,
      total,
      totalPaid,
      totalRemaining,
      paidCount,
      partialCount,
      pendingCount,
    };
  }, [filteredRecords]);

  if (!isUserAuthenticated || !currentUser) {
    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="max-w-md mx-auto bg-white border border-slate-200 rounded-xl p-8">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
              <LogIn className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">User Portal</p>
              <h1 className="text-lg font-semibold text-slate-900">
                User Login
              </h1>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed mb-6">
            Sign in with the user credentials created by your administrator to view and manage your submitted registrations.
          </p>

          <form onSubmit={handleUserLoginSubmit} className="space-y-4" noValidate>
            <div>
              <label
                htmlFor="user-login-username"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Username
              </label>
              <input
                id="user-login-username"
                type="text"
                autoComplete="username"
                value={usernameInput}
                onChange={(e) => {
                  setLoginError(null);
                  setUsernameInput(e.target.value);
                }}
                placeholder="Enter your username"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div>
              <label
                htmlFor="user-login-password"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="user-login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={passwordInput}
                  onChange={(e) => {
                    setLoginError(null);
                    setPasswordInput(e.target.value);
                  }}
                  placeholder="Enter your password"
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {loginError && (
              <div
                role="alert"
                className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-xs text-red-800"
              >
                <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loginLoading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <UserCheck className="w-4 h-4" />
              {loginLoading ? 'Signing in...' : 'Sign in to User Dashboard'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            User Dashboard / {currentUser.displayName} ({currentUser.username})
            {currentUser.district ? ` · ${currentUser.district}` : ''}
            {currentUser.branchCode ? ` · ${currentUser.branchCode}` : ''}
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            {currentTab === 'expenses' ? 'My Expenses' : 'My Submitted Registrations'}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {currentTab === 'registrations' && (
            <>
              <button
                type="button"
                onClick={() => void fetchUserSubmissions()}
                disabled={loading}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
              <button
                type="button"
                onClick={() =>
                  exportRegistrationsToCsv(
                    filteredRecords,
                    `ses-portal-${currentUser.username}`
                  )
                }
                disabled={filteredRecords.length === 0}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={onNavigateRegister}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                Add Invoice
              </button>
            </>
          )}
          <button
            type="button"
            onClick={logoutUser}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out
          </button>
        </div>
      </div>

      {/* Section Switcher */}
      <div
        role="tablist"
        aria-label="User dashboard sections"
        className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200/80"
      >
        <button
          type="button"
          role="tab"
          aria-selected={currentTab === 'registrations'}
          onClick={() => handleSelectTab('registrations')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
            currentTab === 'registrations'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <FilePlus2 className="w-3.5 h-3.5" />
          My Registrations
          {records.length > 0 && (
            <span className="font-mono tabular-nums text-[11px] text-slate-500">
              {records.length}
            </span>
          )}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={currentTab === 'expenses'}
          onClick={() => handleSelectTab('expenses')}
          className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
            currentTab === 'expenses'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Wallet className="w-3.5 h-3.5" />
          My Expenses
          {expenseCounts.total > 0 && (
            <span
              className={`font-mono tabular-nums text-[11px] ${
                expenseCounts.pending > 0 ? 'text-amber-700 font-semibold' : 'text-slate-500'
              }`}
            >
              {expenseCounts.pending > 0
                ? `${expenseCounts.pending} pending`
                : expenseCounts.total}
            </span>
          )}
        </button>
      </div>

      {currentTab === 'expenses' ? (
        <UserExpensesPanel
          userToken={userToken}
          username={currentUser.username}
          displayName={currentUser.displayName}
          defaultDistrict={currentUser.district || ''}
          defaultBranchCode={currentUser.branchCode || ''}
          onUnauthorized={logoutUser}
          onSummaryChange={handleExpenseSummaryChange}
        />
      ) : (
        <>
      {/* KPI Strip */}
      <section
        aria-label="User summary metrics"
        className="bg-white border border-slate-200 rounded-xl overflow-hidden"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Submitted Entries</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {kpis.count}
            </p>
            <p className="mt-1 text-xs text-slate-500">Showing filtered entries</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Total Taxable Value</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatCurrency(kpis.taxable)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Base invoice amount</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Total GST</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatCurrency(kpis.gst)}
            </p>
            <p className="mt-1 text-xs text-slate-500">CGST + SGST + IGST</p>
          </div>
          <div className="p-5">
            <p className="text-xs font-medium text-slate-500">Grand Total Value</p>
            <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-blue-700">
              {formatCurrency(kpis.total)}
            </p>
            <p className="mt-1 text-xs text-slate-500">Taxable + GST total</p>
          </div>
        </div>
        <div className="border-t border-slate-200 bg-slate-50/60 grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="px-5 py-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-600 shrink-0" />
              <span className="text-xs font-medium text-slate-700">
                Total Paid ({kpis.paidCount} settled)
              </span>
            </div>
            <span className="text-sm font-mono font-semibold tabular-nums text-emerald-700">
              {formatCurrency(kpis.totalPaid)}
            </span>
          </div>
          <div className="px-5 py-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
              <span className="text-xs font-medium text-slate-700">
                Partial Bills
              </span>
            </div>
            <span className="text-sm font-mono font-semibold tabular-nums text-blue-700">
              {kpis.partialCount}
            </span>
          </div>
          <div className="px-5 py-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />
              <span className="text-xs font-medium text-slate-700">
                Remaining Due ({kpis.pendingCount} pending)
              </span>
            </div>
            <span className="text-sm font-mono font-semibold tabular-nums text-amber-700">
              {formatCurrency(kpis.totalRemaining)}
            </span>
          </div>
        </div>
      </section>

      {/* Filter Toolbar */}
      <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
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
              placeholder="Filter by Bill No., District, Branch, RBO, or Work..."
              className="w-full pl-10 pr-4 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
            />
          </div>

          <select
            aria-label="Filter by Rajasthan district"
            value={districtFilter}
            onChange={(e) => {
              setDistrictFilter(e.target.value);
              setCurrentPage(1);
            }}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 sm:w-56"
          >
            <option value="all">All Districts (Rajasthan)</option>
            {districtFilterOptions.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg self-start sm:self-auto">
          {(['all', 'submitted', 'verified', 'archived'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setCurrentPage(1);
              }}
              className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                statusFilter === st
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </section>

      {/* Table Surface */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="h-10 bg-slate-100 rounded animate-pulse" />
            ))}
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <h2 className="text-base font-semibold text-slate-900">
              {records.length === 0
                ? 'No registrations submitted under your account yet'
                : 'No matching entries found'}
            </h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              {records.length === 0
                ? 'Use Add Invoice while signed in to record bills and view them in your User Dashboard.'
                : 'Try adjusting your search or status filter.'}
            </p>
            {records.length === 0 && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onNavigateRegister}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4" />
                  Add First Invoice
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
                  <th className="py-3 px-3.5 whitespace-nowrap">#</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">District</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Branch Code</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">RBO</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Branch Name</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Bill No.</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Invoice Date</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Challan Date</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Work</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Taxable</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">CGST</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">SGST</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">IGST</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Total Value</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Paid</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Remaining</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Status</th>
                  <th className="py-3 px-3.5 whitespace-nowrap">Payment</th>
                  <th className="py-3 px-3.5 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                {paginatedRecords.map((r, index) => (
                  <tr key={r.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-3.5 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                      {(safePage - 1) * pageSize + index + 1}
                    </td>
                    <td className="py-2.5 px-3.5 whitespace-nowrap">{r.district}</td>
                    <td className="py-2.5 px-3.5 font-mono whitespace-nowrap">{r.branchCode}</td>
                    <td className="py-2.5 px-3.5 max-w-[140px] truncate" title={r.rbo || ''}>
                      {r.rbo || '—'}
                    </td>
                    <td className="py-2.5 px-3.5 max-w-[160px] truncate" title={r.branchName}>
                      {r.branchName}
                    </td>
                    <td className="py-2.5 px-3.5 font-mono whitespace-nowrap">{r.billNo}</td>
                    <td className="py-2.5 px-3.5 font-mono tabular-nums whitespace-nowrap">
                      {r.invoiceDate}
                    </td>
                    <td className="py-2.5 px-3.5 font-mono tabular-nums whitespace-nowrap">
                      {r.challanDate}
                    </td>
                    <td className="py-2.5 px-3.5 max-w-[180px] truncate" title={r.work}>
                      {r.work}
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatCurrency(r.taxableValue)}
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatCurrency(r.cgst)}
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatCurrency(r.sgst)}
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatCurrency(r.igst)}
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatCurrency(r.totalValue)}
                    </td>
                    <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-emerald-700 whitespace-nowrap">
                      {formatCurrency(getBillSettlement(r).paidAmount)}
                    </td>
                    <td
                      className={`py-2.5 px-3.5 text-right font-mono tabular-nums whitespace-nowrap ${
                        getBillSettlement(r).remainingAmount > 0.01
                          ? 'text-amber-700 font-medium'
                          : 'text-slate-400'
                      }`}
                    >
                      {formatCurrency(getBillSettlement(r).remainingAmount)}
                    </td>
                    <td className="py-2.5 px-3.5 whitespace-nowrap capitalize font-medium">
                      <span
                        className={
                          r.status === 'verified'
                            ? 'text-emerald-700'
                            : r.status === 'archived'
                            ? 'text-slate-500'
                            : 'text-amber-700'
                        }
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5 whitespace-nowrap capitalize font-medium">
                      <span
                        className={
                          getPaymentStatus(r) === 'paid'
                            ? 'text-emerald-700'
                            : getPaymentStatus(r) === 'partial'
                            ? 'text-blue-700'
                            : 'text-amber-700'
                        }
                      >
                        {getPaymentStatus(r)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setModalState({ record: r, mode: 'view' })}
                          title="Inspect details"
                          className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setSettlementTarget(r)}
                          title="View payment settlement history"
                          className="p-1.5 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded transition-colors cursor-pointer"
                        >
                          <IndianRupee className="w-4 h-4" />
                        </button>
                        {r.status === 'submitted' && (
                          <button
                            type="button"
                            onClick={() => setModalState({ record: r, mode: 'edit' })}
                            title="Edit submission"
                            className="p-1.5 text-blue-700 hover:text-blue-900 hover:bg-blue-50 rounded transition-colors cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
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
            totalItems={filteredRecords.length}
            pageSize={pageSize}
            pageSizeOptions={[10, 25, 50]}
            itemLabel="entries"
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
          />
          </>
        )}
      </section>

      {modalState && (
        <RegistrationModal
          record={modalState.record}
          mode={modalState.mode}
          canChangeStatus={false}
          onClose={() => setModalState(null)}
          onSaved={() => void fetchUserSubmissions()}
        />
      )}

      {settlementTarget && (
        <BillSettlementModal
          record={settlementTarget}
          canEdit={false}
          recordedBy={currentUser.username}
          onClose={() => setSettlementTarget(null)}
          onSettled={() => {}}
        />
      )}
        </>
      )}
    </div>
  );
}
