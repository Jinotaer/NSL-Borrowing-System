import { useEffect, type HTMLAttributes } from 'react';
import { X } from 'lucide-react';

// shadcn-style Dialog API (open / onOpenChange + DialogContent, DialogHeader,
// DialogTitle, DialogDescription, DialogFooter, DialogClose) implemented over
// the project's own dialog behavior (same overlay, Escape, and scroll-lock as
// ConfirmDialog). Keeps the offline-first desktop build dependency-free while
// matching the usage callers expect from the shadcn Dialog block.
export function Dialog({ open, onOpenChange, children }: { open: boolean; onOpenChange: (open: boolean) => void; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onOpenChange(false); };
    window.addEventListener('keydown', h);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', h);
      document.body.style.overflow = prev;
    };
  }, [open, onOpenChange]);

  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-lab-950/50 p-4"
      role="dialog"
      aria-modal="true"
      onClick={() => onOpenChange(false)}
    >
      <div onClick={(e) => e.stopPropagation()} className="contents">
        {children}
      </div>
    </div>
  );
}

export function DialogContent({ className = '', children, ...p }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={`w-full max-w-md rounded-card bg-white p-6 shadow-card ${className}`} {...p}>
      {children}
    </div>
  );
}

export function DialogHeader({ className = '', ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`flex items-start justify-between gap-3 ${className}`} {...p} />;
}

export function DialogTitle({ className = '', ...p }: HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={`text-lg font-bold text-ink ${className}`} {...p} />;
}

export function DialogDescription({ className = '', ...p }: HTMLAttributes<HTMLParagraphElement>) {
  return <p className={`mt-1 text-sm text-slate-500 ${className}`} {...p} />;
}

export function DialogBody({ className = '', ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`mt-4 ${className}`} {...p} />;
}

export function DialogFooter({ className = '', ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`mt-6 flex justify-end gap-2 ${className}`} {...p} />;
}

export function DialogClose({ onClose, label = 'Close' }: { onClose: () => void; label?: string }) {
  return (
    <button
      onClick={onClose}
      aria-label={label}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
    >
      <X className="h-4 w-4" />
    </button>
  );
}
