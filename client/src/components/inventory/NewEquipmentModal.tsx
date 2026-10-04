import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { equipmentSchema } from '../../schemas';
import { equipmentApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { Field, TextInput, Button } from '../ui/controls';
import {
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
  DialogClose,
} from '../ui/dialog';
import type { EqForm } from './types';

export function NewEquipmentModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const push = useUiStore((s) => s.push);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<EqForm>({
    resolver: zodResolver(equipmentSchema),
    defaultValues: {
      trackingType: 'INDIVIDUAL',
    },
  });

  const onSubmit = async (v: EqForm) => {
    try {
      await equipmentApi.create(v);
      push({ kind: 'success', title: 'Equipment registered successfully.' });
      onDone();
    } catch (e) {
      push({ kind: 'error', title: friendlyError(toError(e).code, toError(e).message) });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} aria-label="New equipment form">
      <DialogHeader>
        <div>
          <DialogTitle>Register New Equipment</DialogTitle>
          <DialogDescription>
            Add an apparatus or instrument to the laboratory registry. Units and QR labels are registered from the detail page after creation.
          </DialogDescription>
        </div>
        <DialogClose onClose={onClose} />
      </DialogHeader>

      <DialogBody className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Equipment Code" error={errors.code?.message}>
            <TextInput
              {...register('code')}
              placeholder="e.g. MIC-001"
              className="tnum font-mono uppercase"
              autoFocus
            />
          </Field>
          <Field label="Category" error={errors.category?.message}>
            <TextInput
              {...register('category')}
              placeholder="e.g. Optics, Electronics"
            />
          </Field>
        </div>

        <Field label="Equipment Name" error={errors.name?.message}>
          <TextInput
            {...register('name')}
            placeholder="e.g. Binocular Compound Microscope"
          />
        </Field>

        <p className="rounded-lg border border-sky-100 bg-sky-50/60 p-2.5 text-xs text-slate-600">
          Individual units and unique QR barcodes can be registered from the equipment detail page after creation.
        </p>
      </DialogBody>

      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Registering…' : 'Register Equipment'}
        </Button>
      </DialogFooter>
    </form>
  );
}
