'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  AlertCircle,
  ArrowDownUp,
  Building2,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  FilePlus2,
  IndianRupee,
  KeyRound,
  Lock,
  MapPin,
  Menu,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  UserX,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  type DocumentReference,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { fetchAllCollectionDocs } from '@/lib/firestoreFetch';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { DateInput } from '@/components/DateInput';
import { billLockDocId } from '@/lib/billUniqueness';
import {
  branchDocId,
  type BranchRecord,
  fetchAllBranches,
  normalizeBranchCode,
} from '@/lib/branchDirectory';
import { useAdminAuth } from '@/components/AdminAuthProvider';
import { DistrictCombobox } from '@/components/DistrictCombobox';
import { isValidRajasthanDistrict, RAJASTHAN_DISTRICTS } from '@/lib/rajasthanDistricts';
import {
  type AppUserProfile,
  DEFAULT_SALE_RECIPIENT_GSTIN,
  DEFAULT_SALE_RECIPIENT_NAME,
  exportRegistrationsToCsv,
  FIELD_CONSTRAINTS,
  formatCurrency,
  getBillSettlement,
  getPaymentStatus,
  type PaymentStatus,
  type RegistrationRecord,
  type RegistrationStatus,
  roundCurrency,
} from '@/lib/registrationSchema';
import { AdminBusinessDetailsSection } from '@/components/AdminBusinessDetailsSection';
import { AdminGstReturnSection } from '@/components/AdminGstReturnSection';
import { AdminOverviewDashboard } from '@/components/AdminOverviewDashboard';
import {
  BUSINESS_DETAILS_COLLECTION,
  BUSINESS_DETAILS_DOC_ID,
  type BusinessDetailsRecord,
  fetchBusinessDetails,
} from '@/lib/businessDetailsSchema';
import {
  AdminPurchasesSection,
  type AdminPurchasesSectionHandle,
} from '@/components/AdminPurchasesSection';
import {
  AdminSuppliersSection,
  type AdminSuppliersSectionHandle,
} from '@/components/AdminSuppliersSection';
import {
  AdminExpensesSection,
  type AdminExpensesSectionHandle,
} from '@/components/AdminExpensesSection';
import { EXPENSES_COLLECTION } from '@/lib/expenseSchema';
import { AdminSidebar, type AdminSidebarSection } from '@/components/AdminSidebar';
import { BillSettlementModal, type SettlementPatch } from '@/components/BillSettlementModal';
import { RegistrationImportModal } from '@/components/RegistrationImportModal';
import { RegistrationModal } from '@/components/RegistrationModal';
import { DeleteConfirmDialog } from '@/components/DeleteConfirmDialog';
import { TablePagination } from '@/components/TablePagination';
import { useAsyncError } from '@/hooks/use-async-error';

interface AdminDashboardProps {
  onNavigateRegister: () => void;
}

type SortKey = 'createdAt_desc' | 'invoiceDate_desc' | 'totalValue_desc';
type AdminSection = AdminSidebarSection;

export function AdminDashboard({ onNavigateRegister }: AdminDashboardProps) {
  const {
    adminToken,
    adminUsername,
    isAuthenticated,
    envConfigured,
    isClaimed,
    statusLoaded,
    loginAdmin,
    setupAdmin,
    logoutAdmin,
  } = useAdminAuth();
  const throwAsyncError = useAsyncError();

  // Auth form state
  const [usernameInput, setUsernameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authErrorMsg, setAuthErrorMsg] = useState<string | null>(null);

  // Admin workspace section & collapsible sidebar state
  const [section, setSection] = useState<AdminSection>('dashboard');
  const purchasesRef = useRef<AdminPurchasesSectionHandle | null>(null);
  const suppliersRef = useRef<AdminSuppliersSectionHandle | null>(null);
  const expensesRef = useRef<AdminExpensesSectionHandle | null>(null);
  const [suppliersCount, setSuppliersCount] = useState(0);
  const [pendingExpensesCount, setPendingExpensesCount] = useState(0);
  const sidebarListenersRef = useRef(new Set<() => void>());
  const subscribeSidebar = useCallback((listener: () => void) => {
    const listeners = sidebarListenersRef.current;
    listeners.add(listener);
    window.addEventListener('storage', listener);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('storage', listener);
    };
  }, []);
  const sidebarCollapsed = useSyncExternalStore(
    subscribeSidebar,
    () => {
      try {
        return window.localStorage.getItem('ses_admin_sidebar_collapsed') === 'true';
      } catch {
        return false;
      }
    },
    () => false
  );
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const handleToggleSidebarCollapse = () => {
    const next = !sidebarCollapsed;
    try {
      window.localStorage.setItem('ses_admin_sidebar_collapsed', String(next));
    } catch {
      // Ignore storage errors
    }
    sidebarListenersRef.current.forEach((l) => l());
  };

  // Ledger state
  const [records, setRecords] = useState<RegistrationRecord[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [districtFilter, setDistrictFilter] = useState('all');
  const [rboFilter, setRboFilter] = useState('all');
  const [showAllDistricts, setShowAllDistricts] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | RegistrationStatus>('all');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<'all' | PaymentStatus>('all');
  const [updatingPaymentId, setUpdatingPaymentId] = useState<string | null>(null);
  const [bulkFillingRecipient, setBulkFillingRecipient] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('createdAt_desc');

  // Registration Modals
  const [modalState, setModalState] = useState<{
    record: RegistrationRecord;
    mode: 'view' | 'edit';
  } | null>(null);
  const [settlementTarget, setSettlementTarget] = useState<RegistrationRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RegistrationRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [selectedRegIds, setSelectedRegIds] = useState<Set<string>>(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [regImportFeedback, setRegImportFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // User Management State
  const [users, setUsers] = useState<AppUserProfile[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [usersRefreshing, setUsersRefreshing] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);

  // Add User Form State
  const [newUserUsername, setNewUserUsername] = useState('');
  const [newUserDisplayName, setNewUserDisplayName] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [showNewUserPass, setShowNewUserPass] = useState(false);
  const [newUserDistrict, setNewUserDistrict] = useState('');
  const [newUserBranchCode, setNewUserBranchCode] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);
  const [createUserFeedback, setCreateUserFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Reset Password / Delete User modals
  const [resetPassTarget, setResetPassTarget] = useState<AppUserProfile | null>(null);
  const [resetPassValue, setResetPassValue] = useState('');
  const [resettingPass, setResettingPass] = useState(false);
  const [resetPassError, setResetPassError] = useState<string | null>(null);
  const [deleteUserTarget, setDeleteUserTarget] = useState<AppUserProfile | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);
  const [deleteUserError, setDeleteUserError] = useState<string | null>(null);

  // Branch Code Management State
  const [branches, setBranches] = useState<BranchRecord[]>([]);
  const [branchesLoaded, setBranchesLoaded] = useState(false);
  const [branchesRefreshing, setBranchesRefreshing] = useState(false);
  const [branchesError, setBranchesError] = useState<string | null>(null);
  const [branchSearch, setBranchSearch] = useState('');
  const [branchDistrictFilter, setBranchDistrictFilter] = useState('all');
  const [editingBranch, setEditingBranch] = useState<BranchRecord | null>(null);
  const [branchCodeInput, setBranchCodeInput] = useState('');
  const [branchNameInput, setBranchNameInput] = useState('');
  const [branchDistrictInput, setBranchDistrictInput] = useState('');
  const [branchRboInput, setBranchRboInput] = useState('');
  const [savingBranch, setSavingBranch] = useState(false);
  const [branchFeedback, setBranchFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [deleteBranchTarget, setDeleteBranchTarget] = useState<BranchRecord | null>(null);
  const [deletingBranch, setDeletingBranch] = useState(false);

  // Business Details (linked with GST Profile)
  const [businessDetails, setBusinessDetails] = useState<BusinessDetailsRecord | null>(null);
  const [businessDetailsLoaded, setBusinessDetailsLoaded] = useState(false);

  // Pagination state (client-side slices over loaded records)
  const [regPage, setRegPage] = useState(1);
  const [regPageSize, setRegPageSize] = useState(10);
  const [branchPage, setBranchPage] = useState(1);
  const [branchPageSize, setBranchPageSize] = useState(10);
  const [userPage, setUserPage] = useState(1);
  const [userPageSize, setUserPageSize] = useState(10);

  const loading = refreshing || (isAuthenticated && !hasLoaded);
  const usersLoading =
    usersRefreshing || (section === 'users' && isAuthenticated && !usersLoaded && !usersError);
  const branchesLoading =
    branchesRefreshing ||
    (section === 'branches' && isAuthenticated && !branchesLoaded && !branchesError);

  const fetchRegistrations = useCallback(async () => {
    if (!isAuthenticated || !adminToken) return;
    setRefreshing(true);
    const collectionPath = 'registrations';
    try {
      const verifyRes = await fetch('/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
      });
      if (!verifyRes.ok) {
        logoutAdmin();
        return;
      }

      const rows = await fetchAllCollectionDocs<RegistrationRecord>(collectionPath);
      rows.sort((a, b) => {
        const aMs = a.createdAt?.toMillis?.() ?? 0;
        const bMs = b.createdAt?.toMillis?.() ?? 0;
        if (bMs !== aMs) return bMs - aMs;
        const dateCmp = (b.invoiceDate || '').localeCompare(a.invoiceDate || '');
        if (dateCmp !== 0) return dateCmp;
        return (b.billNo || '').localeCompare(a.billNo || '');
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
  }, [isAuthenticated, adminToken, logoutAdmin, throwAsyncError]);

  const fetchUsers = useCallback(async () => {
    if (!isAuthenticated || !adminToken) return;
    setUsersRefreshing(true);
    setUsersError(null);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
      });
      if (res.status === 401) {
        logoutAdmin();
        return;
      }
      const data = (await res.json()) as {
        users?: AppUserProfile[];
        error?: string;
      };
      if (!res.ok) {
        setUsersError(data.error || 'Unable to load users.');
        return;
      }
      setUsers(data.users || []);
      setUsersLoaded(true);
    } catch {
      setUsersError('Unable to reach server to load users.');
    } finally {
      setUsersRefreshing(false);
    }
  }, [isAuthenticated, adminToken, logoutAdmin]);

  const fetchBranches = useCallback(async () => {
    if (!isAuthenticated || !adminToken) return;
    setBranchesRefreshing(true);
    setBranchesError(null);
    try {
      const verifyRes = await fetch('/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
      });
      if (!verifyRes.ok) {
        logoutAdmin();
        return;
      }
      const rows = await fetchAllBranches();
      setBranches(rows);
      setBranchesLoaded(true);
    } catch (err) {
      setBranchesError(
        err instanceof Error ? err.message : 'Unable to load branch codes.'
      );
    } finally {
      setBranchesRefreshing(false);
    }
  }, [isAuthenticated, adminToken, logoutAdmin]);

  useEffect(() => {
    if (!isAuthenticated || !adminToken) return;
    let active = true;
    const collectionPath = 'registrations';
    fetchAllCollectionDocs<RegistrationRecord>(collectionPath)
      .then((rows) => {
        if (!active) return;
        rows.sort((a, b) => {
          const aMs = a.createdAt?.toMillis?.() ?? 0;
          const bMs = b.createdAt?.toMillis?.() ?? 0;
          if (bMs !== aMs) return bMs - aMs;
          const dateCmp = (b.invoiceDate || '').localeCompare(a.invoiceDate || '');
          if (dateCmp !== 0) return dateCmp;
          return (b.billNo || '').localeCompare(a.billNo || '');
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
  }, [isAuthenticated, adminToken, throwAsyncError]);

  useEffect(() => {
    if (!isAuthenticated || !adminToken) return;
    let active = true;
    fetchBusinessDetails()
      .then((rec) => {
        if (!active) return;
        setBusinessDetails(rec);
        setBusinessDetailsLoaded(true);
      })
      .catch((err) => {
        if (!active) return;
        setBusinessDetailsLoaded(true);
        try {
          handleFirestoreError(
            err,
            OperationType.GET,
            `${BUSINESS_DETAILS_COLLECTION}/${BUSINESS_DETAILS_DOC_ID}`
          );
        } catch {
          // Non-fatal on initial load; section will still allow manual retry/save
        }
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, adminToken]);

  useEffect(() => {
    if (!isAuthenticated || !adminToken) return;
    let active = true;
    const pendingExpensesQuery = query(
      collection(db, EXPENSES_COLLECTION),
      where('status', '==', 'pending'),
      limit(200)
    );
    getDocs(pendingExpensesQuery)
      .then((snap) => {
        if (!active) return;
        setPendingExpensesCount(snap.size);
      })
      .catch((err) => {
        if (!active) return;
        try {
          handleFirestoreError(err, OperationType.LIST, EXPENSES_COLLECTION);
        } catch {
          // Non-fatal on initial load; Expenses section will allow retry
        }
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, adminToken]);

  useEffect(() => {
    if (section !== 'users' || !isAuthenticated || !adminToken || usersLoaded) return;
    let active = true;
    fetch('/api/admin/users', {
      method: 'GET',
      headers: { Authorization: `Bearer ${adminToken}` },
      cache: 'no-store',
    })
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          logoutAdmin();
          return;
        }
        const data = (await res.json()) as {
          users?: AppUserProfile[];
          error?: string;
        };
        if (!active) return;
        if (!res.ok) {
          setUsersError(data.error || 'Unable to load users.');
          return;
        }
        setUsers(data.users || []);
        setUsersLoaded(true);
        setUsersError(null);
      })
      .catch(() => {
        if (!active) return;
        setUsersError('Unable to reach server to load users.');
      });
    return () => {
      active = false;
    };
  }, [section, isAuthenticated, adminToken, usersLoaded, logoutAdmin]);

  useEffect(() => {
    if ((section !== 'branches' && !showAllDistricts) || !isAuthenticated || !adminToken || branchesLoaded) return;
    let active = true;
    fetchAllBranches()
      .then((rows) => {
        if (!active) return;
        setBranches(rows);
        setBranchesLoaded(true);
        setBranchesError(null);
      })
      .catch((err) => {
        if (!active) return;
        setBranchesError(
          err instanceof Error ? err.message : 'Unable to load branch codes.'
        );
      });
    return () => {
      active = false;
    };
  }, [section, showAllDistricts, isAuthenticated, adminToken, branchesLoaded]);

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErrorMsg(null);
    if (!usernameInput.trim() || !passwordInput) {
      setAuthErrorMsg('Enter both administrator username and password.');
      return;
    }
    setAuthSubmitting(true);
    const result = await loginAdmin(usernameInput.trim(), passwordInput);
    setAuthSubmitting(false);
    if (!result.ok) {
      setAuthErrorMsg(result.error || 'Invalid administrator credentials.');
    } else {
      setPasswordInput('');
    }
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErrorMsg(null);
    const trimmedUser = usernameInput.trim();
    if (!trimmedUser || !passwordInput) {
      setAuthErrorMsg('Enter an administrator username and password.');
      return;
    }
    if (passwordInput.length < 8) {
      setAuthErrorMsg('Password must be at least 8 characters long.');
      return;
    }
    if (passwordInput !== confirmPasswordInput) {
      setAuthErrorMsg('Password and confirmation do not match.');
      return;
    }
    setAuthSubmitting(true);
    const result = await setupAdmin(trimmedUser, passwordInput);
    setAuthSubmitting(false);
    if (!result.ok) {
      setAuthErrorMsg(result.error || 'Unable to set administrator credentials.');
    } else {
      setPasswordInput('');
      setConfirmPasswordInput('');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setCreateUserFeedback(null);

    if (!newUserUsername.trim() || !newUserDisplayName.trim() || !newUserPassword) {
      setCreateUserFeedback({
        type: 'error',
        message: 'Username, full name, and password are required.',
      });
      return;
    }

    setCreatingUser(true);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({
          username: newUserUsername.trim(),
          displayName: newUserDisplayName.trim(),
          password: newUserPassword,
          district: newUserDistrict.trim(),
          branchCode: newUserBranchCode.trim(),
        }),
      });
      const data = (await res.json()) as {
        user?: AppUserProfile;
        error?: string;
      };
      if (res.status === 401) {
        logoutAdmin();
        return;
      }
      if (!res.ok || !data.user) {
        setCreateUserFeedback({
          type: 'error',
          message: data.error || 'Unable to create user account.',
        });
        return;
      }
      setUsers((prev) => [data.user!, ...prev]);
      setUsersLoaded(true);
      setNewUserUsername('');
      setNewUserDisplayName('');
      setNewUserPassword('');
      setNewUserDistrict('');
      setNewUserBranchCode('');
      setCreateUserFeedback({
        type: 'success',
        message: `User "${data.user.username}" created and ready for User Login.`,
      });
    } catch {
      setCreateUserFeedback({
        type: 'error',
        message: 'Network error while creating user account.',
      });
    } finally {
      setCreatingUser(false);
    }
  };

  const handleToggleUserActive = async (target: AppUserProfile) => {
    if (!adminToken) return;
    const nextActive = !target.active;
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(target.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ active: nextActive }),
      });
      if (res.status === 401) {
        logoutAdmin();
        return;
      }
      if (res.ok) {
        setUsers((prev) =>
          prev.map((u) => (u.id === target.id ? { ...u, active: nextActive } : u))
        );
      }
    } catch {
      setUsersError('Unable to update user status.');
    }
  };

  const handleResetUserPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !resetPassTarget) return;
    setResetPassError(null);
    if (resetPassValue.length < 6) {
      setResetPassError('Password must be at least 6 characters.');
      return;
    }
    setResettingPass(true);
    try {
      const res = await fetch(
        `/api/admin/users/${encodeURIComponent(resetPassTarget.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ newPassword: resetPassValue }),
        }
      );
      if (res.status === 401) {
        logoutAdmin();
        return;
      }
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setResetPassError(data.error || 'Unable to reset password.');
        return;
      }
      setResetPassTarget(null);
      setResetPassValue('');
    } catch {
      setResetPassError('Network error while resetting password.');
    } finally {
      setResettingPass(false);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!adminToken || !deleteUserTarget) return;
    setDeletingUser(true);
    setDeleteUserError(null);
    try {
      const res = await fetch(
        `/api/admin/users/${encodeURIComponent(deleteUserTarget.id)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${adminToken}` },
        }
      );
      if (res.status === 401) {
        logoutAdmin();
        return;
      }
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setDeleteUserError(data.error || 'Unable to delete user account.');
        return;
      }
      setUsers((prev) => prev.filter((u) => u.id !== deleteUserTarget.id));
      setDeleteUserTarget(null);
    } catch {
      setDeleteUserError('Unable to reach server to delete user account.');
    } finally {
      setDeletingUser(false);
    }
  };

  const resetBranchForm = () => {
    setEditingBranch(null);
    setBranchCodeInput('');
    setBranchNameInput('');
    setBranchDistrictInput('');
    setBranchRboInput('');
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setBranchFeedback(null);

    const cleanCode = normalizeBranchCode(branchCodeInput);
    const cleanName = branchNameInput.trim();
    const cleanDistrict = branchDistrictInput.trim();
    const cleanRbo = branchRboInput.trim();

    if (!cleanCode || !FIELD_CONSTRAINTS.branchCode.pattern.test(cleanCode) || cleanCode.length > FIELD_CONSTRAINTS.branchCode.maxLength) {
      setBranchFeedback({
        type: 'error',
        message: 'Branch Code must be 1–32 characters using letters, numbers, hyphens (-), or slashes (/).',
      });
      return;
    }

    if (cleanName.length < FIELD_CONSTRAINTS.branchName.minLength || cleanName.length > FIELD_CONSTRAINTS.branchName.maxLength) {
      setBranchFeedback({
        type: 'error',
        message: `Branch Name must be between ${FIELD_CONSTRAINTS.branchName.minLength} and ${FIELD_CONSTRAINTS.branchName.maxLength} characters.`,
      });
      return;
    }

    if (!cleanDistrict || !isValidRajasthanDistrict(cleanDistrict)) {
      setBranchFeedback({
        type: 'error',
        message: 'Select a valid District of Rajasthan.',
      });
      return;
    }

    if (cleanRbo.length > FIELD_CONSTRAINTS.rbo.maxLength || (cleanRbo && !FIELD_CONSTRAINTS.rbo.pattern.test(cleanRbo))) {
      setBranchFeedback({
        type: 'error',
        message: `RBO must be at most ${FIELD_CONSTRAINTS.rbo.maxLength} characters using letters, numbers, spaces, and basic punctuation.`,
      });
      return;
    }

    setSavingBranch(true);
    const targetId = branchDocId(cleanCode);

    try {
      const verifyRes = await fetch('/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
      });
      if (!verifyRes.ok) {
        logoutAdmin();
        return;
      }

      if (!editingBranch) {
        const existingSnap = await getDoc(doc(db, 'branches', targetId));
        if (existingSnap.exists()) {
          setBranchFeedback({
            type: 'error',
            message: `Branch Code "${cleanCode}" already exists. Click Edit on the row to update it.`,
          });
          return;
        }
        await setDoc(doc(db, 'branches', targetId), {
          branchCode: cleanCode,
          branchName: cleanName,
          district: cleanDistrict,
          rbo: cleanRbo,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setBranchFeedback({
          type: 'success',
          message: `Branch "${cleanCode}" (${cleanName}, ${cleanDistrict}${cleanRbo ? `, ${cleanRbo}` : ''}) added.`,
        });
      } else if (targetId === editingBranch.id) {
        await updateDoc(doc(db, 'branches', editingBranch.id), {
          branchName: cleanName,
          district: cleanDistrict,
          rbo: cleanRbo,
          updatedAt: serverTimestamp(),
        });
        setBranchFeedback({
          type: 'success',
          message: `Branch "${cleanCode}" updated.`,
        });
      } else {
        const existingSnap = await getDoc(doc(db, 'branches', targetId));
        if (existingSnap.exists()) {
          setBranchFeedback({
            type: 'error',
            message: `Branch Code "${cleanCode}" already exists.`,
          });
          return;
        }
        const batch = writeBatch(db);
        batch.delete(doc(db, 'branches', editingBranch.id));
        batch.set(doc(db, 'branches', targetId), {
          branchCode: cleanCode,
          branchName: cleanName,
          district: cleanDistrict,
          rbo: cleanRbo,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        setBranchFeedback({
          type: 'success',
          message: `Branch updated to "${cleanCode}" (${cleanName}, ${cleanDistrict}).`,
        });
      }

      resetBranchForm();
      const refreshed = await fetchAllBranches();
      setBranches(refreshed);
      setBranchesLoaded(true);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, `branches/${targetId}`);
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setSavingBranch(false);
    }
  };

  const handleConfirmDeleteBranch = async () => {
    if (!adminToken || !deleteBranchTarget) return;
    setDeletingBranch(true);
    const docPath = `branches/${deleteBranchTarget.id}`;
    try {
      const verifyRes = await fetch('/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
      });
      if (!verifyRes.ok) {
        logoutAdmin();
        return;
      }

      await deleteDoc(doc(db, 'branches', deleteBranchTarget.id));
      setBranches((prev) => prev.filter((b) => b.id !== deleteBranchTarget.id));
      if (editingBranch?.id === deleteBranchTarget.id) {
        resetBranchForm();
      }
      setDeleteBranchTarget(null);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, docPath);
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setDeletingBranch(false);
    }
  };

  const filteredBranches = useMemo(() => {
    const q = branchSearch.trim().toLowerCase();
    return branches.filter((b) => {
      if (branchDistrictFilter !== 'all' && b.district !== branchDistrictFilter) return false;
      if (q) {
        return [b.branchCode, b.branchName, b.district, b.rbo || '']
          .join(' ')
          .toLowerCase()
          .includes(q);
      }
      return true;
    });
  }, [branches, branchSearch, branchDistrictFilter]);

  const branchTotalPages = Math.max(1, Math.ceil(filteredBranches.length / branchPageSize));
  const safeBranchPage = Math.min(Math.max(1, branchPage), branchTotalPages);
  const paginatedBranches = useMemo(() => {
    const start = (safeBranchPage - 1) * branchPageSize;
    return filteredBranches.slice(start, start + branchPageSize);
  }, [filteredBranches, safeBranchPage, branchPageSize]);

  const userTotalPages = Math.max(1, Math.ceil(users.length / userPageSize));
  const safeUserPage = Math.min(Math.max(1, userPage), userTotalPages);
  const paginatedUsers = useMemo(() => {
    const start = (safeUserPage - 1) * userPageSize;
    return users.slice(start, start + userPageSize);
  }, [users, safeUserPage, userPageSize]);

  const districtFilterOptions = useMemo(() => {
    const set = new Set<string>(RAJASTHAN_DISTRICTS);
    records.forEach((r) => {
      if (r.district) set.add(r.district);
    });
    branches.forEach((b) => {
      if (b.district) set.add(b.district);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [records, branches]);

  const rboFilterOptions = useMemo(() => {
    const set = new Set<string>();
    records.forEach((r) => {
      const val = r.rbo?.trim();
      if (val) set.add(val);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [records]);

  const allDistrictsSummary = useMemo(() => {
    const map = new Map<
      string,
      { district: string; billCount: number; branchCount: number; taxable: number; gst: number; total: number }
    >();
    for (const d of districtFilterOptions) {
      map.set(d, { district: d, billCount: 0, branchCount: 0, taxable: 0, gst: 0, total: 0 });
    }
    for (const b of branches) {
      const key = b.district || 'Unspecified';
      const entry = map.get(key) ?? {
        district: key,
        billCount: 0,
        branchCount: 0,
        taxable: 0,
        gst: 0,
        total: 0,
      };
      entry.branchCount += 1;
      map.set(key, entry);
    }
    for (const r of records) {
      const key = r.district || 'Unspecified';
      const entry = map.get(key) ?? {
        district: key,
        billCount: 0,
        branchCount: 0,
        taxable: 0,
        gst: 0,
        total: 0,
      };
      entry.billCount += 1;
      entry.taxable += r.taxableValue || 0;
      entry.gst += (r.cgst || 0) + (r.sgst || 0) + (r.igst || 0);
      entry.total += r.totalValue || 0;
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) => a.district.localeCompare(b.district));
  }, [districtFilterOptions, branches, records]);

  const filteredRecords = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = records.filter((r) => {
      const paymentStatus = getPaymentStatus(r);
      if (districtFilter !== 'all' && r.district !== districtFilter) return false;
      if (rboFilter !== 'all' && (r.rbo?.trim() || '') !== rboFilter) return false;
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (paymentStatusFilter !== 'all' && paymentStatus !== paymentStatusFilter) return false;
      if (dateFrom && r.invoiceDate < dateFrom) return false;
      if (dateTo && r.invoiceDate > dateTo) return false;
      if (q) {
        const haystack = [
          r.district,
          r.branchCode,
          r.branchName,
          r.rbo || '',
          r.recipientName || '',
          r.recipientGstin || '',
          r.billNo,
          r.work,
          r.submittedByUsername,
          r.submittedByName,
          paymentStatus,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'invoiceDate_desc') {
        return b.invoiceDate.localeCompare(a.invoiceDate);
      }
      if (sortBy === 'totalValue_desc') {
        return b.totalValue - a.totalValue;
      }
      const aMs = a.createdAt?.toMillis?.() ?? 0;
      const bMs = b.createdAt?.toMillis?.() ?? 0;
      if (bMs !== aMs) return bMs - aMs;
      const dateCmp = (b.invoiceDate || '').localeCompare(a.invoiceDate || '');
      if (dateCmp !== 0) return dateCmp;
      return (b.billNo || '').localeCompare(a.billNo || '');
    });

    return sorted;
  }, [records, search, districtFilter, rboFilter, statusFilter, paymentStatusFilter, dateFrom, dateTo, sortBy]);

  const regTotalPages = Math.max(1, Math.ceil(filteredRecords.length / regPageSize));
  const safeRegPage = Math.min(Math.max(1, regPage), regTotalPages);
  const paginatedRecords = useMemo(() => {
    const start = (safeRegPage - 1) * regPageSize;
    return filteredRecords.slice(start, start + regPageSize);
  }, [filteredRecords, safeRegPage, regPageSize]);

  const selectedRecords = useMemo(
    () => records.filter((r) => selectedRegIds.has(r.id)),
    [records, selectedRegIds]
  );

  const selectedSummary = useMemo(() => {
    let total = 0;
    let paid = 0;
    let remaining = 0;
    for (const r of selectedRecords) {
      const stl = getBillSettlement(r);
      total += r.totalValue || 0;
      paid += stl.paidAmount;
      remaining += stl.remainingAmount;
    }
    const previewBills = selectedRecords
      .slice(0, 5)
      .map((r) => r.billNo || '—')
      .join(', ');
    const billPreview =
      selectedRecords.length > 5
        ? `${previewBills} +${selectedRecords.length - 5} more`
        : previewBills;
    return {
      count: selectedRecords.length,
      total: roundCurrency(total),
      paid: roundCurrency(paid),
      remaining: roundCurrency(remaining),
      billPreview,
    };
  }, [selectedRecords]);

  const pageSelectedCount = useMemo(
    () => paginatedRecords.filter((r) => selectedRegIds.has(r.id)).length,
    [paginatedRecords, selectedRegIds]
  );
  const allPageSelected =
    paginatedRecords.length > 0 && pageSelectedCount === paginatedRecords.length;
  const somePageSelected = pageSelectedCount > 0 && !allPageSelected;
  const allFilteredSelected =
    filteredRecords.length > 0 &&
    filteredRecords.every((r) => selectedRegIds.has(r.id));

  const toggleSelectRecord = (id: string) => {
    setSelectedRegIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleSelectPage = () => {
    setSelectedRegIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const r of paginatedRecords) {
          next.delete(r.id);
        }
      } else {
        for (const r of paginatedRecords) {
          next.add(r.id);
        }
      }
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedRegIds(new Set(filteredRecords.map((r) => r.id)));
  };

  const clearSelection = () => {
    setSelectedRegIds(new Set());
  };

  const kpis = useMemo(() => {
    let taxable = 0;
    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    let total = 0;
    let paidCount = 0;
    let totalPaidAmount = 0;
    let partialCount = 0;
    let pendingCount = 0;
    let totalRemainingAmount = 0;
    for (const r of filteredRecords) {
      const rowTotal = Number(r.totalValue) || 0;
      const settlement = getBillSettlement(r);
      taxable += Number(r.taxableValue) || 0;
      cgst += Number(r.cgst) || 0;
      sgst += Number(r.sgst) || 0;
      igst += Number(r.igst) || 0;
      total += rowTotal;
      totalPaidAmount += settlement.paidAmount;
      totalRemainingAmount += settlement.remainingAmount;
      if (settlement.paymentStatus === 'paid') {
        paidCount += 1;
      } else if (settlement.paymentStatus === 'partial') {
        partialCount += 1;
      } else {
        pendingCount += 1;
      }
    }
    const rCgst = roundCurrency(cgst);
    const rSgst = roundCurrency(sgst);
    const rIgst = roundCurrency(igst);
    return {
      count: filteredRecords.length,
      taxable: roundCurrency(taxable),
      cgst: rCgst,
      sgst: rSgst,
      igst: rIgst,
      totalGst: roundCurrency(rCgst + rSgst + rIgst),
      total: roundCurrency(total),
      paidCount,
      totalPaidAmount: roundCurrency(totalPaidAmount),
      partialCount,
      pendingCount,
      totalRemainingAmount: roundCurrency(totalRemainingAmount),
    };
  }, [filteredRecords]);

  const handleQuickVerify = async (record: RegistrationRecord) => {
    const docPath = `registrations/${record.id}`;
    try {
      await updateDoc(doc(db, 'registrations', record.id), {
        status: 'verified',
        updatedAt: serverTimestamp(),
      });
      setRecords((prev) =>
        prev.map((item) =>
          item.id === record.id ? { ...item, status: 'verified' } : item
        )
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, docPath);
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    }
  };

  const applySettlementPatch = (recordId: string, patch: SettlementPatch) => {
    setRecords((prev) =>
      prev.map((item) =>
        item.id === recordId
          ? {
              ...item,
              paidAmount: patch.paidAmount,
              remainingAmount: patch.remainingAmount,
              paymentStatus: patch.paymentStatus,
              ...(patch.lastPaymentDate ? { lastPaymentDate: patch.lastPaymentDate } : {}),
            }
          : item
      )
    );
  };

  const handlePaymentStatusChange = async (
    record: RegistrationRecord,
    nextStatus: PaymentStatus
  ) => {
    if (nextStatus === 'partial') {
      setSettlementTarget(record);
      return;
    }
    const current = getBillSettlement(record);
    if (current.paymentStatus === nextStatus) return;
    setUpdatingPaymentId(record.id);
    const docPath = `registrations/${record.id}`;
    const today = new Date().toISOString().slice(0, 10);
    const patch: SettlementPatch =
      nextStatus === 'paid'
        ? {
            paidAmount: current.totalValue,
            remainingAmount: 0,
            paymentStatus: 'paid',
            lastPaymentDate: today,
          }
        : {
            paidAmount: 0,
            remainingAmount: current.totalValue,
            paymentStatus: 'pending',
          };
    try {
      await updateDoc(doc(db, 'registrations', record.id), {
        paymentStatus: patch.paymentStatus,
        paidAmount: patch.paidAmount,
        remainingAmount: patch.remainingAmount,
        ...(nextStatus === 'paid' ? { lastPaymentDate: today } : {}),
        updatedAt: serverTimestamp(),
      });
      applySettlementPatch(record.id, patch);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, docPath);
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setUpdatingPaymentId((curr) => (curr === record.id ? null : curr));
    }
  };

  const missingRecipientRecords = useMemo(
    () =>
      records.filter((r) => {
        const name = (r.recipientName || '').trim();
        const gstin = (r.recipientGstin || '').trim();
        return !name || name.toUpperCase() === 'RGB BANK' || !gstin;
      }),
    [records]
  );

  const handleFillDefaultRecipient = async () => {
    if (missingRecipientRecords.length === 0 || bulkFillingRecipient) return;
    setBulkFillingRecipient(true);
    setRegImportFeedback(null);

    try {
      const CHUNK_SIZE = 400;
      const updatedMap = new Map<
        string,
        { recipientName: string; recipientGstin: string }
      >();

      for (let i = 0; i < missingRecipientRecords.length; i += CHUNK_SIZE) {
        const slice = missingRecipientRecords.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const r of slice) {
          const existingName = (r.recipientName || '').trim();
          const nextName =
            !existingName || existingName.toUpperCase() === 'RGB BANK'
              ? DEFAULT_SALE_RECIPIENT_NAME
              : existingName;
          const nextGstin =
            r.recipientGstin?.trim().toUpperCase() ||
            DEFAULT_SALE_RECIPIENT_GSTIN;
          batch.update(doc(db, 'registrations', r.id), {
            recipientName: nextName,
            recipientGstin: nextGstin,
            updatedAt: serverTimestamp(),
          });
          updatedMap.set(r.id, {
            recipientName: nextName,
            recipientGstin: nextGstin,
          });
        }
        await batch.commit();
      }

      setRecords((prev) =>
        prev.map((item) => {
          const patch = updatedMap.get(item.id);
          return patch ? { ...item, ...patch } : item;
        })
      );
      setRegImportFeedback({
        type: 'success',
        message: `Updated ${updatedMap.size} sale invoice${updatedMap.size === 1 ? '' : 's'} with ${DEFAULT_SALE_RECIPIENT_NAME} (${DEFAULT_SALE_RECIPIENT_GSTIN}).`,
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, 'registrations');
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setBulkFillingRecipient(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const docPath = `registrations/${deleteTarget.id}`;
    try {
      const batch = writeBatch(db);
      try {
        const settlementsSnap = await getDocs(
          query(collection(db, `registrations/${deleteTarget.id}/settlements`), limit(50))
        );
        settlementsSnap.docs.forEach((sDoc) => batch.delete(sDoc.ref));
      } catch {
        // Proceed with deleting registration even if no settlements exist
      }
      batch.delete(doc(db, 'registrations', deleteTarget.id));
      if (deleteTarget.billNo?.trim()) {
        batch.delete(doc(db, 'billNumbers', billLockDocId(deleteTarget.billNo)));
      }
      await batch.commit();
      setRecords((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      setSelectedRegIds((prev) => {
        if (!prev.has(deleteTarget.id)) return prev;
        const next = new Set(prev);
        next.delete(deleteTarget.id);
        return next;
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

  const handleConfirmBulkDelete = async () => {
    if (selectedRecords.length === 0 || bulkDeleting) return;
    setBulkDeleting(true);
    setBulkDeleteError(null);
    setRegImportFeedback(null);

    const targets = [...selectedRecords];
    const deletedIds = new Set<string>();

    try {
      if (!adminToken) {
        logoutAdmin();
        return;
      }
      const verifyRes = await fetch('/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
      });
      if (!verifyRes.ok) {
        logoutAdmin();
        return;
      }

      const MAX_OPS_PER_BATCH = 400;
      let batch = writeBatch(db);
      let opCount = 0;
      let pendingIds: string[] = [];
      let pendingBillKeys = new Set<string>();

      const flushBatch = async () => {
        if (opCount === 0) return;
        await batch.commit();
        for (const id of pendingIds) {
          deletedIds.add(id);
        }
        batch = writeBatch(db);
        opCount = 0;
        pendingIds = [];
        pendingBillKeys = new Set<string>();
      };

      for (const rec of targets) {
        let settlementRefs: DocumentReference[] = [];
        try {
          const settlementsSnap = await getDocs(
            query(collection(db, `registrations/${rec.id}/settlements`), limit(50))
          );
          settlementRefs = settlementsSnap.docs.map((sDoc) => sDoc.ref);
        } catch {
          // Proceed deleting the registration even if settlements cannot be read or none exist
        }

        const billKey = rec.billNo?.trim() ? billLockDocId(rec.billNo) : null;
        const needBillLock = billKey !== null && !pendingBillKeys.has(billKey);
        const neededOps = settlementRefs.length + 1 + (needBillLock ? 1 : 0);

        if (opCount > 0 && opCount + neededOps > MAX_OPS_PER_BATCH) {
          await flushBatch();
        }

        for (const sRef of settlementRefs) {
          batch.delete(sRef);
          opCount += 1;
        }
        batch.delete(doc(db, 'registrations', rec.id));
        opCount += 1;

        if (billKey && !pendingBillKeys.has(billKey)) {
          batch.delete(doc(db, 'billNumbers', billKey));
          pendingBillKeys.add(billKey);
          opCount += 1;
        }

        pendingIds.push(rec.id);
      }

      await flushBatch();

      setRecords((prev) => prev.filter((r) => !deletedIds.has(r.id)));
      setSelectedRegIds(new Set());
      setBulkDeleteOpen(false);
      setRegImportFeedback({
        type: 'success',
        message: `Deleted ${deletedIds.size} sale invoice${deletedIds.size === 1 ? '' : 's'} and released their Bill No. locks.`,
      });
    } catch (err) {
      if (deletedIds.size > 0) {
        setRecords((prev) => prev.filter((r) => !deletedIds.has(r.id)));
        setSelectedRegIds((prev) => {
          const next = new Set(prev);
          for (const id of deletedIds) {
            next.delete(id);
          }
          return next;
        });
      }
      let message = 'Unable to delete the selected sale invoices. Please try again.';
      try {
        handleFirestoreError(err, OperationType.DELETE, 'registrations');
      } catch (wrapped) {
        if (wrapped instanceof Error && wrapped.message) {
          message =
            deletedIds.size > 0
              ? `Deleted ${deletedIds.size} of ${targets.length} invoices before an error occurred: ${wrapped.message}`
              : wrapped.message;
        }
      }
      setBulkDeleteError(message);
    } finally {
      setBulkDeleting(false);
    }
  };

  if (!statusLoaded) {
    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="max-w-md mx-auto h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!isAuthenticated) {
    const needsSetup = !envConfigured && !isClaimed;

    return (
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="max-w-md mx-auto bg-white border border-slate-200 rounded-xl p-8">
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
              {needsSetup ? (
                <KeyRound className="w-5 h-5" />
              ) : (
                <Lock className="w-5 h-5" />
              )}
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">
                {needsSetup ? 'First-Run Setup' : 'Protected Ledger'}
              </p>
              <h1 className="text-lg font-semibold text-slate-900">
                {needsSetup
                  ? 'Initialize Admin Credentials'
                  : 'Admin Dashboard Sign-In'}
              </h1>
            </div>
          </div>

          <p className="text-xs text-slate-600 leading-relaxed mb-6">
            {needsSetup
              ? 'Set your administrator username and password once to lock and protect the registration dashboard.'
              : 'Enter your administrator credentials to view, filter, edit, verify, export data, and manage users.'}
          </p>

          <form
            onSubmit={needsSetup ? handleSetupSubmit : handleLoginSubmit}
            className="space-y-4"
            noValidate
          >
            <div>
              <label
                htmlFor="admin-username"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Username
              </label>
              <input
                id="admin-username"
                type="text"
                autoComplete="username"
                value={usernameInput}
                onChange={(e) => {
                  setAuthErrorMsg(null);
                  setUsernameInput(e.target.value);
                }}
                placeholder="Enter username"
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
              />
            </div>

            <div>
              <label
                htmlFor="admin-password"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={needsSetup ? 'new-password' : 'current-password'}
                  value={passwordInput}
                  onChange={(e) => {
                    setAuthErrorMsg(null);
                    setPasswordInput(e.target.value);
                  }}
                  placeholder="Enter password"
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

            {needsSetup && (
              <div>
                <label
                  htmlFor="admin-confirm-password"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Confirm Password
                </label>
                <input
                  id="admin-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPasswordInput}
                  onChange={(e) => {
                    setAuthErrorMsg(null);
                    setConfirmPasswordInput(e.target.value);
                  }}
                  placeholder="Re-enter password"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                />
              </div>
            )}

            {authErrorMsg && (
              <div
                role="alert"
                className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-xs text-red-800"
              >
                <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                <span>{authErrorMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={authSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              {authSubmitting
                ? 'Verifying...'
                : needsSetup
                ? 'Save Credentials & Open Dashboard'
                : 'Sign in to Admin Dashboard'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const sectionMeta: Record<AdminSection, { breadcrumb: string; title: string }> = {
    dashboard: { breadcrumb: 'Dashboard', title: 'Overview Dashboard' },
    registrations: { breadcrumb: 'Sale Invoice', title: 'Sale Invoice' },
    branches: { breadcrumb: 'Branch Codes', title: 'Branch Code Management' },
    purchases: { breadcrumb: 'Purchase Invoice', title: 'Purchase Invoice' },
    suppliers: { breadcrumb: 'Suppliers', title: 'Suppliers Directory' },
    expenses: { breadcrumb: 'Expenses', title: 'Expenses & Approvals' },
    gst_return: { breadcrumb: 'GST Return', title: 'GST Return Filing' },
    business_details: { breadcrumb: 'Business Details', title: 'Business Details' },
    users: { breadcrumb: 'User Management', title: 'User Management' },
  };
  const currentMeta = sectionMeta[section];

  return (
    <div className="w-full flex flex-col lg:flex-row min-h-[calc(100vh-4rem)] bg-slate-50">
      <AdminSidebar
        activeSection={section}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        adminUsername={adminUsername || 'admin'}
        registrationsCount={records.length}
        branchesCount={branches.length}
        suppliersCount={suppliersCount}
        pendingExpensesCount={pendingExpensesCount}
        usersCount={users.length}
        onSelectSection={(next) => setSection(next)}
        onToggleCollapse={handleToggleSidebarCollapse}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onAddInvoice={onNavigateRegister}
        onAddPurchase={() => purchasesRef.current?.openAddModal()}
        onAddSupplier={() => suppliersRef.current?.openAddModal()}
        onAddExpense={() => expensesRef.current?.openAddModal()}
        onLockDashboard={logoutAdmin}
      />

      <div className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6 lg:py-8 space-y-6">
        {/* Contextual Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden mt-1 p-2 text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 shrink-0 cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500 truncate">
                Admin Dashboard / {currentMeta.breadcrumb}
              </p>
              <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 truncate">
                {currentMeta.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {section === 'purchases' ? (
              <button
                type="button"
                onClick={() => purchasesRef.current?.openAddModal()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Purchase
              </button>
            ) : section === 'suppliers' ? (
              <button
                type="button"
                onClick={() => suppliersRef.current?.openAddModal()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Supplier
              </button>
            ) : section === 'expenses' ? (
              <button
                type="button"
                onClick={() => expensesRef.current?.openAddModal()}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Expense
              </button>
            ) : section === 'dashboard' || section === 'gst_return' || section === 'business_details' ? null : (
              <button
                type="button"
                onClick={onNavigateRegister}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                Add Invoice
              </button>
            )}
          </div>
        </div>

      {section === 'dashboard' ? (
        <AdminOverviewDashboard
          adminToken={adminToken}
          salesRecords={records}
          salesLoaded={hasLoaded}
          onUnauthorized={logoutAdmin}
          onRefreshSales={fetchRegistrations}
          onNavigateSection={(next) => setSection(next)}
        />
      ) : section === 'registrations' ? (
        <>
          {regImportFeedback && (
            <div
              role="status"
              className={`px-4 py-3 rounded-xl border flex items-center justify-between gap-3 text-xs ${
                regImportFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              <div className="flex items-center gap-2">
                {regImportFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{regImportFeedback.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setRegImportFeedback(null)}
                aria-label="Dismiss notification"
                className="p-1 rounded hover:bg-black/5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* 4-Column KPI Strip + Payment Status Breakdown */}
          <section
            aria-label="Summary metrics"
            className="bg-white border border-slate-200 rounded-xl overflow-hidden"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
              <div className="p-5">
                <p className="text-xs font-medium text-slate-500">Total Registrations</p>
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
                <p className="text-xs font-medium text-slate-500">
                  Total GST (CGST + SGST + IGST)
                </p>
                <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {formatCurrency(kpis.totalGst)}
                </p>
                <p className="mt-1 text-xs text-slate-500">Combined tax component</p>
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
                  {formatCurrency(kpis.totalPaidAmount)}
                </span>
              </div>
              <div className="px-5 py-3 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-blue-600 shrink-0" />
                  <span className="text-xs font-medium text-slate-700">
                    Partial Settlements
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
                  {formatCurrency(kpis.totalRemainingAmount)}
                </span>
              </div>
            </div>
          </section>

          {/* Filter & Sort Controls */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
              <div className="md:col-span-4 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setRegPage(1);
                  }}
                  placeholder="Search Bill No., Recipient, GSTIN, Branch, RBO, Work..."
                  className="w-full pl-10 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div className="md:col-span-2">
                <select
                  aria-label="Filter by Rajasthan district"
                  value={districtFilter}
                  onChange={(e) => {
                    setDistrictFilter(e.target.value);
                    setRegPage(1);
                  }}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                >
                  <option value="all">All Districts (Rajasthan)</option>
                  {districtFilterOptions.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-4 flex items-center gap-2">
                <DateInput
                  ariaLabel="Invoice date from"
                  value={dateFrom}
                  onChange={(iso) => {
                    setDateFrom(iso);
                    setRegPage(1);
                  }}
                  className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
                <span className="text-xs text-slate-400 shrink-0">to</span>
                <DateInput
                  ariaLabel="Invoice date to"
                  value={dateTo}
                  onChange={(iso) => {
                    setDateTo(iso);
                    setRegPage(1);
                  }}
                  className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
                />
              </div>

              <div className="md:col-span-2 relative">
                <ArrowDownUp className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <select
                  aria-label="Sort registrations"
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value as SortKey);
                    setRegPage(1);
                  }}
                  className="w-full pl-8 pr-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-lg"
                >
                  <option value="createdAt_desc">Newest First</option>
                  <option value="invoiceDate_desc">Invoice Date</option>
                  <option value="totalValue_desc">Highest Value</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                  {(['all', 'submitted', 'verified', 'archived'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => {
                        setStatusFilter(st);
                        setRegPage(1);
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

                <div
                  role="group"
                  aria-label="Filter by bill payment status"
                  className="inline-flex items-center p-1 bg-slate-100 rounded-lg"
                >
                  {(['all', 'pending', 'partial', 'paid'] as const).map((ps) => (
                    <button
                      key={ps}
                      type="button"
                      onClick={() => {
                        setPaymentStatusFilter(ps);
                        setRegPage(1);
                      }}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        paymentStatusFilter === ps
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
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {rboFilterOptions.length > 0 && (
                  <select
                    aria-label="Filter by RBO"
                    value={rboFilter}
                    onChange={(e) => {
                      setRboFilter(e.target.value);
                      setRegPage(1);
                    }}
                    className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                  >
                    <option value="all">All RBOs</option>
                    {rboFilterOptions.map((rbo) => (
                      <option key={rbo} value={rbo}>
                        {rbo}
                      </option>
                    ))}
                  </select>
                )}
                {(search ||
                  districtFilter !== 'all' ||
                  rboFilter !== 'all' ||
                  statusFilter !== 'all' ||
                  paymentStatusFilter !== 'all' ||
                  dateFrom ||
                  dateTo) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setDistrictFilter('all');
                      setRboFilter('all');
                      setStatusFilter('all');
                      setPaymentStatusFilter('all');
                      setDateFrom('');
                      setDateTo('');
                      setRegPage(1);
                    }}
                    className="text-xs font-medium text-blue-700 hover:text-blue-900 cursor-pointer"
                  >
                    Clear filters
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowAllDistricts((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                    showAllDistricts
                      ? 'bg-blue-50 border-blue-300 text-blue-700'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  All Districts ({allDistrictsSummary.length})
                </button>
                <button
                  type="button"
                  onClick={() => void fetchRegistrations()}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                {missingRecipientRecords.length > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleFillDefaultRecipient()}
                    disabled={bulkFillingRecipient}
                    title={`Set empty Recipient Name & GSTIN to ${DEFAULT_SALE_RECIPIENT_NAME} (${DEFAULT_SALE_RECIPIENT_GSTIN})`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-700 bg-white border border-emerald-200 rounded-lg hover:bg-emerald-50 disabled:opacity-50 cursor-pointer"
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    {bulkFillingRecipient
                      ? 'Updating...'
                      : `Set ${DEFAULT_SALE_RECIPIENT_NAME} (${missingRecipientRecords.length})`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (!branchesLoaded) void fetchBranches();
                    setImportModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import CSV
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportRegistrationsToCsv(filteredRecords, 'admin-ses-portal-ledger')
                  }
                  disabled={filteredRecords.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
            </div>
          </section>

          {showAllDistricts && (
            <section
              aria-label="All Districts Summary"
              className="bg-white border border-slate-200 rounded-xl overflow-hidden"
            >
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    All Districts (Rajasthan) — {allDistrictsSummary.length} Districts
                  </h2>
                  <p className="text-xs text-slate-500">
                    Click any district row to filter the ledger. Shows all districts including those with zero entries.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {districtFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDistrictFilter('all');
                        setRegPage(1);
                      }}
                      className="px-2.5 py-1 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
                    >
                      Show All
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowAllDistricts(false)}
                    aria-label="Close all districts panel"
                    className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-md cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <div className="max-h-80 overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
                    <tr>
                      <th className="py-2.5 px-4 whitespace-nowrap">#</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">District</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Branches</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Bills</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Taxable Value</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Total GST</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Total Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                    {allDistrictsSummary.map((row, idx) => {
                      const active = districtFilter === row.district;
                      return (
                        <tr
                          key={row.district}
                          onClick={() => {
                            setDistrictFilter(active ? 'all' : row.district);
                            setRegPage(1);
                          }}
                          className={`cursor-pointer transition-colors ${
                            active ? 'bg-blue-50 text-blue-900' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-2 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {idx + 1}
                          </td>
                          <td className="py-2 px-4 font-medium whitespace-nowrap">
                            {row.district}
                          </td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            {row.branchCount}
                          </td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            {row.billCount}
                          </td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatCurrency(row.taxable)}
                          </td>
                          <td className="py-2 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                            {formatCurrency(row.gst)}
                          </td>
                          <td className="py-2 px-4 text-right font-mono font-semibold tabular-nums whitespace-nowrap">
                            {formatCurrency(row.total)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Master 13-Field Data Grid */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {loading ? (
              <div className="p-6 space-y-3">
                {[0, 1, 2, 3, 4].map((row) => (
                  <div key={row} className="h-10 bg-slate-100 rounded animate-pulse" />
                ))}
              </div>
            ) : filteredRecords.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <h2 className="text-base font-semibold text-slate-900">
                  {records.length === 0
                    ? 'No registration data recorded yet'
                    : 'No records match the current filters'}
                </h2>
                <p className="text-sm text-slate-600 max-w-md mx-auto">
                  {records.length === 0
                    ? 'Submissions from Add Invoice will appear here immediately for review, GST verification, and CSV export.'
                    : 'Clear or adjust your filters to inspect other registration entries.'}
                </p>
                {records.length === 0 && (
                  <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={onNavigateRegister}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors cursor-pointer"
                    >
                      <FilePlus2 className="w-4 h-4" />
                      Add First Invoice
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!branchesLoaded) void fetchBranches();
                        setImportModalOpen(true);
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 transition-colors cursor-pointer"
                    >
                      <Upload className="w-4 h-4" />
                      Import CSV
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <>
                {selectedSummary.count > 0 && (
                  <div
                    role="region"
                    aria-label="Bulk selection actions"
                    className="px-4 py-3 bg-blue-50/80 border-b border-blue-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-blue-950">
                      <span className="font-semibold">
                        {selectedSummary.count} invoice{selectedSummary.count === 1 ? '' : 's'} selected
                      </span>
                      <span className="text-blue-700 font-mono tabular-nums">
                        Total: {formatCurrency(selectedSummary.total)}
                      </span>
                      {!allFilteredSelected && filteredRecords.length > paginatedRecords.length && (
                        <button
                          type="button"
                          onClick={selectAllFiltered}
                          className="font-semibold text-blue-700 hover:text-blue-900 underline cursor-pointer"
                        >
                          Select all {filteredRecords.length} matching invoices
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={clearSelection}
                        className="px-3 py-1.5 font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        Clear
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBulkDeleteError(null);
                          setBulkDeleteOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-white bg-red-700 rounded-lg hover:bg-red-800 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Selected ({selectedSummary.count})
                      </button>
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                        <th className="py-3 pl-3.5 pr-1.5 w-9 whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={allPageSelected}
                            ref={(el) => {
                              if (el) el.indeterminate = somePageSelected;
                            }}
                            onChange={toggleSelectPage}
                            aria-label={
                              allPageSelected
                                ? 'Deselect all invoices on this page'
                                : 'Select all invoices on this page'
                            }
                            className="w-4 h-4 rounded border-slate-300 text-blue-700 accent-blue-700 cursor-pointer align-middle"
                          />
                        </th>
                        <th className="py-3 px-3.5 whitespace-nowrap">#</th>
                        <th className="py-3 px-3.5 whitespace-nowrap">District</th>
                        <th className="py-3 px-3.5 whitespace-nowrap">Branch Code</th>
                        <th className="py-3 px-3.5 whitespace-nowrap">RBO</th>
                        <th className="py-3 px-3.5 whitespace-nowrap">Branch Name</th>
                        <th className="py-3 px-3.5 whitespace-nowrap">Recipient Name</th>
                        <th className="py-3 px-3.5 whitespace-nowrap">GST No.</th>
                        <th className="py-3 px-3.5 whitespace-nowrap">Bill No.</th>
                        <th className="py-3 px-3.5 whitespace-nowrap">Invoice Date</th>
                        <th className="py-3 px-3.5 whitespace-nowrap">Challan Date</th>
                        <th className="py-3 px-3.5 whitespace-nowrap">Work</th>
                        <th className="py-3 px-3.5 text-right whitespace-nowrap">Taxable Value</th>
                        <th className="py-3 px-3.5 text-right whitespace-nowrap">CGST</th>
                        <th className="py-3 px-3.5 text-right whitespace-nowrap">SGST</th>
                        <th className="py-3 px-3.5 text-right whitespace-nowrap">IGST</th>
                        <th className="py-3 px-3.5 text-right whitespace-nowrap">Total Value</th>
                        <th className="py-3 px-3.5 text-right whitespace-nowrap">Paid</th>
                        <th className="py-3 px-3.5 text-right whitespace-nowrap">Remaining</th>
                        <th className="py-3 px-3.5 whitespace-nowrap">Submitted By</th>
                        <th className="py-3 px-3.5 whitespace-nowrap">Status</th>
                        <th className="py-3 px-3.5 whitespace-nowrap">Payment</th>
                        <th className="py-3 px-3.5 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                      {paginatedRecords.map((r, index) => {
                        const isSelected = selectedRegIds.has(r.id);
                        return (
                        <tr
                          key={r.id}
                          className={`transition-colors ${
                            isSelected ? 'bg-blue-50/50 hover:bg-blue-50/70' : 'hover:bg-slate-50/90'
                          }`}
                        >
                          <td className="py-2.5 pl-3.5 pr-1.5 w-9 whitespace-nowrap">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectRecord(r.id)}
                              aria-label={`Select bill ${r.billNo || index + 1}`}
                              className="w-4 h-4 rounded border-slate-300 text-blue-700 accent-blue-700 cursor-pointer align-middle"
                            />
                          </td>
                          <td className="py-2.5 px-3.5 font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {(safeRegPage - 1) * regPageSize + index + 1}
                          </td>
                          <td className="py-2.5 px-3.5 whitespace-nowrap">{r.district}</td>
                          <td className="py-2.5 px-3.5 font-mono whitespace-nowrap">
                            {r.branchCode}
                          </td>
                          <td
                            className="py-2.5 px-3.5 max-w-[140px] truncate"
                            title={r.rbo || ''}
                          >
                            {r.rbo || '—'}
                          </td>
                          <td
                            className="py-2.5 px-3.5 max-w-[160px] truncate"
                            title={r.branchName}
                          >
                            {r.branchName}
                          </td>
                          <td
                            className="py-2.5 px-3.5 max-w-[160px] truncate"
                            title={r.recipientName || ''}
                          >
                            {r.recipientName || '—'}
                          </td>
                          <td
                            className="py-2.5 px-3.5 font-mono whitespace-nowrap"
                            title={r.recipientGstin || ''}
                          >
                            {r.recipientGstin || '—'}
                          </td>
                          <td className="py-2.5 px-3.5 font-mono whitespace-nowrap">
                            {r.billNo}
                          </td>
                          <td className="py-2.5 px-3.5 font-mono tabular-nums whitespace-nowrap">
                            {r.invoiceDate}
                          </td>
                          <td className="py-2.5 px-3.5 font-mono tabular-nums whitespace-nowrap">
                            {r.challanDate}
                          </td>
                          <td
                            className="py-2.5 px-3.5 max-w-[180px] truncate"
                            title={r.work}
                          >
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
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSettlementTarget(r)}
                              title="Manage bill settlement"
                              className="text-emerald-700 hover:underline cursor-pointer"
                            >
                              {formatCurrency(getBillSettlement(r).paidAmount)}
                            </button>
                          </td>
                          <td className="py-2.5 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setSettlementTarget(r)}
                              title="Manage bill settlement"
                              className={`hover:underline cursor-pointer ${
                                getBillSettlement(r).remainingAmount > 0.01
                                  ? 'text-amber-700 font-medium'
                                  : 'text-slate-400'
                              }`}
                            >
                              {formatCurrency(getBillSettlement(r).remainingAmount)}
                            </button>
                          </td>
                          <td className="py-2.5 px-3.5 font-mono whitespace-nowrap text-slate-600">
                            {r.submittedByUsername || 'guest'}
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
                          <td className="py-2.5 px-3.5 whitespace-nowrap">
                            {(() => {
                              const ps = getPaymentStatus(r);
                              const isUpdating = updatingPaymentId === r.id;
                              return (
                                <select
                                  aria-label={`Payment status for Bill No. ${r.billNo}`}
                                  value={ps}
                                  disabled={isUpdating}
                                  onChange={(e) =>
                                    void handlePaymentStatusChange(
                                      r,
                                      e.target.value as PaymentStatus
                                    )
                                  }
                                  className={`px-2 py-1 text-xs font-medium rounded-md border bg-white transition-colors cursor-pointer disabled:opacity-60 focus:outline-none focus:ring-2 ${
                                    ps === 'paid'
                                      ? 'border-emerald-300 text-emerald-700 focus:ring-emerald-100'
                                      : ps === 'partial'
                                      ? 'border-blue-300 text-blue-700 focus:ring-blue-100'
                                      : 'border-amber-300 text-amber-700 focus:ring-amber-100'
                                  }`}
                                >
                                  <option value="pending">Pending</option>
                                  <option value="partial">Partial...</option>
                                  <option value="paid">Paid</option>
                                </select>
                              );
                            })()}
                          </td>
                          <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setSettlementTarget(r)}
                                title="Settle bill / record payment"
                                className="p-1.5 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded transition-colors cursor-pointer"
                              >
                                <IndianRupee className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setModalState({ record: r, mode: 'view' })}
                                title="Inspect record"
                                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setModalState({ record: r, mode: 'edit' })}
                                title="Edit record"
                                className="p-1.5 text-blue-700 hover:text-blue-900 hover:bg-blue-50 rounded transition-colors cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              {r.status === 'submitted' && (
                                <button
                                  type="button"
                                  onClick={() => void handleQuickVerify(r)}
                                  title="Mark as verified"
                                  className="p-1.5 text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 rounded transition-colors cursor-pointer"
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(r)}
                                title="Delete record"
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
                        <td colSpan={12} className="py-3 px-3.5 whitespace-nowrap">
                          Total ({kpis.count} invoice{kpis.count === 1 ? '' : 's'})
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(kpis.taxable)}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(kpis.cgst)}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(kpis.sgst)}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                          {formatCurrency(kpis.igst)}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap text-blue-700">
                          {formatCurrency(kpis.total)}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap text-emerald-700">
                          {formatCurrency(kpis.totalPaidAmount)}
                        </td>
                        <td className="py-3 px-3.5 text-right font-mono tabular-nums whitespace-nowrap text-amber-700">
                          {formatCurrency(kpis.totalRemainingAmount)}
                        </td>
                        <td colSpan={4} />
                      </tr>
                    </tfoot>
                  </table>
                </div>

                <TablePagination
                  currentPage={safeRegPage}
                  totalItems={filteredRecords.length}
                  pageSize={regPageSize}
                  pageSizeOptions={[10, 25, 50, 100]}
                  itemLabel="bills"
                  onPageChange={setRegPage}
                  onPageSizeChange={setRegPageSize}
                  hasMoreFromServer={false}
                />
              </>
            )}
          </section>
        </>
      ) : section === 'purchases' ? (
        <AdminPurchasesSection
          ref={purchasesRef}
          adminToken={adminToken}
          adminUsername={adminUsername || 'admin'}
          onUnauthorized={logoutAdmin}
        />
      ) : section === 'suppliers' ? (
        <AdminSuppliersSection
          ref={suppliersRef}
          adminToken={adminToken}
          adminUsername={adminUsername || 'admin'}
          onUnauthorized={logoutAdmin}
          onCountChange={setSuppliersCount}
        />
      ) : section === 'expenses' ? (
        <AdminExpensesSection
          ref={expensesRef}
          adminToken={adminToken}
          adminUsername={adminUsername || 'admin'}
          onUnauthorized={logoutAdmin}
          onPendingCountChange={setPendingExpensesCount}
        />
      ) : section === 'gst_return' ? (
        <AdminGstReturnSection
          adminToken={adminToken}
          adminUsername={adminUsername || 'admin'}
          businessDetails={businessDetails}
          businessDetailsLoaded={businessDetailsLoaded}
          onUnauthorized={logoutAdmin}
          onBusinessDetailsSaved={(saved) => {
            setBusinessDetails(saved);
            setBusinessDetailsLoaded(true);
          }}
          onOpenBusinessDetails={() => setSection('business_details')}
        />
      ) : section === 'business_details' ? (
        <AdminBusinessDetailsSection
          adminToken={adminToken}
          adminUsername={adminUsername || 'admin'}
          initialRecord={businessDetails}
          initialLoaded={businessDetailsLoaded}
          onUnauthorized={logoutAdmin}
          onSaved={(saved) => {
            setBusinessDetails(saved);
            setBusinessDetailsLoaded(true);
          }}
          onOpenGstReturn={() => setSection('gst_return')}
        />
      ) : section === 'branches' ? (
        /* Branch Code Management Panel */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Add / Edit Branch Form */}
          <form
            onSubmit={handleSaveBranch}
            noValidate
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    {editingBranch ? `Edit Branch · ${editingBranch.branchCode}` : 'Add Branch Code'}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Map Branch Code to Branch Name, District, and RBO for auto-fill on Add Invoice.
                  </p>
                </div>
              </div>
              {editingBranch && (
                <button
                  type="button"
                  onClick={() => {
                    setBranchFeedback(null);
                    resetBranchForm();
                  }}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 whitespace-nowrap cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="mgmt-branch-code"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Branch Code <span className="text-red-600">*</span>
                </label>
                <input
                  id="mgmt-branch-code"
                  type="text"
                  value={branchCodeInput}
                  onChange={(e) => {
                    setBranchFeedback(null);
                    setBranchCodeInput(e.target.value.toUpperCase());
                  }}
                  maxLength={FIELD_CONSTRAINTS.branchCode.maxLength}
                  placeholder="e.g. RJ-104"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label
                  htmlFor="mgmt-branch-name"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Branch Name <span className="text-red-600">*</span>
                </label>
                <input
                  id="mgmt-branch-name"
                  type="text"
                  value={branchNameInput}
                  onChange={(e) => {
                    setBranchFeedback(null);
                    setBranchNameInput(e.target.value);
                  }}
                  maxLength={FIELD_CONSTRAINTS.branchName.maxLength}
                  placeholder="e.g. MI Road Main Branch"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label
                  htmlFor="mgmt-branch-district"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  District (Rajasthan) <span className="text-red-600">*</span>
                </label>
                <DistrictCombobox
                  id="mgmt-branch-district"
                  value={branchDistrictInput}
                  onChange={(d) => {
                    setBranchFeedback(null);
                    setBranchDistrictInput(d);
                  }}
                  placeholder="Search Rajasthan district..."
                />
              </div>

              <div>
                <label
                  htmlFor="mgmt-branch-rbo"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  RBO
                </label>
                <DistrictCombobox
                  id="mgmt-branch-rbo"
                  value={branchRboInput}
                  onChange={(rbo) => {
                    setBranchFeedback(null);
                    setBranchRboInput(rbo);
                  }}
                  placeholder="Select RBO district..."
                />
              </div>
            </div>

            {branchFeedback && (
              <div
                role="status"
                className={`px-3.5 py-2.5 rounded-lg border flex items-center gap-2 text-xs ${
                  branchFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {branchFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{branchFeedback.message}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={savingBranch}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Building2 className="w-4 h-4" />
              {savingBranch
                ? 'Saving...'
                : editingBranch
                ? 'Update Branch Code'
                : 'Add Branch Code'}
            </button>
          </form>

          {/* Branch Code Directory */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Managed Branch Codes ({branches.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Entering any saved Branch Code on Add Invoice auto-fills Branch Name and District.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void fetchBranches()}
                disabled={branchesLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 self-start sm:self-auto cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${branchesLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            <div className="px-6 py-3 border-b border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={branchSearch}
                  onChange={(e) => {
                    setBranchSearch(e.target.value);
                    setBranchPage(1);
                  }}
                  placeholder="Filter by Branch Code, Name, District, or RBO..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700"
                />
              </div>
              <select
                aria-label="Filter branches by Rajasthan district"
                value={branchDistrictFilter}
                onChange={(e) => {
                  setBranchDistrictFilter(e.target.value);
                  setBranchPage(1);
                }}
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 sm:w-48"
              >
                <option value="all">All Districts (Rajasthan)</option>
                {districtFilterOptions.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            {branchesError && (
              <div className="m-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                {branchesError}
              </div>
            )}

            {branchesLoading && !branchesLoaded ? (
              <div className="p-6 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
                ))}
              </div>
            ) : filteredBranches.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-medium text-slate-900">
                  {branches.length === 0
                    ? 'No branch codes added yet'
                    : 'No matching branch codes found'}
                </p>
                <p className="text-xs text-slate-500">
                  {branches.length === 0
                    ? 'Add Branch Codes on the left so operators get instant Branch Name and District auto-fill.'
                    : 'Try clearing or adjusting your search query.'}
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                        <th className="py-3 px-4 whitespace-nowrap">#</th>
                        <th className="py-3 px-4 whitespace-nowrap">Branch Code</th>
                        <th className="py-3 px-4 whitespace-nowrap">Branch Name</th>
                        <th className="py-3 px-4 whitespace-nowrap">District</th>
                        <th className="py-3 px-4 whitespace-nowrap">RBO</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                      {paginatedBranches.map((b, idx) => (
                        <tr key={b.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {(safeBranchPage - 1) * branchPageSize + idx + 1}
                          </td>
                          <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {b.branchCode}
                          </td>
                          <td className="py-2.5 px-4 max-w-[220px] truncate" title={b.branchName}>
                            {b.branchName}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">{b.district}</td>
                          <td className="py-2.5 px-4 max-w-[160px] truncate" title={b.rbo || ''}>
                            {b.rbo || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setBranchFeedback(null);
                                  setEditingBranch(b);
                                  setBranchCodeInput(b.branchCode);
                                  setBranchNameInput(b.branchName);
                                  setBranchDistrictInput(b.district);
                                  setBranchRboInput(b.rbo || '');
                                }}
                                title="Edit branch"
                                className="p-1.5 text-blue-700 hover:text-blue-900 hover:bg-blue-50 rounded transition-colors cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteBranchTarget(b)}
                                title="Delete branch"
                                className="p-1.5 text-red-700 hover:text-red-900 hover:bg-red-50 rounded transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  currentPage={safeBranchPage}
                  totalItems={filteredBranches.length}
                  pageSize={branchPageSize}
                  pageSizeOptions={[10, 25, 50]}
                  itemLabel="branches"
                  onPageChange={setBranchPage}
                  onPageSizeChange={setBranchPageSize}
                />
              </>
            )}
          </section>
        </div>
      ) : (
        /* User Management Panel */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Add User Form */}
          <form
            onSubmit={handleCreateUser}
            noValidate
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <UserPlus className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Add New User Account
                </h2>
                <p className="text-xs text-slate-500">
                  Create login credentials for branch operators to submit and view their data.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="new-user-username"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Username <span className="text-red-600">*</span>
                </label>
                <input
                  id="new-user-username"
                  type="text"
                  value={newUserUsername}
                  onChange={(e) => {
                    setCreateUserFeedback(null);
                    setNewUserUsername(e.target.value);
                  }}
                  placeholder="e.g. ramesh.jaipur"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label
                  htmlFor="new-user-name"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Full Name <span className="text-red-600">*</span>
                </label>
                <input
                  id="new-user-name"
                  type="text"
                  value={newUserDisplayName}
                  onChange={(e) => {
                    setCreateUserFeedback(null);
                    setNewUserDisplayName(e.target.value);
                  }}
                  placeholder="e.g. Ramesh Sharma"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                />
              </div>

              <div>
                <label
                  htmlFor="new-user-password"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Password <span className="text-red-600">*</span>
                </label>
                <div className="relative">
                  <input
                    id="new-user-password"
                    type={showNewUserPass ? 'text' : 'password'}
                    value={newUserPassword}
                    onChange={(e) => {
                      setCreateUserFeedback(null);
                      setNewUserPassword(e.target.value);
                    }}
                    placeholder="Minimum 6 characters"
                    className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewUserPass((p) => !p)}
                    aria-label={showNewUserPass ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    {showNewUserPass ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="new-user-district"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Assigned District (Rajasthan)
                </label>
                <DistrictCombobox
                  id="new-user-district"
                  value={newUserDistrict}
                  onChange={(d) => setNewUserDistrict(d)}
                  placeholder="Optional default district..."
                />
              </div>

              <div>
                <label
                  htmlFor="new-user-branch"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  Default Branch Code
                </label>
                <input
                  id="new-user-branch"
                  type="text"
                  value={newUserBranchCode}
                  onChange={(e) => setNewUserBranchCode(e.target.value)}
                  placeholder="Optional e.g. RJ-101"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>

            {createUserFeedback && (
              <div
                role="status"
                className={`px-3.5 py-2.5 rounded-lg border flex items-center gap-2 text-xs ${
                  createUserFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {createUserFeedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{createUserFeedback.message}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={creatingUser}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              {creatingUser ? 'Creating User...' : 'Add User'}
            </button>
          </form>

          {/* Users Directory */}
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Registered Users ({users.length})
                </h2>
                <p className="text-xs text-slate-500">
                  Users created here can log in via User Login and view their submissions in User Dashboard.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void fetchUsers()}
                disabled={usersLoading}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${usersLoading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {usersError && (
              <div className="m-4 px-4 py-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800">
                {usersError}
              </div>
            )}

            {usersLoading && !usersLoaded ? (
              <div className="p-6 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-10 bg-slate-100 rounded animate-pulse" />
                ))}
              </div>
            ) : users.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <p className="text-sm font-medium text-slate-900">No user accounts added yet</p>
                <p className="text-xs text-slate-500">
                  Use the Add New User form on the left to create credentials for branch staff.
                </p>
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700">
                        <th className="py-3 px-4 whitespace-nowrap">Username</th>
                        <th className="py-3 px-4 whitespace-nowrap">Full Name</th>
                        <th className="py-3 px-4 whitespace-nowrap">District</th>
                        <th className="py-3 px-4 whitespace-nowrap">Branch</th>
                        <th className="py-3 px-4 whitespace-nowrap">Status</th>
                        <th className="py-3 px-4 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs text-slate-700">
                      {paginatedUsers.map((u) => (
                        <tr key={u.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-2.5 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                            {u.username}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap">{u.displayName}</td>
                          <td className="py-2.5 px-4 whitespace-nowrap">
                            {u.district || '—'}
                          </td>
                          <td className="py-2.5 px-4 font-mono whitespace-nowrap">
                            {u.branchCode || '—'}
                          </td>
                          <td className="py-2.5 px-4 whitespace-nowrap font-medium">
                            <span
                              className={
                                u.active ? 'text-emerald-700' : 'text-slate-500'
                              }
                            >
                              {u.active ? 'Active' : 'Inactive'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleToggleUserActive(u)}
                                title={u.active ? 'Deactivate user' : 'Activate user'}
                                className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                              >
                                {u.active ? (
                                  <UserX className="w-4 h-4" />
                                ) : (
                                  <UserCheck className="w-4 h-4 text-emerald-700" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setResetPassTarget(u);
                                  setResetPassValue('');
                                  setResetPassError(null);
                                }}
                                title="Reset password"
                                className="p-1.5 text-blue-700 hover:text-blue-900 hover:bg-blue-50 rounded transition-colors cursor-pointer"
                              >
                                <KeyRound className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteUserTarget(u)}
                                title="Delete user"
                                className="p-1.5 text-red-700 hover:text-red-900 hover:bg-red-50 rounded transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePagination
                  currentPage={safeUserPage}
                  totalItems={users.length}
                  pageSize={userPageSize}
                  pageSizeOptions={[10, 25, 50]}
                  itemLabel="users"
                  onPageChange={setUserPage}
                  onPageSizeChange={setUserPageSize}
                />
              </>
            )}
          </section>
        </div>
      )}
      </div>

      {/* Registration Detail / Edit Modal */}
      {modalState && (
        <RegistrationModal
          record={modalState.record}
          mode={modalState.mode}
          canChangeStatus={true}
          onClose={() => setModalState(null)}
          onSaved={() => void fetchRegistrations()}
        />
      )}

      {/* Bill Settlement Modal */}
      {settlementTarget && (
        <BillSettlementModal
          record={settlementTarget}
          canEdit={true}
          recordedBy={adminUsername || 'admin'}
          onClose={() => setSettlementTarget(null)}
          onSettled={applySettlementPatch}
        />
      )}

      {/* Registration Delete Confirmation */}
      <DeleteConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete bill entry?"
        description="Are you sure you want to permanently remove this bill from the ledger?"
        details={
          deleteTarget
            ? (() => {
                const stl = getBillSettlement(deleteTarget);
                return [
                  { label: 'Bill No.', value: deleteTarget.billNo, mono: true },
                  { label: 'Branch', value: `${deleteTarget.branchCode} · ${deleteTarget.branchName}` },
                  { label: 'District', value: deleteTarget.district },
                  ...(deleteTarget.rbo ? [{ label: 'RBO', value: deleteTarget.rbo }] : []),
                  { label: 'Total Value', value: formatCurrency(deleteTarget.totalValue), mono: true },
                  { label: 'Paid', value: formatCurrency(stl.paidAmount), mono: true },
                  { label: 'Remaining', value: formatCurrency(stl.remainingAmount), mono: true },
                  {
                    label: 'Payment Status',
                    value:
                      stl.paymentStatus === 'paid'
                        ? 'Paid'
                        : stl.paymentStatus === 'partial'
                        ? 'Partial'
                        : 'Pending',
                  },
                ];
              })()
            : []
        }
        warningNote="This permanently deletes the invoice, its settlement history, and releases its Bill No. lock. This action cannot be undone."
        confirmLabel="Delete Bill"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />

      {/* Bulk Registration Delete Confirmation */}
      <DeleteConfirmDialog
        open={bulkDeleteOpen}
        title={`Delete ${selectedSummary.count} sale invoice${selectedSummary.count === 1 ? '' : 's'}?`}
        description={`Are you sure you want to permanently remove ${selectedSummary.count} selected bill${selectedSummary.count === 1 ? '' : 's'} from the ledger?`}
        details={[
          { label: 'Selected Invoices', value: String(selectedSummary.count), mono: true },
          ...(selectedSummary.billPreview
            ? [{ label: 'Bill Nos.', value: selectedSummary.billPreview, mono: true }]
            : []),
          { label: 'Total Value', value: formatCurrency(selectedSummary.total), mono: true },
          { label: 'Total Paid', value: formatCurrency(selectedSummary.paid), mono: true },
          { label: 'Total Remaining', value: formatCurrency(selectedSummary.remaining), mono: true },
        ]}
        warningNote="This permanently deletes all selected invoices, their settlement histories, and releases their Bill No. locks. This action cannot be undone."
        confirmLabel={`Delete ${selectedSummary.count} Bill${selectedSummary.count === 1 ? '' : 's'}`}
        loading={bulkDeleting}
        errorMessage={bulkDeleteError}
        onCancel={() => {
          if (!bulkDeleting) {
            setBulkDeleteOpen(false);
            setBulkDeleteError(null);
          }
        }}
        onConfirm={() => void handleConfirmBulkDelete()}
      />

      {/* Reset User Password Modal */}
      {resetPassTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
        >
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Reset Password · {resetPassTarget.username}
              </h2>
              <button
                type="button"
                onClick={() => setResetPassTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleResetUserPassword} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  New Password
                </label>
                <input
                  type="password"
                  value={resetPassValue}
                  onChange={(e) => {
                    setResetPassError(null);
                    setResetPassValue(e.target.value);
                  }}
                  placeholder="Minimum 6 characters"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              {resetPassError && (
                <p className="text-xs text-red-700">{resetPassError}</p>
              )}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setResetPassTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resettingPass}
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {resettingPass ? 'Saving...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete User Confirmation */}
      <DeleteConfirmDialog
        open={Boolean(deleteUserTarget)}
        title="Delete user account?"
        description="Are you sure you want to remove this operator account? They will no longer be able to sign in."
        details={
          deleteUserTarget
            ? [
                { label: 'Username', value: deleteUserTarget.username, mono: true },
                { label: 'Full Name', value: deleteUserTarget.displayName },
                ...(deleteUserTarget.district
                  ? [{ label: 'District', value: deleteUserTarget.district }]
                  : []),
                ...(deleteUserTarget.branchCode
                  ? [{ label: 'Default Branch', value: deleteUserTarget.branchCode, mono: true }]
                  : []),
              ]
            : []
        }
        warningNote="Previously submitted bills under this user remain in the ledger. This action cannot be undone."
        confirmLabel="Delete User"
        loading={deletingUser}
        errorMessage={deleteUserError}
        onCancel={() => {
          setDeleteUserError(null);
          setDeleteUserTarget(null);
        }}
        onConfirm={() => void handleConfirmDeleteUser()}
      />

      {/* Delete Branch Confirmation */}
      <DeleteConfirmDialog
        open={Boolean(deleteBranchTarget)}
        title="Delete branch code?"
        description="Are you sure you want to remove this branch mapping from the directory?"
        details={
          deleteBranchTarget
            ? [
                { label: 'Branch Code', value: deleteBranchTarget.branchCode, mono: true },
                { label: 'Branch Name', value: deleteBranchTarget.branchName },
                { label: 'District', value: deleteBranchTarget.district },
                ...(deleteBranchTarget.rbo
                  ? [{ label: 'RBO', value: deleteBranchTarget.rbo }]
                  : []),
              ]
            : []
        }
        warningNote="Existing bills and invoices will not be affected. This action cannot be undone."
        confirmLabel="Delete Branch"
        loading={deletingBranch}
        onCancel={() => setDeleteBranchTarget(null)}
        onConfirm={() => void handleConfirmDeleteBranch()}
      />

      {/* Bulk Registration Bill CSV Import */}
      <RegistrationImportModal
        open={importModalOpen}
        adminToken={adminToken}
        adminUsername={adminUsername || 'admin'}
        existingBillNos={records.map((r) => r.billNo)}
        branches={branches}
        onClose={() => setImportModalOpen(false)}
        onUnauthorized={logoutAdmin}
        onImported={(importedCount, skippedCount) => {
          setRegImportFeedback({
            type: 'success',
            message:
              skippedCount > 0
                ? `Imported ${importedCount} registration bill${importedCount === 1 ? '' : 's'} (${skippedCount} skipped as duplicate or invalid).`
                : `Imported ${importedCount} registration bill${importedCount === 1 ? '' : 's'} successfully.`,
          });
          setRegPage(1);
          void fetchRegistrations();
        }}
      />
    </div>
  );
}
