'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { FIELD_CONSTRAINTS, WORK_OPTIONS, type WorkOption } from '@/lib/registrationSchema';

interface WorkComboboxProps {
  id?: string;
  value: string;
  onChange: (work: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  hasError?: boolean;
  allowClear?: boolean;
}

function parseWorkValue(value: string): {
  selectedOption: WorkOption | '';
  otherDetail: string;
} {
  const trimmed = value.trim();
  if (!trimmed) {
    return { selectedOption: '', otherDetail: '' };
  }
  if (trimmed === 'ALARM' || trimmed === 'CCTV' || trimmed === 'FIRE EXIT') {
    return { selectedOption: trimmed, otherDetail: '' };
  }
  if (trimmed === 'OTHER') {
    return { selectedOption: 'OTHER', otherDetail: '' };
  }
  if (trimmed.startsWith('OTHER - ')) {
    return { selectedOption: 'OTHER', otherDetail: trimmed.slice('OTHER - '.length) };
  }
  return { selectedOption: 'OTHER', otherDetail: trimmed };
}

export function WorkCombobox({
  id,
  value,
  onChange,
  onBlur,
  placeholder = 'Search and select work (ALARM, CCTV, FIRE EXIT, OTHER)...',
  hasError = false,
  allowClear = true,
}: WorkComboboxProps) {
  const [open, setOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const { selectedOption, otherDetail } = useMemo(() => parseWorkValue(value), [value]);

  const filteredOptions = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return [...WORK_OPTIONS];
    return WORK_OPTIONS.filter((opt) => opt.toLowerCase().includes(q));
  }, [searchText]);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        if (open) {
          setOpen(false);
          setSearchText('');
          onBlur?.();
        }
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open, onBlur]);

  const selectOption = (opt: WorkOption) => {
    if (opt === 'OTHER') {
      onChange(otherDetail.trim() ? `OTHER - ${otherDetail.trim()}` : 'OTHER');
    } else {
      onChange(opt);
    }
    setSearchText('');
    setOpen(false);
    setHighlightedIndex(0);
    onBlur?.();
  };

  const handleOtherDetailChange = (raw: string) => {
    const maxDetailLen = FIELD_CONSTRAINTS.work.maxLength - 'OTHER - '.length;
    const clipped = raw.slice(0, maxDetailLen);
    if (!clipped.trim()) {
      onChange('OTHER');
    } else {
      onChange(`OTHER - ${clipped}`);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      e.preventDefault();
      setOpen(true);
      setHighlightedIndex(0);
      return;
    }

    if (!open) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length === 0 ? 0 : (prev + 1) % filteredOptions.length
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredOptions.length === 0
          ? 0
          : (prev - 1 + filteredOptions.length) % filteredOptions.length
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const picked = filteredOptions[highlightedIndex];
      if (picked) {
        selectOption(picked);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setSearchText('');
      onBlur?.();
    }
  };

  const displaySelection = selectedOption;
  const inputValue = open ? searchText : displaySelection;

  return (
    <div className="space-y-3">
      <div ref={containerRef} className="relative">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            id={id}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            aria-controls={id ? `${id}-listbox` : undefined}
            aria-invalid={hasError}
            value={inputValue}
            placeholder={open && displaySelection ? displaySelection : placeholder}
            onFocus={() => {
              setOpen(true);
              setSearchText('');
              setHighlightedIndex(0);
            }}
            onChange={(e) => {
              setOpen(true);
              setSearchText(e.target.value);
              setHighlightedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            className={`w-full pl-9 pr-14 py-2.5 text-sm bg-white border rounded-lg focus:outline-none focus:ring-2 transition-colors ${
              hasError
                ? 'border-red-500 focus:ring-red-200'
                : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
            }`}
          />

          <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
            {allowClear && value && (
              <button
                type="button"
                tabIndex={-1}
                aria-label="Clear work selection"
                onClick={() => {
                  onChange('');
                  setSearchText('');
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
              aria-label="Toggle work options"
              onClick={() => {
                const nextOpen = !open;
                setOpen(nextOpen);
                if (nextOpen) {
                  setSearchText('');
                  inputRef.current?.focus();
                } else {
                  setSearchText('');
                  onBlur?.();
                }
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
            id={id ? `${id}-listbox` : undefined}
            role="listbox"
            className="absolute z-40 mt-1.5 w-full bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden"
          >
            <div className="max-h-56 overflow-y-auto divide-y divide-slate-50">
              {filteredOptions.length === 0 ? (
                <div className="px-3.5 py-3 text-xs text-slate-500">
                  No matching work category found.
                </div>
              ) : (
                filteredOptions.map((opt, idx) => {
                  const isSelected = opt === selectedOption;
                  const isHighlighted = idx === highlightedIndex;
                  return (
                    <button
                      key={opt}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        selectOption(opt);
                      }}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      className={`w-full text-left px-3.5 py-2.5 text-sm flex items-center justify-between transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-blue-50 text-blue-800 font-medium'
                          : isHighlighted
                          ? 'bg-slate-100 text-slate-900'
                          : 'text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>{opt}</span>
                      {isSelected && (
                        <span className="text-[11px] font-medium text-blue-700">
                          Selected
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
            <div className="px-3.5 py-1.5 bg-slate-50 border-t border-slate-100 text-[11px] text-slate-500 flex items-center justify-between">
              <span>Work Categories</span>
              <span className="font-mono tabular-nums">
                {filteredOptions.length} / {WORK_OPTIONS.length}
              </span>
            </div>
          </div>
        )}
      </div>

      {selectedOption === 'OTHER' && (
        <div>
          <label
            htmlFor={id ? `${id}-other-detail` : undefined}
            className="block text-xs font-medium text-slate-700 mb-1"
          >
            Other Work Details (Optional)
          </label>
          <input
            id={id ? `${id}-other-detail` : undefined}
            type="text"
            value={otherDetail}
            onChange={(e) => handleOtherDetailChange(e.target.value)}
            onBlur={() => onBlur?.()}
            maxLength={FIELD_CONSTRAINTS.work.maxLength - 'OTHER - '.length}
            placeholder="Specify work description (leave blank to record as OTHER)"
            className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100"
          />
        </div>
      )}
    </div>
  );
}
