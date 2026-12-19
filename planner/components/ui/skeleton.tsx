import { cn } from "@planner/lib/utils"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn("animate-pulse rounded-md bg-navy-100", className)}
      {...props}
    />
  )
}

export { Skeleton }
