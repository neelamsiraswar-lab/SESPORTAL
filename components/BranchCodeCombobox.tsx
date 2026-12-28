'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import {
  type BranchRecord,
  normalizeBranchCode,
} from '@/lib/branchDirectory';

interface BranchCodeComboboxProps {
  id?: string;
  value: string;
  branches: BranchRecord[];
  maxLength?: number;
  placeholder?: string;
  hasError?: boolean;
  onChange: (branchCode: string, matchedBranch: BranchRecord | null) => void;
  onBlur?: () => void;
}

export function BranchCodeCombobox({
  id,
  value,
  branches,
  maxLength = 32,
  placeholder = 'Enter or search Branch Code (e.g. RJ-104)...',
  hasError = false,
  onChange,
  onBlur,
}: BranchCodeComboboxProps) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const filteredBranches = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return branches;
    return branches.filter((b) =>
      [b.branchCode, b.branchName, b.district, b.rbo || ''].join(' ').toLowerCase().includes(q)
    );
  }, [branches, value]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        if (open) {
          setOpen(false);
          onBlur?.();
        }
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open, onBlur]);

  const handleInputChange = (raw: string) => {
    const clipped = raw.slice(0, maxLength);
    const normalized = normalizeBranchCode(clipped);
    const exactMatch =
      normalized
        ? branches.find((b) => normalizeBranchCode(b.branchCode) === normalized) ?? null
        : null;

    if (branches.length > 0) {
      setOpen(true);
    }
    setHighlightedIndex(0);
    onChange(exactMatch ? exactMatch.branchCode : clipped, exactMatch);
  };

  const selectBranch = (branch: BranchRecord) => {
    setOpen(false);
    setHighlightedIndex(0);
    onChange(branch.branchCode, branch);
    onBlur?.();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && e.key === 'ArrowDown' && branches.length > 0) {
      e.preventDefault();
      setOpen(true);
      setHighlightedIndex(0);
      return;
    }

    if (!open || filteredBranches.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % filteredBranches.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex(
        (prev) => (prev - 1 + filteredBranches.length) % filteredBranches.length
      );
    } else if (e.key === 'Enter') {
      const picked = filteredBranches[highlightedIndex];
      if (picked) {
        e.preventDefault();
        selectBranch(picked);
      }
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
          aria-expanded={open && branches.length > 0}
          aria-autocomplete="list"
          aria-controls={id ? `${id}-listbox` : undefined}
          aria-invalid={hasError}
          maxLength={maxLength}
          value={value}
          placeholder={placeholder}
          onFocus={() => {
            if (branches.length > 0) {
              setOpen(true);
              setHighlightedIndex(0);
            }
          }}
          onChange={(e) => handleInputChange(e.target.value)}
          onBlur={() => {
            if (!open) {
              onBlur?.();
            }
          }}
          onKeyDown={handleKeyDown}
          className={`w-full pl-9 pr-14 py-2.5 text-sm font-mono bg-white border rounded-lg focus:outline-none focus:ring-2 transition-colors ${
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
              aria-label="Clear branch code"
              onClick={() => {
                onChange('', null);
                if (branches.length > 0) setOpen(true);
                inputRef.current?.focus();
              }}
              className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {branches.length > 0 && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Toggle branch codes list"
              onClick={() => {
                const nextOpen = !open;
                setOpen(nextOpen);
                if (nextOpen) {
                  inputRef.current?.focus();
                } else {
                  onBlur?.();
                }
              }}
              className="p-1 text-slate-400 hover:text-slate-700 rounded cursor-pointer"
            >
              <ChevronDown
                className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`}
              />
            </button>
          )}
        </div>
      </div>

      {open && branches.length > 0 && (
        <div
          id={id ? `${id}-listbox` : undefined}
          role="listbox"
          className="absolute z-40 mt-1.5 w-full bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden"
        >
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-50">
            {filteredBranches.length === 0 ? (
              <div className="px-3.5 py-2.5 text-xs text-slate-500">
                No saved branch matches &ldquo;{value}&rdquo; — you can enter Branch Name and District manually.
              </div>
            ) : (
              filteredBranches.map((branch, idx) => {
                const isSelected =
                  normalizeBranchCode(branch.branchCode) === normalizeBranchCode(value);
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={branch.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectBranch(branch);
                    }}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={`w-full text-left px-3.5 py-2 text-xs flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 text-blue-800'
                        : isHighlighted
                        ? 'bg-slate-100 text-slate-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="font-mono font-semibold text-slate-900 shrink-0">
                      {branch.branchCode}
                    </span>
                    <span className="truncate text-slate-600 text-right">
                      {branch.branchName} · {branch.district}
                      {branch.rbo ? ` · ${branch.rbo}` : ''}
                    </span>
                  </button>
                );
              })
            )}
          </div>
          <div className="px-3.5 py-1.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
            <span>Managed Branch Codes</span>
            <span className="font-mono tabular-nums">
              {filteredBranches.length} / {branches.length}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
