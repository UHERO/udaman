"use client";

import { useState } from "react";
import { formatHst, formatHstTimestamp } from "@catalog/utils/time";
import {
  BookOpenText,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Landmark,
  MoreHorizontal,
  Plus,
} from "lucide-react";

import { SortButton } from "@/components/sort-button";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { Bill } from "@/core/bill-tracker/types";
import { cn } from "@/lib/utils";

import { BillStatusBadge } from "./status-badge";
import { type Sort, type SortKey } from "./utils";

export const PAGE_SIZES = [25, 50, 100] as const;

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  className,
}: {
  label: string;
  sortKey: SortKey;
  sort: Sort;
  onSort: (key: SortKey) => void;
  className?: string;
}) {
  const active = sort.key === sortKey;
  return (
    <TableHead
      aria-sort={
        active ? (sort.dir === "asc" ? "ascending" : "descending") : undefined
      }
      className={className}
    >
      <SortButton label={label} sortKey={sortKey} sort={sort} onSort={onSort} />
    </TableHead>
  );
}

function BillActions({
  bill,
  onTrack,
}: {
  bill: Bill;
  onTrack: (bill: Bill) => Promise<void>;
}) {
  const [tracking, setTracking] = useState(false);
  const links = [
    { href: bill.textUrl, label: "Bill text", icon: BookOpenText },
    { href: bill.researchUrl, label: "Capitol status page", icon: Landmark },
    { href: bill.url, label: "LegiScan", icon: ExternalLink },
  ].filter((l) => l.href);

  return (
    <div className="flex items-center justify-end gap-1">
      {!bill.tracked && (
        <Button
          variant="outline"
          size="sm"
          className="cursor-pointer"
          disabled={tracking}
          onClick={async () => {
            setTracking(true);
            try {
              await onTrack(bill);
            } finally {
              setTracking(false);
            }
          }}
        >
          <Plus className="size-3.5" />
          {tracking ? "Tracking…" : "Track"}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 cursor-pointer"
            title="Links"
          >
            <MoreHorizontal className="h-4 w-4" />
            <span className="sr-only">Links for {bill.billNumber}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          {links.map(({ href, label, icon: Icon }) => (
            <DropdownMenuItem key={label} asChild className="cursor-pointer">
              <a href={href} target="_blank" rel="noopener noreferrer">
                <Icon className="h-4 w-4" />
                {label}
              </a>
            </DropdownMenuItem>
          ))}
          {bill.tracked && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-muted-foreground space-y-0.5 text-xs font-normal">
                <p>
                  Tracked {formatHstTimestamp(bill.createdAt ?? null)}
                  {bill.source === "manual" && " (added by hand)"}
                </p>
                {bill.updatedAt && (
                  <p>Updated {formatHstTimestamp(bill.updatedAt)}</p>
                )}
              </DropdownMenuLabel>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

const CHANGE_BADGE = {
  new: { label: "New", className: "bg-uorange text-white" },
  updated: { label: "Updated", className: "bg-ublue text-white" },
} as const;

function ChangeBadge({ mark }: { mark: keyof typeof CHANGE_BADGE }) {
  const { label, className } = CHANGE_BADGE[mark];
  return (
    <Badge className={cn("px-1.5 py-0 text-[10px]", className)}>{label}</Badge>
  );
}

export function BillTable({
  bills,
  total,
  page,
  perPage,
  onPage,
  onPerPage,
  sort,
  onSort,
  highlights,
  onTrack,
  emptyMessage,
}: {
  /** The current page of bills */
  bills: Bill[];
  /** All bills matching the filters */
  total: number;
  page: number;
  perPage: number;
  onPage: (page: number) => void;
  onPerPage: (n: number) => void;
  sort: Sort;
  onSort: (key: SortKey) => void;
  highlights: Map<number, "new" | "updated">;
  onTrack: (bill: Bill) => Promise<void>;
  emptyMessage: string;
}) {
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const first = total ? (page - 1) * perPage + 1 : 0;
  const last = Math.min(page * perPage, total);

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <SortHeader
              label="Bill"
              sortKey="number"
              sort={sort}
              onSort={onSort}
              className="w-24"
            />
            <SortHeader
              label="Activity"
              sortKey="change"
              sort={sort}
              onSort={onSort}
              className="hidden w-24 md:table-cell"
            />
            <TableHead>Title &amp; last action</TableHead>
            <SortHeader
              label="Status"
              sortKey="status"
              sort={sort}
              onSort={onSort}
              className="hidden w-36 md:table-cell"
            />
            <SortHeader
              label="Last action"
              sortKey="date"
              sort={sort}
              onSort={onSort}
              className="hidden w-32 md:table-cell"
            />
            <SortHeader
              label="Relevance"
              sortKey="relevance"
              sort={sort}
              onSort={onSort}
              className="hidden w-24 lg:table-cell"
            />
            <TableHead className="w-28" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {!bills.length && (
            <TableRow className="hover:bg-transparent">
              <TableCell
                colSpan={7}
                className="text-muted-foreground py-10 text-center text-sm whitespace-normal"
              >
                {emptyMessage}
              </TableCell>
            </TableRow>
          )}
          {bills.map((b) => {
            const mark = b.tracked ? highlights.get(b.billId) : undefined;
            return (
              <TableRow key={b.billId} className="align-top">
                <TableCell className="font-medium">
                  <a
                    href={b.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hover:underline"
                  >
                    {b.billNumber}
                  </a>
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  {mark ? (
                    <ChangeBadge mark={mark} />
                  ) : (
                    b.tracked && (
                      <span
                        className="text-muted-foreground"
                        aria-label="No change in the last 24 hours"
                      >
                        —
                      </span>
                    )
                  )}
                </TableCell>
                <TableCell className="max-w-0 min-w-52 whitespace-normal md:min-w-64">
                  <p className="line-clamp-2" title={b.title}>
                    {b.title}
                  </p>
                  {b.lastAction && (
                    <p
                      className="text-muted-foreground mt-0.5 line-clamp-1 text-xs"
                      title={b.lastAction}
                    >
                      {b.lastAction}
                    </p>
                  )}
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 md:hidden">
                    {mark && <ChangeBadge mark={mark} />}
                    <BillStatusBadge status={b.status} />
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {formatHst(b.lastActionDate, "MMM d, yyyy")}
                    </span>
                  </div>
                </TableCell>
                <TableCell className="hidden md:table-cell">
                  <BillStatusBadge status={b.status} />
                </TableCell>
                <TableCell className="text-muted-foreground hidden tabular-nums md:table-cell">
                  {formatHst(b.lastActionDate, "MMM d, yyyy")}
                </TableCell>
                <TableCell className="text-muted-foreground hidden tabular-nums lg:table-cell">
                  {b.relevance}
                </TableCell>
                <TableCell>
                  <BillActions bill={b} onTrack={onTrack} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>

      {total > PAGE_SIZES[0] && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-2 pt-3 text-sm">
          <span className="text-muted-foreground tabular-nums">
            {first}–{last} of {total}
          </span>
          <div className="flex items-center gap-2">
            <Select
              value={String(perPage)}
              onValueChange={(v) => onPerPage(Number(v))}
            >
              <SelectTrigger
                className="w-[118px] cursor-pointer text-xs"
                aria-label="Bills per page"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PAGE_SIZES.map((n) => (
                  <SelectItem
                    key={n}
                    value={String(n)}
                    className="cursor-pointer"
                  >
                    {n} per page
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              size="icon"
              className="size-8 cursor-pointer"
              disabled={page <= 1}
              onClick={() => onPage(page - 1)}
              title="Previous page"
            >
              <ChevronLeft className="size-4" />
            </Button>
            <span className="tabular-nums">
              {page} / {totalPages}
            </span>
            <Button
              variant="outline"
              size="icon"
              className="size-8 cursor-pointer"
              disabled={page >= totalPages}
              onClick={() => onPage(page + 1)}
              title="Next page"
            >
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
