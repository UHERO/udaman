import { Skeleton } from "@/components/ui/skeleton";

export default function HighFrequencyLoading() {
  return (
    <div className="space-y-4" aria-busy>
      <Skeleton className="h-8 w-64 rounded-none" />
      <Skeleton className="h-16 w-full rounded-none" />
      <Skeleton className="h-[520px] w-full rounded-none" />
    </div>
  );
}
