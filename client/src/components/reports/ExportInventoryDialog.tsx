import { useState } from 'react';
import { Download, FileText, Loader2 } from 'lucide-react';
import { reportApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { useAuthStore } from '../../stores/authStore';
import { Button, Field, Select, TextInput } from '../ui/controls';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
  DialogBody, DialogFooter, DialogClose,
} from '../ui/dialog';

type InventoryKind = 'CHEMICAL' | 'APPARATUS' | 'EQUIPMENT';

const DOC_CODES: Record<InventoryKind, string> = {
  CHEMICAL: 'NSD-F-03L',
  APPARATUS: 'NSD-F-04L',
  EQUIPMENT: 'NSD-F-05L',
};

const todayIso = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate(),
  ).padStart(2, '0')}`;
};

const longDate = (iso: string) => {
  const parsed = new Date(`${iso}T00:00:00`);
  return Number.isNaN(parsed.getTime())
    ? iso
    : parsed.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
};

export function ExportInventoryDialog({
  open,
  onClose,
  initialKind = 'EQUIPMENT',
}: {
  open: boolean;
  onClose: () => void;
  initialKind?: InventoryKind;
}) {
  const push = useUiStore((s) => s.push);
  const currentUser = useAuthStore((s) => s.user);
  const [kind, setKind] = useState<InventoryKind>(initialKind);
  const [roomNo, setRoomNo] = useState('B-2-10 (Stockroom)');
  const [inspectionDate, setInspectionDate] = useState(todayIso);
  const [preparedBy, setPreparedBy] = useState(currentUser?.fullName ?? '');
  const [approvedBy, setApprovedBy] = useState('');
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setExporting(true);
    const date = inspectionDate || todayIso();
    const filename = `${DOC_CODES[kind]}-${date}.pdf`;

    try {
      const blob = await reportApi.downloadInventoryPdf({
        kind,
        roomNo: roomNo.trim() || undefined,
        inspectionDate: date,
        preparedBy: preparedBy.trim() || undefined,
        approvedBy: approvedBy.trim() || undefined,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      push({ kind: 'success', title: 'Inventory PDF exported.', body: `Saved as ${filename}` });
      onClose();
    } catch (err) {
      const appErr = toError(err);
      setError(friendlyError(appErr.code, appErr.message));
    } finally {
      setExporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !exporting) onClose(); }}>
      <DialogContent className="max-w-lg">
        <form onSubmit={handleExport} aria-label="Export inventory PDF">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0F5C6E]/10 text-[#0F5C6E]">
                <FileText className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <DialogTitle>Export Inventory PDF</DialogTitle>
                <DialogDescription>
                  Official BukSU inventory form, ready to print and sign.
                </DialogDescription>
              </div>
            </div>
            <DialogClose onClose={onClose} />
          </DialogHeader>

          <DialogBody className="space-y-4 pt-4">
            {error && (
              <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                {error}
              </div>
            )}

            <Field label="Form type">
              <Select
                value={kind}
                onChange={(e) => setKind(e.target.value as InventoryKind)}
                disabled={exporting}
              >
                <option value="CHEMICAL">Chemicals — NSD-F-03L</option>
                <option value="APPARATUS">Apparatus — NSD-F-04L</option>
                <option value="EQUIPMENT">Equipment — NSD-F-05L</option>
              </Select>
            </Field>

            <Field label="Room no.">
              <TextInput
                value={roomNo}
                onChange={(e) => setRoomNo(e.target.value)}
                maxLength={120}
                disabled={exporting}
              />
            </Field>

            <Field label="Inspection date" hint={`Prints as ${longDate(inspectionDate || todayIso())}.`}>
              <TextInput
                type="date"
                value={inspectionDate}
                onChange={(e) => setInspectionDate(e.target.value)}
                disabled={exporting}
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Prepared by (optional)" hint="Defaults to signed-in user">
                <TextInput
                  value={preparedBy}
                  onChange={(e) => setPreparedBy(e.target.value)}
                  placeholder="e.g. Juan Dela Cruz"
                  disabled={exporting}
                />
              </Field>

              <Field label="Approved by (optional)" hint="Department Chair or Dean">
                <TextInput
                  value={approvedBy}
                  onChange={(e) => setApprovedBy(e.target.value)}
                  placeholder="e.g. Dr. Jane Doe"
                  disabled={exporting}
                />
              </Field>
            </div>
          </DialogBody>

          <DialogFooter className="border-t border-neutral-100 pt-3">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={exporting}
              className="text-xs"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={exporting}
              className="bg-[#0F5C6E] text-white hover:bg-[#0D4F5E] text-xs inline-flex items-center gap-1.5"
            >
              {exporting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>Generating PDF…</span>
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download PDF</span>
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
