import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { apparatusSchema } from '../../schemas';
import { apparatusApi, useAddUnits, useApparatusCategories } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { Field, TextInput, TextArea, Select, Button } from '../ui/controls';
import { ErrorBanner } from '../ui/states';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
  DialogBody, DialogFooter, DialogClose,
} from '../ui/dialog';
import type { RegistryUnit } from '../../types';
import type { ApparatusForm } from './types';

const OTHER = 'OTHER';

export function NewApparatusDialog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (result: { itemId: string; code: string; name: string; units: RegistryUnit[] }) => void;
}) {
  const [startCount, setStartCount] = useState(1);
  const push = useUiStore((s) => s.push);
  const addUnits = useAddUnits();
  const categories = useApparatusCategories();
  const [categoryId, setCategoryId] = useState('');
  const [otherCategory, setOtherCategory] = useState('');
  const [phase, setPhase] = useState<'catalog' | 'units'>('catalog');

  const {
    register, handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ApparatusForm>({
    resolver: zodResolver(apparatusSchema),
    defaultValues: { name: '', description: '' },
  });

  const busy = isSubmitting || phase === 'units';
  const options = categories.data ?? [];
  const categoriesFailed = categories.isError;

  const onSubmit = async (v: ApparatusForm) => {
    try {
      const catalog = await apparatusApi.create({
        name: v.name,
        categoryId,
        ...(categoryId === OTHER ? { otherCategory: otherCategory.trim() } : {}),
        description: v.description || undefined,
      });
      push({ kind: 'success', title: `${catalog.code} registered.` });

      if (startCount < 1) {
        onDone({ itemId: catalog.apparatusId, code: catalog.code, name: catalog.name, units: [] });
        return;
      }

      setPhase('units');
      const units = await addUnits.mutateAsync({
        itemKind: 'APPARATUS',
        itemId: catalog.apparatusId,
        count: startCount,
      });
      onDone({ itemId: catalog.apparatusId, code: catalog.code, name: catalog.name, units });
    } catch (e) {
      setPhase('catalog');
      push({ kind: 'error', title: friendlyError(toError(e).code, toError(e).message) });
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl">
        <form onSubmit={handleSubmit(onSubmit)} aria-label="New apparatus form">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <DialogTitle>Register Apparatus</DialogTitle>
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

              <div className="grid gap-4 sm:grid-cols-2">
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
                        {c.name}
                      </option>
                    ))}
                    <option value={OTHER}>Other…</option>
                  </Select>
                </Field>

                <Field
                  label="Quantity"
                  hint="Each item gets its own APP-#### barcode label."
                >
                  <TextInput
                    type="number"
                    min={0}
                    max={500}
                    value={startCount}
                    onChange={(e) =>
                      setStartCount(Math.max(0, Math.min(500, parseInt(e.target.value || '0', 10) || 0)))
                    }
                    className="tnum"
                  />
                </Field>
              </div>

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
