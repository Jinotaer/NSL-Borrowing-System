import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { borrowingApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { PageHeader } from '../../components/layout/shell';
import { Button, Field, TextInput, Select, TextArea } from '../../components/ui/controls';
import { ErrorBanner, EmptyState } from '../../components/ui/states';
import { QrScanInput } from '../../components/qr/QrScan';
import { TxnBadge } from '../../components/ui/Badge';
import type { Condition } from '../../types';

// Fast return: scan QR or paste transaction ID → per-line return qty ≤ outstanding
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

  const txn = useQuery({
    queryKey: ['txn', txnId], queryFn: () => borrowingApi.get(txnId),
    enabled: txnId.length > 0, retry: false,
  });

  const save = useMutation({
    mutationFn: (body: unknown) => borrowingApi.returnItems(txnId, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['txn', txnId] });
      qc.invalidateQueries({ queryKey: ['txns'] });
      qc.invalidateQueries({ queryKey: ['inventory'] });
      const t: any = txn.data;
      const remaining = t ? t.items.reduce((s: number, i: any) => s + (i.quantity - i.returnedQuantity), 0) : 0;
      setDone({ remaining, status: remaining === 0 ? 'Completed' : 'Partially Returned' });
      setLines({}); setNotes('');
      push({ kind: 'success', title: 'Return recorded.' });
    },
    onError: (e) => { const n = toError(e); setError(friendlyError(n.code, n.message)); },
  });

  const submit = () => {
    const t: any = txn.data;
    if (!t) return;
    const items = t.items.map((it: any, n: number) => {
      const outstanding = it.quantity - (it.returnedQuantity || 0);
      const l = lines[it.unitId || it.equipmentId + n] ?? { qty: outstanding > 0 ? 0 : 0, conditionAfter: 'GOOD' as Condition, note: '' };
      return { equipmentId: it.equipmentId, unitId: it.unitId, quantity: l.qty, conditionAfter: l.conditionAfter, note: l.note || undefined, outstanding };
    }).filter((x: any) => x.quantity > 0);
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
          <QrScanInput onResult={(r) => {
            // QR → find its open transaction is server-resolved; here we ask staff
            // for the transaction and preselect the unit line.
            push({ kind: 'info', title: `Scanned ${r.unit.qrCode}`, body: `Status: ${r.unit.status}. Enter the transaction ID to continue.` });
          }} />
          <form className="card flex gap-2 p-4" onSubmit={(e) => { e.preventDefault(); setTxnId(lookup.trim()); setDone(null); setError(''); }}>
            <TextInput aria-label="Transaction ID" placeholder="Transaction ID…" value={lookup} onChange={(e) => setLookup(e.target.value)} className="tnum font-mono" />
            <Button type="submit">Open</Button>
          </form>
        </div>
        <div className="card h-fit p-4">
          {!txn.data && !txn.isFetching && <EmptyState title="No transaction open" body="Scan an item or enter a transaction ID, borrower name, or institutional ID." />}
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
                {txn.data.items.map((it: any, n: number) => {
                  const key = it.unitId || it.equipmentId + n;
                  const outstanding = it.quantity - (it.returnedQuantity || 0);
                  const l = lines[key] ?? { qty: 0, conditionAfter: 'GOOD' as Condition, note: '' };
                  return (
                    <li key={key} className="rounded-lg border border-slate-200 p-3">
                      <div className="flex items-center justify-between text-sm">
                        <strong>{it.qrCode ?? it.equipmentId.slice(0, 8)}</strong>
                        <span className="tnum text-slate-500">Borrowed {it.quantity} · returned {it.returnedQuantity} · <strong className="text-ink">outstanding {outstanding}</strong></span>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <Field label="Returning now">
                          <TextInput type="number" min={0} max={outstanding} value={l.qty}
                            onChange={(e) => setLines({ ...lines, [key]: { ...l, qty: Math.max(0, parseInt(e.target.value || '0', 10)) } })} className="tnum" />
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
                    </li>
                  );
                })}
              </ul>
              <fieldset className="mt-3">
                <legend className="label">Institutional ID returned now?</legend>
                <div className="flex gap-4 text-sm">
                  <label className="flex items-center gap-1.5"><input type="radio" checked={idReturned} onChange={() => setIdReturned(true)} /> Yes</label>
                  <label className="flex items-center gap-1.5"><input type="radio" checked={!idReturned} onChange={() => setIdReturned(false)} /> No</label>
                </div>
              </fieldset>
              <Field label="Return notes"><TextInput value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" /></Field>
              <Button onClick={submit} disabled={save.isPending} className="mt-3 w-full">{save.isPending ? 'Recording return…' : 'Confirm return'}</Button>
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
