import { useState } from 'react';
import { BadgeCheck } from 'lucide-react';
import { useVerifyApparatusOpening } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { Field, Select, Button } from '../ui/controls';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
  DialogBody, DialogFooter, DialogClose,
} from '../ui/dialog';
import type { Condition } from '../../types';

export interface VerifyOpeningTarget {
  itemId: string;
  code: string;
  name: string;
  pendingQuantity: number;
}

/**
 * Confirm the physical opening count of an apparatus group. Until this runs the
 * pending pieces cannot be borrowed; GOOD/FAIR land in available stock and a
 * damaged or missing count lands in the matching bucket instead.
 */
export function VerifyOpeningDialog({
  target,
  onClose,
  onDone,
}: {
  target: VerifyOpeningTarget;
  onClose: () => void;
  onDone: () => void;
}) {
  const push = useUiStore((s) => s.push);
  const verify = useVerifyApparatusOpening();
  const [condition, setCondition] = useState<Condition>('GOOD');
  const [error, setError] = useState('');
  const pending = target.pendingQuantity;

  const submit = async () => {
    setError('');
    try {
      await verify.mutateAsync({ id: target.itemId, condition });
      push({
        kind: 'success',
        title: `${target.code} verified.`,
        body:
          condition === 'GOOD' || condition === 'FAIR'
            ? `${pending} item(s) are now available for borrowing.`
            : `${pending} item(s) were recorded as ${condition.toLowerCase()}.`,
      });
      onDone();
    } catch (e) {
      const n = toError(e);
      setError(friendlyError(n.code, n.message));
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader className="border-b border-neutral-100 pb-4">
          <div>
            <DialogTitle>Verify opening count</DialogTitle>
            <DialogDescription>
              {target.code} · {target.name}. Confirm what is physically in the group before it can be borrowed.
            </DialogDescription>
          </div>
          <DialogClose onClose={onClose} />
        </DialogHeader>

        <DialogBody className="pt-2">
          <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex items-center gap-3 rounded-lg border border-amber-100 bg-amber-50/60 p-3">
              <BadgeCheck className="h-5 w-5 text-amber-700" aria-hidden />
              <p className="text-sm text-amber-900">
                <span className="font-mono font-semibold tnum">{pending}</span> item(s) awaiting verification.
              </p>
            </div>

            <Field
              label="Counted condition"
              hint="Choose damaged or missing if some of the opening count cannot be lent."
            >
              <Select value={condition} onChange={(e) => setCondition(e.target.value as Condition)}>
                <option value="GOOD">Good — add to available stock</option>
                <option value="FAIR">Fair — add to available stock</option>
                <option value="DAMAGED">Damaged — hold as damaged</option>
                <option value="MISSING">Missing — record as missing</option>
              </Select>
            </Field>

            {error && <p role="alert" className="text-xs font-medium text-red-700">{error}</p>}
          </div>
        </DialogBody>

        <DialogFooter className="mt-6 border-t border-neutral-100 pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={verify.isPending}>
            Cancel
          </Button>
          <Button type="button" onClick={submit} disabled={verify.isPending || pending <= 0}>
            {verify.isPending ? 'Verifying…' : 'Verify count'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
