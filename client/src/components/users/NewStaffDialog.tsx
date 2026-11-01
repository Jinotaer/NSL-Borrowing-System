import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { staffSchema } from '../../schemas';
import { userApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { Field, TextInput, Select, Button } from '../ui/controls';
import {
  Dialog, DialogContent, DialogHeader,
  DialogTitle, DialogDescription,
  DialogBody, DialogFooter, DialogClose,
} from '../ui/dialog';
import type { StaffForm } from './types';
import { USER_POSITIONS } from '../../types';

export function NewStaffDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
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
      await userApi.create({ ...v, position: v.position || undefined });
      push({ kind: 'success', title: 'Staff account created.' });
      onDone();
    } catch (e) {
      push({ kind: 'error', title: friendlyError(toError(e).code, toError(e).message) });
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl">
        <form onSubmit={handleSubmit(onSubmit)} aria-label="Create staff account">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <DialogTitle>Create Staff Account</DialogTitle>
            <DialogClose onClose={onClose} />
          </DialogHeader>

          <DialogBody className="pt-2">
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="ID Number" error={errors.idNumber?.message}>
                  <TextInput
                    {...register('idNumber')}
                    placeholder="ID number"
                    autoComplete="off"
                    className="tnum font-mono"
                  />
                </Field>
                <Field label="Full Name" error={errors.fullName?.message}>
                  <TextInput
                    {...register('fullName')}
                    placeholder="Full name"
                    autoFocus
                  />
                </Field>
              </div>

              <Field label="Email" error={errors.email?.message}>
                <TextInput
                  type="email"
                  {...register('email')}
                  placeholder="Email address"
                  autoComplete="email"
                />
              </Field>

              <Field label="Role">
                <Select {...register('role')}>
                  <option value="STAFF">Laboratory Staff</option>
                  <option value="ADMIN">Admin</option>
                </Select>
              </Field>

              <Field label="Position" error={errors.position?.message}>
                <Select {...register('position')}>
                  <option value="">Select position</option>
                  {USER_POSITIONS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </Select>
              </Field>

              <Field label="Password" error={errors.password?.message}>
                <TextInput
                  type="password"
                  {...register('password')}
                  placeholder="Password (min 8 chars)"
                  autoComplete="new-password"
                />
              </Field>

              <Field label="Confirm password" error={errors.confirmPassword?.message}>
                <TextInput
                  type="password"
                  {...register('confirmPassword')}
                  placeholder="Repeat password"
                  autoComplete="new-password"
                />
              </Field>
            </div>
          </DialogBody>

          <DialogFooter className="mt-6 border-t border-neutral-100 pt-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Creating…' : 'Create account'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
