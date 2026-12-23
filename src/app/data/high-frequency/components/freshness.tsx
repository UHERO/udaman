import { cn } from "@/lib/utils";

export function Freshness({
  label,
  stale,
  className,
}: {
  label: string;
  stale: boolean;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          stale ? "bg-amber-500" : "bg-emerald-600",
        )}
      />
      <span>
        Data through {label}
        {stale && <span className="text-amber-700"> · update overdue</span>}
      </span>
    </span>
  );
}
