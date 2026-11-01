interface BorrowingStatusCardProps {
  totalLoans: number;
  activeCount: number;
  overdueCount: number;
  returnedCount: number;
  borrowedItems: number;
}

export function BorrowingStatusCard({
  totalLoans, activeCount, overdueCount, returnedCount, borrowedItems,
}: BorrowingStatusCardProps) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const borrowedRatio = totalLoans > 0 ? activeCount / totalLoans : 0;
  const overdueRatio = totalLoans > 0 ? overdueCount / totalLoans : 0;
  const returnedRatio = totalLoans > 0 ? returnedCount / totalLoans : 0;

  const borrowedDash = borrowedRatio * circumference;
  const overdueDash = overdueRatio * circumference;
  const returnedDash = returnedRatio * circumference;

  return (
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 lg:col-span-4">
          <div>
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-900">Borrowing status</h2>
              <span className="text-xs font-semibold text-slate-400">Status</span>
            </div>

            {/* Donut Chart and Legend */}
            <div className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-6">
              <div className="relative flex items-center justify-center">
                <svg className="h-40 w-40 -rotate-90" viewBox="0 0 160 160">
                  {/* Background Track */}
                  <circle
                    cx="80"
                    cy="80"
                    r={radius}
                    fill="none"
                    stroke="#f1f5f9"
                    strokeWidth="18"
                  />
                  {totalLoans === 0 ? (
                    <circle
                      cx="80"
                      cy="80"
                      r={radius}
                      fill="none"
                      stroke="#e2e8f0"
                      strokeWidth="18"
                    />
                  ) : (
                    <>
                      {/* Borrowed (Amber) */}
                      {borrowedDash > 0 && (
                        <circle
                          cx="80"
                          cy="80"
                          r={radius}
                          fill="none"
                          stroke="#d97706"
                          strokeWidth="18"
                          strokeDasharray={`${borrowedDash} ${circumference}`}
                          strokeDashoffset="0"
                        />
                      )}
                      {/* Overdue (Red) */}
                      {overdueDash > 0 && (
                        <circle
                          cx="80"
                          cy="80"
                          r={radius}
                          fill="none"
                          stroke="#dc2626"
                          strokeWidth="18"
                          strokeDasharray={`${overdueDash} ${circumference}`}
                          strokeDashoffset={`${-borrowedDash}`}
                        />
                      )}
                      {/* Returned (Blue) */}
                      {returnedDash > 0 && (
                        <circle
                          cx="80"
                          cy="80"
                          r={radius}
                          fill="none"
                          stroke="#2563eb"
                          strokeWidth="18"
                          strokeDasharray={`${returnedDash} ${circumference}`}
                          strokeDashoffset={`${-(borrowedDash + overdueDash)}`}
                        />
                      )}
                    </>
                  )}
                </svg>

                {/* Center text inside Donut */}
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                  <span className="text-2xl font-bold tracking-tight text-slate-900 tnum">
                    {totalLoans}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                    Loans
                  </span>
                </div>
              </div>

              {/* Legend with minimal dots */}
              <div className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                    <span className="font-medium text-slate-600">Borrowed</span>
                  </div>
                  <span className="font-semibold text-slate-900 tnum">{activeCount}</span>
                </div>
                <div className="flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
                    <span className="font-medium text-slate-600">Overdue</span>
                  </div>
                  <span className="font-semibold text-slate-900 tnum">{overdueCount}</span>
                </div>
                <div className="flex items-center justify-between gap-4 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-blue-500" />
                    <span className="font-medium text-slate-600">Returned</span>
                  </div>
                  <span className="font-semibold text-slate-900 tnum">{returnedCount}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Metric in Left Card */}
          <div className="mt-6 border-t border-slate-100 pt-4 text-center">
            <p className="text-2xl font-bold text-slate-900 tnum">
              {borrowedItems ?? 0}
            </p>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              Total Units Out On Loan
            </p>
          </div>
        </div>
  );
}
