import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { equipmentApi, inventoryApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { PageHeader } from '../../components/layout/shell';
import { Button, Field, TextInput } from '../../components/ui/controls';
import { ErrorBanner, TableSkeleton } from '../../components/ui/states';
import { UnitBadge } from '../../components/ui/Badge';
import { QrImage } from '../../components/qr/QrScan';
import { electron } from '../../services/electron/bridge';

export function EquipmentDetailPage() {
  const { equipmentId = '' } = useParams();
  const role = useAuthStore((s) => s.user?.role);
  const push = useUiStore((s) => s.push);
  const qc = useQueryClient();
  const [serial, setSerial] = useState('');
  const [error, setError] = useState('');

  const eq = useQuery({ queryKey: ['equipment', equipmentId], queryFn: () => equipmentApi.list().then((all: any[]) => all.find((e) => e.equipmentId === equipmentId)) });
  const units = useQuery({ queryKey: ['equipment', equipmentId, 'units'], queryFn: () => equipmentApi.units(equipmentId) });
  const moves = useQuery({ queryKey: ['inventory', equipmentId, 'movements'], queryFn: () => inventoryApi.movements(equipmentId) });

  const addUnit = useMutation({
    mutationFn: () => equipmentApi.addUnit(equipmentId, { serialNumber: serial || undefined }),
    onSuccess: () => { setSerial(''); qc.invalidateQueries({ queryKey: ['equipment', equipmentId, 'units'] }); push({ kind: 'success', title: 'Unit registered with QR.' }); },
    onError: (e) => setError(friendlyError(toError(e).code, toError(e).message)),
  });

  if (eq.isPending) return <TableSkeleton />;
  if (eq.isError || !eq.data) return <ErrorBanner message="Equipment not found." />;
  const e: any = eq.data;

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title={e.name} subtitle={`${e.code} · ${e.category} · Individual (QR)`} />
      {error && <div className="mb-3"><ErrorBanner message={error} /></div>}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-5">
          <h2 className="font-bold">Details</h2>
          <p className="mt-1 text-sm text-slate-600">{e.description || 'No description.'}</p>
          {role === 'ADMIN' && (
            <form className="mt-4 flex gap-2" onSubmit={(ev) => { ev.preventDefault(); addUnit.mutate(); }}>
              <TextInput aria-label="Serial number" placeholder="Serial number (optional)" value={serial} onChange={(ev) => setSerial(ev.target.value)} />
              <Button type="submit" disabled={addUnit.isPending}>{addUnit.isPending ? 'Generating…' : 'Register unit + QR'}</Button>
            </form>
          )}
          <h2 className="mb-1 mt-5 font-bold">Recent movements</h2>
          <ul className="max-h-48 space-y-1 overflow-y-auto text-xs">
            {(moves.data ?? []).map((m: any) => (
              <li key={m.movementId} className="tnum flex justify-between gap-2 border-b border-slate-50 py-1 text-slate-600"><span>{m.type} {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}</span><span>{new Date(m.timestamp).toLocaleString()}</span></li>
            ))}
          </ul>
        </div>
        <div className="card p-5">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-bold">Units ({(units.data ?? []).length})</h2>
            <Button variant="secondary" onClick={() => electron()?.print()}>Print labels</Button>
          </div>
            <ul className="max-h-[480px] space-y-3 overflow-y-auto">
              {(units.data ?? []).map((u: any) => (
                <li key={u.unitId} className="flex items-center gap-3 rounded-lg border border-slate-200 p-2">
                  <QrImage qrCode={u.qrCode} />
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="tnum font-mono text-xs">{u.qrCode}</p>
                    <p className="text-slate-500">{u.serialNumber || 'No serial'} · {u.condition}</p>
                    <UnitBadge status={u.status} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
      </div>
      <section aria-label="History" className="mt-4">
        <Field label="History"><p className="text-sm text-slate-500">Full condition and movement history is available in Reports and Audit Logs.</p></Field>
      </section>
    </div>
  );
}
