'use client';

import React, { useEffect, useState } from 'react';
import { Download, PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { usePWAInstall } from '@/hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  className?: string;
}

export function PWAInstallButton({
  compact = false,
  className = '',
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    if (!showIOSGuide) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowIOSGuide(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [showIOSGuide]);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        title="Install SES Portal app"
        aria-label="Install SES Portal app"
        className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer whitespace-nowrap shrink-0 font-medium ${
          compact ? 'p-2 text-xs' : 'px-3 py-1.5 text-xs'
        } ${className}`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        {!compact && <span>Install App</span>}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          title="Install SES Portal on iPhone or iPad"
          aria-label="Install SES Portal on iPhone or iPad"
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0 font-medium ${
            compact ? 'p-2 text-xs' : 'px-3 py-1.5 text-xs'
          } ${className}`}
        >
          <Smartphone className="w-3.5 h-3.5 shrink-0 text-blue-700" />
          {!compact && <span>Install App</span>}
        </button>

        <AnimatePresence>
          {showIOSGuide && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="ios-install-guide-title"
              className="fixed inset-0 z-50 flex items-center justify-center p-4"
            >
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setShowIOSGuide(false)}
                className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
              />
              <motion.div
                initial={{ opacity: 0, scale: 0.96, y: 8 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96, y: 8 }}
                transition={{ duration: 0.16, ease: 'easeOut' }}
                className="relative z-10 w-full max-w-sm rounded-xl bg-white border border-slate-200 p-6 shadow-xl space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3
                      id="ios-install-guide-title"
                      className="text-base font-semibold text-slate-900"
                    >
                      Install SES Portal
                    </h3>
                    <p className="mt-1 text-xs text-slate-500">
                      Add to your iPhone or iPad Home Screen for app-style access.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    aria-label="Close install instructions"
                    className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <ol className="space-y-3 text-sm text-slate-700">
                  <li className="flex items-center gap-3 p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <span className="w-7 h-7 rounded-md bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                      <Share className="w-4 h-4" />
                    </span>
                    <span className="text-xs leading-relaxed">
                      Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                    </span>
                  </li>
                  <li className="flex items-center gap-3 p-2.5 rounded-lg bg-slate-50 border border-slate-100">
                    <span className="w-7 h-7 rounded-md bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                      <PlusSquare className="w-4 h-4" />
                    </span>
                    <span className="text-xs leading-relaxed">
                      Scroll down and tap <strong>Add to Home Screen</strong>.
                    </span>
                  </li>
                </ol>

                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-full rounded-lg bg-blue-700 py-2 text-xs font-medium text-white hover:bg-blue-800 transition-colors cursor-pointer"
                >
                  Got it
                </button>
              </motion.div>
            </div>
          )}
        </AnimatePresence>
      </>
    );
  }

  return null;
}
