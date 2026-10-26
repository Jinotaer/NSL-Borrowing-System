import { useMemo, useState, useId } from 'react';
import {
  CalendarDays,
  CalendarRange,
  FileSpreadsheet,
  Layers,
  Loader2,
  PenLine,
} from 'lucide-react';
import { reportApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { Button } from '../ui/controls';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
  DialogClose,
} from '../ui/dialog';
import type { Semester } from '../../types';
import {
  parseMonthValue,
  SEMESTER_STATUS_META,
  semesterMonthOptions,
  semesterRangeLabel,
} from '../../lib/semester';

interface ExportSummaryDialogProps {
  open: boolean;
  onClose: () => void;
  semester: Semester;
  /** YYYY-MM currently selected on the report page. */
  initialMonthValue?: string;
  initialKind?: 'EQUIPMENT' | 'APPARATUS' | 'CHEMICAL';
}

export function ExportSummaryDialog({
  open,
  onClose,
  semester,
  initialMonthValue,
  initialKind = 'EQUIPMENT',
}: ExportSummaryDialogProps) {
  const push = useUiStore((s) => s.push);
  const preparedBy = useAuthStore((s) => s.user?.fullName ?? '');
  const monthOptions = useMemo(() => semesterMonthOptions(semester), [semester]);
  const defaultMonthValue = useMemo(() => {
    if (initialMonthValue && monthOptions.some((option) => option.value === initialMonthValue)) {
      return initialMonthValue;
    }
    const nowValue = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
    return (
      monthOptions.find((option) => option.value === nowValue) ??
      monthOptions[monthOptions.length - 1]
    )?.value ?? '';
  }, [initialMonthValue, monthOptions]);

  const [monthValue, setMonthValue] = useState(defaultMonthValue);
  const [scope, setScope] = useState<'MONTH' | 'SEMESTER'>('MONTH');
  const [kind, setKind] = useState<'EQUIPMENT' | 'APPARATUS' | 'CHEMICAL'>(initialKind);
  const [reviewedBy, setReviewedBy] = useState('');
  const [includeEndOfSem, setIncludeEndOfSem] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const monthSelectId = useId();
  const reviewedById = useId();
  const selectedMonth = monthOptions.find((option) => option.value === monthValue) ?? null;
  const monthParts = parseMonthValue(monthValue);
  const kindLabel =
    kind === 'EQUIPMENT' ? 'Equipment' : kind === 'APPARATUS' ? 'Apparatus' : 'Chemical';
  const status = SEMESTER_STATUS_META[semester.status];
  const monthCount = monthOptions.length;

  const canExport =
    !exporting &&
    semester.status !== 'UPCOMING' &&
    monthCount > 0 &&
    (scope === 'SEMESTER' || Boolean(selectedMonth));

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (semester.status === 'UPCOMING') {
      setError('This semester has not started yet.');
      return;
    }
    if (scope === 'MONTH' && !monthParts) {
      setError('Choose a month inside this semester.');
      return;
    }

    setExporting(true);
    const periodStr = scope === 'SEMESTER'
      ? `${semester.academicYear}-${semester.term.toLowerCase()}`
      : `${selectedMonth?.shortLabel.replace(' ', '-') ?? monthValue}`;
    const filename = `labtrack-${scope === 'SEMESTER' ? 'semester-summary' : 'monthly-summary'}-${periodStr}-${kind.toLowerCase()}.xlsx`;

    try {
      const blob = await reportApi.downloadMonthlyExcel({
        year: monthParts?.year ?? new Date(semester.startDate).getFullYear(),
        month: monthParts?.month ?? new Date(semester.startDate).getMonth() + 1,
        kind,
        scope,
        semesterId: semester.semesterId,
        ...(kind === 'APPARATUS' ? { includeEndOfSem } : {}),
        reviewedBy: reviewedBy.trim() || undefined,
      });

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      push({
        kind: 'success',
        title: scope === 'SEMESTER' ? 'Semester workbook exported.' : 'Monthly summary exported.',
        body: `Saved as ${filename}`,
      });
      onClose();
    } catch (err) {
      const appErr = toError(err);
      setError(friendlyError(appErr.code, appErr.message));
      push({
        kind: 'error',
        title: 'Export failed.',
        body: friendlyError(appErr.code, appErr.message),
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !exporting) onClose(); }}>
      <DialogContent className="max-w-lg">
        <form onSubmit={handleExport} aria-label="Export borrowing summary">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0F5C6E]/10 text-[#0F5C6E]">
                <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <DialogTitle>Export Summary</DialogTitle>
                <DialogDescription>
                  Export one month or the whole saved semester, using its real start and
                  end dates.
                </DialogDescription>
              </div>
            </div>
            <DialogClose onClose={onClose} />
          </DialogHeader>

          <DialogBody className="space-y-4 pt-4">
            {error && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {error}
              </div>
            )}

            {/* Saved semester — the authority for every date in the workbook. */}
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                <CalendarRange className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Semester</span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-slate-900">{semester.label}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{semesterRangeLabel(semester)}</p>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${status.className}`}
                >
                  {status.label}
                </span>
              </div>
              <p className="text-[10px] leading-tight text-slate-500">
                Change the dates on the Semesters page. They are never typed into this
                export.
              </p>
            </div>

            {/* Monthly vs whole-semester workbook */}
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                <CalendarDays className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Export Scope</span>
              </div>

              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Export scope">
                {[
                  { value: 'MONTH' as const, label: 'Monthly', desc: 'One month, one sheet' },
                  {
                    value: 'SEMESTER' as const,
                    label: 'Whole Semester',
                    desc: kind === 'APPARATUS' ? 'Summary + monthly tabs' : 'Monthly tabs',
                  },
                ].map((option) => {
                  const selected = scope === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      disabled={exporting}
                      onClick={() => setScope(option.value)}
                      className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition-all ${
                        selected
                          ? 'border-[#0F5C6E] bg-[#0F5C6E]/5 text-slate-900 shadow-xs'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50/60'
                      }`}
                    >
                      <span className="text-xs font-bold">{option.label}</span>
                      <span className="mt-0.5 text-[10px] text-slate-500 leading-tight">
                        {option.desc}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div>
                <label htmlFor={monthSelectId} className="block text-xs font-semibold text-slate-700 mb-1">
                  Month {scope === 'MONTH' ? '' : '(reference)'}
                </label>
                <select
                  id={monthSelectId}
                  value={monthValue}
                  onChange={(e) => setMonthValue(e.target.value)}
                  disabled={exporting || monthOptions.length === 0}
                  className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E] disabled:bg-slate-50"
                >
                  {monthOptions.length === 0 ? (
                    <option value="">No reportable months</option>
                  ) : (
                    monthOptions.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}{option.partial ? ' (partial)' : ''}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {scope === 'SEMESTER' && (
                <p className="rounded-lg bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-600">
                  {kind === 'APPARATUS'
                    ? `Adds a Semester Summary tab with Start of Sem and End of Sem${includeEndOfSem ? '' : ' (values blank)'}, then ${monthCount} monthly tabs.`
                    : `Exports ${monthCount} monthly tabs, one per month of this semester.`}
                </p>
              )}
            </div>

            {/* Item Type / Registry Selection */}
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                <Layers className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Item Type (Registry)</span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {[
                  { value: 'EQUIPMENT', label: 'Equipment', desc: 'Machines & devices' },
                  { value: 'APPARATUS', label: 'Apparatus', desc: 'Tools & glassware' },
                  { value: 'CHEMICAL', label: 'Chemicals', desc: 'Amount used (mL / g)' },
                ].map((item) => {
                  const selected = kind === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      disabled={exporting}
                      onClick={() => setKind(item.value as 'EQUIPMENT' | 'APPARATUS' | 'CHEMICAL')}
                      className={`flex flex-col items-start rounded-xl border p-2.5 text-left transition-all ${
                        selected
                          ? 'border-[#0F5C6E] bg-[#0F5C6E]/5 text-slate-900 shadow-xs'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50/60'
                      }`}
                    >
                      <span className="text-xs font-bold">{item.label}</span>
                      <span className="mt-0.5 text-[10px] text-slate-500 leading-tight">
                        {item.desc}
                      </span>
                    </button>
                  );
                })}
              </div>

              {kind === 'APPARATUS' && (
                <label className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5">
                  <input
                    type="checkbox"
                    checked={includeEndOfSem}
                    onChange={(e) => setIncludeEndOfSem(e.target.checked)}
                    disabled={exporting}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#0F5C6E] focus:ring-[#0F5C6E]"
                  />
                  <span className="text-[11px] leading-tight text-slate-600">
                    <span className="block text-xs font-semibold text-slate-800">
                      Include End of Sem balance
                    </span>
                    Untick to keep the column but leave its values blank.
                  </span>
                </label>
              )}
            </div>

            {/* Signatories — printed under the exported table */}
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                <PenLine className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Signatories</span>
              </div>

              <div className="space-y-3">
                <div>
                  <span className="block text-xs font-semibold text-slate-700 mb-1">Prepared by</span>
                  <div
                    className="w-full truncate rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-medium text-slate-700"
                    title={preparedBy || 'Signed-in user'}
                  >
                    {preparedBy || 'Signed-in user'}
                  </div>
                  <p className="mt-1 text-[10px] leading-tight text-slate-500">
                    Filled automatically with your account.
                  </p>
                </div>

                <div>
                  <label htmlFor={reviewedById} className="block text-xs font-semibold text-slate-700 mb-1">
                    Reviewed by
                  </label>
                  <input
                    id={reviewedById}
                    type="text"
                    value={reviewedBy}
                    onChange={(e) => setReviewedBy(e.target.value)}
                    disabled={exporting}
                    maxLength={120}
                    placeholder="Reviewer's full name"
                    className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E] disabled:bg-slate-50"
                  />
                  <p className="mt-1 text-[10px] leading-tight text-slate-500">
                    Leave blank to print an empty signature line.
                  </p>
                </div>
              </div>
            </div>

            {/* Scope Summary Preview */}
            <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs space-y-1">
              <p className="font-semibold text-slate-800">
                Export Scope:{' '}
                <span className="text-[#0F5C6E]">
                  {scope === 'SEMESTER'
                    ? `${semester.label} (whole semester)`
                    : selectedMonth?.label ?? 'Select a month'}
                </span>{' '}
                &middot; {kindLabel}
              </p>
              <p className="text-slate-500 text-[11px] leading-relaxed">
                {scope === 'SEMESTER'
                  ? `${monthCount} monthly tab${monthCount === 1 ? '' : 's'}${kind === 'APPARATUS' ? ' plus a Semester Summary tab' : ''}.`
                  : 'One worksheet for the selected month, clipped to the semester dates.'}
              </p>
              {kind === 'APPARATUS' && (
                <p className="text-slate-500 text-[11px] leading-relaxed">
                  Start of Sem uses the semester's actual start date.
                  {includeEndOfSem
                    ? ' End of Sem prints the closing balance.'
                    : ' End of Sem is printed with blank values.'}
                </p>
              )}
            </div>
          </DialogBody>

          <DialogFooter className="border-t border-neutral-100 pt-3">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={exporting}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!canExport}
              className="bg-[#0F5C6E] text-white hover:bg-[#0D4F5E] text-xs inline-flex items-center gap-1.5"
            >
              {exporting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Generating Excel…</span>
                </>
              ) : (
                <>
                  <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Export Excel</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
