/**
 * Bill Tracker page: tracked bills (refreshed from LegiScan every morning by
 * the bill-tracker.sync job), custom searches of the current session, the
 * session calendar, and SMS digest settings. Ported from UHU.
 *
 * Laid out like /comms: solid panels (CommsPanel) over the env pattern,
 * underline tabs with counts and the shared width toggle, and a sortable
 * table.
 */

"use client";

import { useEffect, useMemo, useState } from "react";
import { formatHst, hstToday } from "@catalog/utils/time";
import {
  Loader2,
  Maximize2,
  Minimize2,
  Radio,
  RotateCcw,
  Search,
} from "lucide-react";
import { toast } from "sonner";

import type { BillTrackerData } from "@/actions/bill-tracker";
import { searchLegislation, trackBill } from "@/actions/bill-tracker";
import { CommsPanel as Panel } from "@/components/comms/comms-panel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  buildQueryString,
  calendarFor,
  DEFAULT_QUERY,
  defaultTerms,
  hasCarryover,
  nextDeadline,
  sessionPhase,
} from "@/core/bill-tracker/config";
import type { Bill, SearchTerm } from "@/core/bill-tracker/types";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useFullWidth } from "@/hooks/use-full-width";
import { toastActionError, unwrapAction } from "@/lib/action-result";
import { cn } from "@/lib/utils";

import { BillTable, PAGE_SIZES } from "./bill-table";
import { NotificationSettings } from "./notification-settings";
import { AdvancedQueryButton, QueryChips } from "./query-bar";
import { SessionSummary } from "./session-summary";
import {
  availableYears,
  DEFAULT_SORT,
  filterBills,
  lastPassedDeadline,
  nextSort,
  sortBills,
  type Sort,
} from "./utils";

const SEARCH_DEBOUNCE_MS = 800;

type Tab = "tracked" | "changes" | "search";

type SearchCache = Record<string, { bills: Bill[]; count: number }>;

export default function BillTracker({
  bills: initialBills,
  recent,
  settings,
}: BillTrackerData) {
  const { fullWidth, toggleWidth } = useFullWidth();
  const today = hstToday();
  const calendar = calendarFor(today);
  const next = nextDeadline(calendar, today);
  const phase = sessionPhase(calendar, today);

  // ── Data ──
  const [tracked, setTracked] = useState<Bill[]>(initialBills);
  const [cache, setCache] = useState<SearchCache>({});
  const [searching, setSearching] = useState(false);

  // ── Search ──
  const [terms, setTerms] = useState<SearchTerm[]>(defaultTerms);
  const [advancedInput, setAdvancedInput] = useState("");
  const advancedQuery = useDebouncedValue(
    advancedInput.trim(),
    SEARCH_DEBOUNCE_MS,
  );
  const termsQuery = useDebouncedValue(
    buildQueryString(terms),
    SEARCH_DEBOUNCE_MS,
  );
  const query = advancedQuery || termsQuery;
  const isDefault = query === DEFAULT_QUERY || !query;

  // ── View ──
  const [tab, setTab] = useState<Tab>("tracked");
  const years = useMemo(() => availableYears(tracked), [tracked]);
  const [year, setYear] = useState<number | null>(() => years[0] ?? null);
  const [includeCarriedOver, setIncludeCarriedOver] = useState(true);
  const [activeOnly, setActiveOnly] = useState(false);
  const [text, setText] = useState("");
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState<number>(PAGE_SIZES[0]);

  // A custom search opens its own tab; going back to the default closes it.
  useEffect(() => {
    setTab((t) => (!isDefault ? "search" : t === "search" ? "tracked" : t));
  }, [isDefault, query]);

  // Run custom searches against LegiScan (cached per query string).
  useEffect(() => {
    if (isDefault || cache[query]) return;
    let stale = false;
    setSearching(true);
    searchLegislation(query)
      .then((res) => {
        if (stale) return;
        const { bills, count } = unwrapAction(res);
        setCache((c) => ({ ...c, [query]: { bills, count } }));
      })
      .catch((err) => !stale && toastActionError(err, "Search failed"))
      .finally(() => !stale && setSearching(false));
    return () => {
      stale = true;
    };
  }, [query, isDefault, cache]);

  useEffect(
    () => setPage(1),
    [tab, query, year, includeCarriedOver, activeOnly, text, sort, perPage],
  );

  const highlights = useMemo(() => {
    const m = new Map<number, "new" | "updated">();
    for (const b of recent.updated) m.set(b.billId, "updated");
    for (const b of recent.added) m.set(b.billId, "new");
    return m;
  }, [recent]);

  const changed = useMemo(
    () => tracked.filter((b) => highlights.has(b.billId)),
    [tracked, highlights],
  );
  const searchResult = isDefault ? null : cache[query];

  const source = useMemo(
    () =>
      tab === "search"
        ? (searchResult?.bills ?? [])
        : tab === "changes"
          ? changed
          : tracked,
    [tab, searchResult, changed, tracked],
  );

  // Year and carry-over apply to the tracked list only: searches and the
  // last day's changes are already scoped.
  const yearFilter = tab === "tracked" ? year : null;
  const showCarryover = yearFilter !== null && hasCarryover(yearFilter);
  const activeSince =
    activeOnly && phase === "in-session"
      ? lastPassedDeadline(calendar, today)
      : null;

  const visible = useMemo(
    () =>
      sortBills(
        filterBills(source, {
          year: yearFilter,
          includeCarriedOver: showCarryover && includeCarriedOver,
          activeSince,
          text,
        }),
        sort,
        (b) => (b.tracked ? highlights.get(b.billId) : undefined),
      ),
    [
      highlights,
      source,
      yearFilter,
      showCarryover,
      includeCarriedOver,
      activeSince,
      text,
      sort,
    ],
  );
  const pageBills = visible.slice((page - 1) * perPage, page * perPage);

  async function onTrack(bill: Bill) {
    try {
      const { bill: saved } = unwrapAction(await trackBill(bill));
      setTracked((prev) => [
        saved,
        ...prev.filter((b) => b.billId !== saved.billId),
      ]);
      setCache((c) =>
        Object.fromEntries(
          Object.entries(c).map(([q, r]) => [
            q,
            {
              ...r,
              bills: r.bills.map((b) =>
                b.billId === saved.billId
                  ? { ...saved, relevance: b.relevance }
                  : b,
              ),
            },
          ]),
        ),
      );
      toast.success(`Tracking ${saved.billNumber}`);
    } catch (err) {
      toastActionError(err, "Failed to track bill");
    }
  }

  function reset() {
    setTerms(defaultTerms());
    setAdvancedInput("");
    setTab("tracked");
    setYear(years[0] ?? null);
    setIncludeCarriedOver(true);
    setActiveOnly(false);
    setText("");
    setSort(DEFAULT_SORT);
  }

  const tabs: { key: Tab; label: string; count?: number }[] = [
    { key: "tracked", label: "Tracked", count: tracked.length },
    { key: "changes", label: "Changed in last 24 h", count: changed.length },
    ...(!isDefault
      ? [
          {
            key: "search" as const,
            label: "Search results",
            count: searchResult?.bills.length,
          },
        ]
      : []),
  ];

  let empty = "No bills match these filters.";
  if (tab === "search" && searching) empty = "Searching LegiScan…";
  else if (tab === "changes")
    empty =
      "No bills were added or changed in the last 24 hours. The sync runs every morning at 7:30.";
  else if (
    tab === "tracked" &&
    !tracked.length &&
    calendar &&
    phase === "before"
  )
    empty = `The ${calendar.year} session opens ${formatHst(Object.keys(calendar.deadlines)[0], "MMM d, yyyy")}. Bills appear here as they're prefiled.`;

  return (
    <main className={cn("w-full min-w-0 space-y-4", !fullWidth && "max-w-5xl")}>
      {/* ── Header ── */}
      <Panel bodyClassName="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold">Bill Tracker</h1>
            <p className="text-muted-foreground text-sm">
              Hawaii State Legislature bills that match the search terms below,
              refreshed from LegiScan every morning at 7:30.
            </p>
          </div>
          <NotificationSettings initial={settings} />
        </div>
        {calendar && (
          <SessionSummary
            calendar={calendar}
            next={next}
            phase={phase}
            today={today}
          />
        )}
      </Panel>

      {/* ── Search terms ── */}
      <Panel
        title="Search terms"
        description={
          isDefault
            ? "The default query, which the daily sync follows. Change it to search the current session; track any result to follow it."
            : "Custom search of the current session. Track a result to follow it; Reset returns to the default query."
        }
        actions={
          <>
            <AdvancedQueryButton
              value={advancedInput}
              onChange={setAdvancedInput}
            />
            <Button
              variant="ghost"
              size="sm"
              className="cursor-pointer"
              onClick={reset}
              title="Reset search and filters"
            >
              <RotateCcw className="size-4" />
              Reset
            </Button>
          </>
        }
      >
        <QueryChips
          terms={terms}
          onTermsChange={setTerms}
          disabled={advancedQuery.length > 0}
        />
      </Panel>

      {/* ── Results ── */}
      <Panel bodyClassName="space-y-3 px-2 pt-1 pb-3 sm:px-3">
        <div className="flex items-center border-b">
          <nav
            aria-label="Bill lists"
            className="flex min-w-0 flex-1 scrollbar-none gap-1 overflow-x-auto"
          >
            {tabs.map((t) => {
              const isActive = t.key === tab;
              return (
                <button
                  key={t.key}
                  type="button"
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setTab(t.key)}
                  className={cn(
                    "-mb-px inline-flex shrink-0 cursor-pointer items-center gap-1.5 border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors",
                    isActive
                      ? "border-primary text-primary font-medium"
                      : "text-muted-foreground hover:text-foreground border-transparent",
                  )}
                >
                  {t.label}
                  {t.key === "search" && searching ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    t.count !== undefined && (
                      <span
                        className={cn(
                          "rounded-full px-1.5 text-xs tabular-nums",
                          isActive ? "bg-primary/10" : "bg-muted",
                        )}
                      >
                        {t.count}
                      </span>
                    )
                  )}
                </button>
              );
            })}
          </nav>
          <div className="flex shrink-0 items-center px-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 cursor-pointer"
              onClick={toggleWidth}
              title={fullWidth ? "Constrain width" : "Full width"}
            >
              {fullWidth ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </Button>
          </div>
        </div>

        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 px-1">
          <div className="relative w-full sm:w-64">
            <Search className="text-muted-foreground absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
            <Input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Filter by number, title, action"
              aria-label="Filter bills"
              className="h-8 pl-8 text-sm"
            />
          </div>

          {tab === "tracked" && years.length > 0 && (
            <Select
              value={year?.toString() ?? "all"}
              onValueChange={(v) => setYear(v === "all" ? null : Number(v))}
            >
              <SelectTrigger
                className="w-[116px] cursor-pointer text-sm"
                aria-label="Year"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all" className="cursor-pointer">
                  All years
                </SelectItem>
                {years.map((y) => (
                  <SelectItem
                    key={y}
                    value={String(y)}
                    className="cursor-pointer"
                  >
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          {phase === "in-session" && (
            <Button
              variant="outline"
              size="sm"
              aria-pressed={activeOnly}
              title="Only bills with an action since the last deadline"
              onClick={() => setActiveOnly((v) => !v)}
              className={cn(
                "cursor-pointer",
                activeOnly && "border-emerald-600/50 bg-emerald-600/10",
              )}
            >
              <Radio
                className={cn("size-3.5", activeOnly && "text-emerald-600")}
              />
              Active only
            </Button>
          )}

          {tab === "tracked" && showCarryover && yearFilter !== null && (
            <div className="flex items-center gap-1.5">
              <Checkbox
                id="carried-over"
                className="cursor-pointer"
                checked={includeCarriedOver}
                onCheckedChange={(c) => setIncludeCarriedOver(c === true)}
              />
              <Label
                htmlFor="carried-over"
                className="text-muted-foreground cursor-pointer text-sm font-normal"
              >
                Include carried over from {yearFilter - 1}
              </Label>
            </div>
          )}

          {tab === "search" &&
            searchResult &&
            searchResult.count > searchResult.bills.length && (
              <p className="text-muted-foreground text-xs sm:ml-auto">
                Top {searchResult.bills.length} of {searchResult.count} matches
                by relevance. Narrow the search to see the rest.
              </p>
            )}
        </div>

        <BillTable
          bills={pageBills}
          total={visible.length}
          page={page}
          perPage={perPage}
          onPage={setPage}
          onPerPage={setPerPage}
          sort={sort}
          onSort={(key) => setSort((s) => nextSort(s, key))}
          highlights={highlights}
          onTrack={onTrack}
          emptyMessage={empty}
        />
      </Panel>
    </main>
  );
}
