import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type HTMLAttributes } from 'react';
import { X } from 'lucide-react';
import { cn } from '../../lib/utils';

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

// DialogTitle registers its id here so the overlay can name itself. A Dialog
// with no DialogTitle falls back to no label at all, rather than pointing
// aria-labelledby at an element that is not there.
const TitleContext = createContext<{ id: string; register: () => void } | null>(null);

// shadcn-style Dialog API (open / onOpenChange + DialogContent, DialogHeader,
// DialogTitle, DialogDescription, DialogFooter, DialogClose) implemented over
// the project's own dialog behavior (same overlay, Escape, and scroll-lock as
// ConfirmDialog). Keeps the offline-first desktop build dependency-free while
// matching the usage callers expect from the shadcn Dialog block.
export function Dialog({ open, onOpenChange, children }: { open: boolean; onOpenChange: (open: boolean) => void; children: React.ReactNode }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [hasTitle, setHasTitle] = useState(false);
  const register = useCallback(() => setHasTitle(true), []);
  const titleValue = useMemo(() => ({ id: titleId, register }), [titleId, register]);

  // Callers pass inline arrows, so the callback changes identity every render.
  // Held in a ref so the trap below cannot re-run and steal focus mid-edit.
  const onOpenChangeRef = useRef(onOpenChange);
  useEffect(() => { onOpenChangeRef.current = onOpenChange; });

  useEffect(() => {
    if (!open) return;
    const restoreTo = document.activeElement as HTMLElement | null;
    const focusables = () => Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    focusables()[0]?.focus();

    const handle = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { onOpenChangeRef.current(false); return; }
      if (e.key !== 'Tab') return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', handle);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handle);
      document.body.style.overflow = prevOverflow;
      restoreTo?.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <TitleContext.Provider value={titleValue}>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 sm:p-6"
        role="dialog"
        aria-modal="true"
        aria-labelledby={hasTitle ? titleId : undefined}
        onClick={() => onOpenChangeRef.current(false)}
      >
        <div ref={panelRef} onClick={(e) => e.stopPropagation()} className="contents">
          {children}
        </div>
      </div>
    </TitleContext.Provider>
  );
}

export function DialogContent({ className = '', children, ...p }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        'max-h-[calc(100dvh-2rem)] w-full max-w-xl overflow-y-auto rounded-2xl border border-neutral-200 bg-white p-6',
        className
      )}
      {...p}
    >
      {children}
    </div>
  );
}

export function DialogHeader({ className = '', ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`flex items-start justify-between gap-3 ${className}`} {...p} />;
}

export function DialogTitle({ className = '', ...p }: HTMLAttributes<HTMLHeadingElement>) {
  const title = useContext(TitleContext);
  const id = title?.id;
  useEffect(() => { if (title) title.register(); }, [id]);
  return <h2 {...p} id={id} className={`text-base font-semibold text-neutral-900 tracking-tight ${className}`} />;
}

export function DialogDescription({ className = '', ...p }: HTMLAttributes<HTMLParagraphElement>) {
  return <p {...p} className={`mt-1 text-xs text-neutral-500 ${className}`} />;
}

export function DialogBody({ className = '', ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div {...p} className={`mt-4 ${className}`} />;
}

export function DialogFooter({ className = '', ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div {...p} className={`mt-6 flex justify-end gap-2 ${className}`} />;
}

export function DialogClose({ onClose, label = 'Close' }: { onClose: () => void; label?: string }) {
  return (
    <button
      onClick={onClose}
      type="button"
      aria-label={label}
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-700"
    >
      <X className="h-4 w-4" aria-hidden />
    </button>
  );
}