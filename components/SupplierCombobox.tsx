'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus, Search, Store, X } from 'lucide-react';
import {
  normalizeSupplierName,
  SUPPLIER_CONSTRAINTS,
} from '@/lib/supplierSchema';

export interface SupplierSuggestion {
  name: string;
  gstin: string;
  district: string;
  phone?: string;
  saved: boolean;
  invoiceCount: number;
}

interface SupplierComboboxProps {
  id?: string;
  value: string;
  suggestions: SupplierSuggestion[];
  onChange: (vendorName: string) => void;
  onSelectSuggestion: (suggestion: SupplierSuggestion) => void;
  placeholder?: string;
  hasError?: boolean;
}

export function SupplierCombobox({
  id = 'pur-vendor',
  value,
  suggestions,
  onChange,
  onSelectSuggestion,
  placeholder = 'Search or type supplier name...',
  hasError = false,
}: SupplierComboboxProps) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase();
    const sorted = [...suggestions].sort((a, b) => {
      if (b.invoiceCount !== a.invoiceCount) return b.invoiceCount - a.invoiceCount;
      return a.name.localeCompare(b.name);
    });
    if (!q) return sorted.slice(0, 30);
    return sorted
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.gstin.toLowerCase().includes(q) ||
          s.district.toLowerCase().includes(q) ||
          (s.phone || '').toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [suggestions, value]);

  const exactMatchExists = useMemo(() => {
    const norm = normalizeSupplierName(value);
    if (!norm) return false;
    return suggestions.some((s) => normalizeSupplierName(s.name) === norm);
  }, [suggestions, value]);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const handlePick = (item: SupplierSuggestion) => {
    onSelectSuggestion(item);
    setOpen(false);
    setHighlightedIndex(0);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setHighlightedIndex(0);
      return;
    }

    if (!open) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filtered.length > 0) {
        setHighlightedIndex((prev) => (prev + 1) % filtered.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filtered.length > 0) {
        setHighlightedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
      }
    } else if (e.key === 'Enter' && filtered[highlightedIndex] && !exactMatchExists) {
      // Only hijack Enter to pick a suggestion when a row is actively shown and differs from typed text
      e.preventDefault();
      handlePick(filtered[highlightedIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={`${id}-listbox`}
          aria-invalid={hasError}
          maxLength={SUPPLIER_CONSTRAINTS.name.maxLength}
          value={value}
          placeholder={placeholder}
          onFocus={() => {
            setOpen(true);
            setHighlightedIndex(0);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
            setHighlightedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full pl-9 pr-14 py-2 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 transition-colors ${
            hasError
              ? 'border-red-500 focus:ring-red-200'
              : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
          }`}
        />

        <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
          {value && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Clear supplier"
              onClick={() => {
                onChange('');
                setOpen(true);
                inputRef.current?.focus();
              }}
              className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            tabIndex={-1}
            aria-label="Toggle supplier list"
            onClick={() => {
              const next = !open;
              setOpen(next);
              if (next) inputRef.current?.focus();
            }}
            className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      </div>

      {open && (
        <div
          id={`${id}-listbox`}
          role="listbox"
          className="absolute z-50 mt-1.5 w-full bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden"
        >
          <div className="max-h-60 overflow-y-auto divide-y divide-slate-50">
            {filtered.length === 0 ? (
              <div className="px-3.5 py-3 text-xs text-slate-500 flex items-center gap-2">
                {value.trim().length >= 2 ? (
                  <>
                    <Plus className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span>
                      New supplier <strong className="text-slate-800">{value.trim()}</strong> will be added automatically when saved.
                    </span>
                  </>
                ) : (
                  <span>No suppliers yet. Type a name to add a new supplier.</span>
                )}
              </div>
            ) : (
              filtered.map((item, idx) => {
                const isSelected =
                  normalizeSupplierName(item.name) === normalizeSupplierName(value);
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={`${item.name}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handlePick(item);
                    }}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={`w-full text-left px-3.5 py-2.5 flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 text-blue-900'
                        : isHighlighted
                        ? 'bg-slate-100 text-slate-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-sm font-medium truncate">
                        <Store className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="truncate">{item.name}</span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                        {item.gstin && (
                          <span className="font-mono uppercase">{item.gstin}</span>
                        )}
                        {item.district && <span>{item.district}</span>}
                        {item.phone && <span className="font-mono">{item.phone}</span>}
                      </div>
                    </div>
                    <div className="text-right shrink-0 text-[11px]">
                      {item.saved ? (
                        <span className="text-emerald-700 font-medium">Saved</span>
                      ) : (
                        <span className="text-slate-500">From bill</span>
                      )}
                      {item.invoiceCount > 0 && (
                        <div className="text-[10px] font-mono tabular-nums text-slate-400">
                          {item.invoiceCount} bill{item.invoiceCount === 1 ? '' : 's'}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {value.trim().length >= 2 && !exactMatchExists && filtered.length > 0 && (
            <div className="px-3.5 py-2 bg-blue-50/70 border-t border-blue-100 text-[11px] text-blue-800 flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                Keep typing to save <strong>{value.trim()}</strong> as a new supplier.
              </span>
            </div>
          )}

          <div className="px-3.5 py-1.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
            <span>Auto-search saved &amp; purchase suppliers</span>
            <span className="font-mono tabular-nums">{filtered.length}</span>
          </div>
        </div>
      )}
    </div>
  );
}
