"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Archive, Download } from "lucide-react";

import { DateRangeSlider } from "@/app/data/[universe]/components/selectors/date-range-slider";
import {
  PortalCard,
  PortalCardBody,
  PortalCardHeader,
} from "@/app/data/[universe]/components/ui/portal-card";
import {
  ChartZoomBar,
  useChartZoom,
} from "@/app/data/[universe]/components/ui/use-chart-zoom";
import { useElementWidth } from "@/app/data/[universe]/components/ui/use-element-width";
import { downloadCsv, toCsv } from "@/app/data/[universe]/lib/csv";
import { formatTableDate, lowerBound } from "@/app/data/[universe]/lib/dates";
import { formatNum } from "@/app/data/[universe]/lib/format";
import type { FreqCode } from "@/app/data/[universe]/lib/types";
import { cn } from "@/lib/utils";

import {
  defaultSmoothing,
  FREQ_LABEL,
  GEO_LABEL,
  hasSa,
  measureFreqs,
  measureGeos,
  resolveSelection,
  selectionQuery,
  SMOOTHING,
} from "../lib/categories";
import type { Category, Selection } from "../lib/categories";
import type { HfData, HfSeries } from "../lib/data";
import {
  changeColor,
  changeLabel,
  formatChange,
  formatPeriod,
  isStale,
} from "../lib/theme";
import {
  change,
  firstIndex,
  lastIndex,
  movingAverage,
  plotIndices,
  shift,
  YEAR_LAG,
} from "../lib/transforms";
import type { Values } from "../lib/transforms";
import { HfSegmented, HfSelect } from "./controls";
import { Freshness } from "./freshness";
import type { ChartRow } from "./hf-charts";
import { ChangeChart, LevelChart } from "./hf-charts";

type Preset = "3m" | "6m" | "1y" | "2y" | "5y" | "10y" | "all";
const PRESET_MONTHS: Record<Exclude<Preset, "all">, number> = {
  "3m": 3,
  "6m": 6,
  "1y": 12,
  "2y": 24,
  "5y": 60,
  "10y": 120,
};
const PRESETS: Record<FreqCode, Preset[]> = {
  D: ["3m", "6m", "1y", "2y", "5y", "all"],
  W: ["6m", "1y", "2y", "5y", "10y", "all"],
  M: ["1y", "2y", "5y", "all"],
  Q: ["5y", "10y", "all"],
  S: ["10y", "all"],
  A: ["10y", "all"],
};
const DEFAULT_PRESET: Partial<Record<FreqCode, Preset>> = {
  D: "2y",
  W: "5y",
};
/** Periods back for "vs previous": a week for daily data, else one period. */
const PREV_LAG: Record<FreqCode, number> = {
  D: 7,
  W: 1,
  M: 1,
  Q: 1,
  S: 1,
  A: 1,
};
const PREV_LABEL: Partial<Record<FreqCode, string>> = {
  D: "vs a week earlier",
  W: "vs the week before",
  M: "vs the month before",
};
const TABLE_ROWS = 12;

function monthsBack(date: string, months: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}

interface Derived {
  series: HfSeries;
  smooth: Values;
  ago: Values;
  chg: Values;
  prev: Values;
}

export function CategoryView({
  category,
  selection,
  data,
  today,
}: {
  category: Category;
  selection: Selection;
  data: HfData;
  today: string;
}) {
  const { dates, freq } = data;
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  const smoothOpts = SMOOTHING[freq] ?? [];
  const [smoothId, setSmoothId] = useState(
    () => defaultSmoothing(category, freq).id,
  );
  const smoothing =
    smoothOpts.find((o) => o.id === smoothId) ??
    defaultSmoothing(category, freq);
  const [showAgo, setShowAgo] = useState(!!category.yearAgo);

  const lag = YEAR_LAG[freq];
  const derived = useMemo<Derived[]>(
    () =>
      data.series
        .filter((s): s is HfSeries => !!s)
        .map((series) => {
          const smooth = movingAverage(series.values, smoothing.window);
          return {
            series,
            smooth,
            ago: shift(smooth, lag),
            chg: change(smooth, lag, series.change),
            prev: change(smooth, PREV_LAG[freq], series.change),
          };
        }),
    [data.series, smoothing.window, lag, freq],
  );

  const first = Math.min(...derived.map((d) => firstIndex(d.smooth)));
  const last = Math.max(...derived.map((d) => lastIndex(d.smooth)));
  const hasData = derived.length > 0 && last >= 0;

  const presetRange = (p: Preset): [number, number] => {
    if (p === "all") return [first, last];
    const from = monthsBack(dates[last], PRESET_MONTHS[p]);
    return [Math.max(first, lowerBound(dates, from)), last];
  };
  const presets = hasData
    ? PRESETS[freq].filter(
        (p) =>
          p === "all" ||
          dates[first] < monthsBack(dates[last], PRESET_MONTHS[p]),
      )
    : [];
  const [range, setRange] = useState<[number, number]>(() => {
    const p = category.archived ? "all" : (DEFAULT_PRESET[freq] ?? "all");
    return hasData ? presetRange(presets.includes(p) ? p : "all") : [0, 0];
  });
  const [lo, hi] = range;
  const activePreset =
    presets.find((p) => {
      const [a, b] = presetRange(p);
      return a === lo && b === hi;
    }) ?? null;

  const navigate = (params: {
    m?: string;
    geo?: string;
    freq?: string;
    adj?: string;
  }) => {
    const next = resolveSelection(category, {
      m: selection.measure.id,
      geo: selection.geo,
      freq: selection.freq,
      adj: selection.sa ? "sa" : undefined,
      ...params,
    });
    startTransition(() =>
      router.push(`${pathname}${selectionQuery(category, next)}`, {
        scroll: false,
      }),
    );
  };

  const exportCsv = () => {
    const rows: (string | number | null)[][] = [
      [`Hawaiʻi High Frequency Economic Data: ${category.title}`],
      ["Source: UHERO, data.uhero.hawaii.edu/high-frequency"],
      [],
    ];
    for (const d of derived) {
      rows.push(
        [d.series.name, d.series.title, d.series.units],
        [
          "Date",
          "Value",
          smoothing.window > 1 ? smoothing.label : null,
          "A year ago",
          changeLabel(d.series.change),
        ].filter((c) => c !== null),
      );
      for (let i = firstIndex(d.series.values); i <= last; i++)
        rows.push(
          [
            dates[i],
            d.series.values[i],
            smoothing.window > 1 ? d.smooth[i] : undefined,
            d.ago[i],
            d.chg[i],
          ].filter((c) => c !== undefined) as (string | number | null)[],
        );
      rows.push([]);
    }
    downloadCsv(`high-frequency-${category.slug}-${dates[last]}`, toCsv(rows));
  };

  const measureOpts = category.measures.map((m) => ({
    value: m.id,
    label: m.label,
  }));
  const geos = measureGeos(category, selection.measure);
  const freqs = measureFreqs(category, selection.measure);

  return (
    <div
      className={cn(
        "space-y-4 transition-opacity",
        pending && "pointer-events-none opacity-60",
      )}
    >
      <div>
        <h1 className="text-foreground text-2xl font-semibold tracking-tight">
          {category.title}
        </h1>
        <p className="text-muted-foreground mt-0.5 text-sm">
          {category.summary}
        </p>
      </div>

      {category.archived && (
        <div className="flex items-start gap-2 border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <Archive className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <b className="font-semibold">Archived.</b> {category.archived}
          </span>
        </div>
      )}

      <PortalCard className="flex flex-wrap items-end gap-x-5 gap-y-3 px-4 py-3">
        {measureOpts.length > 1 && (
          <HfSelect
            label={category.measureLabel ?? "Series"}
            value={selection.measure.id}
            options={measureOpts}
            onChange={(m) => navigate({ m })}
          />
        )}
        {geos.length > 1 && (
          <HfSelect
            label="Area"
            value={selection.geo}
            options={geos.map((g) => ({ value: g, label: GEO_LABEL[g] ?? g }))}
            onChange={(geo) => navigate({ geo })}
          />
        )}
        {freqs.length > 1 && (
          <HfSegmented
            label="Frequency"
            value={freq}
            options={freqs.map((f) => ({
              value: f,
              label: FREQ_LABEL[f] ?? f,
            }))}
            onChange={(f) => navigate({ freq: f })}
          />
        )}
        {hasSa(selection.measure, freq) && (
          <HfSegmented
            label="Adjustment"
            value={selection.sa ? "sa" : "nsa"}
            options={[
              { value: "nsa", label: "Not adjusted" },
              { value: "sa", label: "Seasonally adjusted" },
            ]}
            onChange={(adj) => navigate({ adj: adj === "sa" ? "sa" : "" })}
          />
        )}
        {smoothOpts.length > 1 && (
          <HfSegmented
            label="Smoothing"
            value={smoothing.id}
            options={smoothOpts.map((o) => ({ value: o.id, label: o.label }))}
            onChange={setSmoothId}
          />
        )}
        {category.yearAgo && (
          <label className="text-foreground flex h-8 items-center gap-2 text-xs">
            <Switch checked={showAgo} onCheckedChange={setShowAgo}>
              <SwitchThumb />
            </Switch>
            Show a year ago
          </label>
        )}
      </PortalCard>

      {!hasData ? (
        <PortalCard className="p-8 text-center text-sm">
          This series is not available right now.
        </PortalCard>
      ) : (
        <>
          <PortalCard className="flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-3">
            {presets.length > 1 && (
              <HfSegmented
                label="Range"
                value={activePreset}
                options={presets.map((p) => ({
                  value: p,
                  label: p === "all" ? "All" : p.toUpperCase(),
                }))}
                onChange={(p) => setRange(presetRange(p))}
              />
            )}
            <DateRangeSlider
              className="min-w-64 flex-1 self-end"
              dates={dates.map((date) => ({
                date,
                tableDate: formatTableDate(date, freq),
              }))}
              freq={freq}
              startIndex={lo}
              endIndex={hi}
              onChange={(r) =>
                setRange([
                  Math.max(first, r.startIndex),
                  Math.min(last, r.endIndex),
                ])
              }
            />
          </PortalCard>
          {derived.map((d) => (
            <SeriesPanel
              key={d.series.name}
              category={category}
              derived={d}
              dates={dates}
              freq={freq}
              lo={lo}
              hi={hi}
              count={dates.length}
              onRange={(s, e) =>
                setRange([Math.max(first, s), Math.min(last, e)])
              }
              smoothingLabel={smoothing.window > 1 ? smoothing.label : ""}
              showAgo={showAgo && !!category.yearAgo}
              today={today}
              geo={selection.geo}
              onExport={exportCsv}
            />
          ))}
        </>
      )}

      {(category.description || category.link) && (
        <p className="text-muted-foreground max-w-3xl text-xs">
          {category.description}{" "}
          {category.link && (
            <a
              href={category.link.href}
              target="_blank"
              rel="noreferrer"
              className="text-(--portal-primary) underline"
            >
              {category.link.text}
            </a>
          )}
        </p>
      )}
    </div>
  );
}

function SeriesPanel({
  category,
  derived: { series, smooth, ago, chg, prev },
  dates,
  freq,
  lo,
  hi,
  count,
  onRange,
  smoothingLabel,
  showAgo,
  today,
  geo,
  onExport,
}: {
  category: Category;
  derived: Derived;
  dates: string[];
  freq: FreqCode;
  lo: number;
  hi: number;
  count: number;
  onRange: (start: number, end: number) => void;
  smoothingLabel: string;
  showAgo: boolean;
  today: string;
  geo: string;
  onExport: () => void;
}) {
  const plotRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(plotRef);
  const zoom = useChartZoom(plotRef, {
    count,
    start: lo,
    end: hi,
    freq,
    onChange: onRange,
  });

  const rows = useMemo<ChartRow[]>(() => {
    const max = Math.min(1200, Math.max(300, width || 800));
    const idx = [
      ...new Set([
        ...plotIndices(smooth, lo, hi, max),
        ...plotIndices(chg, lo, hi, max),
      ]),
    ].sort((a, b) => a - b);
    return idx.map((i) => {
      const c = chg[i];
      return {
        ts: Date.parse(dates[i]),
        date: dates[i],
        level: smooth[i],
        ago: ago[i],
        chg: c,
        pos: c === null ? null : Math.max(0, c),
        neg: c === null ? null : Math.min(0, c),
      };
    });
  }, [smooth, ago, chg, dates, lo, hi, width]);

  const lastI = lastIndex(smooth);
  const units = series.unitsShort || series.units;
  const label = smoothingLabel || "Value";
  const tableIdx: number[] = [];
  for (let i = lastI; i >= 0 && tableIdx.length < TABLE_ROWS; i--)
    if (series.values[i] !== null) tableIdx.push(i);

  return (
    <PortalCard>
      <PortalCardHeader
        title={series.title}
        subtitle={[GEO_LABEL[geo], units, smoothingLabel || null]
          .filter(Boolean)
          .join(" · ")}
        actions={
          <button
            type="button"
            onClick={onExport}
            className="text-muted-foreground hover:text-foreground flex h-8 items-center gap-1.5 px-2 text-xs hover:bg-neutral-100"
          >
            <Download className="size-3.5" aria-hidden />
            CSV
          </button>
        }
      />
      <PortalCardBody className="space-y-4">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi label={formatPeriod(dates[lastI], freq)}>
            {formatNum(smooth[lastI], series.decimals)}
            <span className="text-muted-foreground ml-1 text-xs font-normal">
              {units}
            </span>
          </Kpi>
          <Kpi label="A year ago">
            {formatNum(ago[lastI], series.decimals) || "–"}
          </Kpi>
          <Kpi label={changeLabel(series.change)}>
            <span style={{ color: changeColor(chg[lastI]) }}>
              {formatChange(chg[lastI], series.change)}
            </span>
          </Kpi>
          <Kpi label={PREV_LABEL[freq] ?? "vs previous"}>
            <span style={{ color: changeColor(prev[lastI]) }}>
              {formatChange(prev[lastI], series.change)}
            </span>
          </Kpi>
        </dl>

        <div>
          <div className="text-muted-foreground mb-1 text-[11px] tracking-wide">
            {label} ({units})
            {showAgo && (
              <span className="ml-3 inline-flex items-center gap-1.5">
                <span aria-hidden className="h-0.5 w-3 bg-(--portal-accent)" />
                Same period a year ago
              </span>
            )}
          </div>
          <div ref={plotRef} className="select-none">
            <LevelChart
              rows={rows}
              freq={freq}
              label={label}
              decimals={series.decimals}
              kind={series.change}
              showAgo={showAgo}
              area={category.area}
            />
          </div>
          <ChartZoomBar zoom={zoom} />
        </div>

        <div>
          <div className="text-muted-foreground mb-1 text-[11px] tracking-wide">
            {changeLabel(series.change)}
            {freq === "D" && " (364 days earlier, same weekday)"}
          </div>
          <ChangeChart rows={rows} freq={freq} kind={series.change} />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <caption className="text-muted-foreground pb-1 text-left text-[11px] font-semibold tracking-wider uppercase">
              Latest observations
            </caption>
            <thead className="text-muted-foreground border-b text-left">
              <tr>
                <th className="py-1.5 pr-3 font-medium">Period</th>
                <th className="py-1.5 pr-3 text-right font-medium">Value</th>
                {smoothingLabel && (
                  <th className="py-1.5 pr-3 text-right font-medium">
                    {smoothingLabel}
                  </th>
                )}
                <th className="py-1.5 pr-3 text-right font-medium">
                  A year ago
                </th>
                <th className="py-1.5 text-right font-medium">Change</th>
              </tr>
            </thead>
            <tbody>
              {tableIdx.map((i) => (
                <tr key={dates[i]} className="border-b border-neutral-100">
                  <td className="py-1.5 pr-3">
                    {formatPeriod(dates[i], freq)}
                  </td>
                  <td className="py-1.5 pr-3 text-right">
                    {formatNum(series.values[i], series.decimals)}
                  </td>
                  {smoothingLabel && (
                    <td className="py-1.5 pr-3 text-right">
                      {formatNum(smooth[i], series.decimals) || "–"}
                    </td>
                  )}
                  <td className="py-1.5 pr-3 text-right">
                    {formatNum(ago[i], series.decimals) || "–"}
                  </td>
                  <td
                    className="py-1.5 text-right"
                    style={{ color: changeColor(chg[i]) }}
                  >
                    {formatChange(chg[i], series.change)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span>
            {series.source && (
              <>
                Source:{" "}
                {series.sourceLink ? (
                  <a
                    href={series.sourceLink}
                    target="_blank"
                    rel="noreferrer"
                    className="text-(--portal-primary) underline"
                  >
                    {series.source}
                  </a>
                ) : (
                  series.source
                )}
                {" · "}
              </>
            )}
            {series.name}
          </span>
          {!category.archived && (
            <Freshness
              label={formatPeriod(dates[lastIndex(series.values)], freq, true)}
              stale={isStale(dates[lastIndex(series.values)], freq, today)}
            />
          )}
        </div>
      </PortalCardBody>
    </PortalCard>
  );
}

function Kpi({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="bg-neutral-50 px-3 py-2">
      <dt className="text-muted-foreground truncate text-[11px]">{label}</dt>
      <dd className="text-foreground text-lg font-semibold tabular-nums">
        {children}
      </dd>
    </div>
  );
}
