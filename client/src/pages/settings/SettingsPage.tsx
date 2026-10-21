import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { userApi } from '../../features/queries';
import { authApi } from '../../services/api/endpoints';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { PageHeader } from '../../components/layout/shell';
import { Button, Field, TextInput } from '../../components/ui/controls';
import { TableSkeleton } from '../../components/ui/states';
import {
  changePasswordSchema,
  updateProfileSchema,
  type ChangePasswordInput,
  type UpdateProfileInput,
} from '../../schemas';
import type { AuthUser } from '../../types';

export function SettingsPage() {
  const user = useAuthStore((s) => s.user);

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" subtitle="Manage your account" />
      {user ? (
        <div className="max-w-3xl space-y-6">
          <ProfileSection user={user} />
          <PasswordSection />
        </div>
      ) : (
        <div className="max-w-3xl">
          <TableSkeleton rows={3} cols={2} />
        </div>
      )}
    </div>
  );
}

function ProfileSection({ user }: { user: AuthUser }) {
  const push = useUiStore((s) => s.push);
  const setUser = useAuthStore((s) => s.setUser);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<UpdateProfileInput>({
    resolver: zodResolver(updateProfileSchema),
    defaultValues: {
      fullName: user.fullName,
      idNumber: user.idNumber,
      email: user.email ?? '',
    },
  });

  const save = useMutation({
    mutationFn: userApi.updateMe,
    onSuccess: (updated) => {
      setUser(updated);
      reset({
        fullName: updated.fullName,
        idNumber: updated.idNumber,
        email: updated.email ?? '',
      });
      push({ kind: 'success', title: 'Profile updated.' });
    },
    onError: (e) => {
      const err = toError(e);
      push({ kind: 'error', title: friendlyError(err.code, err.message) });
    },
  });

  return (
    <section className="card p-5" aria-labelledby="profile-heading">
      <div className="mb-4">
        <h2 id="profile-heading" className="font-bold">My profile</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          Update the name, staff ID, and email on your account.
        </p>
      </div>

      <form onSubmit={handleSubmit((values) => save.mutate(values))} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="profile-fullName" error={errors.fullName?.message}>
            <TextInput
              id="profile-fullName"
              {...register('fullName')}
              placeholder="Full name"
              autoComplete="name"
            />
          </Field>
          <Field
            label="Staff ID"
            htmlFor="profile-idNumber"
            error={errors.idNumber?.message}
            hint="Letters, numbers, and dashes only."
          >
            <TextInput
              id="profile-idNumber"
              {...register('idNumber')}
              placeholder="e.g. EMP-00123"
              autoComplete="off"
              className="tnum font-mono"
            />
          </Field>
        </div>

        <Field
          label="Email"
          htmlFor="profile-email"
          error={errors.email?.message}
          hint="Used to sign in and receive password-reset codes."
        >
          <TextInput
            id="profile-email"
            type="email"
            {...register('email')}
            placeholder="Email address"
            autoComplete="email"
          />
        </Field>

        <div className="flex justify-end">
          <Button type="submit" disabled={save.isPending || !isDirty}>
            {save.isPending ? 'Saving…' : 'Save changes'}
          </Button>
        </div>
      </form>
    </section>
  );
}

function PasswordSection() {
  const push = useUiStore((s) => s.push);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmNewPassword: '',
    },
  });

  const change = useMutation({
    mutationFn: (values: ChangePasswordInput) =>
      authApi.changePassword({
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      }),
    onSuccess: () => {
      reset();
      push({ kind: 'success', title: 'Password changed.' });
    },
    onError: (e) => {
      const err = toError(e);
      push({ kind: 'error', title: friendlyError(err.code, err.message) });
    },
  });

  return (
    <section className="card p-5" aria-labelledby="password-heading">
      <div className="mb-4">
        <h2 id="password-heading" className="font-bold">Change password</h2>
        <p className="mt-0.5 text-sm text-slate-500">
          Enter your current password to choose a new one.
        </p>
      </div>

      <form onSubmit={handleSubmit((values) => change.mutate(values))} className="space-y-4">
        <Field label="Current password" htmlFor="current-password" error={errors.currentPassword?.message}>
          <TextInput
            id="current-password"
            type="password"
            {...register('currentPassword')}
            autoComplete="current-password"
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="New password" htmlFor="new-password" error={errors.newPassword?.message}>
            <TextInput
              id="new-password"
              type="password"
              {...register('newPassword')}
              autoComplete="new-password"
            />
          </Field>
          <Field label="Confirm new password" htmlFor="confirm-new-password" error={errors.confirmNewPassword?.message}>
            <TextInput
              id="confirm-new-password"
              type="password"
              {...register('confirmNewPassword')}
              autoComplete="new-password"
            />
          </Field>
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={change.isPending}>
            {change.isPending ? 'Changing…' : 'Change password'}
          </Button>
        </div>
      </form>
    </section>
  );
}

