import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, FileArchive, Loader2, ShieldAlert, Upload } from 'lucide-react';
import { backupApi } from '../../features/queries';
import { toError } from '../../services/api/client';
import { friendlyError } from '../../constants';
import { readBase64 } from '../../lib/file';
import { useAuthStore } from '../../stores/authStore';
import { useUiStore } from '../../stores/uiStore';
import { PageHeader } from '../../components/layout/shell';
import { Button } from '../../components/ui/controls';
import { ErrorBanner } from '../../components/ui/states';
import { ConfirmDialog } from '../../components/dialogs/ConfirmDialog';

// Mirrors the server cap in server/src/config/backup.ts. Checking here only
// gives a faster message; the API remains the authority.
const MAX_BACKUP_BYTES = 50 * 1024 * 1024;

// A disaster-recovery copy of the local database. Deliberately has no Atlas
// control: users who want the cloud copy already have Sync Center.
export function BackupPage() {
  const qc = useQueryClient();
  const push = useUiStore((s) => s.push);
  const logout = useAuthStore((s) => s.logout);
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [error, setError] = useState('');

  const download = useMutation({
    mutationFn: backupApi.download,
    onSuccess: ({ blob, filename }) => {
      setError('');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      push({ kind: 'success', title: 'Backup downloaded', body: filename });
    },
    onError: (e) => {
      const n = toError(e);
      setError(friendlyError(n.code, n.message));
    },
  });

  const restore = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error('Choose a backup file first.');
      return backupApi.restore(await readBase64(file));
    },
    onSuccess: async (result) => {
      setConfirmRestore(false);
      setFile(null);
      qc.clear();
      push({
        kind: 'success',
        title: 'Backup restored',
        body: `${result.total} record(s) restored. Sign in with an account from the backup.`,
      });
      await logout();
    },
    onError: (e) => {
      setConfirmRestore(false);
      const n = toError(e);
      setError(friendlyError(n.code, n.message));
    },
  });

  const chooseFile = (selected: File | null) => {
    setFile(selected);
    setError('');
  };

  const requestRestore = () => {
    if (!file) return;
    if (file.size > MAX_BACKUP_BYTES) {
      setError('That backup is larger than 50 MB, so it cannot be restored here.');
      return;
    }
    setError('');
    setConfirmRestore(true);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Backup & Restore"
        subtitle="Offline copy of this computer's database"
      />

      {error && <ErrorBanner message={error} />}

      <section
        className="overflow-hidden rounded-card border border-neutral-200 bg-white"
        aria-label="Backup and restore"
      >
        <dl className="grid grid-cols-2 gap-px bg-neutral-200 sm:grid-cols-4">
          <Fact label="Scope" value="Local database" note="This computer only" />
          <Fact label="Archive" value="ZIP" note="Single file" />
          <Fact label="Restore limit" value="50 MB" note="Per file" />
          <Fact label="Atlas" value="Untouched" note="Never contacted" />
        </dl>

        <div className="p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="max-w-2xl">
              <h2 className="text-lg font-bold text-ink">Download a backup</h2>
              <p className="mt-1 text-sm leading-6 text-slate-600">
                Saves a ZIP with every account, audit entry, inventory item, borrowing and return
                record, semester, setting and code counter.
              </p>
              <p className="mt-2 text-sm leading-6 text-slate-500">
                Keep it somewhere private. It contains password hashes and personal data, and it is
                not encrypted.
              </p>
            </div>
            <Button onClick={() => download.mutate()} disabled={download.isPending}>
              {download.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {download.isPending ? 'Preparing…' : 'Download backup'}
            </Button>
          </div>
        </div>

        <div className="border-t border-neutral-200 bg-slate-50 p-5 sm:p-6">
          <div className="max-w-3xl">
            <h2 className="text-lg font-bold text-ink">Restore a backup</h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              Replaces everything in the local database with the selected ZIP. Use this to recover
              after data loss, or to move a backup onto a repaired computer.
            </p>
            <p className="mt-3 flex gap-2 text-sm leading-6 text-red-800">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>
                <strong className="font-semibold">This cannot be undone.</strong> If Atlas backup is
                connected, pause it in Sync Center first if you want no chance of a restored pending
                record being uploaded later.
              </span>
            </p>
          </div>

          <div className="mt-5 grid gap-3 rounded-lg border border-neutral-200 bg-white p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:items-center">
            <input
              ref={inputRef}
              type="file"
              accept=".zip,application/zip"
              className="sr-only"
              aria-label="Backup ZIP file"
              onChange={(event) => {
                chooseFile(event.target.files?.[0] ?? null);
                event.target.value = '';
              }}
            />
            <Button
              variant="secondary"
              className="w-full sm:w-auto"
              onClick={() => inputRef.current?.click()}
              disabled={restore.isPending}
            >
              <FileArchive className="h-4 w-4" /> Choose ZIP
            </Button>

            <div className="flex min-w-0 items-center gap-2 px-1" aria-live="polite">
              {file ? (
                <>
                  <span className="truncate text-sm font-medium text-ink">{file.name}</span>
                  <span className="shrink-0 text-xs text-slate-500 tnum">{formatBytes(file.size)}</span>
                  <button
                    type="button"
                    onClick={() => chooseFile(null)}
                    className="shrink-0 text-xs font-semibold text-slate-500 underline underline-offset-2 hover:text-ink"
                  >
                    Remove
                  </button>
                </>
              ) : (
                <span className="text-sm text-slate-500">No ZIP selected.</span>
              )}
            </div>

            <Button
              variant="danger"
              className="w-full sm:w-auto"
              onClick={requestRestore}
              disabled={!file || restore.isPending}
            >
              {restore.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              {restore.isPending ? 'Restoring…' : 'Restore backup'}
            </Button>
          </div>
        </div>

        <p className="border-t border-neutral-200 px-5 py-3 text-xs text-slate-500 sm:px-6">
          Backup and restore work offline. This page never contacts Atlas or starts a sync.
        </p>
      </section>

      {confirmRestore && file && (
        <ConfirmDialog
          title="Restore this backup?"
          body={`Everything in the local database is replaced with ${file.name}: accounts, audit history, inventory, borrowing records, semesters, settings and code counters. You will be signed out when it finishes.`}
          confirmLabel="Restore and sign out"
          danger
          busy={restore.isPending}
          onCancel={() => setConfirmRestore(false)}
          onConfirm={() => restore.mutate()}
        />
      )}
    </div>
  );
}

function Fact({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="bg-white px-5 py-4">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</dt>
      <dd className="mt-1 text-sm font-semibold text-ink">{value}</dd>
      <dd className="mt-0.5 text-xs text-slate-500">{note}</dd>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}
