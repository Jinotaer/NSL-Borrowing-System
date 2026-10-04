import { forwardRef, type HTMLAttributes, type TdHTMLAttributes, type ThHTMLAttributes } from 'react';

// shadcn-style Table API, styled with the LabTrack table vocabulary
// (.th / .td utilities). No new dependency: same usage as the shadcn
// Table block (Table > TableHeader > TableRow > TableHead, TableBody >
// TableRow > TableCell) so it can be swapped for the registry version later.
export const Table = forwardRef<HTMLTableElement, HTMLAttributes<HTMLTableElement>>(function Table({ className = '', ...p }, ref) {
  return (
    <div className="w-full overflow-x-auto">
      <table ref={ref} className={`w-full ${className}`} {...p} />
    </div>
  );
});

export function TableHeader(p: HTMLAttributes<HTMLTableSectionElement>) {
  return <thead {...p} />;
}

export function TableBody(p: HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody {...p} />;
}

export function TableFooter(p: HTMLAttributes<HTMLTableSectionElement>) {
  return <tfoot {...p} />;
}

export function TableRow({ className = '', ...p }: HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={`border-b border-slate-100 last:border-0 ${className}`} {...p} />;
}

export function TableHead({ className = '', ...p }: ThHTMLAttributes<HTMLTableCellElement>) {
  return <th className={`th ${className}`} {...p} />;
}

export function TableCell({ className = '', ...p }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={`td ${className}`} {...p} />;
}

export function TableCaption({ className = '', ...p }: HTMLAttributes<HTMLTableCaptionElement>) {
  return <caption className={`mt-2 text-xs text-slate-500 ${className}`} {...p} />;
}
