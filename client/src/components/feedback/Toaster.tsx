import { useUiStore } from '../../stores/uiStore';
import { CheckCircle2, Info, TriangleAlert, XCircle, X } from 'lucide-react';

const ICONS = {
  success: <CheckCircle2 className="h-5 w-5 text-green-700" aria-hidden />,
  warning: <TriangleAlert className="h-5 w-5 text-amber-600" aria-hidden />,
  error: <XCircle className="h-5 w-5 text-red-700" aria-hidden />,
  info: <Info className="h-5 w-5 text-lab-700" aria-hidden />,
};

// Toasts for short feedback; durable outcomes also render on the page.
export function Toaster() {
  const { toasts, dismiss } = useUiStore();
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="pointer-events-auto flex items-start gap-2 rounded-card bg-white p-3 shadow-card">
          {ICONS[t.kind]}
          <div className="flex-1">
            <p className="text-sm font-semibold text-ink">{t.title}</p>
            {t.body && <p className="text-xs text-slate-500">{t.body}</p>}
          </div>
          <button onClick={() => dismiss(t.id)} aria-label="Dismiss" className="text-slate-400 hover:text-slate-600"><X className="h-4 w-4" /></button>
        </div>
      ))}
    </div>
  );
}
