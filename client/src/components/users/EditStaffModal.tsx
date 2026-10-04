import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { updateStaffSchema, type UpdateStaffInput } from '../../schemas';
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

export function EditStaffModal({ user, readOnlyRole = false, onClose, onDone }: { user: any; readOnlyRole?: boolean; onClose: () => void; onDone: () => void }) {
  const push = useUiStore((s) => s.push);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<UpdateStaffInput>({
    resolver: zodResolver(updateStaffSchema),
    defaultValues: {
      fullName: user.fullName ?? '',
      email: user.email ?? '',
      role: user.role ?? 'STAFF',
    },
  });

  const onSubmit = async (v: UpdateStaffInput) => {
    try {
      await userApi.update(user.id, v);
      push({ kind: 'success', title: 'Account updated.' });
      onDone();
    } catch (e) {
      push({ kind: 'error', title: friendlyError(toError(e).code, toError(e).message) });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} aria-label="Edit staff account">
      <DialogHeader>
        <div>
          <DialogTitle>Edit Staff Account</DialogTitle>
          <DialogDescription>
            Update the details for {user.fullName}. The username cannot be changed.
          </DialogDescription>
        </div>
        <DialogClose onClose={onClose} />
      </DialogHeader>

      <DialogBody className="space-y-4">
        <div>
          <span className="label">Username</span>
          <span className="inline-flex items-center">
            <span className="rounded-lg border border-slate-200 bg-slate-100/90 px-3 py-1.5 font-mono text-[11px] sm:text-xs font-semibold text-slate-800 tnum">
              {user.username}
            </span>
          </span>
        </div>

        <Field label="Full name" error={errors.fullName?.message}>
          <TextInput
            {...register('fullName')}
            placeholder="e.g. Maria Santos"
            autoFocus
          />
        </Field>

        <Field label="Email" error={errors.email?.message}>
          <TextInput
            type="email"
            {...register('email')}
            placeholder="e.g. maria@university.edu"
            autoComplete="email"
          />
        </Field>

        <Field label="Role">
          {readOnlyRole ? (
            <p className="input bg-slate-50 text-slate-500">
              {user.role === 'ADMIN' ? 'Admin' : 'Laboratory Staff'} — your own role cannot be changed
            </p>
          ) : (
            <Select {...register('role')}>
              <option value="STAFF">Laboratory Staff</option>
              <option value="ADMIN">Admin</option>
            </Select>
          )}
        </Field>
      </DialogBody>

      <DialogFooter>
        <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Saving…' : 'Save changes'}
        </Button>
      </DialogFooter>
    </form>
  );
}
