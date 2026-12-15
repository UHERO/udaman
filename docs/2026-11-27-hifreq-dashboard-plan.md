# High Frequency Dashboard rebuild: analysis and plan

Source: `tmp/hifreq` (Angular 19, Bootstrap 4, Highstock 11). Live at
`data.uhero.hawaii.edu/high-frequency-dashboard/#/?cat=<NameWithoutSpaces>`.
Target: a custom dashboard under `src/app/data/`, built like `data/kauai`.

## 1. What's in tmp/hifreq

The Angular workspace has **two projects. Only one of them is an app.**

| Project | Kind | What it is |
|---|---|---|
| `high-frequency-dashboard` | application | One route. The whole dashboard is a config array (`dashboardData` in `app.module.ts`) plus Google Analytics (`G-SB6BTQXDJT`) and a PWA service worker. |
| `tools` | library | A generic "config-driven dashboard" kit: sidebar, geo/freq/measurement/smoothing selectors, Highstock wrapper, API client with a 5-minute cache. **Its only consumer is high-frequency-dashboard.** `ToolsComponent`/`ToolsService` are empty scaffolds. |

Nothing else is in it: no second dashboard, and no shared code that another
app uses. The library is worth porting only as ideas: the config shape, and
the moving average, year lag and YoY math.

### How it works

- Each category in the config has `baseNames[]`, `geographies[]`, `frequencies[]`,
  `smoothing[]` (raw or an N-day trailing moving average, with optional `yoy` and `lag`),
  `range.{apiStart,start,end}`, `chartType` (line/area), and an optional description and link.
- One Highstock chart is drawn per `baseName`: `GET /v1/series?name=<base>@<geo>.<freq>&u=uhero&start=<apiStart>&expand=true`.
  It uses only the `lvl` transformation, and every derived number is computed in the browser.
- When `smoothing.yoy` is set, a second area chart shows % change against the exact same calendar date one year
  earlier. When `smoothing.lag` is set, a "1 Year Lag" overlay goes on the level chart. Zoom is synced across
  charts that share a className.
- Export: PNG, JPEG, PDF, SVG and CSV through the Highcharts exporting modules.
- The API bearer token is hard-coded in `cache.interceptor.ts`. The rebuild fetches server-side
  through an action, so no token ships to the browser.

### Bugs in the source (don't port these)

1. **The moving average treats gaps as zero.** `calculateAverage` does `acc + value` over values that include `null`,
   so `null` becomes 0 and the divisor is still N. Every missing day drags the 7/30/90-day average down.
2. **The lag overlay is misaligned.** `getLaggedData` treats index `-1` (date not found) as true, so it reads `values[-1]`,
   and it treats index `0` as false. It also binary-searches `lvl.dates`, which is the sparse observation list,
   but indexes into the grid-aligned `values`. When there are gaps, the lagged line comes from the wrong day.
3. **YoY never works for weekly data.** It matches on the exact calendar date a year earlier, and a Saturday-dated week
   almost never lands on one. That's harmless today, since weekly categories set `yoy: false`, but it matters if YoY
   is added for UI claims.
4. **Daily YoY ignores the weekday.** Passenger counts have a strong weekly cycle, so comparing Nov 27 with Nov 27
   last year compares a Friday with a Thursday. A 364-day comparison (same weekday) is the usual choice for
   daily travel data.

## 2. Series inventory (local DB = prod snapshot of 2026-11-11)

| Category | Series (from config) | Freq | Geos | Last obs | Status |
|---|---|---|---|---|---|
| COVID-19 Cases | `COVCASESNS`, `NEWCOVCASESNS` | D | HI HAW HON KAU MAU | 2022-12-31 | **Ended → Archive** |
| COVID-19 Vaccinations | `CV_SHNRCOMP` | D | HI | none | **The series doesn't exist** in the DB. The nearest `CV_*` series (`CV_DOSPERCOMP`, `CV_NRTOTGT`, …) ended 2021-12. The live chart is probably empty. |
| Unemployment Claims | `UIICNS`, `UICCNS` | W | HI HAW HON KAU MAU | 2026-10-31 | Live |
| Bankruptcies | `BNKRUPTTL` | D | HI | 2026-11-10 | Live (a `.W` also exists) |
| Mortgage Payments | `NONCURR` (non-current mortgage share) | M | HI | 2021-10-01 | **Ended (Black Knight)**, not just COVID |
| Passenger Count | `VAPNS`, `VAPDMNS`, `VAPITNS`, `VAPITJPNS`, `VAPITOTNS` | D | HI | 2026-11-08/09 | Live |
| OpenTable Restaurant Activity | `OPENTBL` | D | HI | none | **The series doesn't exist** in the DB |

### Series that exist but the old dashboard doesn't use (candidates to add)

All are live through late Oct or Nov 2026, unrestricted, in universe UHERO:

- **Domestic passengers by county:** `VAPDMNS@{HAW,HON,KAU,MAU}.D`. This makes a geo selector possible for Passenger Count.
- **Seasonally adjusted passengers:** `VAP`, `VAPDM`, `VAPIT`, `VAPITJP`, `VAPITOT` (`.D`/`.W`, the DM series by county too).
  This would allow an NSA/SA toggle.
- **Weekly passengers:** `VAP*NS@*.W`, useful as a long-range view without plotting 9,900 daily points.
- **UI claims 4-week moving average:** `UIICNS_MA` / `UICCNS_MA`. We can compute this ourselves instead.
- **Job postings:** `BURNPOSTSNS@HI.W` (Burning Glass via Opportunity Insights, from 2020-01).
- **US weekly markets and finance:** `POIL@US.W` (WTI), `BRENT@US.W`, `RMORT@US.W` (30-yr mortgage), `RILGFCY10@US.W`
  (10-yr Treasury), `VIX@US.W`, `ANFCI@US.W` (Chicago Fed financial conditions).

## 3. Plan

### Placement and routing

- Static segment **`src/app/data/hifreq/`** (it shadows `[universe]`, like kauai/dvw/dbedt). The slug is to be decided;
  `high-frequency` would match the old URL more closely.
- `/data/hifreq` → overview. `/data/hifreq/[category]` → category page, e.g. `/data/hifreq/passengers`.
- Old links: the old app is at `/high-frequency-dashboard/#/?cat=PassengerCount`. A small client hash redirect
  (same pattern as `[universe]/components/hash-redirect.tsx`) maps `cat=` values to the new slugs. This only works
  if the old path is routed to the new app on deploy (a rewrite from `/high-frequency-dashboard` → `/data/hifreq`).
- Add it to `portal-directory.tsx` next to the other custom dashboards. Kauai is still missing there too.

### File layout (mirrors kauai)

```
src/app/data/hifreq/
  layout.tsx              header + CSS vars (no PortalConfigProvider), metadata
  page.tsx                overview
  [category]/page.tsx     category view
  loading.tsx, [category]/loading.tsx
  lib/categories.ts       typed config, the successor to dashboardData (live + archived)
  lib/data.ts             server loader: fetch, align to a D/W grid, compute derived series
  lib/transforms.ts       moving average (gap-aware), YoY (364-day for D, 52-week for W), year lag; unit-tested
  lib/theme.ts            brand palette + formatters (reuse kauai/[universe] helpers)
  components/             header, nav, kpi-strip, hf-chart, yoy-chart, range-bar, controls, archive-banner
src/actions/data-portal/hifreq.ts   server action, same shape as kauai.ts (/v1, not /v1.u, since nothing here is restricted)
```

### Pages

**Overview (`/data/hifreq`).** This is new; the Angular app opened straight into the first category.
A grid of cards, one per live indicator. Each card shows the latest value and its date, change against the previous
period and against a year ago, a 1-year sparkline, and freshness ("updated 3 days ago", amber when the
`max_lag_days`-style limit is exceeded). For high-frequency data, how recent the numbers are is the main thing a
reader wants to know. Below the grid is a muted **Archived** strip that links to the archived categories.

**Category page.**
- Title, source and description.
- KPI strip: latest value, last week, year ago, and YoY.
- Controls: geo, measurement (e.g. passenger origin), smoothing (raw / 7 / 30 / 90-day MA, or 4-week MA for weekly),
  and an NSA/SA toggle where SA exists.
- **Main chart**: level, with an optional year-ago overlay (the old "1 Year Lag").
- **YoY chart** below it on the same x-axis, sharing the zoom with the main chart.
- **Range bar**: presets 3M · 6M · 1Y · 2Y · 5Y · All, plus a brush. Highstock's navigator was what made this data
  usable, so this has to be good.
- A table of the last N observations, plus CSV/PNG export.

**Archived (`/data/hifreq/archive/[category]`, or the same route with an `archived` flag).** COVID-19 cases
(state and counties), and possibly mortgage delinquency (see the questions below). It uses the same chart components,
with a banner reading "No longer updated — last observation Dec 31, 2022" and no freshness badge. The nav shows
archived categories in a collapsed section at the bottom.

### Handling daily and weekly data

- **Date grid:** `createDateArray` already supports `D`/`W`. Weeks stay Saturday-dated (Rails `week_d`), which matches
  the DB. Ticks use the existing `AnchoredTimeTick`: months for spans under 2 years, years beyond that.
- **Point count:** daily passengers go back to 2000-09 (about 9,900 points; Bankruptcies, about 8,600). An SVG Recharts
  line with about 10k points per series, with an overlay and a YoY chart, will lag on hover. The plan:
  - Default window: 2 years for D, 5 years for W. The full history loads once on the server, and range changes
    stay client-side.
  - When the visible span is over about 1,500 points, downsample for display with LTTB (min/max-preserving) and keep
    the exact values for the tooltip and export. Alternatively, switch to the `.W` series for long daily views
    where one exists.
- **Tooltip:** "Fri, Nov 7, 2026" for D and "Week ending Nov 7, 2026" for W, with every visible series plus the YoY value.
- **Smoothing** is computed on the server in `transforms.ts` (gap-aware: average over the non-null values in the
  window, and null if fewer than about 70% are present), so the client gets ready-to-plot arrays.
- **YoY:** D compares with the value 364 days earlier (same weekday), with a "vs same date" toggle if wanted. W compares
  with 52 weeks earlier. M compares with the same month. For a rate series, the change is in points, not %.
- **Freshness:** "as of" uses the last observation date, not today.
- **Caching:** `revalidate` of about 1h on the action. The data updates daily at most.

### Charts: Highcharts → Recharts

- Reuse `[universe]/components/ui/chart-theme.ts`, `use-chart-zoom.tsx`, `AnchoredTimeTick` and `DateRangeSlider` where
  they fit, and the brand palette (`#1D667F` primary, `#F6A01B` accent/year-ago line).
- Area fill for YoY, with the positive and negative split at 0. A thin 1px level line, like the old styled mode.
- Shared zoom across main and YoY: one `[startIdx,endIdx]` state lifted to the category view (Recharts `syncId` for
  the shared hover crosshair).
- Recharts gotcha: no `<>…</>` around chart children, because react-is 18 drops them silently.
- PNG export: reuse whatever dvw/the portal does (html-to-image / jspdf). CSV: build it from the aligned arrays.

### ui-sdk

ui-sdk was just installed (0.1.0-beta.17). This dashboard is a reasonable, self-contained pilot:

| Need | ui-sdk component |
|---|---|
| Geo / measurement / smoothing pickers | Select (or Segmented Control for ≤4 options) |
| Range presets 3M…All | Segmented Control |
| NSA/SA toggle | Segmented Control / Toggle |
| Archived section in nav | Collapsible / Accordion |
| Mobile category nav | Drawer |
| Freshness and definition hints | Tooltip |
| Range brush handles (if not using Recharts' Brush) | Slider (range) |

Caveats: it's a beta, and the rest of `/data` uses the shadcn/Radix kit in `src/components/ui`. Using ui-sdk only
inside `data/hifreq/components` keeps the risk contained; styling uses `web.css` plus Tailwind with the portal's square
corners. I'd read the ui-sdk skill and the component pages (`docs/components/*.md`) before building.

### Dropped from the original

PWA/service worker, Bootstrap/jQuery, Font Awesome, the hash router and the client-side token. GA: confirm whether
`/data` already has analytics or this needs its own tag.

### Build order (with a review stop after each)

1. `lib/categories.ts` + `lib/transforms.ts` + tests (MA gaps, 364-day YoY, weekly YoY, lag alignment) + server action
   + loader.
2. Category page with the main chart, YoY chart, range bar and controls, using Passenger Count as the hardest case.
3. Remaining live categories, then the overview grid, freshness, and the archive section with COVID.
4. Additions you approve, the legacy hash redirect, the portal-directory entry, and export.

## 4. Open questions

1. **Slug:** `/data/hifreq` or `/data/high-frequency`?
2. **Mortgage payments (`NONCURR`)** ended in Oct 2021 (Black Knight). Archive it with COVID?
3. **COVID vaccinations:** `CV_SHNRCOMP` doesn't exist. Drop it, or archive a substitute (`CV_DOSPERCOMP` …, ended 2021-12)?
4. **OpenTable:** `OPENTBL` isn't in the DB. Drop it?
5. **Additions:** which of these should go in? Domestic passengers by county, an SA toggle, job postings, a "US markets" section
   (oil, mortgage rate, 10-yr, VIX, financial conditions).
6. The request ended with "Lastly, look into using …". I assumed you meant ui-sdk. Was it something else?
