'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import type { AppUserProfile } from '@/lib/registrationSchema';

interface AdminAuthContextValue {
  // Admin session
  adminToken: string | null;
  adminUsername: string | null;
  isAuthenticated: boolean;
  envConfigured: boolean;
  isClaimed: boolean;
  statusLoaded: boolean;
  loginAdmin: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  setupAdmin: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  changeAdminPassword: (
    currentPassword: string,
    newPassword: string,
    confirmPassword: string
  ) => Promise<{ ok: boolean; error?: string }>;
  logoutAdmin: () => void;
  refreshStatus: () => Promise<void>;

  // User session
  userToken: string | null;
  currentUser: AppUserProfile | null;
  isUserAuthenticated: boolean;
  loginUser: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  logoutUser: () => void;
}

const AdminAuthContext = createContext<AdminAuthContextValue | undefined>(undefined);

export function AdminAuthProvider({ children }: { children: React.ReactNode }) {
  // Admin state (in-memory only)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminUsername, setAdminUsername] = useState<string | null>(null);
  const [envConfigured, setEnvConfigured] = useState(false);
  const [isClaimed, setIsClaimed] = useState(false);
  const [statusLoaded, setStatusLoaded] = useState(false);

  // User state (in-memory only)
  const [userToken, setUserToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AppUserProfile | null>(null);

  const refreshStatus = useCallback(async () => {
    try {
      const headers: Record<string, string> = {};
      if (adminToken) {
        headers.Authorization = `Bearer ${adminToken}`;
      }
      const res = await fetch('/api/admin/status', {
        method: 'GET',
        headers,
        cache: 'no-store',
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        envConfigured: boolean;
        isClaimed: boolean;
        authenticated: boolean;
        username: string | null;
      };
      setEnvConfigured(Boolean(data.envConfigured));
      setIsClaimed(Boolean(data.isClaimed));
      if (!data.authenticated && adminToken) {
        setAdminToken(null);
        setAdminUsername(null);
      }
    } catch {
      // Network retry handled on next action
    } finally {
      setStatusLoaded(true);
    }
  }, [adminToken]);

  useEffect(() => {
    let active = true;
    fetch('/api/admin/status', { method: 'GET', cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        setEnvConfigured(Boolean(data.envConfigured));
        setIsClaimed(Boolean(data.isClaimed));
      })
      .catch(() => {})
      .finally(() => {
        if (active) setStatusLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const loginAdmin = useCallback(
    async (username: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/admin/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });
        const data = (await res.json()) as {
          token?: string;
          username?: string;
          error?: string;
        };
        if (!res.ok || !data.token) {
          return { ok: false, error: data.error || 'Authentication failed.' };
        }
        setAdminToken(data.token);
        setAdminUsername(data.username || username.trim());
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
      }
    },
    []
  );

  const setupAdmin = useCallback(
    async (username: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/admin/setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });
        const data = (await res.json()) as {
          token?: string;
          username?: string;
          error?: string;
        };
        if (!res.ok || !data.token) {
          return { ok: false, error: data.error || 'Setup failed.' };
        }
        setIsClaimed(true);
        setAdminToken(data.token);
        setAdminUsername(data.username || username.trim());
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
      }
    },
    []
  );

  const changeAdminPassword = useCallback(
    async (
      currentPassword: string,
      newPassword: string,
      confirmPassword: string
    ): Promise<{ ok: boolean; error?: string }> => {
      if (!adminToken) {
        return { ok: false, error: 'You must be signed in as Admin to change the password.' };
      }
      try {
        const res = await fetch('/api/admin/change-password', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
        });
        if (res.status === 401) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          if (data.error === 'Unauthorized') {
            setAdminToken(null);
            setAdminUsername(null);
            return {
              ok: false,
              error: 'Your admin session has expired. Please sign in again.',
            };
          }
          return {
            ok: false,
            error: data.error || 'Current password is incorrect.',
          };
        }
        const data = (await res.json()) as {
          token?: string;
          username?: string;
          error?: string;
        };
        if (!res.ok || !data.token) {
          return { ok: false, error: data.error || 'Unable to change admin password.' };
        }
        setAdminToken(data.token);
        if (data.username) {
          setAdminUsername(data.username);
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
      }
    },
    [adminToken]
  );

  const logoutAdmin = useCallback(() => {
    setAdminToken(null);
    setAdminUsername(null);
  }, []);

  const loginUser = useCallback(
    async (username: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      try {
        const res = await fetch('/api/user/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password }),
        });
        const data = (await res.json()) as {
          token?: string;
          user?: AppUserProfile;
          error?: string;
        };
        if (!res.ok || !data.token || !data.user) {
          return { ok: false, error: data.error || 'User authentication failed.' };
        }
        setUserToken(data.token);
        setCurrentUser(data.user);
        return { ok: true };
      } catch {
        return { ok: false, error: 'Unable to reach authentication server.' };
      }
    },
    []
  );

  const logoutUser = useCallback(() => {
    setUserToken(null);
    setCurrentUser(null);
  }, []);

  return (
    <AdminAuthContext.Provider
      value={{
        adminToken,
        adminUsername,
        isAuthenticated: Boolean(adminToken),
        envConfigured,
        isClaimed,
        statusLoaded,
        loginAdmin,
        setupAdmin,
        changeAdminPassword,
        logoutAdmin,
        refreshStatus,
        userToken,
        currentUser,
        isUserAuthenticated: Boolean(userToken && currentUser),
        loginUser,
        logoutUser,
      }}
    >
      <ErrorBoundary>{children}</ErrorBoundary>
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth(): AdminAuthContextValue {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) {
    throw new Error('useAdminAuth must be used inside AdminAuthProvider.');
  }
  return ctx;
}
