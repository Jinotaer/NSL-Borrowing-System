import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { borrowingApi, qk, useInvalidateInventory } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { PageHeader } from '../../components/layout/shell';
import { Button, Field, TextInput, Select } from '../../components/ui/controls';
import { ErrorBanner, EmptyState } from '../../components/ui/states';
import { BarcodeScanInput } from '../../components/barcode/BarcodeScan';
import { TxnBadge } from '../../components/ui/Badge';
import { cartKey } from '../../stores/transactionStore';
import { isTransactionSettled, remainingAfterReturn } from '../../lib/borrowing';
import type { Condition } from '../../types';

// Fast return: scan the item barcode or paste transaction ID → per-line return qty ≤ outstanding
// → condition-after + notes → ID custody → confirm. Backend re-validates all.
export function ReturnsPage() {
  const params = useParams();
  const [txnId, setTxnId] = useState(params.transactionId ?? '');
  const [lookup, setLookup] = useState('');
  const [lines, setLines] = useState<Record<string, { qty: number; conditionAfter: Condition; note: string }>>({});
  const [idReturned, setIdReturned] = useState(false);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState<null | { remaining: number; status: string }>(null);
  const push = useUiStore((s) => s.push);
  const qc = useQueryClient();
  const invalidateInventory = useInvalidateInventory();

  // The page is reachable from a transaction row (/returns/:transactionId) and
  // from the manual lookup below. React Router reuses this component when the
  // transaction in the URL changes, so sync the state or the second return can
  // still be showing — and submitting against — the first transaction.
  useEffect(() => {
    const fromRoute = params.transactionId ?? '';
    if (!fromRoute) return;
    setTxnId(fromRoute);
    setDone(null);
    setError('');
    setLines({});
    setNotes('');
    setIdReturned(false);
  }, [params.transactionId]);

  const txn = useQuery({
    queryKey: qk.txn(txnId), queryFn: () => borrowingApi.get(txnId),
    enabled: txnId.length > 0, retry: false,
  });

  type ReturnPayload = {
    items: {
      itemKind: string; itemId: string; unitId: string;
      quantity: number; conditionAfter: Condition; note?: string;
    }[];
    idReturned?: boolean;
    notes?: string;
  };

  const save = useMutation({
    mutationFn: (body: ReturnPayload) => borrowingApi.returnItems(txnId, body),
    onSuccess: (_record, body) => {
      qc.invalidateQueries({ queryKey: qk.txn(txnId) });
      qc.invalidateQueries({ queryKey: ['txns'] });
      // Inventory status, overview counts and reports all read from the units
      // the return just released; refresh every view that can show them.
      invalidateInventory();
      // The cached transaction still describes the pre-return state, so derive
      // the remainder from what was just submitted rather than reporting the
      // old outstanding count back to staff.
      const returnedNow = body.items.reduce((s, i) => s + i.quantity, 0);
      const remaining = remainingAfterReturn(txn.data, returnedNow);
      setDone({ remaining, status: remaining === 0 ? 'Returned' : 'Partially Returned' });
      setLines({}); setNotes('');
      push({ kind: 'success', title: 'Return recorded.' });
    },
    onError: (e) => {
      const n = toError(e);
      setError(friendlyError(n.code, n.message));
      // If the server already settled the transaction (for example another
      // staff member returned the last item first), refresh it so the stale
      // form is replaced by the settled record instead of inviting a retry.
      qc.invalidateQueries({ queryKey: qk.txn(txnId) });
    },
  });

  const t: any = txn.data;
  // A completed transaction is a record, not a return job. Reopening it must
  // not show an empty form that can only fail validation on submit.
  const settled = isTransactionSettled(t);

  const submit = () => {
    if (!t || settled) return;
    const items = t.items.map((it: any) => {
      const outstanding = it.quantity - (it.returnedQuantity || 0);
      const key = cartKey(it.itemKind, it.itemId, it.unitId);
      const l = lines[key] ?? { qty: 0, conditionAfter: 'GOOD' as Condition, note: '' };
      return {
        itemKind: it.itemKind, itemId: it.itemId, unitId: it.unitId,
        quantity: l.qty, conditionAfter: l.conditionAfter, note: l.note || undefined, outstanding,
      };
    }).filter((x: any) => x.outstanding > 0 && x.quantity > 0);
    for (const x of items) {
      if (x.quantity > x.outstanding) { setError(`Return quantity exceeds outstanding quantity (${x.outstanding}).`); return; }
      if ((x.conditionAfter === 'DAMAGED' || x.conditionAfter === 'MISSING') && !x.note) { setError('Notes are required for damaged or missing items.'); return; }
    }
    if (items.length === 0) { setError('Enter at least one return quantity.'); return; }
    setError('');
    save.mutate({ items: items.map(({ outstanding: _o, ...r }: any) => r), idReturned, notes: notes || undefined });
  };

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Returns" subtitle="Scan an item or open a transaction to record returns" />
      {error && <div className="mb-3"><ErrorBanner message={error} /></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <BarcodeScanInput onResult={(r) => {
            // QR → find its open transaction is server-resolved; here we ask staff
            // for the transaction and preselect the unit line.
            const scanned = r.kind === 'EQUIPMENT' ? r.equipment : r.apparatus;
            push({ kind: 'info', title: `Scanned ${scanned?.code ?? 'unknown code'}`, body: `Status: ${scanned?.status ?? 'UNKNOWN'}. Enter the transaction ID to continue.` });
          }} />
          <form className="card flex gap-2 p-4" onSubmit={(e) => {
            e.preventDefault();
            setTxnId(lookup.trim());
            setDone(null);
            setError('');
            setLines({});
            setNotes('');
            setIdReturned(false);
          }}>
            <TextInput aria-label="Transaction ID" placeholder="Transaction ID…" value={lookup} onChange={(e) => setLookup(e.target.value)} className="tnum font-mono" />
            <Button type="submit">Open</Button>
          </form>
        </div>
        <div className="card h-fit p-4">
          {!txn.data && !txn.isFetching && <EmptyState title="No transaction open" body="Scan an item or enter the full transaction ID." />}
          {txn.isFetching && <p className="text-sm text-slate-500">Loading transaction…</p>}
          {txn.isError && <ErrorBanner message="Transaction not found. Check the ID and try again." />}
          {txn.data && (
            <div>
              <div className="flex items-center justify-between gap-2">
                <div><p className="font-bold">{txn.data.borrower.fullName}</p>
                <p className="tnum text-xs text-slate-500">{txn.data.transactionId} · due {new Date(txn.data.expectedReturnAt).toLocaleDateString()}</p></div>
                <TxnBadge status={txn.data.status} />
              </div>
              <ul className="mt-3 space-y-3">
                {txn.data.items.map((it: any) => {
                  // One card per physical unit: a catalog can have several of its
                  // items out on the same transaction.
                  const key = cartKey(it.itemKind, it.itemId, it.unitId);
                  const outstanding = it.quantity - (it.returnedQuantity || 0);
                  const l = lines[key] ?? { qty: 0, conditionAfter: 'GOOD' as Condition, note: '' };
                  return (
                    <li key={key} className="rounded-lg border border-slate-200 p-3">
                      <div className="flex items-center justify-between text-sm">
                        <div>
                          <strong className="font-mono text-xs">{it.code}</strong>
                          <p className="text-xs text-slate-500">{it.name}</p>
                        </div>
                        <span className="tnum text-slate-500">Borrowed {it.quantity} · returned {it.returnedQuantity} · <strong className="text-ink">outstanding {outstanding}</strong></span>
                      </div>
                      {outstanding > 0 ? (
                        <>
                          <div className="mt-2 grid grid-cols-2 gap-2">
                            <Field label="Returning now">
                              <TextInput type="number" min={0} max={outstanding} value={l.qty}
                                onChange={(e) => {
                                  const n = parseInt(e.target.value || '0', 10);
                                  const qty = Number.isNaN(n) ? 0 : Math.min(outstanding, Math.max(0, n));
                                  setLines({ ...lines, [key]: { ...l, qty } });
                                }} className="tnum" />
                            </Field>
                            <Field label="Condition after return">
                              <Select value={l.conditionAfter} onChange={(e) => setLines({ ...lines, [key]: { ...l, conditionAfter: e.target.value as Condition } })}>
                                <option value="GOOD">Good</option><option value="FAIR">Fair</option>
                                <option value="DAMAGED">Damaged</option><option value="MISSING">Missing</option>
                              </Select>
                            </Field>
                          </div>
                          {(l.conditionAfter === 'DAMAGED' || l.conditionAfter === 'MISSING') && (
                            <Field label="Damage / loss notes (required)">
                              <TextInput value={l.note} onChange={(e) => setLines({ ...lines, [key]: { ...l, note: e.target.value } })} placeholder="Describe the damage…" />
                            </Field>
                          )}
                        </>
                      ) : (
                        <p className="mt-2 text-xs font-medium text-emerald-700">Fully returned.</p>
                      )}
                    </li>
                  );
                })}
              </ul>
              {settled ? (
                <div className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">
                  {t.status === 'CANCELLED'
                    ? 'This transaction was cancelled. No items are out.'
                    : 'All items have been returned. This transaction is settled.'}
                </div>
              ) : (
                <>
                  <fieldset className="mt-3">
                    <legend className="label">Institutional ID returned now?</legend>
                    <div className="flex gap-4 text-sm">
                      <label className="flex items-center gap-1.5"><input type="radio" checked={idReturned} onChange={() => setIdReturned(true)} /> Yes</label>
                      <label className="flex items-center gap-1.5"><input type="radio" checked={!idReturned} onChange={() => setIdReturned(false)} /> No</label>
                    </div>
                  </fieldset>
                  <Field label="Return notes"><TextInput value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" /></Field>
                  <Button onClick={submit} disabled={save.isPending} className="mt-3 w-full">{save.isPending ? 'Recording return…' : 'Confirm return'}</Button>
                </>
              )}
              {done && (
                <div className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-900" role="status">
                  Return recorded. Remaining items: <strong className="tnum">{done.remaining}</strong> · Status: <strong>{done.status}</strong>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
