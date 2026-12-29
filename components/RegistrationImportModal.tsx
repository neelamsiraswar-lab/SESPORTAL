'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { handleFirestoreError, OperationType } from '@/lib/firestoreErrors';
import { billLockDocId } from '@/lib/billUniqueness';
import { type BranchRecord } from '@/lib/branchDirectory';
import { isoToDMY } from '@/components/DateInput';
import { formatCurrency } from '@/lib/registrationSchema';
import {
  downloadRegistrationImportTemplate,
  MAX_IMPORT_ROWS,
  type ParsedRegistrationImportRow,
  parseRegistrationCsv,
} from '@/lib/registrationImport';
import { useAsyncError } from '@/hooks/use-async-error';

interface RegistrationImportModalProps {
  open: boolean;
  adminToken: string | null;
  adminUsername: string;
  existingBillNos: string[];
  branches: BranchRecord[];
  onClose: () => void;
  onUnauthorized: () => void;
  onImported: (importedCount: number, skippedCount: number) => void;
}

function generateRegistrationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `reg_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `reg_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function RegistrationImportModal({
  open,
  adminToken,
  adminUsername,
  existingBillNos,
  branches,
  onClose,
  onUnauthorized,
  onImported,
}: RegistrationImportModalProps) {
  const throwAsyncError = useAsyncError();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<ParsedRegistrationImportRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);

  const existingBillSet = useMemo(
    () => new Set(existingBillNos.map((b) => b.trim().toUpperCase()).filter(Boolean)),
    [existingBillNos]
  );

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !importing) onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, importing, onClose]);

  const resetFileState = () => {
    setFileName(null);
    setRows([]);
    setParseError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleClose = () => {
    if (importing) return;
    resetFileState();
    onClose();
  };

  const processFile = async (file: File) => {
    setParseError(null);
    setRows([]);
    setFileName(file.name);

    if (
      !file.name.toLowerCase().endsWith('.csv') &&
      file.type &&
      !file.type.includes('csv') &&
      !file.type.includes('text')
    ) {
      setParseError(
        'Please upload a valid .csv file (exported from Excel or Google Sheets).'
      );
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setParseError('File is too large. Please keep CSV imports under 2 MB.');
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseRegistrationCsv(text, existingBillSet, branches);
      if (parsed.headerError) {
        setParseError(parsed.headerError);
        return;
      }
      setRows(parsed.rows);
    } catch {
      setParseError('Unable to read the selected CSV file.');
    }
  };

  const stats = useMemo(() => {
    let ready = 0;
    let duplicates = 0;
    let invalid = 0;
    for (const r of rows) {
      if (!r.payload) {
        invalid += 1;
      } else if (r.isDuplicate) {
        duplicates += 1;
      } else {
        ready += 1;
      }
    }
    return { total: rows.length, ready, duplicates, invalid };
  }, [rows]);

  const handleImport = async () => {
    if (!adminToken) {
      onUnauthorized();
      return;
    }

    const candidates = rows.filter((r) => r.payload !== null && !r.isDuplicate);
    if (candidates.length === 0) {
      setParseError('There are no new valid registration bills ready to import.');
      return;
    }

    setImporting(true);
    setParseError(null);

    const safeActor =
      (adminUsername || 'admin').replace(/[^a-zA-Z0-9_.\-]/g, '').slice(0, 64) || 'admin';
    const safeActorName = (adminUsername || 'Admin').slice(0, 120);

    try {
      const verifyRes = await fetch('/api/admin/verify', {
        method: 'GET',
        headers: { Authorization: `Bearer ${adminToken}` },
        cache: 'no-store',
      });
      if (!verifyRes.ok) {
        onUnauthorized();
        return;
      }

      // Check live billNumbers locks in Firestore (in case records exist beyond loaded page)
      const duplicateInDb = new Set<string>();
      const CHUNK_SIZE = 25;
      for (let i = 0; i < candidates.length; i += CHUNK_SIZE) {
        const chunk = candidates.slice(i, i + CHUNK_SIZE);
        const snaps = await Promise.all(
          chunk.map((item) =>
            getDoc(doc(db, 'billNumbers', billLockDocId(item.payload!.billNo)))
          )
        );
        snaps.forEach((snap, idx) => {
          if (snap.exists()) {
            duplicateInDb.add(chunk[idx].payload!.billNo);
          }
        });
      }

      const toImport = candidates.filter(
        (item) => !duplicateInDb.has(item.payload!.billNo)
      );

      if (toImport.length === 0) {
        setRows((prev) =>
          prev.map((row) =>
            row.payload && duplicateInDb.has(row.payload.billNo)
              ? {
                  ...row,
                  isDuplicate: true,
                  duplicateReason: 'Already exists in database',
                }
              : row
          )
        );
        setParseError(
          'All remaining valid bills already exist in the database and were skipped.'
        );
        return;
      }

      // Step 1: Create registrations + atomic billNumbers locks (rules require status=submitted & paymentStatus=pending on create)
      const createBatch = writeBatch(db);
      const pendingFollowUpUpdates: Array<{
        id: string;
        payload: NonNullable<ParsedRegistrationImportRow['payload']>;
      }> = [];

      for (const item of toImport) {
        const p = item.payload!;
        const id = generateRegistrationId();
        const lockId = billLockDocId(p.billNo);

        createBatch.set(doc(db, 'registrations', id), {
          district: p.district,
          branchCode: p.branchCode,
          branchName: p.branchName,
          ...(p.rbo ? { rbo: p.rbo } : {}),
          ...(p.recipientName ? { recipientName: p.recipientName } : {}),
          ...(p.recipientGstin ? { recipientGstin: p.recipientGstin } : {}),
          billNo: p.billNo,
          invoiceDate: p.invoiceDate,
          challanDate: p.challanDate,
          work: p.work,
          taxMode: p.taxMode,
          gstRate: p.gstRate,
          taxableValue: p.taxableValue,
          cgst: p.cgst,
          sgst: p.sgst,
          igst: p.igst,
          totalValue: p.totalValue,
          submittedByUsername: safeActor,
          submittedByName: safeActorName,
          status: 'submitted',
          paymentStatus: 'pending',
          paidAmount: 0,
          remainingAmount: p.totalValue,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        createBatch.set(doc(db, 'billNumbers', lockId), {
          billNo: p.billNo,
          registrationId: id,
          createdAt: serverTimestamp(),
        });

        if (
          p.status !== 'submitted' ||
          p.paymentStatus !== 'pending' ||
          p.paidAmount > 0 ||
          Boolean(p.lastPaymentDate)
        ) {
          pendingFollowUpUpdates.push({ id, payload: p });
        }
      }

      await createBatch.commit();

      // Step 2: Apply imported status / payment settlement fields when non-default
      if (pendingFollowUpUpdates.length > 0) {
        const updateBatch = writeBatch(db);
        for (const entry of pendingFollowUpUpdates) {
          const p = entry.payload;
          updateBatch.update(doc(db, 'registrations', entry.id), {
            status: p.status,
            paymentStatus: p.paymentStatus,
            paidAmount: p.paidAmount,
            remainingAmount: p.remainingAmount,
            ...(p.lastPaymentDate ? { lastPaymentDate: p.lastPaymentDate } : {}),
            updatedAt: serverTimestamp(),
          });
        }
        await updateBatch.commit();
      }

      const skipped = rows.length - toImport.length;
      resetFileState();
      onImported(toImport.length, skipped);
      onClose();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'registrations');
      } catch (wrapped) {
        throwAsyncError(wrapped);
      }
    } finally {
      setImporting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="registration-import-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleClose}
            className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="relative z-10 bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden shadow-xl"
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <Upload className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs text-slate-500">Sale Invoice</p>
                  <h2
                    id="registration-import-title"
                    className="text-base font-semibold text-slate-900 truncate"
                  >
                    Import Registration Bills (CSV)
                  </h2>
                </div>
              </div>
              <button
                type="button"
                disabled={importing}
                onClick={handleClose}
                aria-label="Close import dialog"
                className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Template bar */}
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl">
                <div className="space-y-0.5">
                  <p className="text-xs font-semibold text-slate-800">
                    Need the correct column format?
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Upload up to {MAX_IMPORT_ROWS} bills. Supports DD/MM/YYYY or YYYY-MM-DD dates, auto-fills Branch Name/District/RBO from saved Branch Codes, and auto-calculates GST when tax columns are blank.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={downloadRegistrationImportTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-lg hover:bg-blue-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Template
                </button>
              </div>

              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) void processFile(dropped);
                }}
                className={`border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
                  dragging
                    ? 'border-blue-600 bg-blue-50/50'
                    : 'border-slate-300 bg-white hover:border-slate-400'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="sr-only"
                  id="registration-csv-input"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void processFile(file);
                  }}
                />
                <div className="w-10 h-10 mx-auto rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center mb-2.5">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <p className="text-sm font-medium text-slate-800">
                  {fileName ? fileName : 'Drop your registration bills CSV file here'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  or{' '}
                  <label
                    htmlFor="registration-csv-input"
                    className="font-medium text-blue-700 hover:text-blue-900 underline cursor-pointer"
                  >
                    browse from your computer
                  </label>
                </p>
                {fileName && (
                  <button
                    type="button"
                    onClick={resetFileState}
                    className="mt-3 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Choose a different file
                  </button>
                )}
              </div>

              {parseError && (
                <div
                  role="alert"
                  className="px-4 py-3 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5 text-xs text-red-800"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{parseError}</span>
                </div>
              )}

              {/* Preview Table */}
              {rows.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <span className="font-medium text-slate-700">
                        Parsed: <strong className="font-mono tabular-nums">{stats.total}</strong>
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="font-medium text-emerald-700">
                        Ready: <strong className="font-mono tabular-nums">{stats.ready}</strong>
                      </span>
                      {stats.duplicates > 0 && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="font-medium text-amber-700">
                            Duplicates (skipped):{' '}
                            <strong className="font-mono tabular-nums">{stats.duplicates}</strong>
                          </span>
                        </>
                      )}
                      {stats.invalid > 0 && (
                        <>
                          <span className="text-slate-300">·</span>
                          <span className="font-medium text-red-700">
                            Invalid: <strong className="font-mono tabular-nums">{stats.invalid}</strong>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="max-h-72 overflow-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 font-semibold text-slate-700">
                          <tr>
                            <th className="py-2.5 px-3 whitespace-nowrap">Row</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Invoice Date</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Bill No.</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Branch</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">District</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Work</th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">Total</th>
                            <th className="py-2.5 px-3 whitespace-nowrap">Payment</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-slate-700">
                          {rows.map((r) => (
                            <tr
                              key={r.rowNumber}
                              className={
                                !r.payload
                                  ? 'bg-red-50/40'
                                  : r.isDuplicate
                                  ? 'bg-amber-50/40'
                                  : 'bg-white'
                              }
                            >
                              <td className="py-2 px-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                                #{r.rowNumber}
                              </td>
                              <td className="py-2 px-3 min-w-[180px]">
                                {!r.payload ? (
                                  <div className="text-red-700 font-medium">
                                    Error: {r.errors.join(' ')}
                                  </div>
                                ) : r.isDuplicate ? (
                                  <div className="text-amber-700 font-medium">
                                    Skipped · {r.duplicateReason}
                                  </div>
                                ) : (
                                  <div className="flex flex-col gap-0.5">
                                    <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                      Ready
                                    </span>
                                    {r.autoFilledFromBranchDirectory && (
                                      <span className="text-[10px] text-slate-500">
                                        Branch details auto-filled
                                      </span>
                                    )}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                                {isoToDMY(r.previewDate) || r.previewDate}
                              </td>
                              <td className="py-2 px-3 font-mono font-medium text-slate-900 whitespace-nowrap">
                                {r.previewBillNo}
                              </td>
                              <td className="py-2 px-3 max-w-[180px] truncate">
                                <span className="font-mono text-slate-500 mr-1">
                                  {r.previewBranchCode}
                                </span>
                                {r.previewBranchName !== '—' ? r.previewBranchName : ''}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                {r.previewDistrict}
                              </td>
                              <td className="py-2 px-3 max-w-[160px] truncate">
                                {r.previewWork}
                              </td>
                              <td className="py-2 px-3 text-right font-mono tabular-nums font-medium whitespace-nowrap">
                                {formatCurrency(r.previewTotal)}
                              </td>
                              <td className="py-2 px-3 capitalize whitespace-nowrap">
                                {r.previewPaymentStatus}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-slate-500">
                {stats.ready > 0
                  ? `${stats.ready} registration bill${stats.ready === 1 ? '' : 's'} will be saved with unique Bill No. locks.`
                  : 'Select a CSV file to preview and validate rows.'}
              </p>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={importing}
                  onClick={handleClose}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={importing || stats.ready === 0}
                  onClick={() => void handleImport()}
                  className="inline-flex items-center gap-2 px-5 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {importing
                    ? 'Importing...'
                    : `Import ${stats.ready > 0 ? stats.ready : ''} Bill${stats.ready === 1 ? '' : 's'}`}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
