import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { adminResetPasswordSchema, type AdminResetPasswordInput } from '../../schemas';
import { userApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { Field, TextInput, Button } from '../ui/controls';
import {
  Dialog, DialogContent, DialogHeader,
  DialogTitle, DialogDescription,
  DialogBody, DialogFooter, DialogClose,
} from '../ui/dialog';

// Offline password recovery: there is no self-service email flow, so an ADMIN
// sets a new password for a staff member and hands it over in person. The
// server refuses targeting your own account (use Settings → Change password).
export function ResetPasswordDialog({
  user,
  onClose,
  onDone,
}: {
  user: any;
  onClose: () => void;
  onDone: () => void;
}) {
  const push = useUiStore((s) => s.push);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AdminResetPasswordInput>({
    resolver: zodResolver(adminResetPasswordSchema),
    defaultValues: {
      newPassword: '',
      confirmPassword: '',
    },
  });

  const onSubmit = async (v: AdminResetPasswordInput) => {
    try {
      await userApi.resetPassword(user.id, v.newPassword);
      push({ kind: 'success', title: `Password reset for ${user.fullName}.` });
      onDone();
    } catch (e) {
      const n = toError(e);
      push({ kind: 'error', title: friendlyError(n.code, n.message) });
    }
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="max-w-md">
        <form onSubmit={handleSubmit(onSubmit)} aria-label={`Reset password for ${user.fullName}`}>
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <div>
              <DialogTitle>Reset password</DialogTitle>
              <DialogDescription>
                Set a new password for {user.fullName} ({user.idNumber}). Share it with them in person.
              </DialogDescription>
            </div>
            <DialogClose onClose={onClose} />
          </DialogHeader>

          <DialogBody className="pt-2">
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-4">
              <Field
                label="New password"
                error={errors.newPassword?.message}
                hint="At least 8 characters."
              >
                <TextInput
                  type="password"
                  {...register('newPassword')}
                  placeholder="New password"
                  autoComplete="new-password"
                  autoFocus
                />
              </Field>

              <Field label="Confirm password" error={errors.confirmPassword?.message}>
                <TextInput
                  type="password"
                  {...register('confirmPassword')}
                  placeholder="Repeat the new password"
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
              {isSubmitting ? 'Resetting…' : 'Reset password'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
