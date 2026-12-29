'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Eye,
  EyeOff,
  FilePlus2,
  KeyRound,
  Lock,
  LogIn,
  LogOut,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { motion } from 'motion/react';
import { useAdminAuth } from '@/components/AdminAuthProvider';

interface LoginPortalProps {
  onUserSignedIn: () => void;
  onAdminSignedIn: () => void;
  onOpenRegister: () => void;
  onOpenUserDashboard: () => void;
  onOpenAdminDashboard: () => void;
}

type LoginSide = 'user' | 'admin';

export function LoginPortal({
  onUserSignedIn,
  onAdminSignedIn,
  onOpenRegister,
  onOpenUserDashboard,
  onOpenAdminDashboard,
}: LoginPortalProps) {
  const {
    // User auth
    currentUser,
    isUserAuthenticated,
    loginUser,
    logoutUser,
    // Admin auth
    adminUsername,
    isAuthenticated: isAdminAuthenticated,
    envConfigured,
    isClaimed,
    statusLoaded,
    loginAdmin,
    setupAdmin,
    logoutAdmin,
  } = useAdminAuth();

  // Flip box active side
  const [activeSide, setActiveSide] = useState<LoginSide>('user');
  const isAdminSide = activeSide === 'admin';

  // User login form state
  const [userUsername, setUserUsername] = useState('');
  const [userPassword, setUserPassword] = useState('');
  const [showUserPass, setShowUserPass] = useState(false);
  const [userLoading, setUserLoading] = useState(false);
  const [userError, setUserError] = useState<string | null>(null);

  // Admin login / setup form state
  const [adminUser, setAdminUser] = useState('');
  const [adminPass, setAdminPass] = useState('');
  const [adminConfirmPass, setAdminConfirmPass] = useState('');
  const [showAdminPass, setShowAdminPass] = useState(false);
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminError, setAdminError] = useState<string | null>(null);

  const needsAdminSetup = !envConfigured && !isClaimed;

  const flipTo = (side: LoginSide) => {
    setActiveSide(side);
  };

  const handleUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserError(null);
    if (!userUsername.trim() || !userPassword) {
      setUserError('Enter both username and password.');
      return;
    }
    setUserLoading(true);
    const res = await loginUser(userUsername.trim(), userPassword);
    setUserLoading(false);
    if (!res.ok) {
      setUserError(res.error || 'Invalid username or password.');
      return;
    }
    setUserPassword('');
    onUserSignedIn();
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminError(null);
    const trimmedUser = adminUser.trim();

    if (!trimmedUser || !adminPass) {
      setAdminError('Enter both administrator username and password.');
      return;
    }

    if (needsAdminSetup) {
      if (adminPass.length < 8) {
        setAdminError('Password must be at least 8 characters long.');
        return;
      }
      if (adminPass !== adminConfirmPass) {
        setAdminError('Password and confirmation do not match.');
        return;
      }
      setAdminLoading(true);
      const res = await setupAdmin(trimmedUser, adminPass);
      setAdminLoading(false);
      if (!res.ok) {
        setAdminError(res.error || 'Unable to save administrator credentials.');
        return;
      }
      setAdminPass('');
      setAdminConfirmPass('');
      onAdminSignedIn();
      return;
    }

    setAdminLoading(true);
    const res = await loginAdmin(trimmedUser, adminPass);
    setAdminLoading(false);
    if (!res.ok) {
      setAdminError(res.error || 'Invalid administrator username or password.');
      return;
    }
    setAdminPass('');
    onAdminSignedIn();
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <div className="max-w-md mx-auto">
        {/* Portal Header */}
        <div className="text-center mb-6">
          <p className="text-xs font-medium text-slate-500">
            Rajasthan Branch Billing &amp; GST Portal
          </p>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Sign in to SES Portal
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Flip the card to switch between User and Admin login.
          </p>
        </div>

        {/* Segmented Flip Switcher */}
        <div
          role="tablist"
          aria-label="Choose login type"
          className="mb-5 p-1 bg-slate-200/80 rounded-xl grid grid-cols-2 gap-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!isAdminSide}
            onClick={() => flipTo('user')}
            className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              !isAdminSide
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" />
            User Login
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={isAdminSide}
            onClick={() => flipTo('admin')}
            className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
              isAdminSide
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Admin Login
          </button>
        </div>

        {/* 3D Flip Box Container (grid stacking keeps dynamic height with zero clipping) */}
        <div className="perspective-[1200px]">
          <motion.div
            animate={{ rotateY: isAdminSide ? 180 : 0 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="grid transform-3d"
          >
            {/* Front Face: User Login */}
            <section
              aria-labelledby="portal-user-heading"
              aria-hidden={isAdminSide}
              className={`col-start-1 row-start-1 backface-hidden [-webkit-backface-visibility:hidden] bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden flex flex-col justify-between ${
                isAdminSide ? 'pointer-events-none select-none' : ''
              }`}
            >
              <div className="h-1.5 bg-blue-700" />
              <div className="p-6 sm:p-7 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                        {isUserAuthenticated ? (
                          <UserCheck className="w-5 h-5" />
                        ) : (
                          <LogIn className="w-5 h-5" />
                        )}
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-500">Branch Operator</p>
                        <h2
                          id="portal-user-heading"
                          className="text-lg font-semibold text-slate-900"
                        >
                          User Login
                        </h2>
                      </div>
                    </div>
                  </div>

                  {isUserAuthenticated && currentUser ? (
                    <div className="space-y-4">
                      <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                        <p className="text-xs text-slate-500">Active User Session</p>
                        <p className="text-sm font-semibold text-slate-900">
                          {currentUser.displayName}
                        </p>
                        <p className="text-xs font-mono text-slate-600">
                          @{currentUser.username}
                          {currentUser.district ? ` · ${currentUser.district}` : ''}
                          {currentUser.branchCode ? ` · ${currentUser.branchCode}` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          tabIndex={isAdminSide ? -1 : undefined}
                          onClick={onOpenUserDashboard}
                          className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4" />
                          User Dashboard
                        </button>
                        <button
                          type="button"
                          tabIndex={isAdminSide ? -1 : undefined}
                          onClick={onOpenRegister}
                          className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <FilePlus2 className="w-4 h-4" />
                          Add Invoice
                        </button>
                        <button
                          type="button"
                          tabIndex={isAdminSide ? -1 : undefined}
                          onClick={logoutUser}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <LogOut className="w-4 h-4" />
                          Sign out
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-xs text-slate-600 leading-relaxed mb-5">
                        Sign in with the user credentials created by your administrator to view and manage your submitted registrations.
                      </p>

                      <form onSubmit={handleUserSubmit} className="space-y-4" noValidate>
                        <div>
                          <label
                            htmlFor="portal-user-username"
                            className="block text-xs font-medium text-slate-700 mb-1.5"
                          >
                            Username
                          </label>
                          <input
                            id="portal-user-username"
                            type="text"
                            tabIndex={isAdminSide ? -1 : undefined}
                            autoComplete="username"
                            value={userUsername}
                            onChange={(e) => {
                              setUserError(null);
                              setUserUsername(e.target.value);
                            }}
                            placeholder="Enter user username"
                            className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="portal-user-password"
                            className="block text-xs font-medium text-slate-700 mb-1.5"
                          >
                            Password
                          </label>
                          <div className="relative">
                            <input
                              id="portal-user-password"
                              type={showUserPass ? 'text' : 'password'}
                              tabIndex={isAdminSide ? -1 : undefined}
                              autoComplete="current-password"
                              value={userPassword}
                              onChange={(e) => {
                                setUserError(null);
                                setUserPassword(e.target.value);
                              }}
                              placeholder="Enter user password"
                              className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
                            />
                            <button
                              type="button"
                              tabIndex={isAdminSide ? -1 : undefined}
                              onClick={() => setShowUserPass((prev) => !prev)}
                              aria-label={showUserPass ? 'Hide user password' : 'Show user password'}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                              {showUserPass ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        {userError && (
                          <div
                            role="alert"
                            className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-xs text-red-800"
                          >
                            <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                            <span>{userError}</span>
                          </div>
                        )}

                        <button
                          type="submit"
                          tabIndex={isAdminSide ? -1 : undefined}
                          disabled={userLoading}
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4" />
                          {userLoading ? 'Signing in...' : 'Sign in as User'}
                        </button>
                      </form>
                    </>
                  )}
                </div>

                <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                  <p className="text-[11px] text-slate-500">
                    Operator accounts are created by admin.
                  </p>
                  <button
                    type="button"
                    tabIndex={isAdminSide ? -1 : undefined}
                    onClick={() => flipTo('admin')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 hover:text-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    Admin Login
                  </button>
                </div>
              </div>
            </section>

            {/* Back Face: Admin Login */}
            <section
              aria-labelledby="portal-admin-heading"
              aria-hidden={!isAdminSide}
              className={`col-start-1 row-start-1 backface-hidden [-webkit-backface-visibility:hidden] rotate-y-180 bg-white border border-slate-300 rounded-2xl shadow-sm overflow-hidden flex flex-col justify-between ${
                !isAdminSide ? 'pointer-events-none select-none' : ''
              }`}
            >
              <div className="h-1.5 bg-slate-900" />
              <div className="p-6 sm:p-7 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                        {needsAdminSetup && statusLoaded ? (
                          <KeyRound className="w-5 h-5" />
                        ) : (
                          <Lock className="w-5 h-5" />
                        )}
                      </div>
                      <div>
                        <p className="text-xs font-medium text-slate-500">
                          {statusLoaded && needsAdminSetup ? 'First-Run Setup' : 'Administration'}
                        </p>
                        <h2
                          id="portal-admin-heading"
                          className="text-lg font-semibold text-slate-900"
                        >
                          {statusLoaded && needsAdminSetup
                            ? 'Initialize Admin Account'
                            : 'Admin Login'}
                        </h2>
                      </div>
                    </div>
                  </div>

                  {!statusLoaded ? (
                    <div className="space-y-4 py-2">
                      <div className="h-4 bg-slate-100 rounded animate-pulse w-3/4" />
                      <div className="h-10 bg-slate-100 rounded animate-pulse" />
                      <div className="h-10 bg-slate-100 rounded animate-pulse" />
                      <div className="h-10 bg-slate-100 rounded animate-pulse" />
                    </div>
                  ) : isAdminAuthenticated ? (
                    <div className="space-y-4">
                      <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-1">
                        <p className="text-xs text-slate-500">Active Admin Session</p>
                        <p className="text-sm font-semibold text-slate-900">
                          {adminUsername}
                        </p>
                        <p className="text-xs text-slate-600">
                          Full ledger access and user account management enabled.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          tabIndex={!isAdminSide ? -1 : undefined}
                          onClick={onOpenAdminDashboard}
                          className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          Admin Dashboard
                        </button>
                        <button
                          type="button"
                          tabIndex={!isAdminSide ? -1 : undefined}
                          onClick={logoutAdmin}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <LogOut className="w-4 h-4" />
                          Sign out
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="text-xs text-slate-600 leading-relaxed mb-5">
                        {needsAdminSetup
                          ? 'Set your administrator username and password once to lock and protect the ledger and user management.'
                          : 'Sign in with administrator credentials to inspect all branch records, export reports, and add users.'}
                      </p>

                      <form onSubmit={handleAdminSubmit} className="space-y-4" noValidate>
                        <div>
                          <label
                            htmlFor="portal-admin-username"
                            className="block text-xs font-medium text-slate-700 mb-1.5"
                          >
                            Admin Username
                          </label>
                          <input
                            id="portal-admin-username"
                            type="text"
                            tabIndex={!isAdminSide ? -1 : undefined}
                            autoComplete="username"
                            value={adminUser}
                            onChange={(e) => {
                              setAdminError(null);
                              setAdminUser(e.target.value);
                            }}
                            placeholder="Enter admin username"
                            className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-200"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="portal-admin-password"
                            className="block text-xs font-medium text-slate-700 mb-1.5"
                          >
                            Admin Password
                          </label>
                          <div className="relative">
                            <input
                              id="portal-admin-password"
                              type={showAdminPass ? 'text' : 'password'}
                              tabIndex={!isAdminSide ? -1 : undefined}
                              autoComplete={needsAdminSetup ? 'new-password' : 'current-password'}
                              value={adminPass}
                              onChange={(e) => {
                                setAdminError(null);
                                setAdminPass(e.target.value);
                              }}
                              placeholder="Enter admin password"
                              className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-200"
                            />
                            <button
                              type="button"
                              tabIndex={!isAdminSide ? -1 : undefined}
                              onClick={() => setShowAdminPass((prev) => !prev)}
                              aria-label={showAdminPass ? 'Hide admin password' : 'Show admin password'}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                              {showAdminPass ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        {needsAdminSetup && (
                          <div>
                            <label
                              htmlFor="portal-admin-confirm"
                              className="block text-xs font-medium text-slate-700 mb-1.5"
                            >
                              Confirm Admin Password
                            </label>
                            <input
                              id="portal-admin-confirm"
                              type={showAdminPass ? 'text' : 'password'}
                              tabIndex={!isAdminSide ? -1 : undefined}
                              autoComplete="new-password"
                              value={adminConfirmPass}
                              onChange={(e) => {
                                setAdminError(null);
                                setAdminConfirmPass(e.target.value);
                              }}
                              placeholder="Re-enter admin password"
                              className="w-full px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-slate-900 focus:ring-2 focus:ring-slate-200"
                            />
                          </div>
                        )}

                        {adminError && (
                          <div
                            role="alert"
                            className="px-3.5 py-2.5 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 text-xs text-red-800"
                          >
                            <AlertCircle className="w-4 h-4 text-red-700 shrink-0" />
                            <span>{adminError}</span>
                          </div>
                        )}

                        <button
                          type="submit"
                          tabIndex={!isAdminSide ? -1 : undefined}
                          disabled={adminLoading}
                          className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4" />
                          {adminLoading
                            ? 'Verifying...'
                            : needsAdminSetup
                            ? 'Save & Open Admin Dashboard'
                            : 'Sign in as Admin'}
                        </button>
                      </form>
                    </>
                  )}
                </div>

                <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
                  <p className="text-[11px] text-slate-500">
                    Protected ledger &amp; GST management.
                  </p>
                  <button
                    type="button"
                    tabIndex={!isAdminSide ? -1 : undefined}
                    onClick={() => flipTo('user')}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    User Login
                  </button>
                </div>
              </div>
            </section>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
