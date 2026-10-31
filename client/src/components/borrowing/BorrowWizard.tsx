import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { CalendarRange } from 'lucide-react';
import type { BorrowerInput } from '../../schemas';
import { borrowingApi, qk } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useTransactionStore } from '../../stores/transactionStore';
import { useUiStore } from '../../stores/uiStore';
import type { BorrowingTransaction, ChemicalTransaction, Semester } from '../../types';
import { semesterRangeLabel } from '../../lib/semester';
import { cn } from '../../lib/utils';
import { Button } from '../../components/ui/controls';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogClose,
} from '../../components/ui/dialog';
import { ErrorBanner } from '../../components/ui/states';
import { BorrowerForm } from './BorrowerForm';
import { ItemsStep } from './ItemsStep';
import { ReviewStep } from './ReviewStep';

type Step = 'borrower' | 'items' | 'review' | 'done';

// The server rejects an expectedReturnAt that is not in the future, so name the
// staff-facing field rather than echoing "body.borrower.studentId".
const FIELD_LABELS: Record<string, string> = {
  'body.borrower.borrowerType': 'Borrower type',
  'body.borrower.studentId': 'Student ID number',
  'body.borrower.fullName': 'Full name',
  'body.borrower.course': 'Course / program',
  'body.borrower.yearLevel': 'Year level',
  'body.borrower.college': 'College',
  'body.borrower.instructor': 'Instructor',
  'body.borrower.department': 'Department',
  'body.expectedReturnAt': 'Expected return date',
  'body.items': 'Items',
};
const fieldLabel = (field: string) => FIELD_LABELS[field] ?? field;

export function BorrowWizard({ semester, onClose }: { semester: Semester; onClose: () => void }) {
  const [step, setStep] = useState<Step>('borrower');
  const [borrower, setBorrower] = useState<BorrowerInput | null>(null);
  const [due, setDue] = useState('');
  const [done, setDone] = useState<null | {
    batchId: string | null;
    transactions: BorrowingTransaction[];
    chemicalUsage: ChemicalTransaction | null;
  }>(null);
  const [savedOfflineNote, setSavedOfflineNote] = useState(false);
  const [error, setError] = useState('');
  const items = useTransactionStore((s) => s.items);
  const clear = useTransactionStore((s) => s.clear);
  const push = useUiStore((s) => s.push);
  const nav = useNavigate();
  const qc = useQueryClient();

  const create = useMutation({
    mutationFn: borrowingApi.create,
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['txns'] });
      qc.invalidateQueries({ queryKey: ['inventory'] });
      qc.invalidateQueries({ queryKey: ['equipment'] });
      qc.invalidateQueries({ queryKey: qk.chemicals });
      qc.invalidateQueries({ queryKey: qk.chemicalUsages });
      qc.invalidateQueries({ queryKey: ['reports'] });
      setDone({
        batchId: result.batch?.batchId ?? null,
        transactions: result.transactions,
        chemicalUsage: result.chemicalUsage,
      });
      setStep('done');
      setSavedOfflineNote(true); // local-first: cloud sync follows via queue
      clear();
      push({ kind: 'success', title: 'Borrowing recorded.' });
    },
    onError: (e) => {
      const n = toError(e);
      if (n.code === 'LOCAL_API_UNREACHABLE') { setError(n.message); return; }
      // VALIDATION_ERROR on this step is never about a field the user can still
      // see, so the per-field reason the server sent is the only useful message.
      if (n.details?.length) {
        setError(n.details.map((d) => `${fieldLabel(d.field)}: ${d.message}`).join(' · '));
        return;
      }
      setError(friendlyError(n.code, n.message));
    },
  });

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className={cn('w-full transition-all duration-200', step === 'items' ? 'max-w-6xl xl:max-w-7xl' : 'max-w-3xl')}>
        <DialogHeader className="border-b border-neutral-100 pb-4">
          <div>
            <DialogTitle>Borrow items</DialogTitle>
            <DialogDescription>
              Record equipment and apparatus loans, and chemical usage, in one transaction.
            </DialogDescription>
          </div>
          <DialogClose onClose={onClose} />
        </DialogHeader>
        <DialogBody className="pt-2">
          <ol className="mb-4 flex gap-2 text-xs font-semibold" aria-label="Borrowing progress">
            {(['borrower', 'items', 'review', 'done'] as Step[]).map((s, i) => (
              <li key={s} className={`rounded-full px-3 py-1 ${step === s ? 'bg-lab-950 text-white' : 'bg-slate-200 text-slate-600'}`}>{i + 1}. {s[0].toUpperCase() + s.slice(1)}</li>
            ))}
          </ol>
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-lab-100 bg-lab-50/60 px-3 py-2 text-xs text-neutral-700">
            <CalendarRange className="mt-0.5 h-4 w-4 shrink-0 text-lab-700" aria-hidden />
            <p>
              <span className="font-semibold text-ink">{semester.label}</span>
              {' · '}
              {semesterRangeLabel(semester)}. Borrowing is recorded only inside this term.
            </p>
          </div>
          {error && <div className="mb-3"><ErrorBanner message={error} /></div>}

          {step === 'borrower' && (
            <BorrowerForm initial={borrower} onNext={(b) => { setBorrower(b); setError(''); setStep('items'); }} />
          )}
          {step === 'items' && (
            <ItemsStep
              onBack={() => setStep('borrower')}
              onNext={() => {
                if (!items.length) {
                  setError('Add at least one item.');
                  return;
                }
                const chemical = items.find(
                  (i) => i.itemKind === 'CHEMICAL' && !(Number(i.amount) > 0),
                );
                if (chemical) {
                  setError(`Enter the amount used for ${chemical.code}.`);
                  return;
                }
                const over = items.find(
                  (i) =>
                    i.itemKind === 'CHEMICAL' &&
                    Number(i.amount) > i.remainingAmount,
                );
                if (over && over.itemKind === 'CHEMICAL') {
                  setError(
                    `${over.code} only has ${over.remainingAmount} ${over.unit === 'ML' ? 'mL' : 'g'} remaining.`,
                  );
                  return;
                }
                setError('');
                setStep('review');
              }}
            />
          )}
          {step === 'review' && borrower && (
            <ReviewStep borrower={borrower} due={due} setDue={setDue}
              busy={create.isPending}
              onBack={() => setStep('items')}
              onConfirm={() => {
                const hasLendable = items.some((i) => i.itemKind !== 'CHEMICAL');
                if (hasLendable && !due) { setError('Set the expected return date.'); return; }
                setError('');
                create.mutate({
                  borrower,
                  items: items.map((i) =>
                    i.itemKind === 'CHEMICAL'
                      ? {
                          itemKind: 'CHEMICAL',
                          chemicalId: i.chemicalId,
                          amount: Number(i.amount),
                        }
                      : {
                          itemKind: i.itemKind,
                          itemId: i.itemId,
                          unitId: i.unitId,
                          conditionBefore: i.conditionBefore,
                          notes: i.notes,
                          quantity: i.quantity,
                        },
                  ),
                  ...(hasLendable ? { expectedReturnAt: new Date(due).toISOString() } : {}),
                });
              }} />
          )}
          {step === 'done' && done && (
            <div className="rounded-xl border border-neutral-200/90 bg-white p-8 text-center">
              <h2 className="text-xl font-bold text-ink">Transaction recorded</h2>
              {done.batchId && (
                <p className="tnum mt-1 font-mono text-sm text-slate-500">Batch: {done.batchId}</p>
              )}
              {done.transactions.length > 0 && (
                <ul className="mx-auto mt-4 max-w-md space-y-1.5 text-left">
                  {done.transactions.map((t) => (
                    <li key={t.transactionId} className="flex items-center justify-between gap-3 rounded-lg border border-neutral-100 px-3 py-2 text-xs">
                      <span className="min-w-0 truncate">
                        <span className="font-mono text-neutral-500 tnum">{t.item.code}</span>{' '}
                        <span className="font-medium text-neutral-900">{t.item.name}</span>
                      </span>
                      <span className="shrink-0 font-mono font-semibold text-neutral-800 tnum">
                        {t.item.quantity > 1 && <span className="mr-2 text-neutral-500">×{t.item.quantity}</span>}
                        {t.transactionId}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {done.chemicalUsage && (
                <div className="mx-auto mt-4 max-w-md rounded-lg border border-neutral-100 px-3 py-2 text-left">
                  <p className="font-mono text-xs text-neutral-500 tnum">
                    Chemical receipt: {done.chemicalUsage.transactionId}
                  </p>
                  <ul className="mt-1 space-y-1">
                    {done.chemicalUsage.lines.map((line) => (
                      <li key={line.chemicalId} className="flex items-center justify-between gap-3 text-xs">
                        <span className="min-w-0 truncate">
                          <span className="font-mono text-neutral-500 tnum">{line.code}</span>{' '}
                          <span className="font-medium text-neutral-900">{line.name}</span>
                        </span>
                        <span className="shrink-0 font-semibold text-neutral-800 tnum">
                          {line.amount} {line.unit === 'ML' ? 'mL' : 'g'}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {savedOfflineNote && <p className="mx-auto mt-3 max-w-md rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">Saved locally. Cloud synchronization follows automatically — this is not a failure.</p>}
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {/* <Button variant="secondary" onClick={() => electron()?.print()}><Printer className="h-4 w-4" /> Print receipt</Button> */}
                <Button variant="secondary" onClick={() => { setStep('borrower'); setBorrower(null); setDone(null); setDue(''); }}>New transaction</Button>
                {done.batchId && (
                  <Button onClick={() => nav(`/borrow/batches/${done.batchId}`)}>View batch</Button>
                )}
                <Button variant="secondary" onClick={onClose}>Close</Button>
              </div>
            </div>
          )}
        </DialogBody>
        {/* {(step === 'borrower' || step === 'items' || step === 'review') && (
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>Cancel</Button>
          </DialogFooter>
        )} */}
      </DialogContent>
    </Dialog>
  );
}
