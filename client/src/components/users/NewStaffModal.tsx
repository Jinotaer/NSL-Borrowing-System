import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { staffSchema } from '../../schemas';
import { userApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { Field, TextInput, Select, Button } from '../ui/controls';
import {
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogBody,
  DialogFooter,
  DialogClose,
} from '../ui/dialog';
import type { StaffForm } from './types';

export function NewStaffModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const push = useUiStore((s) => s.push);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<StaffForm>({
    resolver: zodResolver(staffSchema),
    defaultValues: {
      role: 'STAFF',
    },
  });

  const onSubmit = async (v: StaffForm) => {
    try {
      await userApi.create(v);
      push({ kind: 'success', title: 'Staff account created.' });
      onDone();
    } catch (e) {
      push({ kind: 'error', title: friendlyError(toError(e).code, toError(e).message) });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} aria-label="Create staff account">
      <DialogHeader>
        <div>
          <DialogTitle>Create Staff Account</DialogTitle>
          <DialogDescription>
            Add a staff member who can operate the laboratory system. They will log in with their email or username.
          </DialogDescription>
        </div>
        <DialogClose onClose={onClose} />
      </DialogHeader>

      <DialogBody className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name" error={errors.fullName?.message}>
            <TextInput
              {...register('fullName')}
              placeholder="e.g. Maria Santos"
              autoFocus
            />
          </Field>
          <Field label="Username" error={errors.username?.message}>
            <TextInput
              {...register('username')}
              placeholder="e.g. maria.santos"
              autoComplete="off"
              className="tnum font-mono"
            />
          </Field>
        </div>

        <Field label="Email" error={errors.email?.message}>
          <TextInput
            type="email"
            {...register('email')}
            placeholder="e.g. maria@university.edu"
            autoComplete="email"
          />
        </Field>

        <Field label="Password" error={errors.password?.message}>
          <TextInput
            type="password"
            {...register('password')}
            placeholder="Minimum 8 characters"
            autoComplete="new-password"
          />
        </Field>

        <Field label="Role">
          <Select {...register('role')}>
            <option value="STAFF">Laboratory Staff</option>
            <option value="ADMIN">Admin</option>
          </Select>
        </Field>
      </DialogBody>

      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Creating…' : 'Create account'}
        </Button>
      </DialogFooter>
    </form>
  );
}
