'use client';

import React, { useEffect } from 'react';
import {
  Building2,
  FilePlus2,
  FileSpreadsheet,
  Landmark,
  LayoutDashboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  ReceiptText,
  ShoppingBag,
  Store,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';

export type AdminSidebarSection =
  | 'dashboard'
  | 'registrations'
  | 'branches'
  | 'purchases'
  | 'suppliers'
  | 'expenses'
  | 'gst_return'
  | 'business_details'
  | 'users';

interface NavEntry {
  id: AdminSidebarSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  count?: number;
}

interface AdminSidebarProps {
  activeSection: AdminSidebarSection;
  collapsed: boolean;
  mobileOpen: boolean;
  adminUsername: string;
  registrationsCount: number;
  branchesCount: number;
  suppliersCount?: number;
  pendingExpensesCount?: number;
  usersCount: number;
  onSelectSection: (section: AdminSidebarSection) => void;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onAddInvoice: () => void;
  onAddPurchase?: () => void;
  onAddSupplier?: () => void;
  onAddExpense?: () => void;
  onLockDashboard: () => void;
}

export function AdminSidebar({
  activeSection,
  collapsed,
  mobileOpen,
  adminUsername,
  registrationsCount,
  branchesCount,
  suppliersCount = 0,
  pendingExpensesCount = 0,
  usersCount,
  onSelectSection,
  onToggleCollapse,
  onCloseMobile,
  onAddInvoice,
  onAddPurchase,
  onAddSupplier,
  onAddExpense,
  onLockDashboard,
}: AdminSidebarProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [mobileOpen, onCloseMobile]);

  const navItems: NavEntry[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
    },
    {
      id: 'registrations',
      label: 'Sale Invoice',
      icon: FileSpreadsheet,
      count: registrationsCount > 0 ? registrationsCount : undefined,
    },
    {
      id: 'branches',
      label: 'Branch Codes',
      icon: Building2,
      count: branchesCount > 0 ? branchesCount : undefined,
    },
    {
      id: 'purchases',
      label: 'Purchase Invoice',
      icon: ShoppingBag,
    },
    {
      id: 'suppliers',
      label: 'Suppliers',
      icon: Store,
      count: suppliersCount > 0 ? suppliersCount : undefined,
    },
    {
      id: 'expenses',
      label: 'Expenses',
      icon: Wallet,
      count: pendingExpensesCount > 0 ? pendingExpensesCount : undefined,
    },
    {
      id: 'gst_return',
      label: 'GST Return',
      icon: ReceiptText,
    },
    {
      id: 'business_details',
      label: 'Business Details',
      icon: Landmark,
    },
    {
      id: 'users',
      label: 'User Management',
      icon: Users,
      count: usersCount > 0 ? usersCount : undefined,
    },
  ];

  const initial = (adminUsername.trim()[0] || 'A').toUpperCase();

  const renderContent = (isCompact: boolean, closeOnAction: boolean) => (
    <div className="flex flex-col h-full bg-white">
      {/* Header / Collapse Toggle */}
      <div
        className={`h-14 border-b border-slate-200 flex items-center shrink-0 ${
          isCompact ? 'justify-center px-2' : 'justify-between px-4'
        }`}
      >
        {!isCompact && (
          <span className="text-xs font-semibold tracking-tight text-slate-800 whitespace-nowrap truncate">
            Admin Menu
          </span>
        )}
        {closeOnAction ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close sidebar"
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            title={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            {isCompact ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        )}
      </div>

      {/* Primary Sidebar Navigation */}
      <div className="flex-1 overflow-y-auto py-4 px-2.5 space-y-6">
        <nav aria-label="Admin navigation" className="space-y-1">
          {!isCompact && (
            <p className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-400">
              Management
            </p>
          )}
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  if (closeOnAction) onCloseMobile();
                }}
                title={isCompact ? item.label : undefined}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                className={`group w-full flex items-center rounded-lg text-sm transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                  isCompact
                    ? 'justify-center p-2.5'
                    : 'justify-between gap-2.5 px-2.5 py-2.5'
                } ${
                  isActive
                    ? 'bg-blue-50 text-blue-700 font-semibold'
                    : 'text-slate-600 font-medium hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 ${
                      isActive
                        ? 'text-blue-700'
                        : 'text-slate-500 group-hover:text-slate-800'
                    }`}
                  />
                  {!isCompact && <span className="truncate">{item.label}</span>}
                </span>
                {!isCompact && item.count !== undefined && (
                  <span
                    className={`text-xs font-mono tabular-nums shrink-0 ${
                      isActive ? 'text-blue-700' : 'text-slate-400'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-100 pt-4 space-y-1">
          {!isCompact && (
            <p className="px-2.5 pb-1.5 text-[11px] font-medium text-slate-400">
              Quick Action
            </p>
          )}
          {activeSection === 'purchases' && onAddPurchase ? (
            <button
              type="button"
              onClick={() => {
                onAddPurchase();
                if (closeOnAction) onCloseMobile();
              }}
              title={isCompact ? 'Add Purchase' : undefined}
              aria-label="Add Purchase"
              className={`w-full flex items-center rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                isCompact ? 'justify-center p-2.5' : 'gap-2.5 px-2.5 py-2.5'
              }`}
            >
              <Plus className="w-[18px] h-[18px] text-blue-700 shrink-0" />
              {!isCompact && <span className="truncate">Add Purchase</span>}
            </button>
          ) : activeSection === 'suppliers' && onAddSupplier ? (
            <button
              type="button"
              onClick={() => {
                onAddSupplier();
                if (closeOnAction) onCloseMobile();
              }}
              title={isCompact ? 'Add Supplier' : undefined}
              aria-label="Add Supplier"
              className={`w-full flex items-center rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                isCompact ? 'justify-center p-2.5' : 'gap-2.5 px-2.5 py-2.5'
              }`}
            >
              <Plus className="w-[18px] h-[18px] text-blue-700 shrink-0" />
              {!isCompact && <span className="truncate">Add Supplier</span>}
            </button>
          ) : activeSection === 'expenses' && onAddExpense ? (
            <button
              type="button"
              onClick={() => {
                onAddExpense();
                if (closeOnAction) onCloseMobile();
              }}
              title={isCompact ? 'Add Expense' : undefined}
              aria-label="Add Expense"
              className={`w-full flex items-center rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                isCompact ? 'justify-center p-2.5' : 'gap-2.5 px-2.5 py-2.5'
              }`}
            >
              <Plus className="w-[18px] h-[18px] text-blue-700 shrink-0" />
              {!isCompact && <span className="truncate">Add Expense</span>}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                onAddInvoice();
                if (closeOnAction) onCloseMobile();
              }}
              title={isCompact ? 'Add Invoice' : undefined}
              aria-label="Add Invoice"
              className={`w-full flex items-center rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                isCompact ? 'justify-center p-2.5' : 'gap-2.5 px-2.5 py-2.5'
              }`}
            >
              <FilePlus2 className="w-[18px] h-[18px] text-blue-700 shrink-0" />
              {!isCompact && <span className="truncate">Add Invoice</span>}
            </button>
          )}
        </div>
      </div>

      {/* Footer: Admin Profile & Lock Action */}
      <div className="border-t border-slate-200 p-2.5 space-y-1.5 shrink-0">
        {!isCompact && (
          <div className="flex items-center gap-2.5 px-2 py-1.5">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center justify-center shrink-0">
              {initial}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">
                {adminUsername || 'admin'}
              </p>
              <p className="text-[11px] text-slate-500 truncate">Administrator</p>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            onLockDashboard();
            if (closeOnAction) onCloseMobile();
          }}
          title={isCompact ? `Lock Dashboard (${adminUsername})` : undefined}
          aria-label="Lock Dashboard"
          className={`w-full flex items-center rounded-lg text-sm font-medium text-slate-600 hover:bg-red-50 hover:text-red-700 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
            isCompact ? 'justify-center p-2.5' : 'gap-2.5 px-2.5 py-2'
          }`}
        >
          <LogOut className="w-[18px] h-[18px] shrink-0" />
          {!isCompact && <span className="truncate">Lock Dashboard</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Collapsible Sticky Sidebar */}
      <aside
        aria-label="Admin sidebar"
        className={`hidden lg:block shrink-0 border-r border-slate-200 bg-white lg:sticky lg:top-16 lg:h-[calc(100vh-4rem)] transition-[width] duration-200 ease-out overflow-hidden ${
          collapsed ? 'w-[68px]' : 'w-[248px]'
        }`}
      >
        {renderContent(collapsed, false)}
      </aside>

      {/* Mobile / Tablet Slide-over Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              onClick={onCloseMobile}
              className="fixed inset-0 bg-slate-900/45 backdrop-blur-xs"
            />
            <motion.aside
              aria-label="Admin mobile navigation"
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-[264px] max-w-[85vw] h-full border-r border-slate-200 shadow-xl"
            >
              {renderContent(false, true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
