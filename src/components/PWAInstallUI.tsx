import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ variant?: 'compact' | 'full' }> = ({
  variant = 'compact',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleAction = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleAction}
        className={
          variant === 'full'
            ? 'w-full min-h-[46px] px-4 rounded-xl bg-[#D97706] hover:bg-[#B45309] text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors'
            : 'min-h-[40px] px-2.5 sm:px-3 py-2 rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        {variant === 'full' ? (
          <span>
            {isInstallable
              ? 'Install App'
              : isIOS
                ? 'Install on iPhone'
                : 'Install Phone App'}
          </span>
        ) : (
          <>
            <span className="sm:hidden">Install</span>
            <span className="hidden sm:inline">
              {isInstallable
                ? 'Install App'
                : isIOS
                  ? 'Install on iPhone'
                  : 'Install Phone App'}
            </span>
          </>
        )}
      </button>

      {showGuide && (
        <div
          onClick={() => setShowGuide(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Install Phone App Instructions"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Smartphone className="w-5 h-5 text-[#D97706]" />
                <h3 className="font-display text-lg font-semibold">
                  {isIOS ? 'Install on iPhone / iPad' : 'Install on Your Phone'}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close install instructions"
                onClick={() => setShowGuide(false)}
                className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5">
                <li>
                  Open this page in <strong>Safari</strong> and tap the{' '}
                  <strong>Share</strong> button at the bottom bar.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
                <li>
                  Open <strong>Smart Alarm</strong> from your Home Screen for
                  full-screen offline access.
                </li>
              </ol>
            ) : (
              <ol className="space-y-2 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5">
                <li>
                  In <strong>Chrome / Edge</strong> on Android or desktop, open
                  the browser menu (three dots or address-bar install icon).
                </li>
                <li>
                  Tap <strong>Install app</strong> or{' '}
                  <strong>Add to Home screen</strong>.
                </li>
                <li>
                  Cache your routine audio once in Settings so Auntie’s voice
                  plays even in Airplane Mode.
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-xl bg-[#1E3A5F] text-white text-sm font-medium"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="pointer-events-none fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-4 left-3 right-3 sm:right-auto max-w-xs z-40 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg"
    >
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Offline Mode · Using cached routine &amp; Auntie audio</span>
    </div>
  );
};
