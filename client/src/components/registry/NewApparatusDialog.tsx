import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { apparatusSchema } from '../../schemas';
import { apparatusApi, useApparatusCategories } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { Field, TextInput, TextArea, Select, Button } from '../ui/controls';
import { ErrorBanner } from '../ui/states';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
  DialogBody, DialogFooter, DialogClose,
} from '../ui/dialog';
import type { Apparatus } from '../../types';
import type { ApparatusForm } from './types';

const OTHER = 'OTHER';
const OTHER_LABEL = 'Other…';
const UNIT_PRESETS = ['pieces', 'sets', 'boxes'];

export function NewApparatusDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (result: {
    itemId: string;
    code: string;
    name: string;
    groupCode: string;
    initialQuantity: number;
  }) => void;
}) {
  const push = useUiStore((s) => s.push);
  const categories = useApparatusCategories();
  const [categoryId, setCategoryId] = useState('');
  const [otherCategory, setOtherCategory] = useState('');
  const [otherCategoryPrefix, setOtherCategoryPrefix] = useState('');
  const [unitChoice, setUnitChoice] = useState('pieces');
  const [customUnitLabel, setCustomUnitLabel] = useState('');
  const [supplier, setSupplier] = useState('');
  const [dateIn, setDateIn] = useState('');

  const {
    register, handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ApparatusForm>({
    resolver: zodResolver(apparatusSchema),
    defaultValues: { name: '', description: '', initialQuantity: 1, condition: 'GOOD' },
  });

  const busy = isSubmitting;
  const options = categories.data ?? [];
  const categoriesFailed = categories.isError;

  const onSubmit = async (v: ApparatusForm) => {
    const unitLabel = unitChoice === OTHER_LABEL ? customUnitLabel.trim() : unitChoice;
    try {
      const catalog: Apparatus = await apparatusApi.create({
        name: v.name,
        categoryId,
        initialQuantity: v.initialQuantity,
        condition: v.condition,
        disposable: v.disposable,
        unitLabel: unitLabel || undefined,
        supplier: supplier.trim() || undefined,
        dateIn: dateIn || undefined,
        ...(categoryId === OTHER
          ? {
              otherCategory: otherCategory.trim(),
              ...(otherCategoryPrefix.trim()
                ? { otherCategoryPrefix: otherCategoryPrefix.trim().toUpperCase() }
                : {}),
            }
          : {}),
        description: v.description || undefined,
      });
      push({
        kind: 'success',
        title: `${catalog.group.code} registered.`,
        body: v.disposable
          ? `${catalog.group.quantities.pending} disposable item(s) recorded.`
          : `${catalog.group.quantities.pending} item(s) await opening verification.`,
      });
      onDone({
        itemId: catalog.apparatusId,
        code: catalog.code,
        name: catalog.name,
        groupCode: catalog.group.code,
        initialQuantity: v.initialQuantity,
      });
    } catch (e) {
      push({ kind: 'error', title: friendlyError(toError(e).code, toError(e).message) });
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl">
        <form onSubmit={handleSubmit(onSubmit)} aria-label="New apparatus form">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <div>
              <DialogTitle>Register Apparatus</DialogTitle>
              <DialogDescription>
                Name the group, choose its category and record the opening count. One
                category-prefixed barcode covers the whole group.
              </DialogDescription>
            </div>
            <DialogClose onClose={onClose} />
          </DialogHeader>

          <DialogBody className="pt-2">
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-4">
              {categoriesFailed && (
                <ErrorBanner
                  message="Could not load categories. Use Other to specify a name."
                  onRetry={() => categories.refetch()}
                />
              )}

              <Field label="Name" error={errors.name?.message}>
                <TextInput {...register('name')} placeholder="Name" autoFocus />
              </Field>

              <Field
                label="Category"
                error={!categoryId ? 'Choose a category' : undefined}
              >
                <Select
                  aria-label="Category"
                  value={categoryId}
                  disabled={categories.isPending}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  <option value="">{categories.isPending ? 'Loading categories…' : 'Choose a category…'}</option>
                  {options.map((c) => (
                    <option key={c.categoryId} value={c.categoryId}>
                      {c.name}{c.codePrefix ? ` (${c.codePrefix})` : ''}
                    </option>
                  ))}
                  <option value={OTHER}>Other…</option>
                </Select>
              </Field>

              {categoryId === OTHER && (
                <Field
                  label="New Category Name"
                  error={!otherCategory.trim() ? 'Name the category you are adding' : undefined}
                >
                  <TextInput
                    autoFocus
                    value={otherCategory}
                    onChange={(e) => setOtherCategory(e.target.value)}
                    placeholder="Category name"
                    aria-label="New category name"
                  />
                </Field>
              )}

              {categoryId === OTHER && (
                <Field
                  label="Category Code (Optional)"
                  hint="Two letters used for item barcodes, e.g. MB-0001. Leave blank to generate one."
                >
                  <TextInput
                    value={otherCategoryPrefix}
                    onChange={(e) => setOtherCategoryPrefix(e.target.value.toUpperCase())}
                    placeholder="MB"
                    maxLength={2}
                    pattern="[A-Za-z]{2}"
                    aria-label="New category barcode prefix"
                  />
                </Field>
              )}

              <Field
                label="Opening Count"
                error={errors.initialQuantity?.message}
                hint="How many pieces are in this group right now? The count must be verified before borrowing."
              >
                <TextInput
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={500}
                  {...register('initialQuantity', { valueAsNumber: true })}
                  className="tnum"
                />
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-4">
                  <Field label="Unit label" hint="Printed beside the quantity on inventory forms.">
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
                </div>
                <Field label="Date in (optional)">
                  <TextInput type="date" value={dateIn} onChange={(e) => setDateIn(e.target.value)} />
                </Field>
              </div>

              <Field label="Supplier (optional)">
                <TextInput value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Old supplies/stocks" />
              </Field>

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

              <Field
                label="Description (Optional)"
                error={errors.description?.message}
                hint="Set a description to the apparatus for better visibility."
              >
                <TextArea {...register('description')} placeholder="Description" rows={3} />
              </Field>
            </div>
          </DialogBody>

          <DialogFooter className="mt-6 border-t border-neutral-100 pt-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || categories.isPending || !categoryId}>
              {busy ? 'Registering…' : 'Register Apparatus'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
