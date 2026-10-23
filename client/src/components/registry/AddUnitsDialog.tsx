import { useMemo, useState } from 'react';
import { Plus, Minus } from 'lucide-react';
import { addUnitsSchema, type AddUnitsInput } from '../../schemas';
import { useAddUnits } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { Field, TextInput, Select, Button } from '../ui/controls';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
  DialogBody, DialogFooter, DialogClose,
} from '../ui/dialog';
import type { Apparatus, ItemKind, RegistryUnit } from '../../types';
import { REGISTRY_META } from './types';

const MAX = 500;

/**
 * "Add items" — stock added to an existing catalog. Equipment is registered one
 * serialized item at a time; apparatus adds a counted batch to its one existing
 * group, so no new barcode is minted for restocking.
 */
export function AddUnitsDialog({
  itemKind,
  itemId,
  code,
  name,
  onClose,
  onDone,
}: {
  itemKind: ItemKind;
  itemId: string;
  code: string;
  name: string;
  onClose: () => void;
  onDone: (result: RegistryUnit[] | Apparatus) => void;
}) {
  const meta = REGISTRY_META[itemKind];
  const isEquipment = itemKind === 'EQUIPMENT';
  const push = useUiStore((s) => s.push);
  const addUnits = useAddUnits();

  const [count, setCount] = useState(1);
  const [serial, setSerial] = useState('');
  const [condition, setCondition] = useState<AddUnitsInput['condition']>('GOOD');
  const [error, setError] = useState('');

  const parsed = useMemo(
    () => addUnitsSchema.safeParse({ count: isEquipment ? 1 : count, condition }),
    [count, condition, isEquipment],
  );
  const countError = !isEquipment && !parsed.success
    && parsed.error.issues.some((i) => i.path[0] === 'count')
    ? parsed.error.issues.find((i) => i.path[0] === 'count')!.message
    : undefined;

  const submit = async () => {
    const trimmedSerial = serial.trim();
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Check the highlighted fields.');
      return;
    }
    setError('');
    try {
      const result = await addUnits.mutateAsync({
        itemKind,
        itemId,
        count: isEquipment ? 1 : count,
        ...(isEquipment && trimmedSerial ? { serials: [trimmedSerial] } : {}),
        condition,
      });
      const added = isEquipment ? 1 : count;
      push({
        kind: 'success',
        title: isEquipment
          ? `1 ${meta.label.toLowerCase()} item added.`
          : `${added} ${meta.label.toLowerCase()} item${added === 1 ? '' : 's'} added to ${code}.`,
        body: isEquipment ? undefined : 'The group barcode stays the same; no new labels were minted.',
      });
      onDone(result);
    } catch (e) {
      const n = toError(e);
      setError(friendlyError(n.code, n.message));
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl">
        <form
          onSubmit={(e) => { e.preventDefault(); submit(); }}
          aria-label={`Add items to ${name}`}
        >
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <div>
              <DialogTitle>{isEquipment ? 'Add item' : 'Add items'}</DialogTitle>
              <DialogDescription>
                {code} · {name}.{' '}
                {isEquipment
                  ? 'This item gets its own EQ-#### barcode label.'
                  : 'The count is added to this group. The existing category-prefixed barcode stays the same.'}
              </DialogDescription>
            </div>
            <DialogClose onClose={onClose} />
          </DialogHeader>

          <DialogBody className="pt-2">
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                {isEquipment ? (
                  <Field
                    label="Serial Number / Item Number (Optional)"
                    hint="Leave blank if unknown. Must be unique when provided."
                  >
                    <TextInput
                      value={serial}
                      onChange={(e) => setSerial(e.target.value)}
                      placeholder="e.g. SN-2026-0142"
                      autoComplete="off"
                      autoFocus
                      className="tnum font-mono"
                    />
                  </Field>
                ) : (
                  <Field label="How many items?" error={countError}>
                    <div className="flex items-stretch gap-2">
                      <button
                        type="button"
                        onClick={() => setCount((c) => Math.max(1, c - 1))}
                        aria-label="One fewer"
                        className="rounded-xl border border-neutral-200 px-3 text-neutral-600 transition-colors hover:bg-neutral-50"
                      >
                        <Minus className="h-4 w-4" />
                      </button>
                      <TextInput
                        type="number"
                        min={1}
                        max={MAX}
                        value={count}
                        onChange={(e) =>
                          setCount(Math.max(0, Math.min(MAX, parseInt(e.target.value || '1', 10) || 0)))
                        }
                        className="tnum text-center"
                      />
                      <button
                        type="button"
                        onClick={() => setCount((c) => Math.min(MAX, c + 1))}
                        aria-label="One more"
                        className="rounded-xl border border-neutral-200 px-3 text-neutral-600 transition-colors hover:bg-neutral-50"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </Field>
                )}

                <Field label="Starting condition">
                  <Select value={condition} onChange={(e) => setCondition(e.target.value as typeof condition)}>
                    <option value="GOOD">Good</option>
                    <option value="FAIR">Fair</option>
                    <option value="DAMAGED">Damaged</option>
                    <option value="MISSING">Missing</option>
                  </Select>
                </Field>
              </div>

              {error && <p role="alert" className="text-xs font-medium text-red-700">{error}</p>}

              <p className="rounded-lg border border-sky-100 bg-sky-50/60 p-2.5 text-xs text-neutral-600">
                {isEquipment
                  ? 'The barcode label is ready to print straight after you confirm.'
                  : 'No new labels are needed. If the group is not yet verified, new stock waits for opening verification.'}
              </p>
            </div>
          </DialogBody>

          <DialogFooter className="mt-6 border-t border-neutral-100 pt-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={addUnits.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={addUnits.isPending || (!isEquipment && count < 1)}>
              {addUnits.isPending
                ? 'Adding…'
                : isEquipment
                  ? 'Add item'
                  : `Add ${count || 0} item${count === 1 ? '' : 's'}`}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
