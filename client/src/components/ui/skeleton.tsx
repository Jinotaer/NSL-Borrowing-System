import * as React from "react";
import { cn } from "@/lib/utils";
import {
  Skeleton as BoneyardCoreSkeleton,
  BoneSuspense,
  configureBoneyard,
  type SkeletonProps as BoneyardProps,
} from "boneyard-js/react";

// Configure Boneyard default styles to match modern clean palette
configureBoneyard({
  color: "#f1f5f9",
  shimmerColor: "#e2f8f6",
  animate: "shimmer",
});

/**
 * Standard shadcn/ui Skeleton component
 * Used for building manual loading placeholder blocks
 */
function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("animate-pulse rounded-md bg-slate-200/70", className)}
      {...props}
    />
  );
}

/**
 * Boneyard Skeleton component
 * Wrap your actual components with <BoneyardSkeleton name="unique-id" loading={isLoading}>
 * and boneyard automatically generates pixel-perfect layout skeletons.
 */
function BoneyardSkeleton({
  className,
  boneClass,
  ...props
}: BoneyardProps) {
  return (
    <BoneyardCoreSkeleton
      className={className}
      boneClass={cn("rounded-md", boneClass)}
      {...props}
    />
  );
}

export { Skeleton, BoneyardSkeleton, BoneSuspense };
