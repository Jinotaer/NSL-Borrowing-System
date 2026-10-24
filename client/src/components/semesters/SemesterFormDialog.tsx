import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { CalendarRange } from 'lucide-react';
import { semesterSchema, type SemesterInputForm } from '../../schemas';
import { useSemesterMutations } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useUiStore } from '../../stores/uiStore';
import { Button, Field, Select, TextInput } from '../ui/controls';
import { ErrorBanner } from '../ui/states';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../ui/dialog';
import type { Semester } from '../../types';
import {
  defaultAcademicYear,
  defaultTerm,
  dateOnly,
  SEMESTER_TERMS,
  SEMESTER_TERM_LABELS,
} from '../../lib/semester';

export function SemesterFormDialog({
  semester,
  onClose,
  onDone,
}: {
  semester: Semester | null;
  onClose: () => void;
  onDone: (semester: Semester) => void;
}) {
  const push = useUiStore((s) => s.push);
  const { create, update } = useSemesterMutations();
  const [error, setError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SemesterInputForm>({
    resolver: zodResolver(semesterSchema),
    defaultValues: semester
      ? {
          term: semester.term,
          academicYear: semester.academicYear,
          startDate: dateOnly(semester.startDate),
          endDate: dateOnly(semester.endDate),
        }
      : {
          term: defaultTerm(),
          academicYear: defaultAcademicYear(),
          startDate: '',
          endDate: '',
        },
  });

  const onSubmit = async (value: SemesterInputForm) => {
    setError('');
    try {
      const saved = semester
        ? await update.mutateAsync({ semesterId: semester.semesterId, ...value })
        : await create.mutateAsync(value);
      push({
        kind: 'success',
        title: semester ? 'Semester updated.' : 'Semester created.',
        body: `${saved.label}: ${dateOnly(saved.startDate)} to ${dateOnly(saved.endDate)}.`,
      });
      onDone(saved);
    } catch (e) {
      const normalized = toError(e);
      setError(friendlyError(normalized.code, normalized.message));
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-lg">
        <form onSubmit={handleSubmit(onSubmit)} aria-label="Semester form">
          <DialogHeader className="border-b border-neutral-100 pb-4">
            <div>
              <DialogTitle>{semester ? 'Edit semester' : 'New semester'}</DialogTitle>
              <DialogDescription>
                Set the university's term dates. Borrowing is only allowed while a
                semester covers the borrow date.
              </DialogDescription>
            </div>
            <DialogClose onClose={onClose} />
          </DialogHeader>

          <DialogBody className="pt-2">
            <div className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-4">
              {error && <ErrorBanner message={error} />}

              <div className="rounded-lg border border-lab-100 bg-lab-50/60 p-3 text-xs text-neutral-600">
                <div className="flex items-start gap-2">
                  <CalendarRange className="mt-0.5 h-4 w-4 shrink-0 text-lab-700" aria-hidden />
                  <p>
                    Dates are university-defined, not fixed calendar ranges. Example:
                    1st Semester, Aug 12 &ndash; Dec 12.
                  </p>
                </div>
              </div>

              <Field label="Term" error={errors.term?.message}>
                <Select {...register('term')}>
                  {SEMESTER_TERMS.map((term) => (
                    <option key={term} value={term}>
                      {SEMESTER_TERM_LABELS[term]}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field
                label="Academic year"
                error={errors.academicYear?.message}
                hint="Use the two school years, e.g. 2025-2026."
              >
                <TextInput
                  {...register('academicYear')}
                  placeholder="2025-2026"
                  inputMode="numeric"
                  autoComplete="off"
                />
              </Field>

              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Start date" error={errors.startDate?.message}>
                  <TextInput type="date" {...register('startDate')} />
                </Field>
                <Field label="End date" error={errors.endDate?.message}>
                  <TextInput type="date" {...register('endDate')} />
                </Field>
              </div>

              <p className="text-xs text-slate-500">
                A semester cannot overlap another semester. Staff can create the first
                active term or an upcoming term, and can edit an upcoming term; an
                administrator can also add or correct a term after it starts.
              </p>
            </div>
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Saving…' : semester ? 'Save changes' : 'Create semester'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
