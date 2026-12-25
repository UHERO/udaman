import {
  CheckCircle2,
  CircleDashed,
  CircleDot,
  CircleX,
  Gavel,
  type LucideIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

import { statusTone, type StatusTone } from "./utils";

const STYLES: Record<StatusTone, { icon: LucideIcon; className: string }> = {
  draft: { icon: CircleDashed, className: "text-muted-foreground" },
  moving: { icon: CircleDot, className: "border-ublue/40 text-ublue" },
  passed: {
    icon: CheckCircle2,
    className: "border-emerald-600/40 text-emerald-700 dark:text-emerald-400",
  },
  law: {
    icon: Gavel,
    className:
      "border-emerald-600/40 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300",
  },
  stopped: {
    icon: CircleX,
    className: "border-destructive/40 text-destructive",
  },
};

/** Short label for the badge; the full LegiScan label is the tooltip. */
const SHORT: Record<string, string> = {
  "Pre-filed/pre-introduction": "Pre-filed",
  Chaptered: "Law (chaptered)",
  "Report DNP": "Do not pass",
};

export function BillStatusBadge({ status }: { status: string | null }) {
  const tone = statusTone(status);
  if (!status || !tone) {
    return <span className="text-muted-foreground text-xs">—</span>;
  }
  const { icon: Icon, className } = STYLES[tone];
  return (
    <Badge
      variant="outline"
      className={cn("whitespace-nowrap", className)}
      title={status}
    >
      <Icon />
      {SHORT[status] ?? status}
    </Badge>
  );
}
