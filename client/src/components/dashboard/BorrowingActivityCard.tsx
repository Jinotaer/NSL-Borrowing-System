import { Calendar, RotateCcw } from 'lucide-react';

// Helper to calculate smooth bezier curves for SVG
function pointsToSmoothPath(points: { x: number; y: number }[]) {
  if (points.length === 0) return '';
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = i > 0 ? points[i - 1] : points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = i < points.length - 2 ? points[i + 2] : p2;

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;

    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

interface BorrowingActivityCardProps {
  chartData: { borrowCounts: number[]; returnCounts: number[]; maxVal: number };
  days: Date[];
  weeklyBorrowCount: number;
  weeklyReturnCount: number;
  borrowedItems: number;
  onRefresh: () => void;
}

export function BorrowingActivityCard({
  chartData, days, weeklyBorrowCount, weeklyReturnCount, borrowedItems, onRefresh,
}: BorrowingActivityCardProps) {
  const svgWidth = 540;
  const svgHeight = 160;
  const padX = 35;
  const padY = 25;
  const chartW = svgWidth - 2 * padX;
  const chartH = svgHeight - 2 * padY;

  const borrowPoints = chartData.borrowCounts.map((val, i) => ({
    x: padX + (i / 6) * chartW,
    y: padY + chartH - (val / chartData.maxVal) * chartH,
  }));
  const returnPoints = chartData.returnCounts.map((val, i) => ({
    x: padX + (i / 6) * chartW,
    y: padY + chartH - (val / chartData.maxVal) * chartH,
  }));

  const borrowCurve = pointsToSmoothPath(borrowPoints);
  const returnCurve = pointsToSmoothPath(returnPoints);

  return (
        <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 lg:col-span-8">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <h2 className="text-sm font-bold text-slate-900">Borrowing activity</h2>
              <div className="flex items-center gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-none">
                  <Calendar className="h-3.5 w-3.5 text-slate-500" />
                  <span>This Week</span>
                </div>
                <button
                  type="button"
                  onClick={onRefresh}
                  title="Refresh activity"
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Sub-card with Borrowed vs Returned KPIs */}
            <div className="mt-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-8 rounded-xl border border-slate-200/80 bg-slate-50/60 px-5 py-3">
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#0F5C6E]" aria-hidden="true" />
                    Borrowed
                  </p>
                  <p className="text-xl font-bold text-slate-900 tnum">{weeklyBorrowCount}</p>
                </div>
                <div className="h-8 w-px bg-slate-200" />
                <div>
                  <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <span className="h-1.5 w-1.5 rounded-full bg-slate-300" aria-hidden="true" />
                    Returned
                  </p>
                  <p className="text-xl font-bold text-slate-900 tnum">{weeklyReturnCount}</p>
                </div>
              </div>

              <div className="text-right">
                <p className="text-xs font-medium text-slate-500">Active now</p>
                <p className="text-xs font-semibold text-slate-700">
                  <span className="font-bold text-[#0F5C6E]">{borrowedItems ?? 0}</span> pieces on loan
                </p>
              </div>
            </div>

            {/* Minimal SVG Line / Curve Chart (No heavy gradients, clean strokes) */}
            <div className="mt-4 w-full overflow-hidden">
              <svg className="w-full h-44" viewBox={`0 0 ${svgWidth} ${svgHeight}`} preserveAspectRatio="none">
                {/* Horizontal reference grid lines */}
                {[0, 0.33, 0.66, 1].map((ratio) => {
                  const y = padY + chartH * ratio;
                  const labelVal = Math.round(chartData.maxVal * (1 - ratio));
                  return (
                    <g key={ratio}>
                      <line
                        x1={padX}
                        y1={y}
                        x2={svgWidth - padX}
                        y2={y}
                        stroke="#f1f5f9"
                        strokeWidth="1"
                        strokeDasharray="4 4"
                      />
                      <text
                        x={padX - 8}
                        y={y + 3}
                        textAnchor="end"
                        className="text-[10px] fill-slate-400 font-sans"
                      >
                        {labelVal}
                      </text>
                    </g>
                  );
                })}

                {/* Return Curve (Muted Slate) */}
                {returnCurve && (
                  <path
                    d={returnCurve}
                    fill="none"
                    stroke="#cbd5e1"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                )}

                {/* Borrow Curve (Lab Accent / Dark Slate) */}
                {borrowCurve && (
                  <path
                    d={borrowCurve}
                    fill="none"
                    stroke="#0F5C6E"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                )}

                {/* Points on Borrow Curve */}
                {borrowPoints.map((pt, i) => (
                  <circle
                    key={i}
                    cx={pt.x}
                    cy={pt.y}
                    r="3.5"
                    fill="#ffffff"
                    stroke="#0F5C6E"
                    strokeWidth="2"
                  />
                ))}
              </svg>

              {/* X-Axis Day Labels */}
              <div className="flex justify-between px-8 text-[11px] font-medium text-slate-400">
                {days.map((d, i) => (
                  <span key={i} className="tnum">
                    {d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
  );
}
