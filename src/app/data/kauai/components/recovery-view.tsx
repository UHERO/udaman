"use client";

import { useMemo, useState } from "react";
import {
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";

import { SegmentedToggle } from "@/app/data/[universe]/components/selectors/segmented-toggle";
import {
  AXIS_PROPS,
  LINE_PROPS,
  timeTicks,
} from "@/app/data/[universe]/components/ui/chart-theme";
import {
  PortalCard,
  PortalCardBody,
  PortalCardHeader,
} from "@/app/data/[universe]/components/ui/portal-card";
import { formatTooltipDate } from "@/app/data/[universe]/lib/dates";
import { formatAxisNumber, formatNum } from "@/app/data/[universe]/lib/format";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";
import { cn } from "@/lib/utils";

import type {
  BusinessStatus,
  RecoveryData,
  RecoveryIndicator,
  RecoveryPoint,
  StatusKey,
} from "../lib/recovery";
import { STORM } from "../lib/storm";
import { MUTED, NEGATIVE, POSITIVE, PRIMARY } from "../lib/theme";
import { TooltipLine } from "./main-chart";

const STORM_TS = Date.parse(STORM.date);
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");

/** "Week ending Dec 12, 2026" / "7 days ending …" / "Oct 2026". */
function periodLabel(s: RecoveryIndicator, date: string) {
  if (s.freq === "M") return formatTooltipDate(date, "M");
  const day = formatTooltipDate(date, "D");
  return s.freq === "W" ? `Week ending ${day}` : `7 days ending ${day}`;
}

/** Short form for "worst since the storm": "Sep 19" / "Sep 2026". */
function shortDate(s: RecoveryIndicator, date: string) {
  if (s.freq === "M") return formatTooltipDate(date, "M");
  return `${MONTHS[+date.slice(5, 7) - 1]} ${+date.slice(8, 10)}`;
}

/** Signed year-over-year change: "−13.1%", or "+2.25 pts" for rates. */
function formatYoy(s: RecoveryIndicator, v: number | null) {
  if (v === null || !Number.isFinite(v)) return "–";
  const sign = v > 0 ? "+" : v < 0 ? "−" : "";
  return s.rate
    ? `${sign}${formatNum(Math.abs(v), 2)} pts`
    : `${sign}${formatNum(Math.abs(v), 1)}%`;
}

/** Good news in the brand teal, bad in orange (a rise in claims is bad). */
function yoyColor(s: RecoveryIndicator, v: number | null) {
  if (v === null || v === 0) return undefined;
  return v > 0 === s.higherIsBetter ? POSITIVE : NEGATIVE;
}

export function RecoveryView({ data }: { data: RecoveryData }) {
  const [passengerFreq, setPassengerFreq] = useState<"W" | "D">("W");
  const passengers = data.passengers[passengerFreq] ?? data.passengers.W;
  const weeks = data.weeksSince;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-foreground text-xl font-semibold tracking-tight md:text-2xl">
          {STORM.name} Recovery
        </h1>
        <p className="text-muted-foreground mt-1 max-w-3xl text-sm">
          The latest readings on Kauaʻi&rsquo;s economy since {STORM.name}{" "}
          passed the island on {STORM.label}
          {weeks > 0 && ` (${weeks} weeks ago)`}, each compared with the same
          period a year earlier.
        </p>
      </div>

      <Section
        title="Weekly indicators"
        note="Compared with the same week a year earlier"
      >
        <div className="grid gap-4 lg:grid-cols-3">
          <IndicatorCard
            series={passengers}
            title="Domestic Passenger Arrivals"
            actions={
              data.passengers.W && data.passengers.D ? (
                <SegmentedToggle
                  ariaLabel="Passenger count frequency"
                  value={passengerFreq}
                  onChange={setPassengerFreq}
                  options={[
                    { value: "W", label: "Weekly" },
                    { value: "D", label: "Daily" },
                  ]}
                  className="[&_button]:h-7 [&_button]:px-2 [&_button]:text-xs"
                />
              ) : undefined
            }
          />
          {data.weekly.map((s, i) => (
            <IndicatorCard
              key={s?.key ?? i}
              series={s}
              title={
                [
                  "Continuing Unemployment Claims",
                  "Initial Unemployment Claims",
                ][i]
              }
            />
          ))}
        </div>
      </Section>

      <Section title="Businesses and county support">
        <div className="grid gap-4 lg:grid-cols-12">
          <BusinessStatusCard
            business={data.business}
            className="lg:col-span-7"
          />
          <GrantSupportCard className="lg:col-span-5" />
        </div>
      </Section>

      <Section
        title="Monthly indicators"
        note="Compared with the same month a year earlier"
      >
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {data.monthly.map((s, i) => (
            <IndicatorCard key={s?.key ?? i} series={s} height={150} />
          ))}
        </div>
      </Section>

      <RecoveryFooter data={data} />
    </div>
  );
}

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 className="text-foreground text-[11px] font-semibold tracking-widest uppercase">
          {title}
        </h2>
        {note && <p className="text-muted-foreground text-xs">{note}</p>}
      </div>
      {children}
    </section>
  );
}

/**
 * One indicator: the latest value and its change from a year earlier up
 * top, then this year against last year since before the storm.
 */
function IndicatorCard({
  series: s,
  title,
  actions,
  height = 180,
}: {
  series: RecoveryIndicator | null;
  /** Shown when the series is unavailable. */
  title?: string;
  actions?: React.ReactNode;
  height?: number;
}) {
  if (!s?.latest) {
    return (
      <PortalCard>
        <PortalCardHeader title={s?.title ?? title ?? "Indicator"} />
        <PortalCardBody>
          <p className="text-muted-foreground py-8 text-center text-sm">
            Not available right now.
          </p>
        </PortalCardBody>
      </PortalCard>
    );
  }
  const { latest, worst } = s;
  return (
    <PortalCard className="flex flex-col">
      <PortalCardHeader
        title={s.title}
        subtitle={[s.units, s.basis].filter(Boolean).join(", ")}
        actions={actions}
      />
      <PortalCardBody className="flex flex-1 flex-col">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="text-foreground text-3xl font-semibold tracking-tight tabular-nums">
            {formatNum(latest.value, s.decimals)}
          </span>
          <span
            className="text-base font-semibold tabular-nums"
            style={{ color: yoyColor(s, latest.yoy) }}
          >
            {formatYoy(s, latest.yoy)}
          </span>
          <span className="text-muted-foreground text-xs">
            from a year earlier
          </span>
        </div>
        <p className="text-muted-foreground mt-1 text-xs">
          {periodLabel(s, latest.date)}
          {latest.yearAgo !== null &&
            ` · ${formatNum(latest.yearAgo, s.decimals)} a year earlier`}
        </p>
        <p className="text-muted-foreground mb-3 min-h-4 text-xs">
          {worst && worst.date !== latest.date && (
            <>
              Worst since the storm:{" "}
              <span className="text-foreground tabular-nums">
                {formatYoy(s, worst.yoy)}
              </span>{" "}
              ({shortDate(s, worst.date)})
            </>
          )}
        </p>
        <div className="mt-auto">
          <YearOverYearChart series={s} height={height} />
        </div>
      </PortalCardBody>
    </PortalCard>
  );
}

interface Row extends Omit<RecoveryPoint, "value"> {
  ts: number;
  value: number | null;
}

/** This year (solid) against the same periods a year earlier (dashed). */
function YearOverYearChart({
  series: s,
  height,
}: {
  series: RecoveryIndicator;
  height: number;
}) {
  const rows = useMemo<Row[]>(
    () =>
      s.dates.map((date, i) => ({
        ts: Date.parse(date),
        date,
        value: s.values[i],
        yearAgo: s.yearAgo[i],
        yoy: s.yoy[i],
      })),
    [s],
  );
  const ticks = useMemo(
    () =>
      timeTicks(
        rows.map((r) => r.ts),
        4,
      ),
    [rows],
  );
  const year = s.latest?.date.slice(0, 4) ?? "";

  return (
    <div>
      <ul className="text-muted-foreground mb-1 flex gap-4 text-[11px]">
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="h-0.5 w-3"
            style={{ background: PRIMARY }}
          />
          {year}
        </li>
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="w-3 border-t-2 border-dashed"
            style={{ borderColor: MUTED }}
          />
          A year earlier
        </li>
      </ul>
      <ChartContainer
        config={{
          value: { label: year, color: PRIMARY },
          yearAgo: { label: "A year earlier", color: MUTED },
        }}
        className="aspect-auto w-full"
        style={{ height }}
      >
        <LineChart
          data={rows}
          margin={{ top: 14, right: 8, bottom: 0, left: 0 }}
        >
          <XAxis
            {...AXIS_PROPS}
            dataKey="ts"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            ticks={ticks}
            tickFormatter={(ts: number) => {
              const d = new Date(ts);
              return s.freq === "M"
                ? `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`
                : `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
            }}
          />
          <YAxis
            {...AXIS_PROPS}
            width={40}
            tickCount={4}
            domain={["auto", "auto"]}
            tickFormatter={formatAxisNumber}
          />
          <ReferenceLine
            x={STORM_TS}
            stroke="var(--muted-foreground)"
            strokeDasharray="2 3"
            label={{
              value: "Lowell",
              position: "top",
              fontSize: 10,
              fill: "var(--muted-foreground)",
            }}
          />
          <Line
            {...LINE_PROPS}
            dataKey="yearAgo"
            stroke={MUTED}
            strokeDasharray="4 3"
          />
          <Line
            {...LINE_PROPS}
            dataKey="value"
            stroke={PRIMARY}
            strokeWidth={2}
          />
          <ChartTooltip
            cursor={{
              stroke: "var(--muted-foreground)",
              strokeWidth: 1,
              strokeOpacity: 0.5,
            }}
            isAnimationActive={false}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const row = payload[0].payload as Row;
              return (
                <div className="bg-card border-border min-w-44 border px-2.5 py-1.5 text-xs shadow-md">
                  <div className="text-foreground mb-1 font-medium">
                    {periodLabel(s, row.date)}
                  </div>
                  <TooltipLine
                    swatch={PRIMARY}
                    label={row.date.slice(0, 4)}
                    value={formatNum(row.value, s.decimals) || "–"}
                  />
                  <TooltipLine
                    swatch={MUTED}
                    label="A year earlier"
                    value={formatNum(row.yearAgo, s.decimals) || "–"}
                  />
                  <TooltipLine label="Change" value={formatYoy(s, row.yoy)} />
                </div>
              );
            }}
          />
        </LineChart>
      </ChartContainer>
    </div>
  );
}

/** Status colors: open in the brand teals, closed warm, unconfirmed gray. */
const STATUS_COLOR: Record<StatusKey, string> = {
  open: PRIMARY,
  limited: "#4BACC6",
  reopening: "#F6A01B",
  closed: "#C0504D",
  unconfirmed: "#C4C4C4",
};

/**
 * Open Kauaʻi business status for the latest week, as a donut. One week
 * of counts so far; a trend replaces this once there is a history.
 */
function BusinessStatusCard({
  business,
  className,
}: {
  business: BusinessStatus | null;
  className?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const title = "Business Reopening Status";
  if (!business) {
    return (
      <PortalCard className={className}>
        <PortalCardHeader title={title} />
        <PortalCardBody>
          <p className="text-muted-foreground py-8 text-center text-sm">
            Not available right now.
          </p>
        </PortalCardBody>
      </PortalCard>
    );
  }
  const { slices } = business;
  const count = (k: StatusKey) => slices.find((s) => s.key === k)?.value ?? 0;
  const total = slices.reduce((t, s) => t + s.value, 0);
  const confirmed = total - count("unconfirmed");
  const open = count("open") + count("limited");
  const pct = (v: number, of: number) =>
    `${formatNum(of ? (v / of) * 100 : 0, 0)}%`;

  return (
    <PortalCard className={className}>
      <PortalCardHeader
        title={title}
        subtitle={`Open Kauaʻi listings, week ending ${formatTooltipDate(business.date, "D")}`}
      />
      <PortalCardBody>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <span className="text-foreground text-3xl font-semibold tracking-tight tabular-nums">
            {pct(open, confirmed)}
          </span>
          <span className="text-muted-foreground text-xs">
            of businesses with a confirmed status are open ({formatNum(open, 0)}{" "}
            of {formatNum(confirmed, 0)}), {formatNum(count("limited"), 0)} of
            them with limited service
          </span>
        </div>
        <div className="@container mt-3">
          <div className="flex flex-col items-center gap-4 @md:flex-row">
            <div className="relative w-full max-w-52 shrink-0">
              <ChartContainer
                config={Object.fromEntries(
                  slices.map((s) => [
                    s.key,
                    { label: s.label, color: STATUS_COLOR[s.key] },
                  ]),
                )}
                className="aspect-square w-full"
              >
                <PieChart>
                  <Pie
                    data={slices}
                    dataKey="value"
                    nameKey="label"
                    innerRadius="58%"
                    outerRadius="92%"
                    startAngle={90}
                    endAngle={-270}
                    stroke="#fff"
                    strokeWidth={2}
                    isAnimationActive={false}
                    onMouseEnter={(_, i) => setHover(i)}
                    onMouseLeave={() => setHover(null)}
                  >
                    {slices.map((s, i) => (
                      <Cell
                        key={s.key}
                        fill={STATUS_COLOR[s.key]}
                        fillOpacity={hover === null || hover === i ? 1 : 0.35}
                      />
                    ))}
                  </Pie>
                </PieChart>
              </ChartContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
                <span className="text-muted-foreground text-[10px] tracking-wider uppercase">
                  {hover === null ? "Listed" : slices[hover].label}
                </span>
                <span className="text-foreground text-lg font-semibold tabular-nums">
                  {formatNum(hover === null ? total : slices[hover].value, 0)}
                </span>
                <span className="text-muted-foreground text-[10px]">
                  {hover === null
                    ? "businesses"
                    : `${pct(slices[hover].value, total)} of listings`}
                </span>
              </div>
            </div>

            <table className="w-full text-xs">
              <thead>
                <tr className="text-muted-foreground border-b border-neutral-300 text-[10px] tracking-wider uppercase">
                  <th className="py-1 text-left font-medium">Status</th>
                  <th className="py-1 text-right font-medium">Businesses</th>
                  <th className="py-1 text-right font-medium">Share</th>
                </tr>
              </thead>
              <tbody>
                {slices.map((s, i) => (
                  <tr
                    key={s.key}
                    onMouseEnter={() => setHover(i)}
                    onMouseLeave={() => setHover(null)}
                    className={cn(
                      "border-b border-neutral-100 transition-opacity",
                      hover !== null && hover !== i && "opacity-50",
                    )}
                  >
                    <td className="py-1.5">
                      <span className="flex items-center gap-1.5">
                        <span
                          aria-hidden
                          className="size-2.5 shrink-0"
                          style={{ background: STATUS_COLOR[s.key] }}
                        />
                        {s.label}
                      </span>
                    </td>
                    <td className="py-1.5 text-right tabular-nums">
                      {formatNum(s.value, 0)}
                    </td>
                    <td className="py-1.5 text-right tabular-nums">
                      {pct(s.value, total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p className="text-muted-foreground mt-3 text-xs">
          Counted weekly from the{" "}
          <a
            href="https://www.openkauai.org/"
            target="_blank"
            rel="noreferrer"
            className="text-(--portal-primary) underline"
          >
            Open Kauaʻi
          </a>{" "}
          directory, where businesses report their own status.
          {business.weeks < 2 &&
            " Counting began this week; a trend will appear as weeks accumulate."}
        </p>
      </PortalCardBody>
    </PortalCard>
  );
}

/** Held for OED's total grant support, which UHERO does not have yet. */
function GrantSupportCard({ className }: { className?: string }) {
  return (
    <PortalCard className={cn("flex flex-col", className)}>
      <PortalCardHeader
        title="County Grant Support"
        subtitle="Total recovery grants awarded, County of Kauaʻi OED"
      />
      <PortalCardBody className="flex flex-1 flex-col">
        <div className="flex flex-1 flex-col items-center justify-center gap-2 border border-dashed border-neutral-300 bg-neutral-50 px-6 py-10 text-center">
          <span className="text-3xl font-semibold tracking-tight text-neutral-300 tabular-nums">
            $ –
          </span>
          <p className="text-foreground text-sm font-medium">
            Data coming soon
          </p>
          <p className="text-muted-foreground max-w-xs text-xs">
            The total dollar amount of grant support from the Office of Economic
            Development will be shown here once it is available.
          </p>
        </div>
      </PortalCardBody>
    </PortalCard>
  );
}

function RecoveryFooter({ data }: { data: RecoveryData }) {
  const sources = new Map<string, string | null>();
  for (const s of [
    data.passengers.W,
    ...data.weekly,
    data.business,
    ...data.monthly,
  ]) {
    const label = s?.source?.trim();
    if (label && !sources.has(label)) sources.set(label, s?.sourceLink ?? null);
  }
  return (
    <footer className="text-muted-foreground space-y-3 border-t border-neutral-300 pt-4 text-xs leading-relaxed">
      <ul className="space-y-1">
        <li>
          Every change compares a period with the same period a year earlier:
          the week 52 weeks before, the same weekday 364 days before, or the
          same month of the previous year. For rates the change is in percentage
          points. No figures are seasonally adjusted.
        </li>
        <li>
          {STORM.name} did not make landfall; its center passed west of Niʻihau
          on the night of Sept 7, 2026. Charts mark that date.
        </li>
        <li>
          Weekly figures are dated by the Saturday that ends the week. Daily
          passenger counts are shown as a 7-day average. Monthly indicators are
          published with a lag of one to two months.
        </li>
      </ul>
      <p>
        <span className="text-foreground font-medium">Data sources: </span>
        {[...sources].map(([label, href], i) => (
          <span key={label}>
            {i > 0 && "; "}
            {href ? (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="text-(--portal-primary) hover:underline"
              >
                {label}
              </a>
            ) : (
              label
            )}
          </span>
        ))}
        . Compiled by the{" "}
        <a
          href="https://uhero.hawaii.edu/"
          target="_blank"
          rel="noreferrer"
          className="text-(--portal-primary) hover:underline"
        >
          University of Hawaiʻi Economic Research Organization (UHERO)
        </a>
        .
      </p>
    </footer>
  );
}
