import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { borrowingApi, qk, useInvalidateInventory } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { PageHeader } from '../../components/layout/shell';
import { Button, Field, TextInput, Select } from '../../components/ui/controls';
import { ErrorBanner, EmptyState } from '../../components/ui/states';
import { BarcodeResultCard, BarcodeScanInput } from '../../components/barcode/BarcodeScan';
import { TxnBadge } from '../../components/ui/Badge';
import { canProcessReturn, isTransactionSettled, outstandingUnits } from '../../lib/borrowing';
import type {
  BarcodeLookup, BorrowingTransaction, Condition, ReturnLookup, ReturnTransactionView,
} from '../../types';

// One barcode in, one return out. A transaction covers one equipment unit or an
// apparatus quantity; a shared group can have several open loans, so a scan may
// ask the desk which borrower is returning stock. The backend re-validates.
export function ReturnsPage() {
  const params = useParams();
  const nav = useNavigate();
  const [txnId, setTxnId] = useState(params.transactionId ?? '');
  const [lookup, setLookup] = useState('');
  const [scanItem, setScanItem] = useState<BarcodeLookup | null>(null);
  const [scanLoans, setScanLoans] = useState<ReturnTransactionView[]>([]);
  const [scanMessage, setScanMessage] = useState('');
  const [focusSignal, setFocusSignal] = useState(0);
  const [conditionAfter, setConditionAfter] = useState<Condition>('GOOD');
  const [returnQuantity, setReturnQuantity] = useState(1);
  const [note, setNote] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const push = useUiStore((s) => s.push);
  const qc = useQueryClient();
  const invalidateInventory = useInvalidateInventory();

  // The page is reachable from an item row (/returns/:transactionId) and from
  // the manual lookup below. React Router reuses this component when the item in
  // the URL changes, so sync the state or the second return can still be showing
  // - and submitting against - the first transaction.
  useEffect(() => {
    const fromRoute = params.transactionId ?? '';
    if (!fromRoute) return;
    setTxnId(fromRoute);
    setLookup('');
    setScanItem(null);
    setScanLoans([]);
    setScanMessage('');
    setDone(false);
    setError('');
    setConditionAfter('GOOD');
    setNote('');
    setNotes('');
  }, [params.transactionId]);

  const txn = useQuery({
    queryKey: qk.txn(txnId), queryFn: () => borrowingApi.get(txnId),
    enabled: txnId.length > 0, retry: false,
  });

  type ReturnPayload = { quantity?: number; conditionAfter: Condition; note?: string; notes?: string };

  const save = useMutation({
    mutationFn: (body: ReturnPayload) => borrowingApi.returnItems(txnId, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: qk.txn(txnId) });
      qc.invalidateQueries({ queryKey: ['txns'] });
      qc.invalidateQueries({ queryKey: ['batch'] });
      // Inventory status, overview counts and reports all read from the unit the
      // return just released; refresh every view that can show them.
      invalidateInventory();
      setDone(true);
      setConditionAfter('GOOD');
      setNote('');
      setNotes('');
      setFocusSignal((n) => n + 1);
      push({ kind: 'success', title: 'Return recorded.' });
    },
    onError: (e) => {
      const n = toError(e);
      setError(friendlyError(n.code, n.message));
      // If the server already settled the item (for example another staff member
      // returned it first), refresh so the stale form is replaced by the record.
      qc.invalidateQueries({ queryKey: qk.txn(txnId) });
    },
  });

  const t: BorrowingTransaction | undefined = txn.data;
  // A completed transaction is a record, not a return job. Reopening it must not
  // show a form that can only fail validation on submit.
  const settled = isTransactionSettled(t);
  const returnable = canProcessReturn(t);
  const remaining = outstandingUnits(t);
  const isApparatus = t?.item.itemKind === 'APPARATUS';

  // A fresh scan or a partial return changes how many pieces are still out. The
  // quantity field follows the transaction, clamped to what remains.
  useEffect(() => {
    if (!t || !canProcessReturn(t)) return;
    setReturnQuantity(Math.max(1, outstandingUnits(t)));
  }, [t?.transactionId, t?.status, t?.item.quantity, t?.item.returnedQuantity]);

  const resetForm = () => {
    setDone(false);
    setError('');
    setConditionAfter('GOOD');
    setNote('');
    setNotes('');
  };

  const handleScan = (result: ReturnLookup) => {
    resetForm();
    setLookup('');
    const active = result.activeTransactions ?? [];
    if (active.length > 1) {
      // A group barcode does not identify the borrower. Keep the scanned item
      // visible and let the desk choose which open loan is coming back.
      setTxnId('');
      setScanItem(result.item);
      setScanLoans(active);
      setScanMessage(`This barcode is out on ${active.length} active loans. Choose the borrower returning stock.`);
      return;
    }
    setScanLoans([]);
    const latest = result.latestTransaction;
    if (latest) {
      setTxnId(latest.transactionId);
      setScanItem(null);
      setScanMessage('');
      return;
    }
    // No loan record is a normal desk outcome, not an API error: keep the
    // scanned item visible so staff can confirm they scanned the right label.
    setTxnId('');
    setScanItem(result.item);
    const status = result.item.kind === 'APPARATUS'
      ? result.item.apparatus?.status
      : result.item.equipment?.status;
    setScanMessage(status === 'BORROWED'
      ? 'Inventory says this item is borrowed, but no borrow record was found. Check the item history before returning it.'
      : 'No borrow record found. This item is not currently borrowed.');
  };

  const chooseLoan = (transactionId: string) => {
    setTxnId(transactionId);
    setScanItem(null);
    setScanLoans([]);
    setScanMessage('');
    resetForm();
  };

  const nextItem = () => {
    resetForm();
    setScanItem(null);
    setScanLoans([]);
    setScanMessage('');
    setTxnId('');
    // Drop a stale /returns/:transactionId from the URL; the next scan supplies
    // the transaction instead.
    if (params.transactionId) nav('/returns', { replace: true });
    setFocusSignal((n) => n + 1);
  };

  const open = (id: string) => {
    const next = id.trim();
    if (!next) return;
    setTxnId(next);
    setLookup('');
    setScanItem(null);
    setScanLoans([]);
    setScanMessage('');
    resetForm();
    // Manual lookup should leave the cursor ready for the next item scan.
    setFocusSignal((n) => n + 1);
  };

  const submit = () => {
    if (!t || !returnable) return;
    if ((conditionAfter === 'DAMAGED' || conditionAfter === 'MISSING') && !note.trim()) {
      setError('Notes are required for damaged or missing items.');
      return;
    }
    if (isApparatus && (returnQuantity < 1 || returnQuantity > remaining)) {
      setError(`Enter a quantity from 1 to ${remaining}.`);
      return;
    }
    setError('');
    save.mutate({
      ...(isApparatus ? { quantity: returnQuantity } : {}),
      conditionAfter,
      note: note.trim() || undefined,
      notes: notes.trim() || undefined,
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Returns" subtitle="Return equipment or counted apparatus stock" />
      {error && <div className="mb-3"><ErrorBanner message={error} /></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <BarcodeScanInput<ReturnLookup>
            lookup={borrowingApi.lookupReturn}
            onResult={handleScan}
            focusSignal={focusSignal}
          />
          <details className="card p-4">
            <summary className="cursor-pointer text-sm font-semibold text-neutral-700">
              Enter transaction code instead
            </summary>
            <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); open(lookup); }}>
              <TextInput aria-label="Transaction code" placeholder="Transaction code, e.g. TXN-00001" value={lookup} onChange={(e) => setLookup(e.target.value)} className="tnum font-mono" />
              <Button type="submit" disabled={!lookup.trim()}>Open</Button>
            </form>
          </details>
        </div>
        <div className="card h-fit p-4">
          {!txnId && !scanItem && <EmptyState title="No transaction open" body="Scan the item's barcode, or enter its transaction code." />}
          {txnId && txn.isFetching && !t && <p className="text-sm text-slate-500">Loading transaction...</p>}
          {txnId && txn.isError && !t && <ErrorBanner message="Transaction not found. Check the code and try again." />}
          {!txnId && scanItem && (
            <div>
              <BarcodeResultCard result={scanItem} />
              <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
                {scanMessage}
              </div>
              {scanLoans.length > 0 && (
                <div className="mt-3 space-y-2">
                  {scanLoans.map((loan) => (
                    <button
                      key={loan.transactionId}
                      type="button"
                      onClick={() => chooseLoan(loan.transactionId)}
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-left transition-colors hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lab-600"
                    >
                      <span className="flex items-center justify-between gap-3">
                        <span className="text-sm font-semibold text-slate-900">
                          {loan.borrowerName ?? 'Unknown borrower'}
                        </span>
                        <span className="tnum text-xs font-medium text-slate-600">
                          {loan.remainingQuantity} of {loan.quantity} out
                        </span>
                      </span>
                      <span className="mt-0.5 block font-mono text-[11px] text-slate-500 tnum">
                        {loan.transactionId}
                        {loan.borrowerId ? ` · ${loan.borrowerId}` : ''}
                        {loan.expectedReturnAt
                          ? ` · due ${new Date(loan.expectedReturnAt).toLocaleDateString()}`
                          : ''}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {t && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-bold">{t.borrower.fullName}</p>
                  <p className="tnum text-xs text-slate-500">
                    {t.transactionId} &middot; due {new Date(t.expectedReturnAt).toLocaleDateString()}
                    {t.returnedAt && <> &middot; returned {new Date(t.returnedAt).toLocaleString()}</>}
                  </p>
                </div>
                <TxnBadge status={t.status} />
              </div>

              <div className="mt-3 rounded-lg border border-slate-200 p-3">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <div>
                    <strong className="font-mono text-xs">{t.item.code}</strong>
                    <p className="text-xs text-slate-500">
                      {t.item.name} &middot; {t.item.itemKind === 'EQUIPMENT' ? 'Equipment' : 'Apparatus'}
                    </p>
                  </div>
                  <span className="tnum text-xs text-slate-500">
                    {t.item.quantity > 1
                      ? `${t.item.returnedQuantity} of ${t.item.quantity} returned`
                      : `Condition before: ${t.item.conditionBefore.toLowerCase()}`}
                    {t.item.quantity > 1 && remaining > 0 && ` · ${remaining} still out`}
                  </span>
                </div>
              </div>

              {settled ? (
                <div className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">
                  {t.status === 'CANCELLED'
                    ? 'This transaction was cancelled. The item is not out.'
                    : 'This item has already been returned. The transaction is settled.'}
                </div>
              ) : (
                <>
                  <div className="mt-3 space-y-3">
                    {isApparatus && (
                      <Field
                        label="Quantity returned"
                        hint={`${remaining} of ${t.item.quantity} still out. Damaged or missing pieces are not returned to available stock.`}
                      >
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setReturnQuantity((n) => Math.max(1, n - 1))}
                            disabled={returnQuantity <= 1}
                            className="px-3"
                          >
                            −
                          </Button>
                          <TextInput
                            type="number"
                            min={1}
                            max={remaining}
                            value={returnQuantity}
                            onChange={(e) =>
                              setReturnQuantity(Math.max(1, Math.min(remaining, parseInt(e.target.value || '1', 10) || 1)))
                            }
                            className="tnum text-center"
                            aria-label="Quantity returned"
                          />
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => setReturnQuantity((n) => Math.min(remaining, n + 1))}
                            disabled={returnQuantity >= remaining}
                            className="px-3"
                          >
                            +
                          </Button>
                        </div>
                      </Field>
                    )}
                    <Field label="Condition after return">
                      <Select value={conditionAfter} onChange={(e) => setConditionAfter(e.target.value as Condition)}>
                        <option value="GOOD">Good</option>
                        <option value="FAIR">Fair</option>
                        <option value="DAMAGED">Damaged</option>
                        <option value="MISSING">Missing</option>
                      </Select>
                    </Field>
                    {(conditionAfter === 'DAMAGED' || conditionAfter === 'MISSING') && (
                      <Field label="Damage / loss notes (required)">
                        <TextInput value={note} onChange={(e) => setNote(e.target.value)} placeholder="Describe the damage..." />
                      </Field>
                    )}
                    <Field label="Return notes">
                      <TextInput value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" />
                    </Field>
                  </div>
                  <Button onClick={submit} disabled={save.isPending || txn.isFetching} className="mt-3 w-full">
                    {save.isPending ? 'Recording return...' : isApparatus && remaining > 0 ? `Return ${returnQuantity} of ${remaining}` : 'Confirm return'}
                  </Button>
                </>
              )}

              {done && (
                <div className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-900" role="status">
                  {remaining > 0
                    ? <>Return recorded. <strong className="tnum">{remaining}</strong> piece(s) from <strong className="font-mono tnum">{t.transactionId}</strong> are still out.</>
                    : <>Return recorded. <strong className="font-mono tnum">{t.transactionId}</strong> is settled.</>}
                </div>
              )}

              {(settled || (done && remaining === 0)) && (
                <Button variant="secondary" onClick={nextItem} className="mt-3 w-full">
                  Scan next item
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
