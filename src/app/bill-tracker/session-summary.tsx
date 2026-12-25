"use client";

import { daysBetweenStr, formatHst } from "@catalog/utils/time";
import { CalendarDays } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { SessionCalendar, SessionPhase } from "@/core/bill-tracker/config";
import { cn } from "@/lib/utils";

function inDays(n: number): string {
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  return `in ${n} days`;
}

/**
 * One-line session status (next deadline and countdown) with the full
 * deadline list in a popover.
 */
export function SessionSummary({
  calendar,
  next,
  phase,
  today,
}: {
  calendar: SessionCalendar;
  next: string | null;
  phase: SessionPhase;
  today: string;
}) {
  const label =
    phase === "after"
      ? `${calendar.year} session adjourned`
      : `${calendar.year} Regular Session`;

  return (
    <div className="bg-muted/50 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border px-3 py-2 text-sm">
      <CalendarDays className="text-muted-foreground size-4 shrink-0" />
      <span className="font-medium">{label}</span>
      {next && (
        <>
          <span className="text-muted-foreground hidden sm:inline" aria-hidden>
            ·
          </span>
          <span>
            {calendar.deadlines[next]}{" "}
            <span className="text-muted-foreground">
              {formatHst(next, "MMM d, yyyy")} (
              {inDays(daysBetweenStr(next, today))})
            </span>
          </span>
        </>
      )}
      {calendar.provisional && (
        <Badge
          variant="outline"
          className="border-uorange/60 text-amber-800 dark:text-amber-300"
          title="The Legislature hasn't published this session's calendar yet"
        >
          Provisional dates
        </Badge>
      )}

      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" size="sm" className="ml-auto cursor-pointer">
            Session calendar
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 p-0">
          <div className="border-b px-4 py-3">
            <p className="text-sm font-semibold">
              {calendar.year} session deadlines
            </p>
            {calendar.provisional && (
              <p className="text-muted-foreground mt-0.5 text-xs">
                Provisional. Confirm against the Legislature&apos;s session
                calendar once it&apos;s published.
              </p>
            )}
          </div>
          <ol className="max-h-80 overflow-y-auto py-1">
            {Object.entries(calendar.deadlines).map(([date, name]) => {
              const isNext = date === next;
              const isPast = date < today;
              return (
                <li
                  key={date}
                  aria-current={isNext ? "step" : undefined}
                  className={cn(
                    "flex items-baseline justify-between gap-4 px-4 py-1.5 text-sm",
                    isNext && "bg-primary/5 font-medium",
                    isPast && "text-muted-foreground",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={cn(
                        "size-1.5 shrink-0 rounded-full",
                        isNext
                          ? "bg-uorange"
                          : isPast
                            ? "bg-muted-foreground/40"
                            : "bg-ublue",
                      )}
                    />
                    {name}
                  </span>
                  <time
                    dateTime={date}
                    className="shrink-0 text-xs tabular-nums"
                  >
                    {formatHst(date, "MMM d, yyyy")}
                  </time>
                </li>
              );
            })}
          </ol>
        </PopoverContent>
      </Popover>
    </div>
  );
}
