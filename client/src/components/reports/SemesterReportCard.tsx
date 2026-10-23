import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarRange, Search } from 'lucide-react';
import { reportApi, qk } from '../../features/queries';
import { Button, TextInput } from '../ui/controls';
import { ErrorBanner, TableSkeleton } from '../ui/states';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/table';

function isoDate(d: Date) {
  const local = new Date(d);
  local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
  return local.toISOString().slice(0, 10);
}

/**
 * Apparatus-only semester ledger. Start and end quantities are replayed from the
 * movement history on the server, so damaged/missing pieces and partial returns
 * are reflected instead of only the current stock balance.
 */
export function SemesterReportCard() {
  const today = new Date();
  const [start, setStart] = useState(`${today.getFullYear()}-01-01`);
  const [end, setEnd] = useState(isoDate(today));
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState({ start: `${today.getFullYear()}-01-01`, end: isoDate(today), search: '' });

  const valid = Boolean(start && end && start <= end);
  const q = useQuery({
    queryKey: qk.semesterReport(applied),
    queryFn: () => reportApi.semesterItems({
      start: applied.start,
      end: applied.end,
      ...(applied.search ? { search: applied.search } : {}),
    }),
    enabled: valid && Boolean(applied.start && applied.end),
  });

  const data = q.data;
  const periods = data?.periodLabels ?? [];

  const apply = () => {
    if (!valid) return;
    setApplied({ start, end, search: search.trim() });
  };

  return (
    <section className="card p-4 sm:p-5" aria-labelledby="semester-report-heading">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <CalendarRange className="h-4 w-4 text-slate-500" aria-hidden />
          <div>
            <h2 id="semester-report-heading" className="text-sm font-semibold text-slate-900">
              Semester stock movement
            </h2>
            <p className="text-xs text-slate-500">
              Apparatus start and end quantities, replayed from the movement ledger.
            </p>
          </div>
        </div>
        {data && (
          <p className="text-xs text-slate-500 tnum">
            {data.totalStart} → {data.totalEnd} units across {data.totalGroups} group(s)
          </p>
        )}
      </div>

      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(e) => { e.preventDefault(); apply(); }}
      >
        <label className="text-xs font-medium text-slate-600">
          <span className="mb-1 block">Start</span>
          <TextInput type="date" value={start} max={end || undefined} onChange={(e) => setStart(e.target.value)} />
        </label>
        <label className="text-xs font-medium text-slate-600">
          <span className="mb-1 block">End</span>
          <TextInput type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <label className="min-w-[180px] flex-1 text-xs font-medium text-slate-600">
          <span className="mb-1 block">Search</span>
          <span className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
            <TextInput
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, code or category"
              className="pl-9"
            />
          </span>
        </label>
        <Button type="submit" disabled={!valid || q.isFetching}>
          {q.isFetching ? 'Loading…' : 'Apply'}
        </Button>
      </form>

      {!valid && (
        <p role="alert" className="mt-3 text-xs font-medium text-red-700">
          The start date must be on or before the end date.
        </p>
      )}

      {data && (
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {[
            ['Started', data.totalStart],
            ['Ended', data.totalEnd],
            ['Borrowed', data.totalBorrowed],
            ['Returned', data.totalReturned],
            ['Damaged / missing', data.totalDamaged + data.totalMissing],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
              <p className="tnum mt-0.5 text-lg font-semibold text-slate-900">{value}</p>
            </div>
          ))}
        </div>
      )}

      {q.isPending ? (
        <div className="mt-4"><TableSkeleton cols={8} rows={5} /></div>
      ) : q.isError ? (
        <div className="mt-4">
          <ErrorBanner message="Cannot load the semester report from the local service." onRetry={() => q.refetch()} />
        </div>
      ) : data && data.items.length === 0 ? (
        <p className="mt-4 rounded-lg border border-dashed border-slate-200 px-4 py-8 text-center text-sm text-slate-500">
          No apparatus groups match this period and search.
        </p>
      ) : data ? (
        <div className="mt-4 overflow-x-auto">
          <Table className="min-w-[980px]">
            <TableHeader>
              <TableRow>
                <TableHead>Apparatus</TableHead>
                <TableHead className="text-center">Start</TableHead>
                <TableHead className="text-center">End</TableHead>
                <TableHead className="text-center">Change</TableHead>
                <TableHead className="text-center">Borrowed</TableHead>
                <TableHead className="text-center">Returned</TableHead>
                <TableHead className="text-center">Damaged</TableHead>
                <TableHead className="text-center">Missing</TableHead>
                {periods.map((label) => (
                  <TableHead key={label} className="text-center">{label}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.items.map((item) => {
                const delta = item.endQuantity - item.startQuantity;
                return (
                  <TableRow key={`${item.itemId}:${item.unitId}`}>
                    <TableCell>
                      <p className="text-sm font-semibold text-slate-900">{item.name}</p>
                      <p className="font-mono text-[11px] text-slate-500 tnum">
                        {item.code} · {item.category}
                      </p>
                    </TableCell>
                    <TableCell className="tnum text-center text-sm text-slate-700">{item.startQuantity}</TableCell>
                    <TableCell className="tnum text-center text-sm font-semibold text-slate-900">{item.endQuantity}</TableCell>
                    <TableCell className={`tnum text-center text-sm font-semibold ${delta < 0 ? 'text-red-700' : delta > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>
                      {delta > 0 ? `+${delta}` : delta}
                    </TableCell>
                    <TableCell className="tnum text-center text-sm text-slate-700">{item.borrowedQuantity}</TableCell>
                    <TableCell className="tnum text-center text-sm text-slate-700">{item.returnedQuantity}</TableCell>
                    <TableCell className="tnum text-center text-sm text-slate-700">{item.damagedQuantity}</TableCell>
                    <TableCell className="tnum text-center text-sm text-slate-700">{item.missingQuantity}</TableCell>
                    {item.periodCounts.map((n, i) => (
                      <TableCell key={periods[i] ?? i} className="tnum text-center text-xs text-slate-600">{n}</TableCell>
                    ))}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      ) : null}
    </section>
  );
}
