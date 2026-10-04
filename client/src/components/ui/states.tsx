import { PackageSearch, TriangleAlert } from 'lucide-react';
import { Skeleton } from './skeleton';

export { Skeleton, BoneyardSkeleton, BoneSuspense } from './skeleton';

// Empty states teach the next action; tables are never left blank.
export function EmptyState({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-card bg-white px-6 py-12 text-center shadow-card">
      <PackageSearch className="h-8 w-8 text-slate-400" aria-hidden />
      <h3 className="text-base font-bold text-ink">{title}</h3>
      {body && <p className="max-w-md text-sm text-slate-500">{body}</p>}
      {action}
    </div>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="flex items-center gap-3 rounded-card bg-red-50 px-4 py-3 text-sm text-red-800">
      <TriangleAlert className="h-5 w-5 shrink-0" aria-hidden />
      <span className="flex-1">{message}</span>
      {onRetry && <button onClick={onRetry} className="font-semibold underline">Retry</button>}
    </div>
  );
}

// Skeleton rows for loading tables — never a lone centered spinner in content.
export function TableSkeleton({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="card overflow-hidden" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex gap-3 border-b border-slate-100 px-4 py-3 last:border-0">
          {Array.from({ length: cols }).map((_, c) => (
            <Skeleton key={c} className="h-4 flex-1" />
          ))}
        </div>
      ))}
    </div>
  );
}
