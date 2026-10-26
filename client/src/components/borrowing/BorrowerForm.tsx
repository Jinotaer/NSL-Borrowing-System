import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { borrowerSchema, type BorrowerInput } from '../../schemas';
import { COLLEGES, YEAR_LEVELS, DEFAULT_COLLEGE } from '../../constants';
import { Button, Field, TextInput, Select } from '../ui/controls';

// One borrower form for both borrowing and chemical usage, so a student is
// identified the same way on every receipt.
export function BorrowerForm({
  initial,
  onNext,
  submitLabel = 'Continue to items',
  ariaLabel = 'Borrower information',
}: {
  initial: BorrowerInput | null;
  onNext: (b: BorrowerInput) => void;
  submitLabel?: string;
  ariaLabel?: string;
}) {
  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm<BorrowerInput>({
    resolver: zodResolver(borrowerSchema),
    defaultValues: initial ?? { borrowerType: 'STUDENT', college: DEFAULT_COLLEGE },
  });
  const isFaculty = watch('borrowerType') === 'FACULTY';
  return (
    <form className="rounded-xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-4" onSubmit={handleSubmit(onNext)} aria-label={ariaLabel}>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-2">
        <Field label="Borrower type" htmlFor="b-type" error={errors.borrowerType?.message}>
          <Select
            id="b-type"
            {...register('borrowerType', {
              onChange: (e) => {
                // Clear fields that belong to the other borrower type so a
                // faculty record cannot keep a course/year/instructor and a
                // student record cannot keep a department.
                if (e.target.value === 'FACULTY') {
                  setValue('course', '');
                  setValue('yearLevel', '');
                  setValue('instructor', '');
                } else {
                  setValue('department', '');
                }
              },
            })}
          >
            <option value="STUDENT">Student</option>
            <option value="FACULTY">Faculty</option>
          </Select>
        </Field>
        <Field label="Full name" htmlFor="b-name" error={errors.fullName?.message}>
          <TextInput id="b-name" {...register('fullName')} autoComplete="off" placeholder='Ex. Juan Dela Cruz'/>
        </Field>
        <Field label={isFaculty ? 'Employee ID number' : 'Student ID number'} htmlFor="b-student-id" error={errors.studentId?.message}>
          <TextInput id="b-student-id" {...register('studentId')} className="tnum" autoComplete="off" placeholder='Ex. 23012345' />
        </Field>
        <Field label="College" htmlFor="b-college" error={errors.college?.message}>
          <Select id="b-college" {...register('college')}>
            {COLLEGES.map((c) => <option key={c} value={c}>{c}</option>)}
          </Select>
        </Field>
        {isFaculty ? (
          <Field label="Department" htmlFor="b-department" error={errors.department?.message}>
            <TextInput id="b-department" {...register('department')} autoComplete="off" placeholder='Ex. Department of Physics'/>
          </Field>
        ) : (
          <>
            <Field label="Course / program" htmlFor="b-course" error={errors.course?.message}>
              <TextInput id="b-course" {...register('course')} autoComplete="off" placeholder='Ex. BS in Physics'/>
            </Field>
            <Field label="Year level" htmlFor="b-year" error={errors.yearLevel?.message}>
              <Select id="b-year" {...register('yearLevel')}>
                <option value="">Not stated</option>
                {YEAR_LEVELS.map((y) => <option key={y} value={y}>{y}</option>)}
              </Select>
            </Field>
            <Field label="Instructor" htmlFor="b-instructor" error={errors.instructor?.message}>
              <TextInput id="b-instructor" {...register('instructor')} autoComplete="off" placeholder='Ex. Juan Dela Cruz'/>
            </Field>
          </>
        )}
      </div>
      <div className="flex justify-end border-t border-neutral-100 pt-4"><Button type="submit">{submitLabel}</Button></div>
    </form>
  );
}
