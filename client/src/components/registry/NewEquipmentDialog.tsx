import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { equipmentSchema } from '../../schemas';
import { equipmentApi, useApparatusCategories } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { Field, TextInput, TextArea, Select, Button } from '../ui/controls';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogBody, DialogFooter, DialogClose,
} from '../ui/dialog';
import type { RegistryUnit } from '../../types';
import type { EqForm } from './types';

const OTHER = 'OTHER';

export function NewEquipmentDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (result: { itemId: string; code: string; name: string; units: RegistryUnit[] }) => void;
}) {
  const push = useUiStore((s) => s.push);
  const categories = useApparatusCategories();

  const {
    register, handleSubmit, watch,
    formState: { errors, isSubmitting },
  } = useForm<EqForm>({
    resolver: zodResolver(equipmentSchema),
    defaultValues: {
      name: '', description: '', serialNumber: '',
      categoryId: '', otherCategory: '', supplier: '', dateIn: '',
    },
  });

  const categoryId = watch('categoryId');
  const options = categories.data ?? [];

  const onSubmit = async (v: EqForm) => {
    try {
      // One request: the catalog and its first physical item commit together, so
      // a duplicate serial never leaves an empty catalog behind. The serial is
      // optional; `initialUnit` is still sent so one item is always minted.
      const catalog = await equipmentApi.create({
        name: v.name,
        description: v.description || undefined,
        ...(v.categoryId
          ? {
              categoryId: v.categoryId,
              ...(v.categoryId === OTHER
                ? { otherCategory: v.otherCategory?.trim() }
                : {}),
            }
          : {}),
        supplier: v.supplier?.trim() || undefined,
        dateIn: v.dateIn || undefined,
        initialUnit: { serialNumber: v.serialNumber?.trim() || undefined },
      });
      push({ kind: 'success', title: `${catalog.code} registered.` });
      onDone({
        itemId: catalog.equipmentId,
        code: catalog.code,
        name: catalog.name,
        units: catalog.units ?? [],
      });
    } catch (e) {
      push({ kind: 'error', title: friendlyError(toError(e).code, toError(e).message) });
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl">
        <form onSubmit={handleSubmit(onSubmit)} aria-label="New equipment form">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <DialogTitle>Register Equipment</DialogTitle>
            <DialogClose onClose={onClose} />
          </DialogHeader>

          <DialogBody className="pt-2">
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-4">
              <Field label="Name" error={errors.name?.message}>
                <TextInput {...register('name')} placeholder="Name" autoFocus />
              </Field>

              <Field
                label="Serial Number / Item Number (Optional)"
                error={errors.serialNumber?.message}
                hint="Manufacturer serial or item number. Must be unique when provided."
              >
                <TextInput
                  {...register('serialNumber')}
                  placeholder="e.g. SN-2026-0142"
                  autoComplete="off"
                  className="font-mono"
                />
              </Field>

              <Field
                label="Category (Optional)"
                error={errors.otherCategory?.message}
                hint="Equipment categories share the apparatus vocabulary."
              >
                <Select {...register('categoryId')} disabled={categories.isPending}>
                  <option value="">
                    {categories.isPending ? 'Loading categories…' : 'Choose a category…'}
                  </option>
                  {options.map((c) => (
                    <option key={c.categoryId} value={c.categoryId}>
                      {c.name}{c.codePrefix ? ` (${c.codePrefix})` : ''}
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

              <Field
                label="Description (Optional)"
                error={errors.description?.message}
                hint="Set a description to the equipment for better visibility."
              >
                <TextArea {...register('description')} placeholder="Description" rows={3} />
              </Field>
            </div>
          </DialogBody>

          <DialogFooter className="mt-6 border-t border-neutral-100 pt-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Registering…' : 'Register Equipment'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
