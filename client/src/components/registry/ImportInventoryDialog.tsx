import { useRef, useState } from 'react';
import { Download, Printer, Upload } from 'lucide-react';
import { Button, Select } from '../ui/controls';
import { ErrorBanner } from '../ui/states';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
  DialogBody, DialogFooter, DialogClose,
} from '../ui/dialog';
import { PrintLabelSheet } from './PrintLabelSheet';
import {
  inventoryImportApi,
  type InventoryImportFileInput,
  type InventoryImportKind,
  type InventoryImportPreview,
  type InventoryImportResult,
} from '../../services/api/endpoints';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { REGISTRY_META } from './types';

const LABELS: Record<InventoryImportKind, string> = {
  EQUIPMENT: REGISTRY_META.EQUIPMENT.label,
  APPARATUS: REGISTRY_META.APPARATUS.label,
  CHEMICAL: 'Chemical',
};

function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export function ImportInventoryDialog({
  kind,
  onClose,
  onImported,
}: {
  kind: InventoryImportKind;
  onClose: () => void;
  onImported: () => void;
}) {
  const push = useUiStore((s) => s.push);
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<InventoryImportPreview | null>(null);
  const [result, setResult] = useState<InventoryImportResult | null>(null);
  const [showLabels, setShowLabels] = useState(false);
  const [busy, setBusy] = useState<'preview' | 'commit' | null>(null);
  const [error, setError] = useState('');

  const label = LABELS[kind];
  const templateName = `labtrack-${kind.toLowerCase()}-import-template.xlsx`;

  const readFile = async (selected: File, sheetName?: string) => {
    setBusy('preview');
    setError('');
    try {
      const input: InventoryImportFileInput = {
        kind,
        fileName: selected.name,
        data: await readBase64(selected),
        ...(sheetName ? { sheetName } : {}),
      };
      const next = await inventoryImportApi.preview(input);
      setPreview(next);
    } catch (e) {
      const n = toError(e);
      setPreview(null);
      setError(friendlyError(n.code, n.message));
    } finally {
      setBusy(null);
    }
  };

  const pickFile = (selected: File | null) => {
    if (!selected) return;
    setResult(null);
    setShowLabels(false);
    setPreview(null);
    setError('');
    setFile(selected);
    void readFile(selected);
  };

  const changeSheet = (sheetName: string) => {
    if (!file || busy) return;
    setError('');
    void readFile(file, sheetName);
  };

  const downloadTemplate = async () => {
    setError('');
    try {
      const url = await inventoryImportApi.templateBlobUrl(kind);
      const link = document.createElement('a');
      link.href = url;
      link.download = templateName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      const n = toError(e);
      setError(friendlyError(n.code, n.message));
    }
  };

  const commit = async () => {
    if (!file || !preview || preview.readyCount === 0 || busy) return;
    setBusy('commit');
    setError('');
    try {
      const response = await inventoryImportApi.commit({
        kind,
        fileName: file.name,
        data: await readBase64(file),
        sheetName: preview.sheetName,
      });
      setResult(response);
      onImported();
      push({
        kind: response.failed.length > 0 ? 'warning' : 'success',
        title: `Imported ${response.created} ${label.toLowerCase()} item(s).`,
        ...(response.failed.length > 0
          ? { body: `${response.failed.length} row(s) were skipped. Review the list below.` }
          : {}),
      });
    } catch (e) {
      const n = toError(e);
      setError(friendlyError(n.code, n.message));
    } finally {
      setBusy(null);
    }
  };

  const reset = () => {
    setFile(null);
    setPreview(null);
    setResult(null);
    setShowLabels(false);
    setError('');
    setBusy(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <Dialog open onOpenChange={(value) => { if (!value) onClose(); }}>
      <DialogContent className="max-w-3xl">
        <DialogHeader className="border-b border-neutral-100 pb-4">
          <div>
            <DialogTitle>Import {label.toLowerCase()} from Excel</DialogTitle>
            <DialogDescription>
              Choose a spreadsheet, check the preview, then import. Nothing is saved until you confirm.
            </DialogDescription>
          </div>
          <DialogClose onClose={onClose} />
        </DialogHeader>

        <DialogBody className="space-y-4">
          {error && <ErrorBanner message={error} />}

          {!result && (
            <>
              <div className="rounded-xl border border-dashed border-neutral-300 bg-neutral-50/60 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-neutral-900">Spreadsheet file</p>
                    <p className="mt-1 text-xs text-neutral-500">
                      .xlsx, .xlsm or .csv · one row per item
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={downloadTemplate}
                      className="inline-flex items-center gap-1.5"
                    >
                      <Download className="h-4 w-4" aria-hidden />
                      <span>Template</span>
                    </Button>
                    <Button
                      type="button"
                      onClick={() => inputRef.current?.click()}
                      className="inline-flex items-center gap-1.5"
                    >
                      <Upload className="h-4 w-4" aria-hidden />
                      <span>Choose file</span>
                    </Button>
                  </div>
                </div>
                <input
                  ref={inputRef}
                  type="file"
                  accept=".xlsx,.xlsm,.xls,.csv"
                  className="sr-only"
                  aria-label={`${label} spreadsheet file`}
                  onChange={(e) => {
                    pickFile(e.target.files?.[0] ?? null);
                    e.currentTarget.value = '';
                  }}
                />
                <p className="mt-3 text-[11px] text-neutral-500">
                  Legacy .xls files must be opened in Excel and saved as .xlsx first.
                </p>
                {file && (
                  <p className="mt-1 text-xs text-neutral-700">
                    Selected: <span className="font-semibold">{file.name}</span>{' '}
                    ({(file.size / 1024).toFixed(1)} KB)
                  </p>
                )}
              </div>

              {busy === 'preview' && (
                <div className="rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500">
                  Reading the workbook…
                </div>
              )}

              {preview && busy !== 'preview' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                      <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-emerald-800">
                        {preview.readyCount} ready
                      </span>
                      {preview.errorCount > 0 && (
                        <span className="inline-flex items-center rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-red-800">
                          {preview.errorCount} skipped
                        </span>
                      )}
                    </div>
                    {preview.sheetNames.length > 1 && (
                      <label className="flex items-center gap-2 text-xs text-slate-600">
                        <span>Sheet</span>
                        <div className="w-44">
                          <Select
                            aria-label="Worksheet"
                            value={preview.sheetName}
                            onChange={(e) => changeSheet(e.target.value)}
                            className="h-9 py-1 text-xs"
                          >
                            {preview.sheetNames.map((name) => (
                              <option key={name} value={name}>{name}</option>
                            ))}
                          </Select>
                        </div>
                      </label>
                    )}
                  </div>

                  <p className="text-[11px] text-slate-500">
                    Columns: {Object.values(preview.headers).join(', ') || '—'}
                    {preview.ignoredHeaders.length > 0 && ` · Ignored: ${preview.ignoredHeaders.join(', ')}`}
                  </p>

                  {preview.rows.length === 0 ? (
                    <div className="rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500">
                      No item rows were found below the header.
                    </div>
                  ) : (
                    <div className="max-h-80 overflow-auto rounded-xl border border-slate-200">
                      <table className="w-full min-w-[760px] border-collapse text-left text-xs">
                        <thead className="sticky top-0 z-10 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                          <tr>
                            <th scope="col" className="px-3 py-2">Row</th>
                            <th scope="col" className="px-3 py-2">Name</th>
                            <th scope="col" className="px-3 py-2">Category</th>
                            <th scope="col" className="px-3 py-2">Quantity</th>
                            <th scope="col" className="px-3 py-2">Supplier</th>
                            <th scope="col" className="px-3 py-2">Date In</th>
                            <th scope="col" className="px-3 py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {preview.rows.map((row) => (
                            <tr key={row.rowNumber} className={row.errors.length > 0 ? 'bg-red-50/40' : undefined}>
                              <td className="whitespace-nowrap px-3 py-2 text-slate-500 tnum">{row.rowNumber}</td>
                              <td className="max-w-[180px] truncate px-3 py-2 font-medium text-slate-800" title={row.name}>
                                {row.name || '—'}
                              </td>
                              <td className="max-w-[150px] truncate px-3 py-2 text-slate-700" title={row.category}>
                                {row.category || '—'}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-slate-700">{row.quantity || '—'}</td>
                              <td className="max-w-[150px] truncate px-3 py-2 text-slate-700" title={row.supplier}>
                                {row.supplier || '—'}
                              </td>
                              <td className="whitespace-nowrap px-3 py-2 text-slate-700">{row.dateIn || '—'}</td>
                              <td className="px-3 py-2">
                                {row.errors.length === 0 ? (
                                  <span className="font-semibold text-emerald-700">Ready</span>
                                ) : (
                                  <span className="text-red-700">{row.errors.join(' ')}</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500">
                    Rows with errors are skipped. Fix them in Excel and re-upload if you need every row.
                  </p>
                </div>
              )}
            </>
          )}

          {result && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
                <p className="text-sm font-semibold text-slate-900">
                  {result.created} {label.toLowerCase()} item(s) imported
                  {result.failed.length > 0 ? `, ${result.failed.length} row(s) skipped` : ''}.
                </p>
                {result.labels.length > 0 && (
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setShowLabels(true)}
                    className="inline-flex items-center gap-1.5"
                  >
                    <Printer className="h-4 w-4" aria-hidden />
                    <span>Print {result.labels.length} label(s)</span>
                  </Button>
                )}
              </div>

              {result.failed.length > 0 && (
                <div className="max-h-64 overflow-auto rounded-xl border border-red-200 bg-red-50/40">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="sticky top-0 bg-red-50 text-[10px] font-bold uppercase tracking-wider text-red-800">
                      <tr>
                        <th scope="col" className="px-3 py-2">Row</th>
                        <th scope="col" className="px-3 py-2">Name</th>
                        <th scope="col" className="px-3 py-2">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-red-100">
                      {result.failed.map((row) => (
                        <tr key={`${row.rowNumber}-${row.name}`}>
                          <td className="whitespace-nowrap px-3 py-2 text-red-700 tnum">{row.rowNumber}</td>
                          <td className="max-w-[180px] truncate px-3 py-2 font-medium text-red-900" title={row.name}>
                            {row.name || '—'}
                          </td>
                          <td className="px-3 py-2 text-red-800">{row.message}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </DialogBody>

        <DialogFooter className="border-t border-neutral-100 pt-4">
          {result ? (
            <>
              <Button type="button" variant="secondary" onClick={reset}>
                Import another file
              </Button>
              <Button type="button" onClick={onClose}>Done</Button>
            </>
          ) : (
            <>
              <Button type="button" variant="secondary" onClick={onClose} disabled={busy === 'commit'}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={commit}
                disabled={!preview || preview.readyCount === 0 || busy !== null}
              >
                {busy === 'commit'
                  ? 'Importing…'
                  : `Import ${preview?.readyCount ?? 0} item(s)`}
              </Button>
            </>
          )}
        </DialogFooter>

        {showLabels && result && (
          <PrintLabelSheet items={result.labels} onClose={() => setShowLabels(false)} />
        )}
      </DialogContent>
    </Dialog>
  );
}
