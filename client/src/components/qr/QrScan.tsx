import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ScanLine } from 'lucide-react';
import { equipmentApi } from '../../services/api/endpoints';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useQrScannerFocus, useQrSubmit } from '../../hooks/useQrScanner';
import { UnitBadge } from '../ui/Badge';
import { TextInput } from '../ui/controls';
import { ErrorBanner } from '../ui/states';

// Shared scanner field: autofocus on mount, Enter submits (HID wedge), lookup
// hits GET /equipment/units/qr/:qrCode and reports borrowability + reason.
export function QrScanInput({ onResult }: { onResult: (r: Awaited<ReturnType<typeof equipmentApi.lookupQr>>) => void }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const ref = useQrScannerFocus<HTMLInputElement>();
  const mut = useMutation({
    mutationFn: (code: string) => equipmentApi.lookupQr(code),
    onSuccess: (r) => { setError(''); onResult(r); setValue(''); ref.current?.focus(); },
    onError: (e) => setError(friendlyError(toError(e).code, toError(e).message)),
  });
  const submit = useQrSubmit((code) => mut.mutate(code));
  return (
    <div className="card p-4">
      <label htmlFor="qr-scan" className="label flex items-center gap-2"><ScanLine className="h-4 w-4" /> Scan equipment QR</label>
      <TextInput
        id="qr-scan" ref={ref} value={value} placeholder="LT-UNIT-XXXXXX — scanner types + Enter"
        className="tnum font-mono" autoComplete="off"
        onChange={(e) => setValue(e.target.value.toUpperCase())} onKeyDown={submit.onKeyDown}
      />
      <p className="mt-1 text-xs text-slate-500">{mut.isPending ? 'Scanning…' : 'Focus stays here — scan repeatedly without touching the mouse.'}</p>
      {error && <div className="mt-2"><ErrorBanner message={error} onRetry={() => setError('')} /></div>}
    </div>
  );
}

export function QrResultCard({ result }: { result: Awaited<ReturnType<typeof equipmentApi.lookupQr>> }) {
  return (
    <div className="card flex items-center justify-between gap-4 p-4">
      <div>
        <p className="font-bold text-ink">{result.equipment?.name ?? 'Unknown equipment'}</p>
        <p className="tnum text-xs text-slate-500">{result.unit.qrCode} · {result.unit.serialNumber ?? 'no serial'}</p>
      </div>
      <UnitBadge status={result.unit.status} />
    </div>
  );
}

// Printable label image served by backend (PNG). Print via Electron bridge.
export function QrImage({ qrCode, label }: { qrCode: string; label?: string }) {
  return (
    <div className="flex flex-col items-center gap-1 border border-slate-200 bg-white p-3">
      {/* eslint-disable-next-line jsx-a11y/alt-text */}
      <img src={equipmentApi.qrLabelUrl(qrCode)} alt={`QR code ${qrCode}`} className="h-36 w-36" />
      <p className="tnum text-xs font-bold">{qrCode}</p>
      {label && <p className="text-xs text-slate-500">{label}</p>}
    </div>
  );
}
