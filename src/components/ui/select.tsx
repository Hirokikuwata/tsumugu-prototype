import * as React from "react";
import { cn } from "@/lib/utils";

/** Native select styled to match shadcn inputs (native is more accessible on mobile). */
const NativeSelect = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  ({ className, ...props }, ref) => (
    <select
      ref={ref}
      className={cn("h-12 w-full rounded-xl border-2 border-input bg-card px-3 text-base focus-visible:border-primary focus-visible:outline-none", className)}
      {...props}
    />
  ),
);
NativeSelect.displayName = "NativeSelect";

export { NativeSelect };
