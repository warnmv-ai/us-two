import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, MoreVertical, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';

interface PWAInstallButtonProps {
  variant?: 'header' | 'footer' | 'row';
}

export function PWAInstallButton({ variant = 'header' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  // Compact header/footer button only shows when native prompt is ready or on iOS Safari
  if (variant !== 'row' && !isInstallable && !isIOS) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  const guideModal =
    showGuide && typeof document !== 'undefined'
      ? createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Install UsTwo"
            className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
            onClick={() => setShowGuide(false)}
          >
            <div
              className="glass-panel-strong w-full max-w-sm rounded-3xl p-6 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="font-display text-xl text-[var(--text-primary)]">
                    Install UsTwo
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Add UsTwo to your home screen for full-screen, app-like access.
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close install guide"
                  onClick={() => setShowGuide(false)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {isIOS ? (
                <ol className="space-y-3 text-sm text-[var(--text-secondary)]">
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent)]">
                      1
                    </span>
                    <span className="leading-snug">
                      Tap the <Share className="inline h-4 w-4 mx-0.5 text-[var(--accent)]" /> <strong>Share</strong> button in Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent)]">
                      2
                    </span>
                    <span className="leading-snug">
                      Scroll down and tap <strong>Add to Home Screen</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent)]">
                      3
                    </span>
                    <span className="leading-snug">
                      Tap <strong>Add</strong> in the top-right corner.
                    </span>
                  </li>
                </ol>
              ) : isAndroid ? (
                <ol className="space-y-3 text-sm text-[var(--text-secondary)]">
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent)]">
                      1
                    </span>
                    <span className="leading-snug">
                      Tap the <MoreVertical className="inline h-4 w-4 mx-0.5 text-[var(--accent)]" /> browser menu in the top corner.
                    </span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xs font-semibold text-[var(--accent)]">
                      2
                    </span>
                    <span className="leading-snug">
                      Choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.
                    </span>
                  </li>
                </ol>
              ) : (
                <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                  Open your browser menu and select <strong>Install UsTwo</strong> (or click the install icon in the address bar) to run UsTwo in its own window.
                </p>
              )}

              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="btn-primary w-full min-h-[46px] rounded-2xl text-sm font-semibold"
              >
                Got it
              </button>
            </div>
          </div>,
          document.body,
        )
      : null;

  if (variant === 'row') {
    return (
      <>
        <div className="p-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Smartphone className="h-5 w-5 text-[var(--accent)] shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-medium text-[var(--text-primary)]">Install UsTwo app</div>
              <div className="text-xs text-[var(--text-muted)]">
                Add to your home screen for quick full-screen access
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClick}
            className="btn-primary min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Install</span>
          </button>
        </div>
        {guideModal}
      </>
    );
  }

  if (variant === 'footer') {
    return (
      <>
        <button
          type="button"
          onClick={handleClick}
          className="btn-glass inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-[var(--text-primary)]"
        >
          <Download className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span>Install app</span>
        </button>
        {guideModal}
      </>
    );
  }

  return (
    <>
      <button
        type="button"
        aria-label="Install UsTwo app"
        onClick={handleClick}
        className="btn-glass inline-flex min-h-[36px] items-center gap-1.5 rounded-xl px-2.5 sm:px-3 text-xs font-medium whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5 text-[var(--accent)] shrink-0" />
        <span className="hidden sm:inline">Install</span>
      </button>
      {guideModal}
    </>
  );
}
