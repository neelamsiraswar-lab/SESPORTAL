'use client';

import React from 'react';
import { LogIn, LogOut, ShieldCheck, UserCheck } from 'lucide-react';
import { useAdminAuth } from '@/components/AdminAuthProvider';
import { PWAInstallButton } from '@/components/PWAInstallButton';

export type ActiveTab = 'login' | 'register' | 'user' | 'admin';

interface TopBarProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
}

export function TopBar({ activeTab, onTabChange }: TopBarProps) {
  const {
    isAuthenticated,
    adminUsername,
    logoutAdmin,
    isUserAuthenticated,
    currentUser,
    logoutUser,
  } = useAdminAuth();

  const isSignedIn = isUserAuthenticated || isAuthenticated;

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div
        className={`mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8 ${
          activeTab === 'admin' ? 'w-full' : 'max-w-[1440px]'
        }`}
      >
        {/* Zone 1: Single-element Brand Wordmark */}
        <button
          type="button"
          onClick={() => onTabChange('login')}
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-700"
        >
          SES Portal
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="flex items-center gap-6 overflow-x-auto no-scrollbar"
        >
          <button
            type="button"
            onClick={() => onTabChange('login')}
            className={`py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
              activeTab === 'login'
                ? 'border-blue-700 text-slate-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            Login
          </button>

          {isSignedIn && (
            <button
              type="button"
              onClick={() => onTabChange('register')}
              className={`py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                activeTab === 'register'
                  ? 'border-blue-700 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              Add Invoice
            </button>
          )}

          <button
            type="button"
            onClick={() => onTabChange('user')}
            className={`inline-flex items-center gap-1.5 py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
              activeTab === 'user'
                ? 'border-blue-700 text-slate-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {isUserAuthenticated && (
              <UserCheck className="w-4 h-4 text-emerald-700 shrink-0" />
            )}
            User Dashboard
          </button>

          <button
            type="button"
            onClick={() => onTabChange('admin')}
            className={`inline-flex items-center gap-1.5 py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
              activeTab === 'admin'
                ? 'border-blue-700 text-slate-900'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            {isAuthenticated && (
              <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0" />
            )}
            Admin Dashboard
          </button>
        </nav>

        {/* Zone 3: Install prompt + contextual action */}
        <div className="flex items-center gap-2.5 shrink-0">
          <PWAInstallButton />
          {activeTab === 'admin' && isAuthenticated ? (
            <>
              <span className="hidden md:inline text-xs font-medium text-slate-600 whitespace-nowrap">
                Admin · {adminUsername}
              </span>
              <button
                type="button"
                onClick={logoutAdmin}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </>
          ) : isUserAuthenticated && currentUser ? (
            <>
              <span className="hidden md:inline text-xs font-medium text-slate-600 whitespace-nowrap max-w-[160px] truncate">
                {currentUser.displayName}
              </span>
              <button
                type="button"
                onClick={logoutUser}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </>
          ) : isAuthenticated ? (
            <>
              <span className="hidden md:inline text-xs font-medium text-slate-600 whitespace-nowrap">
                Admin · {adminUsername}
              </span>
              <button
                type="button"
                onClick={logoutAdmin}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </>
          ) : activeTab !== 'login' ? (
            <button
              type="button"
              onClick={() => onTabChange('login')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sign in
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
