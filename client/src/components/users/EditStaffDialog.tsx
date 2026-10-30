import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { updateStaffSchema, type UpdateStaffInput } from '../../schemas';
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
import { USER_POSITIONS } from '../../types';

export function EditStaffDialog({ user, readOnlyRole = false, onClose, onDone }: { user: any; readOnlyRole?: boolean; onClose: () => void; onDone: () => void }) {
  const push = useUiStore((s) => s.push);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<UpdateStaffInput>({
    resolver: zodResolver(updateStaffSchema),
    defaultValues: {
      fullName: user.fullName ?? '',
      idNumber: user.idNumber ?? '',
      email: user.email ?? '',
      role: user.role ?? 'STAFF',
      position: user.position ?? '',
    },
  });

  const onSubmit = async (v: UpdateStaffInput) => {
    try {
      await userApi.update(user.id, { ...v, position: v.position || undefined });
      push({ kind: 'success', title: 'Account updated.' });
      onDone();
    } catch (e) {
      push({ kind: 'error', title: friendlyError(toError(e).code, toError(e).message) });
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-xl">
        <form onSubmit={handleSubmit(onSubmit)} aria-label="Edit staff account">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <DialogTitle>Edit Staff Account</DialogTitle>
            <DialogClose onClose={onClose} />
          </DialogHeader>

          <DialogBody className="pt-2">
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-4">
              <Field
                label="ID Number"
                error={errors.idNumber?.message}
                hint="Used to sign in. Letters, numbers, and dashes."
              >
                <TextInput
                  {...register('idNumber')}
                  placeholder="e.g. EMP-00123"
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

              <Field label="Email" error={errors.email?.message}>
                <TextInput
                  type="email"
                  {...register('email')}
                  placeholder="Email address"
                  autoComplete="email"
                />
              </Field>

              <Field label="Role">
                {readOnlyRole ? (
                  <p className="input bg-neutral-50 text-neutral-500">
                    {user.role === 'ADMIN' ? 'Admin' : 'Laboratory Staff'} — your own role cannot be changed
                  </p>
                ) : (
                  <Select {...register('role')}>
                    <option value="STAFF">Laboratory Staff</option>
                    <option value="ADMIN">Admin</option>
                  </Select>
                )}
              </Field>
              <Field label="Position" error={errors.position?.message}>
                <Select {...register('position')}>
                  {!user.position && <option value="">Select position</option>}
                  {USER_POSITIONS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </Select>
              </Field>
            </div>
          </DialogBody>

          <DialogFooter className="mt-6 border-t border-neutral-100 pt-4">
            <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
