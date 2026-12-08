import { useEffect, useRef, useState } from 'react';
import type { ToastItem } from '../types';
import { CloseIcon } from './Icons';

interface ToastRegionProps {
  toast: ToastItem | null;
  onDismiss: () => void;
}

declare global {
  interface Document {
    ariaNotify?: (message: string) => void;
  }
}

export function ToastRegion({ toast, onDismiss }: ToastRegionProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [liveMessage, setLiveMessage] = useState('');

  useEffect(() => {
    const el = popoverRef.current;
    if (!el) return;

    if (toast) {
      try {
        if (!el.matches(':popover-open')) {
          el.showPopover();
        }
      } catch {
        // Polyfill or unsupported fallback handled gracefully via CSS
      }

      const announcement = toast.onUndo
        ? `${toast.message}。操作が利用可能です`
        : toast.message;

      if (typeof document.ariaNotify === 'function') {
        document.ariaNotify(announcement);
      } else {
        setLiveMessage('');
        const id = requestAnimationFrame(() => setLiveMessage(announcement));
        return () => cancelAnimationFrame(id);
      }
    } else {
      try {
        if (el.matches(':popover-open')) {
          el.hidePopover();
        }
      } catch {
        // Ignore if already closed
      }
    }
  }, [toast]);

  useEffect(() => {
    if (!toast || isPaused) return;
    const duration = toast.onUndo ? 7000 : 4500;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, duration);
    return () => window.clearTimeout(timer);
  }, [toast, isPaused, onDismiss]);

  const handleUndo = async () => {
    if (!toast?.onUndo) return;
    const action = toast.onUndo;
    onDismiss();
    await action();
  };

  return (
    <>
      <div role="region" aria-label="通知" className="toast-region">
        <div
          ref={popoverRef}
          id="app-toast-popover"
          {...({ popover: 'manual' } as Record<string, string>)}
          className={`toast-card ${toast?.tone === 'error' ? 'is-error' : ''}`}
          onMouseEnter={() => setIsPaused(true)}
          onMouseLeave={() => setIsPaused(false)}
          onFocus={() => setIsPaused(true)}
          onBlur={() => setIsPaused(false)}
        >
          {toast && (
            <div className="toast-inner">
              <span className="toast-message">{toast.message}</span>
              <div className="toast-actions">
                {toast.onUndo && (
                  <button type="button" className="toast-undo-btn" onClick={handleUndo}>
                    {toast.undoLabel ?? '元に戻す'}
                  </button>
                )}
                <button
                  type="button"
                  className="toast-close-btn"
                  aria-label="通知を閉じる"
                  onClick={onDismiss}
                >
                  <CloseIcon size={15} />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ARIA live region fallback when document.ariaNotify is unavailable */}
      <div className="visually-hidden" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </div>
    </>
  );
}
