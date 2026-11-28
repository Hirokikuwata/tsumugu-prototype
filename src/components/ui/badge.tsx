import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold [&_svg]:size-3.5", {
  variants: {
    variant: {
      default: "bg-primary text-primary-foreground",
      soft: "bg-accent text-accent-foreground",
      muted: "bg-muted text-muted-foreground",
      warning: "bg-warning text-warning-foreground",
      outline: "border border-border text-muted-foreground",
    },
  },
  defaultVariants: { variant: "soft" },
});

interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
