'use client';

import React, { useState } from 'react';
import { Calendar } from 'lucide-react';

interface DateInputProps {
  id?: string;
  value: string; // Canonical YYYY-MM-DD or ''
  onChange: (isoDate: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  ariaLabel?: string;
  ariaInvalid?: boolean;
  className?: string;
  disabled?: boolean;
}

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidYmd(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function isoToDMY(iso: string): string {
  const match = iso.trim().match(ISO_RE);
  if (!match) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function dmyDigitsToIso(digits: string): string | null {
  if (digits.length !== 8) return null;
  const day = Number(digits.slice(0, 2));
  const month = Number(digits.slice(2, 4));
  const year = Number(digits.slice(4, 8));
  if (!isValidYmd(year, month, day)) return null;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatDigitsAsDMY(raw: string): { digits: string; display: string } {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return { digits, display: digits };
  if (digits.length <= 4) {
    return { digits, display: `${digits.slice(0, 2)}/${digits.slice(2)}` };
  }
  return {
    digits,
    display: `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`,
  };
}

export function DateInput({
  id,
  value,
  onChange,
  onBlur,
  placeholder = 'DD/MM/YYYY',
  ariaLabel,
  ariaInvalid,
  className = '',
  disabled = false,
}: DateInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const displayedValue = draft !== null ? draft : isoToDMY(value);
  const nativePickerValue = ISO_RE.test(value) ? value : '';

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { digits, display } = formatDigitsAsDMY(e.target.value);
    setDraft(display);

    if (digits.length === 0) {
      onChange('');
      return;
    }

    if (digits.length === 8) {
      const iso = dmyDigitsToIso(digits);
      if (iso) {
        onChange(iso);
      }
    }
  };

  const handleTextBlur = () => {
    if (draft !== null) {
      const digits = draft.replace(/\D/g, '');
      if (digits.length === 0) {
        onChange('');
      } else {
        const iso = dmyDigitsToIso(digits);
        if (iso) {
          onChange(iso);
        }
      }
      setDraft(null);
    }
    onBlur?.();
  };

  const handlePickerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextIso = e.target.value;
    setDraft(null);
    onChange(nextIso);
    onBlur?.();
  };

  return (
    <div className="relative w-full">
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        maxLength={10}
        value={displayedValue}
        placeholder={placeholder}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={ariaInvalid}
        onChange={handleTextChange}
        onBlur={handleTextBlur}
        className={`${className} pr-9`}
      />

      <div
        className={`absolute inset-y-0 right-0 w-9 flex items-center justify-center rounded-r-lg ${
          disabled ? 'opacity-40 pointer-events-none' : 'text-slate-400 hover:text-slate-700'
        }`}
      >
        <Calendar className="w-4 h-4 pointer-events-none" aria-hidden="true" />
        <input
          type="date"
          tabIndex={-1}
          disabled={disabled}
          value={nativePickerValue}
          onChange={handlePickerChange}
          aria-label={ariaLabel ? `Pick ${ariaLabel}` : 'Open calendar picker'}
          title="Open calendar picker"
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </div>
    </div>
  );
}
