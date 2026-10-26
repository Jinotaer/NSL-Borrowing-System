import { useState, useEffect } from 'react';
import { useMutation } from '@tanstack/react-query';
import { ScanLine } from 'lucide-react';
import { inventoryItemsApi } from '../../services/api/endpoints';
import type { BarcodeLookup } from '../../types';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { isUnitCode } from '../../lib/scan';
import { useBarcodeScannerFocus, useBarcodeSubmit, useGlobalScanFallback } from '../../hooks/useBarcodeScanner';
import { TextInput } from '../ui/controls';
import { ErrorBanner } from '../ui/states';
import { StatusPill } from '../registry/StatusPill';

// Shared scanner field: autofocus on mount and submit as soon as a complete
// unit code (EQ-#### / BA-0001 / APP-#### legacy) arrives. Enter/Tab are optional fallbacks. The caller
// supplies the lookup — returns uses the loan lookup so one scan resolves the
// transaction instead of asking staff to type it.
export function BarcodeScanInput<T>({
  onResult,
  lookup,
  focusSignal,
}: {
  onResult: (r: T) => void;
  lookup: (code: string) => Promise<T>;
  /** Increment to put the cursor back in the scan field (e.g. after a return). */
  focusSignal?: number;
}) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const ref = useBarcodeScannerFocus<HTMLInputElement>();
  const mut = useMutation({
    mutationFn: lookup,
    onSuccess: (r) => {
      setError('');
      onResult(r);
      setValue('');
      ref.current?.focus();
    },
    onError: (e) => {
      setError(friendlyError(toError(e).code, toError(e).message));
      // Clear the failed code so the next scan starts clean instead of
      // appending to the previous value (HID scanners type at the cursor).
      setValue('');
      ref.current?.focus();
    },
  });
  const submit = useBarcodeSubmit((code) => mut.mutate(code));
  // Catch a scan that lands while focus is on a button (e.g. after Confirm
  // return) instead of dropping the first scan.
  useGlobalScanFallback(submit.submit);
  useEffect(() => {
    if (focusSignal !== undefined) ref.current?.focus();
  }, [focusSignal, ref]);

  const handleChange = (raw: string) => {
    const next = raw.toUpperCase();
    setValue(next);
    if (!isUnitCode(next)) return;
    // Clear in the same update so a scanner that also sends Enter/Tab cannot
    // append the next code to this one. The lookup already has its own copy.
    setValue('');
    submit.submit(next);
  };

  return (
    <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5">
      <label htmlFor="barcode-scan" className="label flex items-center gap-2">
        <ScanLine className="h-4 w-4" /> Scan item barcode
      </label>
      <TextInput
        id="barcode-scan" ref={ref} value={value} placeholder="Scan EQ-0000, BA-0000, or APP-0000 — opens automatically"
        className="tnum font-mono" autoComplete="off" autoFocus
        onChange={(e) => handleChange(e.target.value)} onKeyDown={submit.onKeyDown}
      />
      <p className="mt-1.5 text-xs text-neutral-500">
        {mut.isPending ? 'Looking up…' : 'Scan once — no Enter needed. Focus stays here for the next item.'}
      </p>
      {error && <div className="mt-2"><ErrorBanner message={error} onRetry={() => setError('')} /></div>}
    </div>
  );
}

export function BarcodeResultCard({ result }: { result: BarcodeLookup }) {
  if (result.kind === 'CHEMICAL') {
    const chemical = result.chemical;
    return (
      <div className="rounded-xl border border-neutral-200/90 bg-white flex items-center justify-between gap-4 p-4">
        <div>
          <p className="font-bold text-ink">{chemical?.name ?? 'Unknown chemical'}</p>
          <p className="tnum text-xs text-slate-500">
            Chemical · {chemical?.code ?? '—'}
            {chemical ? ` · ${chemical.remainingAmount} ${chemical.unit === 'ML' ? 'mL' : 'g'} remaining` : ''}
          </p>
        </div>
      </div>
    );
  }
  const item = result.kind === 'EQUIPMENT' ? result.equipment : result.apparatus;
  const kindLabel = result.kind === 'EQUIPMENT' ? 'Equipment' : 'Apparatus';
  return (
    <div className="rounded-xl border border-neutral-200/90 bg-white flex items-center justify-between gap-4 p-4">
      <div>
        <p className="font-bold text-ink">{item?.name ?? 'Unknown item'}</p>
        <p className="tnum text-xs text-slate-500">
          {kindLabel} · {item?.code ?? '—'}
          {result.kind === 'EQUIPMENT' && item?.serialNumber ? ` · SN: ${item.serialNumber}` : ''}
          {result.kind === 'APPARATUS' && item ? ` · ${item.availableQuantity} of ${item.totalQuantity} available` : ''}
        </p>
      </div>
      {item && <StatusPill status={item.status} />}
    </div>
  );
}

// Barcode image fetched through axios so the Bearer header is attached — the
// endpoint sits behind authenticate, so a bare <img src="/api/..."> would 401.
export function BarcodeImage({ code, label }: { code: string; label?: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let revoked = false;
    let created: string | null = null;
    inventoryItemsApi
      .barcodeLabelBlobUrl(code)
      .then((u) => {
        created = u;
        if (!revoked) setUrl(u);
      })
      .catch(() => {
        if (!revoked) setUrl(null);
      });
    return () => {
      revoked = true;
      if (created) URL.revokeObjectURL(created);
    };
  }, [code]);

  return (
    <div className="flex flex-col items-center gap-1 rounded-lg border border-slate-200 bg-white p-3">
      {url ? (
        // h-auto + object-contain so the bars keep their aspect ratio; a
        // stretched barcode will not scan.
        <img src={url} alt={`Barcode ${code}`} className="h-auto w-full max-w-[240px] object-contain" />
      ) : (
        <div className="h-14 w-full max-w-[240px] animate-pulse rounded-lg bg-slate-100" aria-label="Loading barcode" />
      )}
      <p className="tnum font-mono text-xs font-bold">{code}</p>
      {label && <p className="text-xs text-slate-500">{label}</p>}
    </div>
  );
}