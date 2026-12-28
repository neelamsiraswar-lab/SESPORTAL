'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { RAJASTHAN_DISTRICTS } from '@/lib/rajasthanDistricts';

interface DistrictComboboxProps {
  id?: string;
  value: string;
  onChange: (district: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  hasError?: boolean;
  allowClear?: boolean;
}

export function DistrictCombobox({
  id,
  value,
  onChange,
  onBlur,
  placeholder = 'Search Rajasthan district...',
  hasError = false,
  allowClear = true,
}: DistrictComboboxProps) {
  const [open, setOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const filteredDistricts = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return [...RAJASTHAN_DISTRICTS];
    return RAJASTHAN_DISTRICTS.filter((d) => d.toLowerCase().includes(q));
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

  const selectDistrict = (district: string) => {
    onChange(district);
    setSearchText('');
    setOpen(false);
    setHighlightedIndex(0);
    onBlur?.();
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
        filteredDistricts.length === 0 ? 0 : (prev + 1) % filteredDistricts.length
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        filteredDistricts.length === 0
          ? 0
          : (prev - 1 + filteredDistricts.length) % filteredDistricts.length
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const picked = filteredDistricts[highlightedIndex];
      if (picked) {
        selectDistrict(picked);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setSearchText('');
      onBlur?.();
    }
  };

  const inputValue = open ? searchText : value;

  return (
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
          placeholder={open && value ? value : placeholder}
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
              aria-label="Clear district"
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
            aria-label="Toggle district list"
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
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-50">
            {filteredDistricts.length === 0 ? (
              <div className="px-3.5 py-3 text-xs text-slate-500">
                No matching Rajasthan district found.
              </div>
            ) : (
              filteredDistricts.map((district, idx) => {
                const isSelected = district === value;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <button
                    key={district}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectDistrict(district);
                    }}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={`w-full text-left px-3.5 py-2 text-sm flex items-center justify-between transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50 text-blue-800 font-medium'
                        : isHighlighted
                        ? 'bg-slate-100 text-slate-900'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{district}</span>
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
            <span>All Rajasthan Districts</span>
            <span className="font-mono tabular-nums">
              {filteredDistricts.length} / {RAJASTHAN_DISTRICTS.length}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
