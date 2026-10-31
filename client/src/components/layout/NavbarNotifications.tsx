import type { RefObject } from 'react';
import { Bell, CloudOff, CheckCircle2, Clock, ArrowRight } from 'lucide-react';
import type { BorrowingTransaction } from '../../types';

interface NavbarNotificationsProps {
  containerRef: RefObject<HTMLDivElement>;
  open: boolean;
  onToggle: () => void;
  total: number;
  hasSyncIssue: boolean;
  syncError?: string | null;
  overdue: BorrowingTransaction[];
  onDismissAll: () => void;
  onNavigate: (path: string) => void;
}

export function NavbarNotifications({
  containerRef, open, onToggle, total, hasSyncIssue, syncError, overdue,
  onDismissAll, onNavigate,
}: NavbarNotificationsProps) {
  return (
        <div ref={containerRef} className="relative">
          <button
            type="button"
            onClick={() => onToggle()}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-label="Notifications"
            className="relative flex h-8 w-8 items-center justify-center rounded-lg text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 focus:outline-none"
            title={total > 0 ? `${total} active alert${total > 1 ? 's' : ''}` : 'Notifications'}
          >
            <Bell className="h-4.5 w-4.5" />
            {total > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                {total > 9 ? '9+' : total}
              </span>
            )}
          </button>

          {/* Notifications Dropdown Panel */}
          {open && (
            <div
              className="absolute right-0 top-full z-50 mt-2 w-80 sm:w-96 rounded-2xl border border-neutral-200 bg-white shadow-xl shadow-neutral-900/10 overflow-hidden"
              role="dialog"
              aria-label="Notifications Panel"
            >
              {/* Header */}
              <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-neutral-900">Notifications</span>
                  {total > 0 ? (
                    <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
                      {total} active
                    </span>
                  ) : (
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                      Up to date
                    </span>
                  )}
                </div>
                {total > 0 && (
                  <button
                    type="button"
                    onClick={onDismissAll}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 transition-colors"
                  >
                    Clear all
                  </button>
                )}
              </div>

              {/* Notification List */}
              <div className="max-h-80 overflow-y-auto divide-y divide-neutral-100">
                {/* Cloud Sync Alert */}
                {hasSyncIssue && (
                  <div className="flex items-start gap-3 p-3.5 bg-amber-50/50 hover:bg-amber-50 transition-colors">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                      <CloudOff className="h-3.5 w-3.5" />
                    </div>
                    <div className="min-w-0 flex-1 text-xs">
                      <p className="font-semibold text-amber-900">Cloud Sync Warning</p>
                      <p className="mt-0.5 text-amber-800 line-clamp-2">{syncError}</p>
                      <button
                        type="button"
                        onClick={() => {
                          onNavigate('/sync');
                        }}
                        className="mt-1.5 font-semibold text-[#0F5C6E] hover:underline"
                      >
                        Open Sync Center &rarr;
                      </button>
                    </div>
                  </div>
                )}

                {/* Overdue Borrowings */}
                {overdue.length > 0 ? (
                  overdue.map((t) => (
                    <div
                      key={t.transactionId}
                      className="group flex items-start gap-3 p-3.5 transition-colors hover:bg-neutral-50"
                    >
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600 mt-0.5">
                        <Clock className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0 flex-1 text-xs">
                        <div className="flex items-center justify-between gap-1">
                          <p className="truncate font-semibold text-neutral-900">{t.item.name}</p>
                          <span className="font-mono text-[10px] font-semibold text-red-600 bg-red-50 px-1.5 py-0.5 rounded">
                            OVERDUE
                          </span>
                        </div>
                        <p className="mt-0.5 text-neutral-600">
                          Borrowed by <span className="font-medium text-neutral-800">{t.borrower.fullName}</span>{' '}
                          <span className="text-neutral-400 font-mono">({t.borrower.studentId})</span>
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500 flex items-center gap-1">
                          <span>Due:</span>
                          <span className="font-medium text-slate-700">
                            {new Date(t.expectedReturnAt).toLocaleDateString(undefined, {
                              month: 'short',
                              day: 'numeric',
                              hour: 'numeric',
                              minute: '2-digit',
                            })}
                          </span>
                        </p>
                        <div className="mt-2 flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              onNavigate(`/borrow/${t.transactionId}`);
                            }}
                            className="font-semibold text-[#0F5C6E] hover:underline"
                          >
                            View Loan
                          </button>
                          <span className="text-slate-300">&middot;</span>
                          <button
                            type="button"
                            onClick={() => {
                              onNavigate(`/returns/${t.transactionId}`);
                            }}
                            className="font-medium text-slate-600 hover:text-slate-900"
                          >
                            Return Desk
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                ) : (
                  !hasSyncIssue && (
                    <div className="py-8 px-4 text-center">
                      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 mb-2">
                        <CheckCircle2 className="h-5 w-5" />
                      </div>
                      <p className="text-xs font-semibold text-neutral-900">All caught up</p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        No overdue borrowings or urgent system notifications.
                      </p>
                    </div>
                  )
                )}
              </div>

              {/* Footer */}
              <div className="border-t border-neutral-100 bg-neutral-50 px-4 py-2.5 text-center">
                <button
                  type="button"
                  onClick={() => {
                    onNavigate('/returns');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0F5C6E] hover:underline"
                >
                  <span>Go to Returns Desk</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
  );
}
