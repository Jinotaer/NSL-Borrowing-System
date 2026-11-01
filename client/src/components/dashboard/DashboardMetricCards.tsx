import { Clock, AlertTriangle, Microscope, FlaskConical } from 'lucide-react';

interface DashboardMetricCardsProps {
  borrowedItems: number;
  activeLoans: number;
  overdueCount: number;
  totalEquipment: number;
  totalApparatus: number;
}

export function DashboardMetricCards({
  borrowedItems, activeLoans, overdueCount, totalEquipment, totalApparatus,
}: DashboardMetricCardsProps) {
  return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Card 1: Active Borrowings */}
        <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-none transition-colors hover:border-slate-300">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/75 px-4 py-2.5">
            <span className="text-xs font-semibold text-slate-700">Borrowed Items</span>
          </div>
          <div className="flex items-center gap-4 p-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-slate-50 text-slate-700">
              <Clock className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-bold tracking-tight text-slate-900 tnum">
                {borrowedItems ?? 0}
              </p>
              <p className="text-xs text-slate-500 font-medium">
                Active loans: {activeLoans ?? 0}
              </p>
            </div>
          </div>
        </div>

        {/* Card 2: Overdue items */}
        <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-none transition-colors hover:border-slate-300">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/75 px-4 py-2.5">
            <div className="flex items-center gap-1.5">
              {overdueCount > 0 && <span className="h-1.5 w-1.5 rounded-full bg-red-500" />}
              <span className={`text-xs font-semibold ${overdueCount > 0 ? 'text-red-700' : 'text-slate-700'}`}>
                Overdue returns
              </span>
            </div>
          </div>
          <div className="flex items-center gap-4 p-4">
            <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full border ${
              overdueCount > 0 ? 'border-red-200 bg-red-50/50 text-red-600' : 'border-slate-200/80 bg-slate-50 text-slate-700'
            }`}>
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <p className={`text-2xl font-bold tracking-tight tnum ${overdueCount > 0 ? 'text-red-700' : 'text-slate-900'}`}>
                {overdueCount}
              </p>
              <p className="text-xs text-slate-500 font-medium">
                {overdueCount === 0 ? 'All loans on schedule' : 'Requires follow-up'}
              </p>
            </div>
          </div>
        </div>

        {/* Card 3: Equipment Inventory */}
        <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-none transition-colors hover:border-slate-300">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/75 px-4 py-2.5">
            <span className="text-xs font-semibold text-slate-700">Equipment inventory</span>
          </div>
          <div className="flex items-center gap-4 p-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-slate-50 text-slate-700">
              <Microscope className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-bold tracking-tight text-slate-900 tnum">
                {totalEquipment ?? 0}
              </p>
              <p className="text-xs text-slate-500 font-medium">
                Serialized instruments
              </p>
            </div>
          </div>
        </div>

        {/* Card 4: Apparatus Inventory */}
        <div className="rounded-2xl border border-slate-200/90 bg-white overflow-hidden shadow-none transition-colors hover:border-slate-300">
          <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/75 px-4 py-2.5">
            <span className="text-xs font-semibold text-slate-700">Apparatus inventory</span>
          </div>
          <div className="flex items-center gap-4 p-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-slate-200/80 bg-slate-50 text-slate-700">
              <FlaskConical className="h-5 w-5" />
            </div>
            <div>
              <p className="text-2xl font-bold tracking-tight text-slate-900 tnum">
                {totalApparatus ?? 0}
              </p>
              <p className="text-xs text-slate-500 font-medium">
                Containers &amp; lab tools
              </p>
            </div>
          </div>
        </div>
      </div>
  );
}
