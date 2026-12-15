"use client";

import {
  Area,
  ComposedChart,
  Line,
  ReferenceLine,
  XAxis,
  YAxis,
} from "recharts";

import { AnchoredTimeTick } from "@/app/data/[universe]/components/ui/anchored-time-tick";
import {
  AXIS_PROPS,
  edgeTimeTicks,
  LINE_PROPS,
} from "@/app/data/[universe]/components/ui/chart-theme";
import { formatAxisNumber, formatNum } from "@/app/data/[universe]/lib/format";
import type { FreqCode } from "@/app/data/[universe]/lib/types";
import { ChartContainer, ChartTooltip } from "@/components/ui/chart";

import type { ChangeKind } from "../lib/categories";
import {
  ACCENT,
  formatChange,
  formatPeriod,
  NEGATIVE,
  PRIMARY,
} from "../lib/theme";

export interface ChartRow {
  ts: number;
  date: string;
  level: number | null;
  ago: number | null;
  chg: number | null;
  pos: number | null;
  neg: number | null;
}

const Y_AXIS_WIDTH = 48;
const SYNC_ID = "high-frequency";
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function tickLabel(ts: number, spanDays: number) {
  const d = new Date(ts);
  const y = d.getUTCFullYear();
  const m = MONTHS[d.getUTCMonth()];
  if (spanDays <= 200) return `${m} ${d.getUTCDate()}`;
  if (spanDays <= 800) return `${m} ${y}`;
  return String(y);
}

function useXAxis(rows: ChartRow[]) {
  const ts = rows.map((r) => r.ts);
  const spanDays = ts.length > 1 ? (ts[ts.length - 1] - ts[0]) / 86_400_000 : 0;
  return {
    ticks: edgeTimeTicks(ts, 3),
    domain: (ts.length ? [ts[0], ts[ts.length - 1]] : [0, 1]) as [
      number,
      number,
    ],
    format: (v: number) => tickLabel(v, spanDays),
  };
}

function TooltipRow({
  color,
  label,
  value,
}: {
  color: string;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <span
        aria-hidden
        className="h-0.5 w-3 shrink-0"
        style={{ background: color }}
      />
      <span className="text-muted-foreground flex-1">{label}</span>
      <span className="text-foreground font-medium tabular-nums">{value}</span>
    </div>
  );
}

const CURSOR = {
  stroke: "var(--muted-foreground)",
  strokeWidth: 1,
  strokeOpacity: 0.5,
};

export function LevelChart({
  rows,
  freq,
  label,
  decimals,
  kind,
  showAgo,
  area,
  height = 280,
}: {
  rows: ChartRow[];
  freq: FreqCode;
  label: string;
  decimals: number;
  kind: ChangeKind;
  showAgo: boolean;
  area?: boolean;
  height?: number;
}) {
  const x = useXAxis(rows);
  return (
    <ChartContainer
      config={{
        level: { label, color: PRIMARY },
        ago: { label: "A year ago", color: ACCENT },
      }}
      className="aspect-auto w-full"
      style={{ height }}
    >
      <ComposedChart
        data={rows}
        syncId={SYNC_ID}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
      >
        <XAxis
          {...AXIS_PROPS}
          dataKey="ts"
          type="number"
          scale="time"
          domain={x.domain}
          ticks={x.ticks}
          tickFormatter={x.format}
          tick={<AnchoredTimeTick />}
          interval={0}
        />
        <YAxis
          {...AXIS_PROPS}
          width={Y_AXIS_WIDTH}
          tickCount={5}
          domain={["auto", "auto"]}
          tickFormatter={formatAxisNumber}
        />
        {showAgo && (
          <Line
            {...LINE_PROPS}
            type="linear"
            dataKey="ago"
            stroke={ACCENT}
            strokeWidth={1.25}
          />
        )}
        {area ? (
          <Area
            {...LINE_PROPS}
            type="linear"
            dataKey="level"
            stroke={PRIMARY}
            fill={PRIMARY}
            fillOpacity={0.12}
          />
        ) : (
          <Line
            {...LINE_PROPS}
            type="linear"
            dataKey="level"
            stroke={PRIMARY}
          />
        )}
        <ChartTooltip
          cursor={CURSOR}
          isAnimationActive={false}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const row = payload[0].payload as ChartRow;
            return (
              <div className="bg-card border-border min-w-48 border px-2.5 py-1.5 text-xs shadow-md">
                <div className="text-foreground mb-1 font-medium">
                  {formatPeriod(row.date, freq)}
                </div>
                <TooltipRow
                  color={PRIMARY}
                  label={label}
                  value={formatNum(row.level, decimals) || "–"}
                />
                {showAgo && (
                  <TooltipRow
                    color={ACCENT}
                    label="A year ago"
                    value={formatNum(row.ago, decimals) || "–"}
                  />
                )}
                <TooltipRow
                  color="transparent"
                  label="Change"
                  value={formatChange(row.chg, kind)}
                />
              </div>
            );
          }}
        />
      </ComposedChart>
    </ChartContainer>
  );
}

export function ChangeChart({
  rows,
  freq,
  kind,
  height = 160,
}: {
  rows: ChartRow[];
  freq: FreqCode;
  kind: ChangeKind;
  height?: number;
}) {
  const x = useXAxis(rows);
  return (
    <ChartContainer
      config={{
        pos: { label: "Up", color: PRIMARY },
        neg: { label: "Down", color: NEGATIVE },
      }}
      className="aspect-auto w-full"
      style={{ height }}
    >
      <ComposedChart
        data={rows}
        syncId={SYNC_ID}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
      >
        <XAxis
          {...AXIS_PROPS}
          dataKey="ts"
          type="number"
          scale="time"
          domain={x.domain}
          ticks={x.ticks}
          tickFormatter={x.format}
          tick={<AnchoredTimeTick />}
          interval={0}
        />
        <YAxis
          {...AXIS_PROPS}
          width={Y_AXIS_WIDTH}
          tickCount={4}
          domain={[
            (min: number) => Math.min(0, min),
            (max: number) => Math.max(0, max),
          ]}
          tickFormatter={(v: number) =>
            kind === "pct" ? `${formatAxisNumber(v)}%` : formatAxisNumber(v)
          }
        />
        <ReferenceLine y={0} stroke="var(--border)" />
        <Area
          {...LINE_PROPS}
          type="linear"
          dataKey="pos"
          stroke={PRIMARY}
          strokeWidth={1}
          fill={PRIMARY}
          fillOpacity={0.25}
          activeDot={false}
        />
        <Area
          {...LINE_PROPS}
          type="linear"
          dataKey="neg"
          stroke={NEGATIVE}
          strokeWidth={1}
          fill={NEGATIVE}
          fillOpacity={0.25}
          activeDot={false}
        />
        <ChartTooltip
          cursor={CURSOR}
          isAnimationActive={false}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const row = payload[0].payload as ChartRow;
            return (
              <div className="bg-card border-border border px-2.5 py-1.5 text-xs shadow-md">
                <div className="text-foreground font-medium">
                  {formatPeriod(row.date, freq)}
                </div>
                <div className="tabular-nums">
                  {formatChange(row.chg, kind)}
                </div>
              </div>
            );
          }}
        />
      </ComposedChart>
    </ChartContainer>
  );
}
