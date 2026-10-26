import { useState, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import {
  Trash2, Plus, Minus, Printer, Search, ScanLine, Check, X, User, Package, Calendar,
  CalendarRange, AlertTriangle, FlaskConical,
} from 'lucide-react';
import type { BorrowerInput } from '../../schemas';
import {
  borrowingApi, inventoryItemsApi, qk, useChemicals, useCurrentSemester,
} from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useTransactionStore, cartKey } from '../../stores/transactionStore';
import { useUiStore } from '../../stores/uiStore';
import type {
  BorrowingTransaction, Chemical, ChemicalTransaction, InventoryItem, Semester,
} from '../../types';
import { electron } from '../../services/electron/bridge';
import { isChemicalCode, isUnitCode } from '../../lib/scan';
import { semesterRangeLabel } from '../../lib/semester';
import { cn } from '../../lib/utils';
import { PageHeader } from '../../components/layout/shell';
import { BorrowerForm } from '../../components/borrowing/BorrowerForm';
import { Button, Field, TextInput, Select } from '../../components/ui/controls';
import { Table, TableHeader, TableBody, TableFooter, TableRow, TableHead, TableCell } from '../../components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogBody, DialogFooter, DialogClose } from '../../components/ui/dialog';
import { EmptyState, TableSkeleton, ErrorBanner } from '../../components/ui/states';
import { Pagination } from '../../components/ui/Pagination';
import { StatusPill } from '../../components/registry/StatusPill';
import { isLendable, statusCount, statusTitle } from '../../components/registry/types';
import { useBarcodeScannerFocus, useBarcodeSubmit, useGlobalScanFallback } from '../../hooks/useBarcodeScanner';
import { BorrowingsTable } from '../../components/borrowing/BorrowingsTable';
import { BorrowingsToolbar } from '../../components/borrowing/BorrowingsToolbar';
import {
  PAGE_SIZES,
  type BorrowScope, type BorrowSortField, type BorrowSortOrder,
} from '../../components/borrowing/types';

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

// A datetime-local value is wall-clock LOCAL time, but toISOString() is UTC.
// Using the UTC string as the input's `min` lets staff pick a slot that is
// already in the past (8 hours of slack in UTC+8), which the server then rejects.
const localDateTimeMin = () => {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};

export function BorrowPage() {
  const [wizardOpen, setWizardOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [scope, setScope] = useState<BorrowScope>('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [sortField, setSortField] = useState<BorrowSortField>('due');
  const [sortOrder, setSortOrder] = useState<BorrowSortOrder>('asc');
  const nav = useNavigate();
  const currentSemester = useCurrentSemester();
  const activeSemester = currentSemester.data ?? null;
  const semesterReady = currentSemester.isSuccess && Boolean(activeSemester);

  const activeTxns = useQuery({
    queryKey: qk.activeTxns,
    queryFn: borrowingApi.active,
  });
  const overdueTxns = useQuery({
    queryKey: qk.overdueTxns,
    queryFn: borrowingApi.overdue,
  });
  const returnedTxns = useQuery({
    queryKey: qk.returnedTxns,
    queryFn: borrowingApi.returned,
  });

  // Scope drives which list is shown: all, active borrowings, overdue, or returned.
  const raw: BorrowingTransaction[] = useMemo(() => {
    if (scope === 'ALL') {
      const all = [
        ...(activeTxns.data ?? []),
        ...(overdueTxns.data ?? []),
        ...(returnedTxns.data ?? []),
      ];
      // Deduplicate: overdue items also appear in the active list.
      const seen = new Set<string>();
      return all.filter((t) => {
        if (seen.has(t.transactionId)) return false;
        seen.add(t.transactionId);
        return true;
      });
    }
    if (scope === 'OVERDUE') return overdueTxns.data ?? [];
    if (scope === 'RETURNED') return returnedTxns.data ?? [];
    return activeTxns.data ?? [];
  }, [scope, activeTxns.data, overdueTxns.data, returnedTxns.data]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return raw;
    return raw.filter((t) => {
      if (t.borrower.fullName?.toLowerCase().includes(q)) return true;
      if (t.borrower.studentId?.toLowerCase().includes(q)) return true;
      if (t.transactionId?.toLowerCase().includes(q)) return true;
      if (t.borrower.college?.toLowerCase().includes(q)) return true;
      if (t.borrower.course?.toLowerCase().includes(q)) return true;
      if (t.borrower.department?.toLowerCase().includes(q)) return true;
      if (t.batchId?.toLowerCase().includes(q)) return true;
      return (
        t.item.code?.toLowerCase().includes(q) || t.item.name?.toLowerCase().includes(q)
      );
    });
  }, [raw, search]);

  const sortedRows = useMemo(() => {
    return [...filteredRows].sort((a, b) => {
      let cmp = 0;
      if (sortField === 'borrower') cmp = a.borrower.fullName.localeCompare(b.borrower.fullName);
      else if (sortField === 'idNumber') cmp = a.borrower.studentId.localeCompare(b.borrower.studentId);
      else if (sortField === 'college') cmp = (a.borrower.college || '').localeCompare(b.borrower.college || '');
      else if (sortField === 'transaction') cmp = a.transactionId.localeCompare(b.transactionId);
      else if (sortField === 'due') cmp = new Date(a.expectedReturnAt).getTime() - new Date(b.expectedReturnAt).getTime();
      else if (sortField === 'item') cmp = a.item.code.localeCompare(b.item.code);
      return sortOrder === 'asc' ? cmp : -cmp;
    });
  }, [filteredRows, sortField, sortOrder]);

  const paginatedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, page, pageSize]);

  const filtered = search.trim().length > 0;
  const isPending = activeTxns.isPending || overdueTxns.isPending || returnedTxns.isPending;
  const isError = activeTxns.isError || overdueTxns.isError || returnedTxns.isError;

  const handleSort = (field: BorrowSortField) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      // A fresh column always starts ascending, which for the return date means
      // the soonest deadline floats to the top.
      setSortOrder('asc');
    }
    setPage(1);
  };

  const changeScope = (next: BorrowScope) => {
    setScope(next);
    setPage(1);
  };

  const resetFilters = () => {
    setSearch('');
    setPage(1);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Borrow"
        subtitle={
          activeSemester
            ? `${activeSemester.label} · ${semesterRangeLabel(activeSemester)}`
            : 'Items currently signed out, and the ones past their return date.'
        }
        action={
          <Button
            onClick={() => setWizardOpen(true)}
            disabled={!semesterReady}
            className="inline-flex items-center gap-1.5"
            title={
              semesterReady
                ? 'Start a borrowing'
                : 'Create a semester that covers today before borrowing'
            }
          >
            <Plus className="h-4 w-4" />
            <span>Borrow items</span>
          </Button>
        }
      />

      {currentSemester.isSuccess && !activeSemester && (
        <div className="flex flex-col gap-3 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <div>
              <p className="font-semibold">Borrowing is blocked until a semester covers today.</p>
              <p className="mt-0.5 text-amber-900/80">
                Create the current term with its university-defined dates.
              </p>
            </div>
          </div>
          <Link
            to="/semesters"
            className="self-start rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100 sm:self-auto"
          >
            Create semester
          </Link>
        </div>
      )}

      {currentSemester.isError && (
        <ErrorBanner
          message="Could not check the active semester. Borrowing is disabled until the local service responds."
          onRetry={() => currentSemester.refetch()}
        />
      )}

      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-none">
        <BorrowingsToolbar
          search={search}
          onSearchChange={(v) => { setSearch(v); setPage(1); }}
          scope={scope}
          onScopeChange={changeScope}
          overdueCount={overdueTxns.data?.length ?? 0}
          filtered={filtered}
          onReset={resetFilters}
        />

        {isPending ? (
          <div className="p-4">
            <TableSkeleton cols={8} rows={6} />
          </div>
        ) : isError ? (
          <div className="p-4">
            <ErrorBanner
              message="Cannot load borrowing transactions from the local service."
              onRetry={() => { activeTxns.refetch(); overdueTxns.refetch(); returnedTxns.refetch(); }}
            />
          </div>
        ) : sortedRows.length === 0 ? (
          <div className="p-8">
            <EmptyState
              title={
                filtered ? 'No matching borrowings'
                  : scope === 'OVERDUE' ? 'Nothing is overdue'
                  : scope === 'RETURNED' ? 'No returned items yet'
                  : 'Nothing is signed out'
              }
              body={
                filtered
                  ? 'Try a different borrower name, ID number, item code, or transaction.'
                  : scope === 'OVERDUE'
                  ? 'Every item that is out is still inside its return window.'
                  : scope === 'RETURNED'
                  ? 'When borrowed items are returned and settled, they appear here.'
                  : 'Everything registered is on its shelf. Start a borrowing when an item leaves the lab.'
              }
              action={
                filtered ? (
                  <Button variant="secondary" onClick={resetFilters} className="mt-2 text-xs">
                    Clear search
                  </Button>
                ) : scope === 'ACTIVE' ? (
                  <Button
                    onClick={() => setWizardOpen(true)}
                    disabled={!semesterReady}
                    className="mt-2 text-xs"
                  >
                    Borrow items
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <BorrowingsTable
            rows={paginatedRows}
            sortField={sortField}
            sortOrder={sortOrder}
            onSort={handleSort}
            onOpen={(id) => nav(`/borrow/${id}`)}
          />
        )}

        <Pagination
          currentPage={page}
          totalItems={sortedRows.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
          pageSizeOptions={PAGE_SIZES}
        />
      </div>

      {wizardOpen && activeSemester && (
        <BorrowWizard semester={activeSemester} onClose={() => setWizardOpen(false)} />
      )}
    </div>
  );
}

function BorrowWizard({ semester, onClose }: { semester: Semester; onClose: () => void }) {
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

function ItemsStep({ onBack, onNext }: { onBack: () => void; onNext: () => void }) {
  const items = useTransactionStore((s) => s.items);
  const addItem = useTransactionStore((s) => s.addItem);
  const setQuantity = useTransactionStore((s) => s.setQuantity);
  const setAmount = useTransactionStore((s) => s.setAmount);
  const removeItem = useTransactionStore((s) => s.removeItem);
  const [localErr, setLocalErr] = useState('');
  const [query, setQuery] = useState('');
  const [scanning, setScanning] = useState(false);
  const [lastAdded, setLastAdded] = useState<{ code: string; name: string; quantity: number } | null>(null);
  const inputRef = useBarcodeScannerFocus<HTMLInputElement>();

  const catalog = useQuery({
    queryKey: ['inventory', 'items', { q: query }],
    queryFn: () => inventoryItemsApi.list({ limit: 25, ...(query ? { search: query } : {}) }),
  });
  const chemicalCatalog = useChemicals({
    limit: 25,
    ...(query ? { search: query } : {}),
  });
  const totalLendableUnits = items.reduce(
    (n, i) => n + (i.itemKind === 'CHEMICAL' ? 0 : i.quantity),
    0,
  );
  const chemicalLineCount = items.reduce(
    (n, i) => n + (i.itemKind === 'CHEMICAL' ? 1 : 0),
    0,
  );

  const unavailableReason = (row: InventoryItem) => {
    if (row.itemKind === 'APPARATUS' && row.openingVerified === false) {
      return 'its opening count has not been verified';
    }
    if ((row.availableQuantity ?? 0) <= 0) return 'it has no available units';
    return `its status is ${row.status.toLowerCase().replace(/_/g, ' ')}`;
  };

  const handleAddItem = (row: InventoryItem) => {
    if (!isLendable(row)) {
      setLocalErr(`${row.code} cannot be borrowed — ${unavailableReason(row)}.`);
      setLastAdded(null);
      return;
    }
    const res = addItem({
      key: cartKey(row.itemKind, row.itemId, row.unitId),
      itemKind: row.itemKind,
      itemId: row.itemId,
      unitId: row.unitId,
      code: row.code,
      name: row.name,
      quantity: 1,
      maxQuantity: row.itemKind === 'APPARATUS' ? row.availableQuantity : 1,
      conditionBefore: row.condition === 'FAIR' ? 'FAIR' : 'GOOD',
    });
    if (!res.ok) {
      setLocalErr(res.reason ?? 'Could not add item.');
      setLastAdded(null);
    } else {
      const line = useTransactionStore.getState().items.find((i) => i.key === cartKey(row.itemKind, row.itemId, row.unitId));
      setLocalErr('');
      setLastAdded({
        code: row.code,
        name: row.name,
        quantity: line && line.itemKind !== 'CHEMICAL' ? line.quantity : 1,
      });
    }
    inputRef.current?.focus();
  };

  const handleAddChemical = (chemical: Chemical) => {
    if (!chemical.active) {
      setLocalErr(`${chemical.code} is archived and cannot be used.`);
      setLastAdded(null);
      return;
    }
    if (chemical.remainingAmount <= 0) {
      setLocalErr(`${chemical.code} has no stock remaining.`);
      setLastAdded(null);
      return;
    }
    const key = cartKey('CHEMICAL', chemical.chemicalId, chemical.chemicalId);
    const res = addItem({
      key,
      itemKind: 'CHEMICAL',
      chemicalId: chemical.chemicalId,
      code: chemical.code,
      name: chemical.name,
      unit: chemical.unit,
      remainingAmount: chemical.remainingAmount,
      amount: '',
    });
    if (!res.ok) {
      setLocalErr(res.reason ?? 'Could not add chemical.');
      setLastAdded(null);
    } else {
      setLocalErr('');
      setLastAdded({ code: chemical.code, name: chemical.name, quantity: 1 });
      setQuery('');
    }
    inputRef.current?.focus();
  };

  const handleBarcodeOrCodeSubmit = async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) return;
    // A complete item/group code is a scan, not a search. Clear it before the
    // lookup so the next scan starts clean even if this one fails.
    if (isUnitCode(code)) setQuery('');
    setLastAdded(null);
    setScanning(true);
    setLocalErr('');
    try {
      const r = await inventoryItemsApi.lookupBarcode(code);
      if (r.kind === 'CHEMICAL') {
        if (!r.chemical) {
          setLocalErr('That code has no matching record.');
          return;
        }
        handleAddChemical(r.chemical);
        return;
      }
      const item = r.kind === 'EQUIPMENT' ? r.equipment : r.apparatus;
      if (!item) {
        setLocalErr('That code has no matching record.');
        return;
      }
      if (!r.borrowable) {
        const unverified = r.kind === 'APPARATUS' && r.apparatus?.openingVerified === false;
        const why = r.retired
          ? 'it is retired'
          : unverified
            ? 'its opening count has not been verified'
            : (item.availableQuantity ?? 0) <= 0
              ? 'it has no available pieces'
              : `its status is ${item.status.toLowerCase().replace(/_/g, ' ')}`;
        setLocalErr(`${item.code} cannot be borrowed — ${why}.`);
        return;
      }
      const catalogId = r.kind === 'EQUIPMENT' ? r.equipment?.equipmentId : r.apparatus?.apparatusId;
      if (!catalogId) {
        setLocalErr('That barcode is missing its inventory record.');
        return;
      }
      const key = cartKey(r.kind, catalogId, item.unitId);
      const res = addItem({
        key,
        itemKind: r.kind,
        itemId: catalogId,
        unitId: item.unitId,
        code: item.code,
        name: item.name,
        quantity: 1,
        maxQuantity: r.kind === 'APPARATUS' ? item.availableQuantity : 1,
        conditionBefore: item.condition === 'FAIR' ? 'FAIR' : 'GOOD',
      });
      if (!res.ok) {
        setLocalErr(res.reason ?? 'Could not add item.');
      } else {
        const line = useTransactionStore.getState().items.find((i) => i.key === key);
        setLocalErr('');
        setLastAdded({
          code: item.code,
          name: item.name,
          quantity: line && line.itemKind !== 'CHEMICAL' ? line.quantity : 1,
        });
        setQuery('');
      }
    } catch (e) {
      // If barcode lookup fails, check if an exact match exists in the currently loaded items
      const match = (catalog.data?.items ?? []).find(
        (it) => it.code.toUpperCase() === code || it.serialNumber?.toUpperCase() === code,
      );
      if (match) {
        handleAddItem(match);
        setQuery('');
      } else {
        const n = toError(e);
        setLocalErr(friendlyError(n.code, n.message));
      }
    } finally {
      setScanning(false);
      inputRef.current?.focus();
    }
  };

  const scan = useBarcodeSubmit((code) => { void handleBarcodeOrCodeSubmit(code); });
  // A scan can land while focus is on Add/Remove/Review instead of the input.
  useGlobalScanFallback(scan.submit);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Unified Scan & Search card - RIGHT SIDE */}
        <div className="lg:col-span-6 rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-4">
          <div>
            <label htmlFor="item-scan-search" className="label flex items-center justify-between">
              <span className="flex items-center gap-2 font-semibold text-neutral-900">
                <ScanLine className="h-4 w-4 text-[#0F5C6E]" />
                Scan item barcode or search
              </span>
              <span className="text-xs font-normal text-neutral-500">
                {scanning ? 'Looking up…' : 'Scan once — adds automatically'}
              </span>
            </label>
            <div className="relative mt-1.5">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
              <input
                id="item-scan-search"
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  const next = e.target.value;
                  setQuery(next);
                  if (localErr) setLocalErr('');
                  if (isUnitCode(next) || isChemicalCode(next)) {
                    setQuery('');
                    scan.submit(next);
                  }
                }}
                onKeyDown={scan.onKeyDown}
                placeholder="Scan barcode — adds automatically, or search name, code, serial…"
                className="input pl-10 pr-9 font-mono text-sm"
                autoComplete="off"
                autoFocus
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setLocalErr('');
                    inputRef.current?.focus();
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-neutral-400 hover:text-neutral-700"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <p className="mt-1.5 text-xs text-neutral-500">
              Scan once — no Enter needed. The box clears for the next item. You can also browse and click
              &ldquo;Add&rdquo; below.
            </p>
          </div>

          {localErr ? (
            <ErrorBanner message={localErr} onRetry={() => setLocalErr('')} />
          ) : lastAdded ? (
            <div
              className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
              role="status"
              aria-live="polite"
            >
              <Check className="h-4 w-4 shrink-0" />
              <span>Added <strong className="font-mono">{lastAdded.code}</strong> — {lastAdded.name}
                {lastAdded.quantity > 1 && <strong className="tnum"> ×{lastAdded.quantity}</strong>}
              </span>
            </div>
          ) : null}

          {/* Combined Inventory Results List */}
          <div className="pt-2 border-t border-neutral-100">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
                {query ? `Search results for "${query}"` : 'Available inventory'}
              </span>
              <span className="text-xs text-neutral-400 tnum">
                {catalog.data?.items?.length ?? 0} item{(catalog.data?.items?.length ?? 0) === 1 ? '' : 's'}
              </span>
            </div>

          {catalog.isPending ? (
            <p className="py-8 text-center text-sm text-neutral-400">Loading items…</p>
          ) : (catalog.data?.items ?? []).length === 0 ? (
            <div className="py-8 text-center text-sm text-neutral-500">
              No matching items found{query ? ` for "${query}"` : ''}.
            </div>
          ) : (
            <div className="max-h-[290px] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {catalog.data?.items.map((row) => {
                    const key = cartKey(row.itemKind, row.itemId, row.unitId);
                    const line = items.find((i) => i.key === key);
                    const available = isLendable(row);
                    return (
                      <TableRow key={key}>
                        <TableCell>
                          <p className="font-semibold text-neutral-900">{row.name}</p>
                          <p className="font-mono text-xs text-neutral-500">
                            {row.code} · {row.itemKind}{row.serialNumber ? ` · SN: ${row.serialNumber}` : ''}
                            {row.itemKind === 'APPARATUS' && ` · ${row.availableQuantity} available`}
                          </p>
                        </TableCell>
                        <TableCell>
                          <StatusPill
                            status={row.status}
                            count={statusCount(row)}
                            title={statusTitle(row)}
                          />
                        </TableCell>
                        <TableCell className="text-right">
                          {line ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-200/60">
                              <Check className="h-3 w-3" /> Added{line && line.itemKind !== 'CHEMICAL' && line.quantity > 1 ? ` ×${line.quantity}` : ''}
                            </span>
                          ) : available ? (
                            <button
                              type="button"
                              onClick={() => handleAddItem(row)}
                              className="btn-secondary py-1 px-3 text-xs inline-flex items-center gap-1 font-medium hover:border-neutral-400"
                            >
                              <Plus className="h-3.5 w-3.5" /> Add
                            </button>
                          ) : (
                            <span className="text-xs text-neutral-400">
                              {row.itemKind === 'APPARATUS' && row.openingVerified === false
                                ? 'Count not verified'
                                : row.status.toLowerCase().replace(/_/g, ' ')}
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {/* Chemicals are consumables, so they use an amount instead of a
              status/quantity. Scanning one adds a cart line awaiting mL/g. */}
          <div className="border-t border-neutral-100 pt-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-500">
                <FlaskConical className="h-3.5 w-3.5" aria-hidden />
                Chemicals (consumables)
              </span>
              <span className="text-xs text-neutral-400 tnum">
                {chemicalCatalog.data?.items?.length ?? 0} chemical
                {(chemicalCatalog.data?.items?.length ?? 0) === 1 ? '' : 's'}
              </span>
            </div>

            {chemicalCatalog.isPending ? (
              <p className="py-6 text-center text-sm text-neutral-400">Loading chemicals…</p>
            ) : (chemicalCatalog.data?.items ?? []).length === 0 ? (
              <div className="py-6 text-center text-sm text-neutral-500">
                No matching chemicals found{query ? ` for "${query}"` : ''}.
              </div>
            ) : (
              <div className="max-h-[230px] overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Chemical</TableHead>
                      <TableHead>Remaining</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {chemicalCatalog.data?.items.map((chemical) => {
                      const key = cartKey('CHEMICAL', chemical.chemicalId, chemical.chemicalId);
                      const added = items.some((i) => i.key === key);
                      const unit = chemical.unit === 'ML' ? 'mL' : 'g';
                      return (
                        <TableRow key={key}>
                          <TableCell>
                            <p className="font-semibold text-neutral-900">{chemical.name}</p>
                            <p className="font-mono text-xs text-neutral-500">
                              {chemical.code}
                              {chemical.specification ? ` · ${chemical.specification}` : ''}
                            </p>
                          </TableCell>
                          <TableCell>
                            <span className="text-xs font-medium text-neutral-700 tnum">
                              {chemical.remainingAmount} {unit}
                            </span>
                          </TableCell>
                          <TableCell className="text-right">
                            {added ? (
                              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200/60 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                                <Check className="h-3 w-3" /> Added
                              </span>
                            ) : chemical.remainingAmount > 0 ? (
                              <button
                                type="button"
                                onClick={() => handleAddChemical(chemical)}
                                className="btn-secondary inline-flex items-center gap-1 px-3 py-1 text-xs font-medium hover:border-neutral-400"
                              >
                                <Plus className="h-3.5 w-3.5" /> Add
                              </button>
                            ) : (
                              <span className="text-xs text-neutral-400">No stock</span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </div>
      </div>
       {/* Current transaction card - LEFT SIDE */}
        <div className="lg:col-span-6 rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5">
          <div className="flex items-center justify-between pb-3 border-b border-neutral-100">
            <h3 className="font-semibold text-neutral-900 text-sm flex items-center gap-2">
              <span>Current transaction</span>
              <span className="inline-flex items-center justify-center rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-semibold text-neutral-700 tnum">
                {items.length}
              </span>
            </h3>
            {items.length > 0 && (
              <span className="text-xs text-neutral-500 tnum">
                {totalLendableUnits} {totalLendableUnits === 1 ? 'unit' : 'units'}
                {chemicalLineCount > 0 && ` · ${chemicalLineCount} chemical${chemicalLineCount === 1 ? '' : 's'}`}
              </span>
            )}
          </div>

          {items.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-sm font-medium text-neutral-600">No items added yet</p>
              <p className="mt-1 text-xs text-neutral-400">
                Scan a barcode or click &ldquo;Add&rdquo; on the right.
              </p>
            </div>
          ) : (
            <div className="mt-3 max-h-[340px] overflow-y-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Item</TableHead>
                    <TableHead>Code</TableHead>
                    <TableHead className="text-center">Qty / amount used</TableHead>
                    <TableHead>Cond</TableHead>
                    <TableHead className="w-8"><span className="sr-only">Remove</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((i) => (
                    <TableRow key={i.key}>
                      <TableCell className="font-semibold text-neutral-900 max-w-[130px]">
                        <span className="block truncate text-xs sm:text-sm" title={i.name}>
                          {i.name}
                        </span>
                      </TableCell>
                      <TableCell className="tnum font-mono text-xs text-neutral-600">{i.code}</TableCell>
                      <TableCell className="tnum font-medium text-neutral-900 text-center text-xs sm:text-sm">
                        {i.itemKind === 'CHEMICAL' ? (
                          <div className="flex flex-col items-center gap-0.5">
                            <div className="inline-flex items-center overflow-hidden rounded-md border border-neutral-300 bg-white focus-within:border-lab-600 focus-within:ring-1 focus-within:ring-lab-600">
                              <input
                                type="number"
                                min="0.001"
                                step="0.001"
                                max={i.remainingAmount}
                                value={i.amount}
                                onChange={(e) => setAmount(i.key, e.target.value)}
                                aria-label={`Amount of ${i.name} used in ${i.unit === 'ML' ? 'millilitres' : 'grams'}`}
                                placeholder="0"
                                className="w-16 bg-white px-2 py-1 text-right text-sm tnum focus:outline-none"
                              />
                              <span className="border-l border-neutral-200 bg-neutral-50 px-1.5 py-1 text-[10px] font-semibold uppercase text-neutral-600">
                                {i.unit === 'ML' ? 'mL' : 'g'}
                              </span>
                            </div>
                            <span className="text-[10px] text-neutral-400 tnum">
                              of {i.remainingAmount} {i.unit === 'ML' ? 'mL' : 'g'} available
                            </span>
                          </div>
                        ) : i.itemKind === 'EQUIPMENT' ? (
                          <span className="inline-flex min-w-8 justify-center rounded-md border border-neutral-200 bg-neutral-50 px-2 py-1 text-sm font-semibold">
                            {i.quantity}
                          </span>
                        ) : (
                          <span className="inline-flex items-center overflow-hidden rounded-md border border-neutral-300 bg-white">
                            <button
                              type="button"
                              onClick={() => setQuantity(i.key, i.quantity - 1)}
                              disabled={i.quantity <= 1}
                              aria-label={`One fewer ${i.name}`}
                              title={`One fewer ${i.name}`}
                              className="px-1.5 py-1 text-neutral-600 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="min-w-8 border-x border-neutral-200 bg-neutral-50 px-1.5 py-1 text-center text-sm font-semibold">
                              {i.quantity}
                            </span>
                            <button
                              type="button"
                              onClick={() => setQuantity(i.key, i.quantity + 1)}
                              disabled={i.quantity >= (i.maxQuantity ?? 500)}
                              aria-label={`One more ${i.name}`}
                              title={`One more ${i.name}`}
                              className="px-1.5 py-1 text-neutral-600 hover:bg-neutral-100 disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              <Plus className="h-3.5 w-3.5" />
                            </button>
                          </span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-neutral-600">
                        {i.itemKind === 'CHEMICAL'
                          ? '—'
                          : i.conditionBefore === 'GOOD' ? 'Good' : 'Fair'}
                      </TableCell>
                      <TableCell className="text-right">
                        <button
                          type="button"
                          onClick={() => {
                            removeItem(i.key);
                            setLastAdded(null);
                            inputRef.current?.focus();
                          }}
                          className="text-neutral-400 hover:text-red-700 transition-colors p-1"
                          aria-label={`Remove ${i.name}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={2} className="font-semibold text-neutral-900 text-xs sm:text-sm">Total</TableCell>
                    <TableCell className="tnum font-semibold text-neutral-900 text-center text-xs sm:text-sm">
                      {totalLendableUnits} unit{totalLendableUnits === 1 ? '' : 's'}
                      {chemicalLineCount > 0 && (
                        <span className="ml-1 font-normal text-neutral-500">
                          + {chemicalLineCount} chem
                        </span>
                      )}
                    </TableCell>
                    <TableCell colSpan={2} />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}
        </div>
    </div>

    {/* Modal bottom actions - spans full modal width */}
    <div className="flex items-center justify-between border-t border-neutral-100 pt-4">
      <Button variant="secondary" onClick={onBack}>Back</Button>
      <Button onClick={onNext} disabled={items.length === 0}>
        Review ({items.length})
      </Button>
    </div>
  </div>
);
}

function ReviewStep({ borrower, due, setDue, busy, onBack, onConfirm }: {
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
