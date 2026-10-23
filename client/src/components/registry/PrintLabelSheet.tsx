import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, Loader2 } from 'lucide-react';
import { inventoryItemsApi } from '../../services/api/endpoints';
import { Button } from '../ui/controls';
import type { PrintTarget } from './types';

export type { PrintTarget };

// Barcode labels for newly registered equipment/apparatus. The PNG is bars only
// — the code is printed once here, underneath — so a label stuck on an item is
// still readable by eye if the barcode is smudged.
export function PrintLabelSheet({
  items,
  onClose,
}: {
  items: PrintTarget[];
  onClose: () => void;
}) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let revoked = false;
    const created: string[] = [];
    (async () => {
      try {
        const entries = await Promise.all(
          items.map(async (it) => {
            const url = await inventoryItemsApi.barcodeLabelBlobUrl(it.code);
            created.push(url);
            return [it.code, url] as const;
          }),
        );
        if (!revoked) setUrls(Object.fromEntries(entries));
      } catch {
        if (!revoked) {
          setError('Could not render barcode labels. Check that the local service is running.');
        }
      }
    })();
    return () => {
      revoked = true;
      created.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [items]);

  const ready = items.length > 0 && items.every((i) => urls[i.code]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[100] overflow-y-auto bg-black/50 print:static print:overflow-visible print:bg-white">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 print:hidden">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            Barcode label sheet · {items.length} {items.length === 1 ? 'label' : 'labels'}
          </h2>
          <p className="text-xs text-slate-500">
            Stick each label on the item or container it identifies. Scanning it opens that record.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" onClick={() => window.print()} disabled={!ready}>
            <Printer className="h-4 w-4" />
            <span>Print</span>
          </Button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close label sheet"
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="m-4 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700 print:hidden">
          {error}
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 p-4 print:grid-cols-3 print:gap-3 print:p-0 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((it) => (
          <div
            key={it.code}
            className="flex flex-col items-center gap-2 rounded-xl border border-slate-200 bg-white p-4 text-center print:break-inside-avoid print:rounded-none print:border-slate-400 print:p-3"
          >
{urls[it.code] ? (
              // object-contain + h-auto: never scale the bars non-uniformly.
              // A stretched barcode stops scanning, and Code 128 renders each
              // string a slightly different width, so aspect ratio is not constant.
              <img
                src={urls[it.code]}
                alt={`Barcode ${it.code}`}
                className="h-auto w-full max-w-[240px] object-contain print:w-[42mm]"
              />
            ) : (
              <div className="flex h-14 w-full max-w-[240px] items-center justify-center print:w-[42mm]">
                <Loader2 className="h-5 w-5 animate-spin text-slate-500" aria-label="Generating barcode" />
              </div>
            )}
            <p className="font-mono text-lg font-bold tracking-wider text-ink tnum print:text-base">{it.code}</p>
            <p className="text-xs font-semibold text-slate-700 print:text-[10px]">{it.name}</p>
            {it.serialNumber && <p className="font-mono text-[10px] text-slate-500 tnum">{it.serialNumber}</p>}
          </div>
        ))}
      </div>
    </div>,
    document.body,
  );
}