import { STATUS_STYLES } from './types';

/**
 * Status is always dot + word, never colour alone. `count` adds the size of the
 * bucket the status came from, so a rollup like "Damaged" names the problem and
 * its scale in one place instead of repeating the word on a line underneath.
 */
export function StatusPill({
  status,
  count,
  title,
}: {
  status: string;
  count?: number;
  title?: string;
}) {
  const s = STATUS_STYLES[status] ?? STATUS_STYLES.RETIRED;
  const showCount = typeof count === 'number' && count > 0;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${s.wrap}`}
      title={title}
    >
      <span className={`h-2 w-2 rounded-full ${s.dot}`} aria-hidden="true" />
      <span>
        {s.label}
        {showCount && <span className="tnum font-bold"> ({count})</span>}
      </span>
    </span>
  );
}
