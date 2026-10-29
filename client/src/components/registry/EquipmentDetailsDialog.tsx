import { useState } from 'react';
import { useApparatusCategories, useUpdateRegistryItem } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { Field, TextInput, Select, Button } from '../ui/controls';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
  DialogBody, DialogFooter, DialogClose,
} from '../ui/dialog';
import type { InventoryItem } from '../../types';

const OTHER = 'OTHER';

/**
 * Acquisition details live on the equipment catalog, not on one unit, so this
 * modal edits the shared category/supplier/date-in without touching the name,
 * serial or registry.
 */
export function EquipmentDetailsDialog({
  item,
  onClose,
  onDone,
}: {
  item: InventoryItem;
  onClose: () => void;
  onDone: () => void;
}) {
  const push = useUiStore((s) => s.push);
  const update = useUpdateRegistryItem();
  const categories = useApparatusCategories(true);
  const [categoryId, setCategoryId] = useState(item.categoryId ?? '');
  const [otherCategory, setOtherCategory] = useState('');
  const [supplier, setSupplier] = useState(item.supplier ?? '');
  const [dateIn, setDateIn] = useState(item.dateIn ?? '');
  const [error, setError] = useState('');

  const allCategories = categories.data ?? [];
  const currentCategoryMissing =
    Boolean(item.categoryId) && !allCategories.some((c) => c.categoryId === item.categoryId);
  const categoryOptions = allCategories.filter(
    (c) => c.active || c.categoryId === item.categoryId,
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (categoryId === OTHER && !otherCategory.trim()) {
      setError('Name the category you are adding.');
      return;
    }
    setError('');
    try {
      await update.mutateAsync({
        itemKind: 'EQUIPMENT',
        itemId: item.itemId,
        unitId: item.unitId,
        name: item.name,
        targetKind: 'EQUIPMENT',
        // The server unsets a missing serial, so send the current one back.
        serialNumber: item.serialNumber,
        ...(categoryId
          ? {
              categoryId,
              ...(categoryId === OTHER ? { otherCategory: otherCategory.trim() } : {}),
            }
          : {}),
        supplier: supplier.trim(),
        dateIn,
      });
      push({ kind: 'success', title: `${item.code} details updated.` });
      onDone();
    } catch (err) {
      const n = toError(err);
      setError(friendlyError(n.code, n.message));
    }
  };

  const busy = update.isPending;

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-lg">
        <form onSubmit={submit} aria-label={`Edit details for ${item.name}`}>
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <div>
              <DialogTitle>Equipment details</DialogTitle>
              <DialogDescription>
                {item.code} · {item.name}. Category, supplier and date in apply to
                this equipment catalog.
              </DialogDescription>
            </div>
            <DialogClose onClose={onClose} />
          </DialogHeader>

          <DialogBody className="pt-2">
            <div className="space-y-4 rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5">
              <Field label="Category (Optional)">
                <Select
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  disabled={categories.isPending}
                >
                  {!item.categoryId && (
                    <option value="">
                      {categories.isPending ? 'Loading categories…' : 'No category'}
                    </option>
                  )}
                  {currentCategoryMissing && item.categoryId && (
                    <option value={item.categoryId}>
                      {item.category ?? 'Current category'} (current)
                    </option>
                  )}
                  {categoryOptions.map((c) => (
                    <option key={c.categoryId} value={c.categoryId}>
                      {c.active ? c.name : `${c.name} (retired)`}
                      {c.codePrefix ? ` (${c.codePrefix})` : ''}
                    </option>
                  ))}
                  <option value={OTHER}>Other…</option>
                </Select>
              </Field>

              {categoryId === OTHER && (
                <Field label="New Category Name">
                  <TextInput
                    value={otherCategory}
                    onChange={(e) => setOtherCategory(e.target.value)}
                    placeholder="Category name"
                    autoComplete="off"
                  />
                </Field>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Supplier (optional)">
                  <TextInput
                    value={supplier}
                    onChange={(e) => setSupplier(e.target.value)}
                    placeholder="Old supplies/stocks"
                  />
                </Field>
                <Field label="Date in (optional)">
                  <TextInput
                    type="date"
                    value={dateIn}
                    onChange={(e) => setDateIn(e.target.value)}
                  />
                </Field>
              </div>

              {error && <p role="alert" className="text-xs font-medium text-red-700">{error}</p>}
            </div>
          </DialogBody>

          <DialogFooter className="mt-6 border-t border-neutral-100 pt-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : 'Save details'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
