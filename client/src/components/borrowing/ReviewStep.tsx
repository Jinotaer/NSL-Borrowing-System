import { User, Package, Calendar } from 'lucide-react';
import type { BorrowerInput } from '../../schemas';
import { useTransactionStore } from '../../stores/transactionStore';
import { Button, Field, TextInput } from '../../components/ui/controls';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../components/ui/table';

// A datetime-local value is wall-clock LOCAL time, but toISOString() is UTC.
// Using the UTC string as the input's `min` lets staff pick a slot that is
// already in the past (8 hours of slack in UTC+8), which the server then rejects.
const localDateTimeMin = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

export function ReviewStep({ borrower, due, setDue, busy, onBack, onConfirm }: {
  borrower: BorrowerInput; due: string; setDue: (v: string) => void;
  busy: boolean; onBack: () => void; onConfirm: () => void;
}) {
  const items = useTransactionStore((s) => s.items);
  const totalUnits = items.reduce(
    (n, i) => n + (i.itemKind === 'CHEMICAL' ? 0 : i.quantity),
    0,
  );
  const chemicalLineCount = items.filter((i) => i.itemKind === 'CHEMICAL').length;
  const hasLendable = items.some((i) => i.itemKind !== 'CHEMICAL');

  return (
    <div className="space-y-4">
      {/* Borrower Information Card */}
      <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-neutral-100">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-neutral-100 text-neutral-600">
              <User className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-semibold text-neutral-900">{borrower.fullName}</h4>
                <span className="inline-flex items-center rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-700">
                  {borrower.borrowerType === 'STUDENT' ? 'Student' : 'Faculty'}
                </span>
              </div>
              <p className="font-mono text-xs text-neutral-500 tnum">
                ID: {borrower.studentId}
              </p>
            </div>
          </div>
        </div>

        <dl className={`grid grid-cols-2 gap-3 pt-3 text-xs ${borrower.borrowerType === 'FACULTY' ? 'sm:grid-cols-2' : 'sm:grid-cols-4'}`}>
          <div>
            <dt className="text-neutral-500">College</dt>
            <dd className="mt-0.5 font-medium text-neutral-900 truncate" title={borrower.college}>
              {borrower.college || '—'}
            </dd>
          </div>
          {borrower.borrowerType === 'FACULTY' ? (
            <div>
              <dt className="text-neutral-500">Department</dt>
              <dd className="mt-0.5 font-medium text-neutral-900 truncate" title={borrower.department}>
                {borrower.department || '—'}
              </dd>
            </div>
          ) : (
            <>
              <div>
                <dt className="text-neutral-500">Course / Program</dt>
                <dd className="mt-0.5 font-medium text-neutral-900 truncate" title={borrower.course}>
                  {borrower.course || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-neutral-500">Year level</dt>
                <dd className="mt-0.5 font-medium text-neutral-900">
                  {borrower.yearLevel ? `Year ${borrower.yearLevel}` : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-neutral-500">Instructor</dt>
                <dd className="mt-0.5 font-medium text-neutral-900 truncate" title={borrower.instructor}>
                  {borrower.instructor || '—'}
                </dd>
              </div>
            </>
          )}
        </dl>
      </div>

      {/* Items to Borrow Card */}
      <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5">
        <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
          <div className="flex items-center gap-2">
            <Package className="h-4 w-4 text-neutral-500" />
            <h4 className="text-sm font-semibold text-neutral-900">Items and chemicals</h4>
            <span className="inline-flex items-center justify-center rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-700 tnum">
              {items.length}
            </span>
          </div>
          <span className="text-xs text-neutral-500 tnum">
            {totalUnits} unit{totalUnits === 1 ? '' : 's'}
            {chemicalLineCount > 0 && ` · ${chemicalLineCount} chemical${chemicalLineCount === 1 ? '' : 's'}`}
          </span>
        </div>

        <div className="mt-3 max-h-[220px] overflow-y-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead>Code</TableHead>
                <TableHead className="text-center">Qty / amount</TableHead>
                <TableHead>Condition</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((i) => (
                <TableRow key={i.key}>
                  <TableCell className="font-semibold text-neutral-900 text-xs sm:text-sm">
                    {i.name}
                  </TableCell>
                  <TableCell className="tnum font-mono text-xs text-neutral-600">
                    {i.code}
                  </TableCell>
                  <TableCell className="tnum text-xs text-neutral-700 text-center">
                    {i.itemKind === 'CHEMICAL'
                      ? `${i.amount || 0} ${i.unit === 'ML' ? 'mL' : 'g'}`
                      : i.quantity}
                  </TableCell>
                  <TableCell className="text-xs text-neutral-600">
                    {i.itemKind === 'CHEMICAL'
                      ? '—'
                      : i.conditionBefore === 'FAIR' ? 'Fair' : 'Good'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Chemicals never come back, so only lendables need a due date. */}
      {hasLendable && (
        <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5">
          <div className="flex items-center gap-2 mb-3">
            <Calendar className="h-4 w-4 text-neutral-500" />
            <h4 className="text-sm font-semibold text-neutral-900">Expected return schedule</h4>
          </div>
          <Field label="Expected return date and time" htmlFor="expected-due">
            <TextInput
              id="expected-due"
              type="datetime-local"
              value={due}
              min={localDateTimeMin()}
              onChange={(e) => setDue(e.target.value)}
              required
            />
          </Field>
          <p className="mt-1.5 text-xs text-neutral-500">
            This due date and time applies to every item in the batch.
          </p>
        </div>
      )}

      {/* Modal Actions */}
      <div className="flex items-center justify-between border-t border-neutral-100 pt-4">
        <Button variant="secondary" onClick={onBack}>Back</Button>
        <Button onClick={onConfirm} disabled={busy}>
          {busy ? 'Saving transaction…' : 'Confirm transaction'}
        </Button>
      </div>
    </div>
  );
}
