'use client';

import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { TopBar, type ActiveTab } from '@/components/TopBar';
import { useAdminAuth } from '@/components/AdminAuthProvider';
import { LoginPortal } from '@/components/LoginPortal';
import { RegistrationForm } from '@/components/RegistrationForm';
import { UserDashboard, type UserDashboardTab } from '@/components/UserDashboard';
import { AdminDashboard } from '@/components/AdminDashboard';

export default function HomePage() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('login');
  const [userSection, setUserSection] = useState<UserDashboardTab>('registrations');
  const { isAuthenticated, isUserAuthenticated } = useAdminAuth();

  const isSignedIn = isUserAuthenticated || isAuthenticated;
  const effectiveTab: ActiveTab =
    !isSignedIn && activeTab === 'register' ? 'login' : activeTab;

  const handleTabChange = (next: ActiveTab) => {
    if (next === 'user') {
      setUserSection('registrations');
    }
    setActiveTab(next);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <TopBar
        activeTab={effectiveTab}
        onTabChange={handleTabChange}
        userExpensesActive={userSection === 'expenses'}
        onOpenUserExpenses={() => {
          setUserSection('expenses');
          setActiveTab('user');
        }}
      />

      <main className="flex-1">
        <AnimatePresence mode="wait">
          <motion.div
            key={effectiveTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            {effectiveTab === 'login' && (
              <LoginPortal
                onUserSignedIn={() => setActiveTab('user')}
                onAdminSignedIn={() => setActiveTab('admin')}
                onOpenRegister={() => setActiveTab('register')}
                onOpenUserDashboard={() => setActiveTab('user')}
                onOpenAdminDashboard={() => setActiveTab('admin')}
              />
            )}
            {effectiveTab === 'register' && isSignedIn && (
              <RegistrationForm
                onOpenUserDashboard={() => setActiveTab('user')}
                onOpenAdmin={() => setActiveTab('admin')}
              />
            )}
            {effectiveTab === 'user' && (
              <UserDashboard
                onNavigateRegister={() => setActiveTab('register')}
                activeSection={userSection}
                onSectionChange={setUserSection}
              />
            )}
            {effectiveTab === 'admin' && (
              <AdminDashboard
                onNavigateRegister={() => setActiveTab('register')}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div
          className={`mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 ${
            effectiveTab === 'admin' ? 'w-full' : 'max-w-[1440px]'
          }`}
        >
          <span>SES Portal · Rajasthan Branch Billing &amp; GST Invoice Ledger</span>
          <span>Automatic CGST, SGST & IGST calculation with Firestore persistence</span>
        </div>
      </footer>
    </div>
  );
}
