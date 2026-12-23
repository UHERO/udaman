/**
 * Prose and examples for the feasim API docs page (/docs/feasim-api).
 * The parameter tables there come from the catalogs in ./params; model
 * facts (pathways, defaults, result fields, verdict thresholds) come from
 * feasim, here. What's written by hand is only the API's own: which
 * examples to show and which result fields to feature.
 */
import {
  OUTPUT_FIELD_NAMES,
  OUTPUT_FIELDS,
  OVERALL_RULE,
  PATHWAY_DEFAULTS,
  PATHWAYS,
  statutoryGrant,
  VERDICT_THRESHOLDS,
  type ParcelOutput,
  type ProgramId,
} from "@uhero/feasim";

import { PROGRAMS, type ParamSpec } from "./params";
import { VERDICT_METRICS } from "./run";

/** Each pathway's name and what it models (feasim's PATHWAYS). */
export const PATHWAY_INFO = Object.fromEntries(
  PATHWAYS.map((p) => [p.id, { name: p.title, about: p.summary }]),
) as Record<ProgramId, { name: string; about: string }>;

const LOT = "lot_sqft=20000&zone_class=BMX-3&height=150";

/**
 * Working example queries, one per endpoint, each using an input specific
 * to its pathway where there is one. Tests run every one of them.
 */
export const EXAMPLES: Record<string, string> = {
  "/gauge/bill6": `${LOT}&parking_exempt=true&land_cost=250`,
  "/gauge/standard": LOT,
  "/gauge/bill7": `${LOT}&grant_type=pre_construct&grant_units=affordable`,
  "/gauge/tod":
    "lot_sqft=40000&zone_class=AMX-2&height=90&tod_regime=pdt&slu_urban=true&tod_precinct=core&tier=with_benefits",
  "/gauge/h201": `${LOT}&affordability=0.6&affordable_ami=ami_60`,
  "/gauge/compare": `${LOT}&programs=bill6,bill7,h201&grant_type=pre_construct&fields=max_units,dev_roc,rlv_sqft`,
  "/calculator/bill6": "lot_sqft=10000&zone_class=A-1&height=30",
  "/calculator/standard": "lot_sqft=10000&zone_class=A-1&height=30",
  "/calculator/bill7":
    // the calculator passes Bill 7's grant explicitly: the ordinance amount
    `lot_sqft=10000&zone_class=A-1&height=30&grant_amount=${statutoryGrant(
      PATHWAY_DEFAULTS.bill7.grant_type,
      PATHWAY_DEFAULTS.bill7.unit_type,
    )}`,
  "/calculator/tod":
    "lot_sqft=20000&zone_class=AMX-1&height=30&tod_regime=pdt&tier=major_sd",
  "/calculator/h201": "lot_sqft=10000&zone_class=A-2&height=30",
  "/calculator/compare":
    "lot_sqft=10000&zone_class=A-2&height=60&hard_cost_per_sqft=500&fields=max_units,dev_roc",
  "/defaults": "program=bill7",
};

/** The result fields the docs feature, described by feasim (OUTPUT_FIELDS). */
const KEY_FIELDS: (keyof ParcelOutput)[] = [
  "max_units",
  "affordable_units",
  "buildable_sqft",
  "net_residential_sqft",
  "net_commercial_sqft",
  "height_limit",
  "built_floors",
  "built_height",
  "parking_stalls",
  "hard_cost",
  "soft_cost",
  "dev_cost",
  "total_financing_cost",
  "egi",
  "noi",
  "gdv",
  "dev_roc",
  "dev_target_roc",
  "dev_levered_irr",
  "dev_equity_multiple",
  "dev_profit",
  "dev_dscr",
  "rlv",
  "rlv_sqft",
  "pre_construction_subsidy",
];

export const KEY_RESULT_FIELDS: Record<string, string> = Object.fromEntries(
  KEY_FIELDS.map((f) => [
    f,
    `${OUTPUT_FIELDS[f].description} (${OUTPUT_FIELDS[f].unit})`,
  ]),
);

/** How many fields a full result has. */
export const RESULT_FIELD_COUNT = OUTPUT_FIELD_NAMES.length;

/**
 * An input's default: per pathway from feasim's PATHWAY_DEFAULTS over the
 * pathways it applies to (one value if they agree, else each with its
 * pathways), else the spec's own default. "—" where the model works it out
 * when unset (its description says how).
 */
export function inputDefault(name: string, spec: ParamSpec): string {
  const byValue = new Map<string, ProgramId[]>();
  for (const p of spec.pathways ?? PROGRAMS) {
    const v = (PATHWAY_DEFAULTS[p] as unknown as Record<string, unknown>)[name];
    if (v === undefined) continue;
    const key = typeof v === "string" ? v : JSON.stringify(v);
    byValue.set(key, [...(byValue.get(key) ?? []), p]);
  }
  const applies = (spec.pathways ?? PROGRAMS).length;
  const entries = [...byValue];
  if (!entries.length)
    return spec.default === undefined ? "—" : String(spec.default);
  if (entries.length === 1 && entries[0][1].length === applies)
    return entries[0][0];
  return entries.map(([v, ps]) => `${v} (${ps.join(", ")})`).join("; ");
}

const pct = (v: number) => `${Number((v * 100).toPrecision(6))}%`;

/**
 * Each verdict metric, as the API reports it, with feasim's description of
 * how it's scored (VERDICT_THRESHOLDS).
 */
export const VERDICT_BANDS = (
  Object.entries(VERDICT_METRICS) as [
    keyof typeof VERDICT_THRESHOLDS,
    (typeof VERDICT_METRICS)[keyof typeof VERDICT_METRICS],
  ][]
).map(([key, m]) => ({
  metric: m.field,
  description: VERDICT_THRESHOLDS[key].description,
}));

/** How the scored metrics combine into `overall`, from OVERALL_RULE. */
export const OVERALL_RULE_TEXT =
  `poor if at least ${pct(OVERALL_RULE.poor_share)} of the scored metrics ` +
  `are poor, strong if none is poor and at least ` +
  `${pct(OVERALL_RULE.strong_share)} are strong, and marginal otherwise ` +
  `(${OVERALL_RULE.no_metrics} if none can be scored)`;
