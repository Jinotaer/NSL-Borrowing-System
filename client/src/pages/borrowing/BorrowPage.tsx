import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Trash2, Plus, Printer } from 'lucide-react';
import { borrowerSchema, type BorrowerInput } from '../../schemas';
import { borrowingApi, equipmentApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError, UNIT_STATUS_META } from '../../constants';
import { useTransactionStore } from '../../stores/transactionStore';
import { useUiStore } from '../../stores/uiStore';
import { electron } from '../../services/electron/bridge';
import { PageHeader } from '../../components/layout/shell';
import { Button, Field, TextInput, Select } from '../../components/ui/controls';
import { Table, TableHeader, TableBody, TableFooter, TableRow, TableHead, TableCell } from '../../components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogFooter, DialogClose } from '../../components/ui/dialog';
import { TxnBadge } from '../../components/ui/Badge';
import { ErrorBanner } from '../../components/ui/states';
import { QrScanInput } from '../../components/qr/QrScan';

type Step = 'borrower' | 'items' | 'review' | 'done';

export function BorrowPage() {
  const [wizardOpen, setWizardOpen] = useState(false);
  const [search, setSearch] = useState('');
  const nav = useNavigate();

  const catalog = useQuery({ queryKey: ['equipment', { q: search }], queryFn: () => equipmentApi.list(search ? { search } : undefined) });
  const activeTxns = useQuery({ queryKey: ['txns', 'active'], queryFn: borrowingApi.active });

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Borrow" subtitle="Available equipment and active borrowings" action={<Button onClick={() => setWizardOpen(true)}><Plus className="h-4 w-4" /> Borrow equipment</Button>} />

      <div className="card p-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-ink">Equipment</h3>
          <div className="w-full sm:w-56">
            <TextInput placeholder="Search name, code, category…" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" aria-label="Search equipment" />
          </div>
        </div>
        {catalog.isPending ? (
          <p className="py-4 text-center text-sm text-slate-500">Loading equipment…</p>
        ) : (catalog.data ?? []).length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">No equipment found.</p>
        ) : (
          <CatalogTable rows={(catalog.data ?? []).slice(0, 20)} />
        )}
      </div>

      <div className="card mt-4 p-4">
        <h3 className="mb-2 font-bold text-ink">Active borrowings</h3>
        {activeTxns.isPending ? (
          <p className="py-4 text-center text-sm text-slate-500">Loading transactions…</p>
        ) : (activeTxns.data ?? []).length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">No active borrowings.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Transaction</TableHead>
                <TableHead>Borrower</TableHead>
                <TableHead>Units</TableHead>
                <TableHead>Expected return</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(activeTxns.data ?? []).map((t: any) => (
                <TableRow key={t.transactionId}>
                  <TableCell>
                    <button onClick={() => nav(`/borrow/${t.transactionId}`)} className="tnum font-medium text-lab-700 underline underline-offset-2 hover:text-lab-900">
                      {t.transactionId.slice(0, 13)}…
                    </button>
                  </TableCell>
                  <TableCell>{t.borrower.fullName}</TableCell>
                  <TableCell className="tnum">{t.items.reduce((n: number, i: any) => n + i.quantity, 0)}</TableCell>
                  <TableCell className="tnum">{new Date(t.expectedReturnAt).toLocaleDateString()}</TableCell>
                  <TableCell><TxnBadge status={t.status} /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <Dialog open={wizardOpen} onOpenChange={setWizardOpen}>
        <DialogContent className="max-w-3xl">
          {wizardOpen && <BorrowWizard onClose={() => setWizardOpen(false)} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BorrowWizard({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<Step>('borrower');
  const [borrower, setBorrower] = useState<BorrowerInput | null>(null);
  const [due, setDue] = useState('');
  const [idSurrendered, setIdSurrendered] = useState(false);
  const [doneId, setDoneId] = useState('');
  const [savedOfflineNote, setSavedOfflineNote] = useState(false);
  const [error, setError] = useState('');
  const items = useTransactionStore((s) => s.items);
  const clear = useTransactionStore((s) => s.clear);
  const push = useUiStore((s) => s.push);
  const nav = useNavigate();
  const qc = useQueryClient();

  const create = useMutation({
    mutationFn: borrowingApi.create,
    onSuccess: (txn: any) => {
      qc.invalidateQueries({ queryKey: ['txns'] });
      qc.invalidateQueries({ queryKey: ['inventory'] });
      qc.invalidateQueries({ queryKey: ['equipment'] });
      setDoneId(txn.transactionId);
      setStep('done');
      setSavedOfflineNote(true); // local-first: cloud sync follows via queue
      clear();
      push({ kind: 'success', title: 'Borrowing transaction created.' });
    },
    onError: (e) => {
      const n = toError(e);
      setError(n.code === 'LOCAL_API_UNREACHABLE' ? n.message : friendlyError(n.code, n.message));
    },
  });

  return (
    <>
      <DialogHeader>
        <div>
          <DialogTitle>Borrow equipment</DialogTitle>
          <DialogDescription>Create a new laboratory borrowing transaction.</DialogDescription>
        </div>
        <DialogClose onClose={onClose} />
      </DialogHeader>
      <DialogBody>
        <ol className="mb-4 flex gap-2 text-xs font-semibold" aria-label="Borrowing progress">
          {(['borrower', 'items', 'review', 'done'] as Step[]).map((s, i) => (
            <li key={s} className={`rounded-full px-3 py-1 ${step === s ? 'bg-lab-950 text-white' : 'bg-slate-200 text-slate-600'}`}>{i + 1}. {s[0].toUpperCase() + s.slice(1)}</li>
          ))}
        </ol>
        {error && <div className="mb-3"><ErrorBanner message={error} /></div>}

        {step === 'borrower' && (
          <BorrowerForm initial={borrower} onNext={(b) => { setBorrower(b); setError(''); setStep('items'); }} />
        )}
        {step === 'items' && (
          <ItemsStep onBack={() => setStep('borrower')} onNext={() => { items.length ? (setError(''), setStep('review')) : setError('Add at least one item.'); }} />
        )}
        {step === 'review' && borrower && (
          <ReviewStep borrower={borrower} due={due} setDue={setDue} idSurrendered={idSurrendered} setIdSurrendered={setIdSurrendered}
            busy={create.isPending}
            onBack={() => setStep('items')}
            onConfirm={() => {
              if (!due) { setError('Set the expected return date.'); return; }
              setError('');
              create.mutate({ borrower, items: items.map((i) => ({ equipmentId: i.equipmentId, unitId: i.unitId, quantity: i.quantity, conditionBefore: i.conditionBefore, notes: i.notes })), expectedReturnAt: new Date(due).toISOString(), idSurrendered });
            }} />
        )}
        {step === 'done' && (
          <div className="card p-8 text-center">
            <h2 className="text-xl font-bold text-ink">Borrowing successful</h2>
            <p className="tnum mt-1 font-mono text-sm text-slate-500">Transaction: {doneId}</p>
            {savedOfflineNote && <p className="mx-auto mt-3 max-w-md rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-900">Saved locally. Cloud synchronization follows automatically — this is not a failure.</p>}
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <Button variant="secondary" onClick={() => electron()?.print()}><Printer className="h-4 w-4" /> Print receipt</Button>
              <Button variant="secondary" onClick={() => { setStep('borrower'); setBorrower(null); }}>New borrowing</Button>
              <Button onClick={() => nav(`/borrow/${doneId}`)}>View transaction</Button>
              <Button variant="secondary" onClick={onClose}>Close</Button>
            </div>
          </div>
        )}
      </DialogBody>
      {(step === 'borrower' || step === 'items' || step === 'review') && (
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
        </DialogFooter>
      )}
    </>
  );
}

function BorrowerForm({ initial, onNext }: { initial: BorrowerInput | null; onNext: (b: BorrowerInput) => void }) {
  const { register, handleSubmit, formState: { errors } } = useForm<BorrowerInput>({ resolver: zodResolver(borrowerSchema), defaultValues: initial ?? { borrowerType: 'STUDENT' } });
  return (
    <form className="card space-y-4 p-5" onSubmit={handleSubmit(onNext)} aria-label="Borrower information">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Borrower type" error={errors.borrowerType?.message}><Select {...register('borrowerType')}><option value="STUDENT">Student</option><option value="FACULTY">Faculty</option></Select></Field>
        <Field label="Full name" error={errors.fullName?.message}><TextInput {...register('fullName')} autoComplete="off" /></Field>
        <Field label="Institutional ID number" error={errors.institutionalIdNumber?.message}><TextInput {...register('institutionalIdNumber')} className="tnum" autoComplete="off" /></Field>
        <Field label="Department" error={errors.department?.message}><TextInput {...register('department')} autoComplete="off" /></Field>
        <Field label="Course / program (if applicable)"><TextInput {...register('courseOrProgram')} autoComplete="off" /></Field>
        <Field label="Contact info (if required)"><TextInput {...register('contactInfo')} autoComplete="off" /></Field>
      </div>
      <div className="flex justify-end"><Button type="submit">Continue to equipment</Button></div>
    </form>
  );
}

function CatalogTable({ rows }: {
  rows: any[];
}) {
  return (
    <div className="mt-2 max-h-64 overflow-y-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Equipment</TableHead>
            <TableHead>How to add</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((eq: any) => (
            <TableRow key={eq.equipmentId}>
              <TableCell>
                <p className="font-semibold text-ink">{eq.name}</p>
                <p className="text-xs text-slate-500">{eq.code}</p>
              </TableCell>
              <TableCell><span className="text-xs text-slate-400">Scan QR to add</span></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function ItemsStep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const items = useTransactionStore((s) => s.items);
  const addItem = useTransactionStore((s) => s.addItem);
  const removeItem = useTransactionStore((s) => s.removeItem);
  const [localErr, setLocalErr] = useState('');
  const [search, setSearch] = useState('');
  const catalog = useQuery({ queryKey: ['equipment', { q: search }], queryFn: () => equipmentApi.list(search ? { search } : undefined) });

  return (
    <div className="grid gap-4">
      <div className="space-y-3">
        <QrScanInput onResult={(r) => {
          if (!r.borrowable) { setLocalErr(`${r.equipment?.name ?? 'Unit'} cannot be borrowed. Current status: ${UNIT_STATUS_META[r.unit.status].label}.`); return; }
          if (!r.equipment) { setLocalErr('QR matched a unit with no equipment record.'); return; }
          const res = addItem({ key: r.unit.unitId, equipmentId: r.equipment.equipmentId, equipmentName: r.equipment.name, unitId: r.unit.unitId, qrCode: r.unit.qrCode, quantity: 1, conditionBefore: 'GOOD' });
          setLocalErr(res.ok ? '' : (res.reason ?? ''));
        }} />
        <div className="card p-4">
          <label htmlFor="eq-search" className="label">Or search manually</label>
          <TextInput id="eq-search" placeholder="Name, code, or category…" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
          {catalog.isPending ? (
            <p className="mt-2 text-sm text-slate-500">Loading equipment…</p>
          ) : (catalog.data ?? []).length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No equipment found.</p>
          ) : (
            <CatalogTable rows={(catalog.data ?? []).slice(0, 20)} />
          )}
        </div>
        {localErr && <ErrorBanner message={localErr} />}
      </div>
      <div className="card h-fit p-4">
        <h3 className="font-bold text-ink">Current transaction ({items.length})</h3>
        {items.length === 0 ? <p className="mt-2 text-sm text-slate-500">No items yet. Scan a QR to add units.</p> : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Equipment</TableHead>
                <TableHead>Identifier</TableHead>
                <TableHead>Qty</TableHead>
                <TableHead>Condition</TableHead>
                <TableHead><span className="sr-only">Remove</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((i) => (
                <TableRow key={i.key}>
                  <TableCell className="font-semibold">{i.equipmentName}</TableCell>
                  <TableCell className="tnum">{i.qrCode ?? i.unitId.slice(0, 8)}</TableCell>
                  <TableCell className="tnum">{i.quantity}</TableCell>
                  <TableCell>{i.conditionBefore === 'GOOD' ? 'Good' : 'Fair'}</TableCell>
                  <TableCell>
                    <button onClick={() => removeItem(i.key)} className="text-red-700 hover:text-red-900" aria-label={`Remove ${i.equipmentName}`}><Trash2 className="h-4 w-4" /></button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableCell colSpan={2} className="font-semibold">Total units</TableCell>
                <TableCell className="tnum font-semibold">{items.reduce((n, i) => n + i.quantity, 0)}</TableCell>
                <TableCell colSpan={2} />
              </TableRow>
            </TableFooter>
          </Table>
        )}
        <div className="mt-4 flex justify-between">
          <Button variant="secondary" onClick={onBack}>Back</Button>
          <Button onClick={onNext} disabled={items.length === 0}>Review</Button>
        </div>
      </div>
    </div>
  );
}

function ReviewStep({ borrower, due, setDue, idSurrendered, setIdSurrendered, busy, onBack, onConfirm }: {
  borrower: BorrowerInput; due: string; setDue: (v: string) => void; idSurrendered: boolean;
  setIdSurrendered: (v: boolean) => void; busy: boolean; onBack: () => void; onConfirm: () => void;
}) {
  const items = useTransactionStore((s) => s.items);
  return (
    <div className="card space-y-4 p-5">
      <section aria-label="Borrowing summary">
        <h3 className="text-sm font-bold uppercase tracking-wide text-slate-500">Borrowing summary</h3>
        <p className="mt-1 text-sm"><strong>{borrower.fullName}</strong> · {borrower.borrowerType} · ID {borrower.institutionalIdNumber} · {borrower.department}</p>
        <ul className="mt-2 list-disc pl-5 text-sm">
          {items.map((i) => <li key={i.key}>{i.quantity} × {i.equipmentName}{i.qrCode ? ` (${i.qrCode})` : ''}</li>)}
        </ul>
      </section>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Expected return">
          <TextInput type="datetime-local" value={due} min={new Date().toISOString().slice(0, 16)} onChange={(e) => setDue(e.target.value)} required />
        </Field>
        <fieldset>
          <legend className="label">Institutional ID surrendered?</legend>
          <div className="flex gap-4 text-sm" role="radiogroup" aria-label="ID surrendered">
            {([true, false] as const).map((v) => (
              <label key={String(v)} className="flex items-center gap-1.5"><input type="radio" name="idS" checked={idSurrendered === v} onChange={() => setIdSurrendered(v)} /> {v ? 'Yes' : 'No'}</label>
            ))}
          </div>
          <p className="mt-1 text-xs text-slate-500">Status only — no ID photographs are ever stored.</p>
        </fieldset>
      </div>
      <div className="flex justify-between">
        <Button variant="secondary" onClick={onBack}>Back</Button>
        <Button onClick={onConfirm} disabled={busy}>{busy ? 'Saving borrowing transaction…' : 'Confirm borrowing'}</Button>
      </div>
    </div>
  );
}
