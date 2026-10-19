import { useEffect } from 'react';

// Confirmation only for destructive/sensitive acts — never for ordinary actions.
export function ConfirmDialog({
  title, body, confirmLabel = 'Confirm', danger = false, onConfirm, onCancel, busy,
}: {
  title: string; body: string; confirmLabel?: string; danger?: boolean;
  onConfirm: () => void; onCancel: () => void; busy?: boolean;
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-md rounded-2xl border border-neutral-200 bg-white p-6">
        <div className="border-b border-neutral-100 pb-4">
          <h2 className="text-base font-semibold text-neutral-900 tracking-tight">{title}</h2>
        </div>
        <div className="pt-4">
          <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5">
            <p className="text-sm text-neutral-600 leading-relaxed">{body}</p>
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2 border-t border-neutral-100 pt-4">
          <button className="btn-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className={danger ? 'btn-danger' : 'btn-primary'} onClick={onConfirm} disabled={busy}>
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
