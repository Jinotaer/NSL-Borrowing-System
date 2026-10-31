import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { editItemSchema, type EditItemInput } from '../../schemas';
import { useApparatusCategories, useUpdateRegistryItem } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { Field, TextInput, Select, Button } from '../ui/controls';
import { ErrorBanner } from '../ui/states';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
  DialogBody, DialogFooter, DialogClose,
} from '../ui/dialog';
import type { InventoryItem, ItemKind } from '../../types';
import type { UpdateRegistryItemResult } from '../../services/api/endpoints';
import { REGISTRY_META } from './types';

const OTHER = 'OTHER';
const OTHER_LABEL = 'Other…';
const UNIT_PRESETS = ['pieces', 'sets', 'boxes'];
const initialUnitChoice = (label: string) =>
  UNIT_PRESETS.includes(label) ? label : OTHER_LABEL;

/**
 * Correct one physical item. The Registry field is editable: committing a
 * different registry is a real move, not a relabel. The server mints new
 * catalog/unit codes because the code prefix is the registry, and returns them
 * so the page can offer the replacement label.
 */
export function EditItemDialog({
  item,
  onClose,
  onDone,
}: {
  item: InventoryItem;
  onClose: () => void;
  onDone: (result: UpdateRegistryItemResult) => void;
}) {
  const push = useUiStore((s) => s.push);
  const update = useUpdateRegistryItem();
  const categories = useApparatusCategories(true);
  const [error, setError] = useState('');
  const [unitChoice, setUnitChoice] = useState(initialUnitChoice(item.unitLabel ?? 'pieces'));
  const [customUnitLabel, setCustomUnitLabel] = useState(
    UNIT_PRESETS.includes(item.unitLabel ?? 'pieces') ? '' : item.unitLabel ?? '',
  );

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<EditItemInput>({
    resolver: zodResolver(editItemSchema),
    defaultValues: {
      name: item.name,
      registry: item.itemKind,
      serialNumber: item.serialNumber ?? '',
      categoryId: item.categoryId ?? '',
      otherCategory: '',
      otherCategoryPrefix: '',
      supplier: item.supplier ?? '',
      dateIn: item.dateIn ?? '',
      disposable: item.itemKind === 'APPARATUS' ? Boolean(item.disposable) : false,
    },
  });

  const registry = watch('registry');
  const categoryId = watch('categoryId');
  const isEquipment = registry === 'EQUIPMENT';
  const moving = registry !== item.itemKind;
  const archivedEquipment = item.itemKind === 'EQUIPMENT' && !item.active;
  // A group only collapses back into one equipment item when it is exactly one
  // verified, available piece with nothing out on loan.
  const apparatusToEquipmentBlocked =
    item.itemKind === 'APPARATUS' && registry === 'EQUIPMENT'
    && ((item.borrowedQuantity ?? 0) > 0
      || (item.totalQuantity ?? 0) !== 1
      || (item.availableQuantity ?? 0) !== 1
      || item.openingVerified === false);
  const moveBlocked = item.status === 'BORROWED' || archivedEquipment || apparatusToEquipmentBlocked;

  // A retired category stays selectable only when it is the one this apparatus
  // already uses; moving to a different category requires a live row.
  const allCategories = categories.data ?? [];
  const currentCategoryMissing =
    Boolean(item.categoryId) && !allCategories.some((c) => c.categoryId === item.categoryId);
  const categoryOptions = allCategories.filter(
    (c) => c.active || c.categoryId === item.categoryId,
  );

  const moveHint = archivedEquipment
    ? 'Archived equipment can be edited but cannot move to apparatus.'
    : item.status === 'BORROWED'
      ? 'Return all borrowed pieces before changing its registry.'
      : apparatusToEquipmentBlocked
        ? (item.openingVerified === false
            ? 'Verify the opening count before moving this group.'
            : (item.totalQuantity ?? 0) !== 1
              ? 'Only a group with exactly one piece can move to Equipment.'
              : 'Only one available, unborrowed piece can move to Equipment.')
        : moving
          ? 'Moving mints a new catalog and item code. The old barcode stops working.'
          : 'Changing the registry moves this item to a new catalog and item code.';

  const onSubmit = async (v: EditItemInput) => {
    setError('');
    const unitLabel = unitChoice === OTHER_LABEL ? customUnitLabel.trim() : unitChoice;
    try {
      const result = await update.mutateAsync({
        itemKind: item.itemKind,
        itemId: item.itemId,
        unitId: item.unitId,
        name: v.name,
        targetKind: v.registry as ItemKind,
        ...(v.registry === 'EQUIPMENT'
          ? { serialNumber: v.serialNumber?.trim() }
          : { unitLabel: unitLabel || undefined, disposable: Boolean(v.disposable) }),
        ...(v.categoryId
          ? {
              categoryId: v.categoryId,
              ...(v.categoryId === OTHER
                ? {
                    otherCategory: v.otherCategory?.trim(),
                    ...(v.otherCategoryPrefix?.trim()
                      ? { otherCategoryPrefix: v.otherCategoryPrefix.trim().toUpperCase() }
                      : {}),
                  }
                : {}),
            }
          : {}),
        supplier: v.supplier?.trim() ?? '',
        dateIn: v.dateIn ?? '',
      });
      push({
        kind: 'success',
        title: result.moved
          ? `Moved to ${REGISTRY_META[result.itemKind].label} as ${result.code}.`
          : 'Item updated.',
        ...(result.moved ? { body: 'The old barcode no longer works.' } : {}),
      });
      onDone(result);
    } catch (e) {
      const n = toError(e);
      setError(friendlyError(n.code, n.message));
    }
  };

  const busy = isSubmitting || update.isPending;

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl">
        <form onSubmit={handleSubmit(onSubmit)} aria-label={`Edit ${item.name}`}>
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <div>
              <DialogTitle>Edit item</DialogTitle>
              <DialogDescription>
                {item.code} · {item.catalogCode}. The name is shared by this
                {' '}{REGISTRY_META[item.itemKind].label.toLowerCase()} catalog
                {item.itemKind === 'EQUIPMENT' ? '; the serial belongs to this item.' : '.'}
              </DialogDescription>
            </div>
            <DialogClose onClose={onClose} />
          </DialogHeader>

          <DialogBody className="pt-2">
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-4">
              {categories.isError && registry === 'APPARATUS' && (
                <ErrorBanner
                  message="Could not load categories. Use Other to specify a name."
                  onRetry={() => categories.refetch()}
                />
              )}

              <Field label="Name" error={errors.name?.message} htmlFor="edit-item-name">
                <TextInput
                  id="edit-item-name"
                  {...register('name')}
                  placeholder="Name"
                  autoFocus
                />
              </Field>

              <Field label="Registry" hint={moveHint} htmlFor="edit-item-registry">
                <Select id="edit-item-registry" {...register('registry')}>
                  <option
                    value="EQUIPMENT"
                    disabled={moveBlocked && item.itemKind !== 'EQUIPMENT'}
                  >
                    Equipment
                  </option>
                  <option
                    value="APPARATUS"
                    disabled={moveBlocked && item.itemKind !== 'APPARATUS'}
                  >
                    Apparatus
                  </option>
                </Select>
              </Field>

              {isEquipment ? (
                <>
                  <Field
                    label="Serial Number / Item Number (Optional)"
                    error={errors.serialNumber?.message}
                    hint="Must be unique when provided."
                    htmlFor="edit-item-serial"
                  >
                    <TextInput
                      id="edit-item-serial"
                      {...register('serialNumber')}
                      placeholder="e.g. SN-2026-0142"
                      autoComplete="off"
                      className="tnum font-mono"
                    />
                  </Field>

                  <Field
                    label="Category (Optional)"
                    error={errors.otherCategory?.message}
                    hint="Equipment categories share the apparatus vocabulary."
                    htmlFor="edit-item-category"
                  >
                    <Select
                      id="edit-item-category"
                      {...register('categoryId')}
                      disabled={categories.isPending}
                    >
                      <option value="">
                        {categories.isPending ? 'Loading categories…' : 'No category'}
                      </option>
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
                    <Field label="New Category Name" error={errors.otherCategory?.message}>
                      <TextInput
                        {...register('otherCategory')}
                        placeholder="Category name"
                        autoComplete="off"
                      />
                    </Field>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Supplier (optional)">
                      <TextInput {...register('supplier')} placeholder="Old supplies/stocks" />
                    </Field>
                    <Field label="Date in (optional)">
                      <TextInput type="date" {...register('dateIn')} />
                    </Field>
                  </div>
                </>
              ) : (
                <>
                  <Field
                    label="Category"
                    error={errors.categoryId?.message}
                    hint="The category is shared by this apparatus catalog."
                    htmlFor="edit-item-category"
                  >
                    <Select
                      id="edit-item-category"
                      {...register('categoryId')}
                      disabled={categories.isPending}
                    >
                      <option value="">
                        {categories.isPending ? 'Loading categories…' : 'Choose a category…'}
                      </option>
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
                    <>
                      <Field
                        label="New Category Name"
                        error={errors.otherCategory?.message}
                        htmlFor="edit-item-other-category"
                      >
                        <TextInput
                          id="edit-item-other-category"
                          {...register('otherCategory')}
                          placeholder="Category name"
                          autoComplete="off"
                        />
                      </Field>
                      <Field
                        label="Category Code (Optional)"
                        error={errors.otherCategoryPrefix?.message}
                        hint="Two letters used for future item barcodes. Existing barcodes do not change."
                        htmlFor="edit-item-other-category-prefix"
                      >
                        <TextInput
                          id="edit-item-other-category-prefix"
                          {...register('otherCategoryPrefix')}
                          placeholder="MB"
                          maxLength={2}
                          autoComplete="off"
                          className="uppercase"
                        />
                      </Field>
                    </>
                  )}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Unit label">
                      <Select value={unitChoice} onChange={(e) => setUnitChoice(e.target.value)}>
                        {UNIT_PRESETS.map((label) => (
                          <option key={label} value={label}>{label}</option>
                        ))}
                        <option value={OTHER_LABEL}>{OTHER_LABEL}</option>
                      </Select>
                    </Field>
                    {unitChoice === OTHER_LABEL && (
                      <Field label="Custom unit label">
                        <TextInput
                          value={customUnitLabel}
                          onChange={(e) => setCustomUnitLabel(e.target.value)}
                          placeholder="e.g. packs"
                        />
                      </Field>
                    )}
                    <Field label="Supplier (optional)">
                      <TextInput {...register('supplier')} placeholder="Old supplies/stocks" />
                    </Field>
                    <Field label="Date in (optional)">
                      <TextInput type="date" {...register('dateIn')} />
                    </Field>
                  </div>

                  <label className="flex items-start gap-3 rounded-lg border border-neutral-200 bg-neutral-50/50 p-3">
                    <input
                      type="checkbox"
                      {...register('disposable')}
                      className="mt-0.5 h-4 w-4 rounded border-neutral-300 accent-lab-600"
                    />
                    <span>
                      <span className="block text-sm font-medium text-neutral-900">Disposable apparatus</span>
                      <span className="block text-xs text-neutral-600">
                        Single-use stock. It is consumed, not borrowed or returned.
                      </span>
                    </span>
                  </label>
                </>
              )}

              {error && <p role="alert" className="text-xs font-medium text-red-700">{error}</p>}
            </div>
          </DialogBody>

          <DialogFooter className="mt-6 border-t border-neutral-100 pt-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Saving…' : moving ? `Move to ${REGISTRY_META[registry].label}` : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
