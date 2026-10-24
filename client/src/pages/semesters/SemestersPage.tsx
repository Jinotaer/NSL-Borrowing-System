import { useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, CheckCircle2, Pencil, Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '../../components/layout/shell';
import { Button } from '../../components/ui/controls';
import { EmptyState, ErrorBanner, TableSkeleton } from '../../components/ui/states';
import { ConfirmDialog } from '../../components/dialogs/ConfirmDialog';
import { SemesterFormDialog } from '../../components/semesters/SemesterFormDialog';
import { useCurrentSemester, useSemesterMutations, useSemesters } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { cn } from '../../lib/utils';
import {
  formatSemesterDate,
  SEMESTER_STATUS_META,
  SEMESTER_TERM_LABELS,
  semesterRangeLabel,
} from '../../lib/semester';
import type { Semester } from '../../types';

export function SemestersPage() {
  const me = useAuthStore((s) => s.user);
  const push = useUiStore((s) => s.push);
  const list = useSemesters();
  const current = useCurrentSemester();
  const { remove } = useSemesterMutations();

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Semester | null>(null);
  const [deleting, setDeleting] = useState<Semester | null>(null);

  const isAdmin = me?.role === 'ADMIN';
  const semesters = useMemo(() => list.data ?? [], [list.data]);
  const active = current.data ?? null;

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (semester: Semester) => {
    setEditing(semester);
    setFormOpen(true);
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await remove.mutateAsync(deleting.semesterId);
      push({ kind: 'success', title: 'Semester deleted.' });
      setDeleting(null);
    } catch (e) {
      const normalized = toError(e);
      push({ kind: 'error', title: friendlyError(normalized.code, normalized.message) });
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Semesters"
        subtitle="University-defined term dates. Borrowing is blocked until a semester covers today."
        action={
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" aria-hidden />
            <span>New semester</span>
          </Button>
        }
      />

      {current.isPending ? null : current.isError ? (
        <ErrorBanner
          message="Could not check the active semester. Borrowing may be blocked."
          onRetry={() => current.refetch()}
        />
      ) : active ? (
        <div className="flex items-start gap-3 rounded-card border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">Borrowing is open for {active.label}</p>
            <p className="mt-0.5 text-emerald-800/80">{semesterRangeLabel(active)}</p>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 rounded-card border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
            <div>
              <p className="font-semibold">Borrowing is blocked until a semester covers today.</p>
              <p className="mt-0.5 text-amber-900/80">
                {isAdmin || semesters.length === 0
                  ? 'Create the current term with its real start and end dates.'
                  : 'Ask an administrator to add the current term, or create an upcoming one.'}
              </p>
            </div>
          </div>
          {(isAdmin || semesters.length === 0) && (
            <Button onClick={openCreate} className="self-start sm:self-auto">
              <Plus className="h-4 w-4" aria-hidden />
              <span>Create semester</span>
            </Button>
          )}
        </div>
      )}

      {list.isPending ? (
        <TableSkeleton rows={4} cols={6} />
      ) : list.isError ? (
        <ErrorBanner
          message="Could not load semesters."
          onRetry={() => list.refetch()}
        />
      ) : semesters.length === 0 ? (
        <div className="card overflow-hidden">
          <EmptyState
            title="No semesters yet"
            body="Add the university's current term before staff record any borrowing."
            action={
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" aria-hidden />
                <span>Create the first semester</span>
              </Button>
            }
          />
        </div>
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr>
                  <th className="th text-left">Semester</th>
                  <th className="th text-left">Academic year</th>
                  <th className="th text-left">Start</th>
                  <th className="th text-left">End</th>
                  <th className="th text-center">Status</th>
                  <th className="th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {semesters.map((semester) => {
                  const status = SEMESTER_STATUS_META[semester.status];
                  const canEdit = isAdmin || semester.status === 'UPCOMING';
                  return (
                    <tr key={semester.semesterId}>
                      <td className="td">
                        <div className="flex items-center gap-2">
                          <CalendarDays className="h-4 w-4 text-slate-400" aria-hidden />
                          <div>
                            <p className="font-semibold text-ink">{semester.label}</p>
                            <p className="text-xs text-slate-500">
                              {SEMESTER_TERM_LABELS[semester.term]}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="td tnum">{semester.academicYear}</td>
                      <td className="td tnum">{formatSemesterDate(semester.startDate)}</td>
                      <td className="td tnum">{formatSemesterDate(semester.endDate)}</td>
                      <td className="td text-center">
                        <span
                          className={cn(
                            'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold',
                            status.className,
                          )}
                        >
                          {status.label}
                        </span>
                      </td>
                      <td className="td">
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="secondary"
                            className="px-2.5 py-1.5"
                            onClick={() => openEdit(semester)}
                            disabled={!canEdit}
                            title={
                              canEdit
                                ? 'Edit semester'
                                : 'Only an administrator can edit a semester after it has started'
                            }
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden />
                            <span className="sr-only">Edit {semester.label}</span>
                          </Button>
                          {isAdmin && (
                            <Button
                              type="button"
                              variant="danger"
                              className="px-2.5 py-1.5"
                              onClick={() => setDeleting(semester)}
                              title="Delete semester"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden />
                              <span className="sr-only">Delete {semester.label}</span>
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="border-t border-slate-100 px-4 py-3 text-xs text-slate-500">
            {isAdmin
              ? 'Administrators can edit any semester and delete one with no borrowing records.'
              : 'Staff can edit an upcoming semester with no borrowing records. An administrator can correct a term after it starts.'}
          </div>
        </div>
      )}

      {formOpen && (
        <SemesterFormDialog
          semester={editing}
          onClose={() => {
            setFormOpen(false);
            setEditing(null);
          }}
          onDone={() => {
            setFormOpen(false);
            setEditing(null);
          }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete semester"
          body={`Delete ${deleting.label}? This is refused if any borrowing record falls inside its dates.`}
          confirmLabel="Delete semester"
          danger
          busy={remove.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        />
      )}
    </div>
  );
}
