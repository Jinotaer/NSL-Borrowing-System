import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-[#117688] text-white shadow-sm hover:bg-[#0e6372]",
        secondary:
          "border-transparent bg-[#e2f3f7] text-[#117688] hover:bg-[#d5edf2]",
        destructive:
          "border-transparent bg-rose-100 text-rose-800 border-rose-200",
        outline: "text-slate-700 border-slate-200 bg-white",
        success:
          "border-transparent bg-emerald-100 text-emerald-800 border-emerald-200",
        warning:
          "border-transparent bg-amber-100 text-amber-800 border-amber-200",
        info:
          "border-transparent bg-blue-100 text-blue-800 border-blue-200",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

const TXN_TONES: Record<string, "default" | "secondary" | "destructive" | "outline" | "success" | "warning" | "info"> = {
  ACTIVE: "warning",
  RETURNED: "info",
  COMPLETED: "info",
  OVERDUE: "destructive",
  CANCELLED: "outline",
  PARTIAL: "warning",
  PARTIALLY_RETURNED: "warning",
};

export function TxnBadge({ status }: { status: string }) {
  const variant = TXN_TONES[status] ?? "outline";
  const label =
    status === "COMPLETED" || status === "RETURNED"
      ? "Returned"
      : status === "PARTIALLY_RETURNED"
      ? "Partly returned"
      : status === "ACTIVE"
      ? "Borrowed"
      : status === "OVERDUE"
      ? "Overdue"
      : status;
  return <Badge variant={variant}>{label}</Badge>;
}

const UNIT_TONES: Record<string, "default" | "secondary" | "destructive" | "outline" | "success" | "warning"> = {
  AVAILABLE: "success",
  BORROWED: "default",
  MAINTENANCE: "warning",
  LOST: "destructive",
  DECOMMISSIONED: "outline",
};

export function UnitBadge({ status }: { status: string }) {
  const variant = UNIT_TONES[status] ?? "outline";
  return <Badge variant={variant}>{status}</Badge>;
}

export { Badge, badgeVariants };
