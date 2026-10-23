import { useEffect, useState, useId } from 'react';
import { FileSpreadsheet, Loader2, Calendar, CalendarRange, Layers, PenLine } from 'lucide-react';
import { reportApi } from '../../features/queries';
import { toError } from '../../services/api/client';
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

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The desktop app has no academic-calendar setting. These defaults follow the
// common BukSU terms, and the two date fields stay editable for other calendars.
function defaultSemesterRange(year: number, month: number) {
  if (month >= 8) return { start: `${year}-08-01`, end: `${year}-12-31` };
  if (month <= 5) return { start: `${year}-01-01`, end: `${year}-05-31` };
  return { start: `${year}-06-01`, end: `${year}-07-31` };
}

function shortDate(value: string) {
  if (!value) return '';
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

interface ExportSummaryDialogProps {
  open: boolean;
  onClose: () => void;
  initialYear?: number;
  initialMonth?: number;
  initialKind?: 'EQUIPMENT' | 'APPARATUS';
}

export function ExportSummaryDialog({
  open,
  onClose,
  initialYear,
  initialMonth,
  initialKind = 'EQUIPMENT',
}: ExportSummaryDialogProps) {
  const push = useUiStore((s) => s.push);
  const preparedBy = useAuthStore((s) => s.user?.fullName ?? '');
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;

  const [year, setYear] = useState<number>(initialYear ?? currentYear);
  const [month, setMonth] = useState<number>(initialMonth ?? currentMonth);
  const [kind, setKind] = useState<'EQUIPMENT' | 'APPARATUS'>(initialKind);
  const [semesterStart, setSemesterStart] = useState(
    () => defaultSemesterRange(initialYear ?? currentYear, initialMonth ?? currentMonth).start,
  );
  const [semesterEnd, setSemesterEnd] = useState(
    () => defaultSemesterRange(initialYear ?? currentYear, initialMonth ?? currentMonth).end,
  );
  const [reviewedBy, setReviewedBy] = useState('');
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const yearSelectId = useId();
  const monthSelectId = useId();
  const semesterStartId = useId();
  const semesterEndId = useId();
  const reviewedById = useId();

  // Keep the semester default in step with the selected report period. The
  // dates remain editable, so a different academic calendar can be used.
  useEffect(() => {
    const range = defaultSemesterRange(year, month);
    setSemesterStart(range.start);
    setSemesterEnd(range.end);
  }, [year, month]);

  const semesterValid =
    kind !== 'APPARATUS' ||
    (Boolean(semesterStart && semesterEnd) && semesterStart <= semesterEnd);

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (kind === 'APPARATUS' && (!semesterStart || !semesterEnd || semesterStart > semesterEnd)) {
      setError('Choose a semester start date that is on or before the end date.');
      return;
    }

    setExporting(true);

    const periodStr = month > 0 ? `${SHORT_MONTHS[month - 1]}-${year}` : `${year}`;
    const kindStr = kind === 'EQUIPMENT' ? 'equipment' : 'apparatus';
    const filename = `labtrack-monthly-summary-${periodStr}-${kindStr}.xlsx`;

    try {
      const blob = await reportApi.downloadMonthlyExcel({
        year,
        month: month > 0 ? month : undefined as any,
        kind,
        semesterStart: kind === 'APPARATUS' ? semesterStart : undefined,
        semesterEnd: kind === 'APPARATUS' ? semesterEnd : undefined,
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
        title: 'Monthly summary exported.',
        body: `Saved as ${filename}`,
      });
      onClose();
    } catch (err) {
      const appErr = toError(err);
      setError(appErr.message || 'Failed to generate monthly summary Excel report.');
      push({
        kind: 'error',
        title: 'Export failed.',
        body: appErr.message,
      });
    } finally {
      setExporting(false);
    }
  };

  const periodLabel = month > 0 ? `${MONTH_NAMES[month - 1]} ${year}` : `Full Year ${year}`;
  const kindLabel = kind === 'EQUIPMENT' ? 'Equipment items only' : 'Apparatus items only';

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !exporting) onClose(); }}>
      <DialogContent className="max-w-lg">
        <form onSubmit={handleExport} aria-label="Export monthly borrowing summary">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0F5C6E]/10 text-[#0F5C6E]">
                <FileSpreadsheet className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <DialogTitle>Export Monthly Summary</DialogTitle>
                <DialogDescription>
                  Configure period and registry filters to export item borrowing records.
                </DialogDescription>
              </div>
            </div>
            <DialogClose onClose={onClose} />
          </DialogHeader>

          <DialogBody className="space-y-4 pt-4">
            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {error}
              </div>
            )}

            {/* Time Period Controls */}
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                <Calendar className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Report Period</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                {/* Year Selection */}
                <div>
                  <label htmlFor={yearSelectId} className="block text-xs font-semibold text-slate-700 mb-1">
                    Year
                  </label>
                  <select
                    id={yearSelectId}
                    value={year}
                    onChange={(e) => setYear(Number(e.target.value))}
                    disabled={exporting}
                    className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E] disabled:bg-slate-50"
                  >
                    {[currentYear, currentYear - 1, currentYear - 2, currentYear - 3].map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Month Selection */}
                <div>
                  <label htmlFor={monthSelectId} className="block text-xs font-semibold text-slate-700 mb-1">
                    Month
                  </label>
                  <select
                    id={monthSelectId}
                    value={month}
                    onChange={(e) => setMonth(Number(e.target.value))}
                    disabled={exporting}
                    className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E] disabled:bg-slate-50"
                  >
                    {MONTH_NAMES.map((mName, idx) => (
                      <option key={idx + 1} value={idx + 1}>
                        {mName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Item Type / Registry Selection */}
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                <Layers className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                <span>Item Type (Registry)</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {[
                  { value: 'EQUIPMENT', label: 'Equipment', desc: 'Machines & devices' },
                  { value: 'APPARATUS', label: 'Apparatus', desc: 'Tools & glassware' },
                ].map((item) => {
                  const selected = kind === item.value;
                  return (
                    <button
                      key={item.value}
                      type="button"
                      disabled={exporting}
                      onClick={() => setKind(item.value as 'EQUIPMENT' | 'APPARATUS')}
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
            </div>

            {/* Semester range — apparatus workbooks add opening/closing columns */}
            {kind === 'APPARATUS' && (
              <div className="rounded-xl border border-neutral-200/90 bg-white p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <CalendarRange className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  <span>Semester Range</span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor={semesterStartId} className="block text-xs font-semibold text-slate-700 mb-1">
                      Start of Sem
                    </label>
                    <input
                      id={semesterStartId}
                      type="date"
                      value={semesterStart}
                      max={semesterEnd || undefined}
                      onChange={(e) => setSemesterStart(e.target.value)}
                      disabled={exporting}
                      className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E] disabled:bg-slate-50"
                    />
                  </div>

                  <div>
                    <label htmlFor={semesterEndId} className="block text-xs font-semibold text-slate-700 mb-1">
                      End of Sem
                    </label>
                    <input
                      id={semesterEndId}
                      type="date"
                      value={semesterEnd}
                      min={semesterStart || undefined}
                      onChange={(e) => setSemesterEnd(e.target.value)}
                      disabled={exporting}
                      className="w-full rounded-xl border border-neutral-200 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-[#0F5C6E] focus:outline-none focus:ring-1 focus:ring-[#0F5C6E] disabled:bg-slate-50"
                    />
                  </div>
                </div>

                <p className="text-[10px] leading-tight text-slate-500">
                  Adds Start of Sem and End of Sem stock columns to the apparatus workbook.
                  Defaults to the semester containing the selected month; adjust it if your
                  academic calendar differs.
                </p>
                {!semesterValid && (
                  <p role="alert" className="text-xs font-medium text-red-700">
                    The start of the semester must be on or before the end.
                  </p>
                )}
              </div>
            )}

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
                Export Scope: <span className="text-[#0F5C6E]">{periodLabel}</span> &middot; {kindLabel}
              </p>
              <p className="text-slate-500 text-[11px] leading-relaxed">
                Every registered item in this registry is exported on its own row with its weekly
                usage for the selected period.
              </p>
              {kind === 'APPARATUS' && semesterValid && (
                <p className="text-slate-500 text-[11px] leading-relaxed">
                  Semester: {shortDate(semesterStart)} – {shortDate(semesterEnd)}. The workbook
                  includes Start of Sem and End of Sem stock columns.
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
              disabled={exporting || !semesterValid}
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
