/**
 * Query-string parsing for the feasim API (src/app/api/feasim/*).
 *
 * Everything about an input comes from @uhero/feasim's field specs
 * (INPUT_FIELDS, PARCEL_FIELDS, TOD_OPTION_FIELDS): its kind, allowed values,
 * bounds, description, default, which pathways read it, and its role (a
 * lever, or worked out by the model). What the API adds is only its own:
 * parsing query strings (case-insensitive values, "1" for true), which
 * inputs each mode accepts, and a few tighter bounds. The model validates
 * again when it runs; run.ts maps its InvalidInputError to a 400.
 */
import {
  CALCULATOR_TOD,
  calculatorEnvelopeOpts,
  calculatorParcel,
  H201_MIN_AFFORDABILITY,
  INPUT_FIELDS,
  PARCEL_FIELDS as MODEL_PARCEL_FIELDS,
  TOD_TIERS as MODEL_TOD_TIERS,
  PROGRAM_IDS,
  TOD_OPTION_FIELDS,
  type CalculatorLot,
  type CalculatorTodOpts,
  type Parcel,
  type ProgramId,
  type SliderInputs,
  type TodEnvelopeOpts,
} from "@uhero/feasim";

import { BadRequestError } from "@/lib/errors";

import pkg from "../../../package.json";

/**
 * The model version, read from the @uhero/feasim dependency in package.json,
 * so upgrading is just `bun add @uhero/feasim@<version> --exact` (then run
 * the tests, which refresh the API snapshots). It must be pinned to an exact
 * version: results change between model versions, and responses report this
 * one.
 *
 * For developing against an unreleased feasim, a local build is allowed:
 * `file:…/uhero-feasim-<version>.tgz` (what `npm pack` makes), with a
 * prerelease version such as 1.2.0-dev.0, so it can't pass for a release.
 * Switch back to a published version before merging.
 */
export const FEASIM_VERSION: string = (() => {
  const v = (pkg.dependencies as Record<string, string>)["@uhero/feasim"];
  if (/^\d+\.\d+\.\d+$/.test(v ?? "")) return v;
  const local = v?.match(
    /^file:.*uhero-feasim-(\d+\.\d+\.\d+-[0-9A-Za-z.-]+)\.tgz$/,
  )?.[1];
  if (local) return local;
  throw new Error(
    `package.json must pin @uhero/feasim to an exact version ` +
      `(bun add @uhero/feasim@<version> --exact), or to a local ` +
      `build with a prerelease version (uhero-feasim-1.2.0-dev.0.tgz); got "${v}"`,
  );
})();

/** Running a local, unreleased build of feasim (see FEASIM_VERSION). */
export const FEASIM_DEV_BUILD = FEASIM_VERSION.includes("-");

/** The pathways, in the model's order. */
export const PROGRAMS: readonly ProgramId[] = PROGRAM_IDS;

export const TOD_TIERS = MODEL_TOD_TIERS;

/** What calculator mode assumes, as the calculator page does: feasim's. */
export { CALCULATOR_TOD };

// ── Specs from the model ──────────────────────────────────────────────

/** Pathways an input applies to; absent = all of them. */
type Applies = { pathways?: readonly ProgramId[] };

/** What every spec carries besides its kind. */
type Base = Applies & {
  description: string;
  /** what the model takes when unset, where the spec says */
  default?: unknown;
};

export type LeverSpec = Base &
  (
    | {
        type: "number";
        min?: number;
        max?: number;
        exclusiveMin?: boolean;
        integer?: boolean;
      }
    | { type: "boolean" }
    | { type: "enum"; values: readonly string[] }
  );

export type ParamSpec = LeverSpec | (Base & { type: "string" });

/** Does this input apply to the pathway? */
function appliesTo(spec: Applies, program: ProgramId): boolean {
  return !spec.pathways || spec.pathways.includes(program);
}

/** Bounds the API sets tighter than the model's, for a number input. */
type Tighter = { min?: number; max?: number; exclusiveMin?: boolean };

/** One of feasim's field specs (INPUT_FIELDS, PARCEL_FIELDS, …). */
type ModelField = {
  type: "number" | "boolean" | "string";
  description: string;
  note?: string;
  default?: unknown;
  pathways: readonly ProgramId[];
  role?: string;
  required?: true;
  enum?: readonly string[];
  min?: number;
  max?: number;
  exclusiveMin?: number;
  integer?: true;
};

const MODEL_INPUTS = INPUT_FIELDS as unknown as Record<string, ModelField>;
const MODEL_PARCEL = MODEL_PARCEL_FIELDS as unknown as Record<
  string,
  ModelField
>;
const MODEL_TOD_OPTIONS = TOD_OPTION_FIELDS as unknown as Record<
  string,
  ModelField
>;

/**
 * An input's spec, straight from one of feasim's field specs: kind, allowed
 * values, bounds, description (with the model's note), default and
 * pathways. `tighter` narrows the bounds where the API is stricter; `note`
 * adds what only the API does.
 */
function fromModel(
  field: ModelField,
  { tighter, note }: { tighter?: Tighter; note?: string } = {},
): ParamSpec {
  const description = [field.description, field.note, note]
    .filter(Boolean)
    .join(" ");
  const base: Base = {
    description,
    ...(field.default !== undefined && { default: field.default }),
    ...(field.pathways.length < PROGRAMS.length && {
      pathways: field.pathways,
    }),
  };
  if (field.type === "boolean") return { ...base, type: "boolean" };
  if (field.type === "string")
    return field.enum
      ? { ...base, type: "enum", values: field.enum }
      : { ...base, type: "string" };
  const spec: LeverSpec = {
    ...base,
    type: "number",
    ...(field.exclusiveMin !== undefined
      ? { min: field.exclusiveMin, exclusiveMin: true }
      : field.min !== undefined
        ? { min: field.min }
        : {}),
    ...(field.max !== undefined && { max: field.max }),
    ...(field.integer && { integer: true }),
  };
  if (tighter) Object.assign(spec, tighter);
  return spec;
}

// ── Levers ────────────────────────────────────────────────────────────

/**
 * Bounds tighter than the model's: height_limit and max_far above 0 (the
 * model accepts 0 and below, and builds nothing), and affordability at
 * least feasim's 201H floor (the model checks it only for h201).
 */
const TIGHTER: Record<string, Tighter> = {
  height_limit: { min: 0, exclusiveMin: true },
  max_far: { min: 0, exclusiveMin: true },
  affordability: { min: H201_MIN_AFFORDABILITY },
};

/**
 * The levers: every model input whose role is "lever", in the model's
 * order, with its pathways. Each pathway's defaults are PATHWAY_DEFAULTS
 * (served by /defaults, shown in the docs).
 */
export const LEVERS: Record<string, LeverSpec> = Object.fromEntries(
  Object.entries(MODEL_INPUTS)
    .filter(([, f]) => f.role === "lever")
    .map(([name, f]) => [
      name,
      fromModel(f, { tighter: TIGHTER[name] }) as LeverSpec,
    ]),
);

export type Levers = Partial<SliderInputs>;

/** The subset of parsed levers a pathway reads. */
export function leversFor(program: ProgramId, levers: Levers): Levers {
  return Object.fromEntries(
    Object.entries(levers).filter(([n]) => appliesTo(LEVERS[n], program)),
  ) as Levers;
}

// ── Modes ─────────────────────────────────────────────────────────────

/**
 * feasim has two front ends, and the API mirrors both:
 *
 * - "gauge" (Citywide View): a real parcel, as the policy gauge runs it
 *   (calcParcel). The caller describes the lot: TMK, parking exemption, TOD
 *   regime, station area, precinct, urban-district status, map bonus height.
 *
 * - "calculator" (Project View): a hypothetical project, as the calculator
 *   page builds it, with feasim's own calculator functions
 *   (calculatorInputs, calculatorParcel, CALCULATOR_TOD). The caller gives
 *   lot size, zone, height and, for TOD, the regime, tier, station area and
 *   precinct: the page's toggles.
 */
export type FeasimMode = "gauge" | "calculator";

/** A lot field or option: its spec, and the modes accepting it. */
type ModeSpec = ParamSpec & {
  required?: boolean;
  modes: readonly FeasimMode[];
};

const BOTH = ["gauge", "calculator"] as const;
const GAUGE = ["gauge"] as const;

/**
 * The calculator's lot, as lot fields: every key of feasim's CalculatorLot,
 * whose height_limit is the lot's `height`. All required, as CalculatorLot
 * requires them. Typed as a complete record, so a field feasim adds or
 * renames fails the typecheck until it's handled here.
 */
export const CALCULATOR_LOT_FIELDS = Object.keys({
  lot_sqft: true,
  zone_class: true,
  height: true,
} satisfies Record<
  Exclude<keyof CalculatorLot, "height_limit"> | "height",
  true
>);

/** The calculator's TOD toggles: every key of feasim's CalculatorTodOpts. */
const CALCULATOR_TOD_FIELDS = Object.keys({
  tod_regime: true,
  tier: true,
  station_area: true,
  tod_precinct: true,
} satisfies Record<keyof CalculatorTodOpts, true>);

/** Every other lot field and option is gauge only. */
const modesOf = (name: string) =>
  [...CALCULATOR_LOT_FIELDS, ...CALCULATOR_TOD_FIELDS].includes(name)
    ? BOTH
    : GAUGE;

/**
 * Lot fields the model requires that the gauge endpoints don't: height,
 * where 0 (the default here) takes the pathway's default height.
 */
const GAUGE_OPTIONAL = ["height"];

/** The calculator's default for a TOD toggle, as a note. */
const calculatorDefault = (name: string) => {
  const v = (CALCULATOR_TOD as Record<string, unknown>)[name];
  return v === undefined ? undefined : `Calculator default: ${String(v)}.`;
};

/** Lot fields, in the model's order: feasim's specs, with the API's modes. */
export const PARCEL_FIELDS: Record<string, ModeSpec> = Object.fromEntries(
  Object.entries(MODEL_PARCEL).map(([name, f]) => [
    name,
    {
      ...fromModel(f, {
        note:
          GAUGE_OPTIONAL.includes(name) && CALCULATOR_LOT_FIELDS.includes(name)
            ? "Required by the calculator endpoints."
            : calculatorDefault(name),
      }),
      modes: modesOf(name),
      ...(f.required && !GAUGE_OPTIONAL.includes(name) && { required: true }),
    },
  ]),
);

/**
 * TOD options feasim takes that the API doesn't accept as a parameter of
 * its own. A test fails if a TOD option is in neither TOD_OPTIONS nor here.
 */
export const NOT_OPTIONS: Record<string, string> = {
  map_bonus_height: "the parcel's tod_map_bonus_height",
  generous_height: "set by calculator mode (CALCULATOR_TOD)",
};

/** The TOD options a caller may set: feasim's specs, with the API's modes. */
export const TOD_OPTIONS: Record<string, ModeSpec> = Object.fromEntries(
  Object.entries(MODEL_TOD_OPTIONS)
    .filter(([name]) => !(name in NOT_OPTIONS))
    .map(([name, f]) => [
      name,
      {
        ...fromModel(f, { note: calculatorDefault(name) }),
        modes: modesOf(name),
      },
    ]),
);

// ── Errors ────────────────────────────────────────────────────────────

/** A request's parameter problems, all of them: a 400 listing each. */
export class ParamError extends BadRequestError {
  constructor(public readonly issues: string[]) {
    super(issues.join("; "), { issues });
  }
}

// ── Parsing values ────────────────────────────────────────────────────

/**
 * Parse a value against its spec: kind, allowed values (matched in any
 * case, returned as the model spells them) and bounds.
 */
function parseSpec(
  name: string,
  spec: ParamSpec,
  raw: string,
  issues: string[],
): unknown {
  switch (spec.type) {
    case "string":
      return raw;
    case "boolean": {
      const v = raw.trim().toLowerCase();
      if (v === "true" || v === "1") return true;
      if (v === "false" || v === "0") return false;
      issues.push(`${name}: expected true or false, got "${raw}"`);
      return undefined;
    }
    case "enum": {
      const v = raw.trim().toLowerCase();
      const match = spec.values.find((x) => x.toLowerCase() === v);
      if (match !== undefined) return match;
      issues.push(
        `${name}: expected one of ${spec.values.join(", ")}, got "${raw}"`,
      );
      return undefined;
    }
    case "number": {
      const trimmed = raw.trim();
      const n = trimmed === "" ? NaN : Number(trimmed);
      if (!Number.isFinite(n)) {
        issues.push(`${name}: expected a number, got "${raw}"`);
        return undefined;
      }
      if (
        spec.min !== undefined &&
        (spec.exclusiveMin ? n <= spec.min : n < spec.min)
      ) {
        issues.push(
          `${name}: must be ${spec.exclusiveMin ? "greater than" : "at least"} ${spec.min}`,
        );
        return undefined;
      }
      if (spec.max !== undefined && n > spec.max) {
        issues.push(`${name}: must be at most ${spec.max}`);
        return undefined;
      }
      if (spec.integer && !Number.isInteger(n)) {
        issues.push(`${name}: must be a whole number`);
        return undefined;
      }
      return n;
    }
  }
}

// ── Request parsing ───────────────────────────────────────────────────

export interface ParsedRequest {
  mode: FeasimMode;
  /** the pathways being run; inputs were checked against these */
  programs: ProgramId[];
  /**
   * the lot as the model runs it: the caller's parcel (gauge), or the
   * calculator's (calculatorParcel, for TOD if TOD is being run)
   */
  parcel: Parcel;
  /** every lever given; runPathway applies each pathway's own subset */
  levers: Levers;
  tier?: (typeof TOD_TIERS)[number];
  /** envelope options (gauge: as given; calculator: calculatorEnvelopeOpts) */
  opts: TodEnvelopeOpts;
  /** calculator mode: the lot and TOD toggles for feasim's calculator */
  calculator?: { lot: CalculatorLot; tod: CalculatorTodOpts };
  /** ParcelOutput fields to return; undefined = all */
  fields?: string[];
}

const ALL_INPUTS: Record<
  string,
  ParamSpec & { modes?: readonly FeasimMode[] }
> = { ...PARCEL_FIELDS, ...LEVERS, ...TOD_OPTIONS };

/**
 * Why `key` isn't accepted by `mode` for `programs`, or null if it is.
 * An input applies when it fits the mode and at least one of the pathways.
 */
function rejection(
  key: string,
  mode: FeasimMode,
  programs: readonly ProgramId[],
): string | null {
  const spec = ALL_INPUTS[key];
  if (!spec) return "unknown parameter";
  if (spec.modes && !spec.modes.includes(mode))
    return `${spec.modes.join("/")} endpoints only, not ${mode}`;
  if (!programs.some((p) => appliesTo(spec, p)))
    return `applies only to ${spec.pathways!.join(", ")}; the ${programs.join(", ")} model ignores it`;
  return null;
}

/** Parse every accepted key of a catalog into an object. */
function parseAll(
  catalog: Record<string, ParamSpec>,
  get: (k: string) => string | undefined,
  issues: string[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [name, spec] of Object.entries(catalog)) {
    const raw = get(name);
    if (raw === undefined) continue;
    const v = parseSpec(name, spec, raw, issues);
    if (v !== undefined) out[name] = v;
  }
  return out;
}

/**
 * Parse the lot, levers, TOD options and field selection shared by every
 * feasim endpoint, accepting only inputs that apply to `mode` and at least
 * one of `programs`. `extraKeys` are endpoint-specific params the caller
 * handles itself (e.g. "programs"); any other key is an error.
 */
export function parseFeasimQuery(
  params: URLSearchParams,
  mode: FeasimMode,
  programs: readonly ProgramId[],
  extraKeys: readonly string[] = [],
): ParsedRequest {
  const issues: string[] = [];
  const accepted = new Set<string>(["fields", ...extraKeys]);

  for (const key of new Set(params.keys())) {
    const why = accepted.has(key) ? null : rejection(key, mode, programs);
    if (why) issues.push(`${key}: ${why}`);
    else if (params.getAll(key).length > 1)
      issues.push(`${key}: given more than once`);
  }
  // only parse what was accepted; rejected keys are already reported
  const ok = (k: string) =>
    params.has(k) && (accepted.has(k) || !rejection(k, mode, programs));
  const get = (k: string) => (ok(k) ? (params.get(k) ?? undefined) : undefined);

  for (const [name, f] of Object.entries(PARCEL_FIELDS))
    if (
      (f.required ||
        (mode === "calculator" && CALCULATOR_LOT_FIELDS.includes(name))) &&
      !params.has(name)
    )
      issues.push(`${name}: required`);

  const lot = parseAll(PARCEL_FIELDS, get, issues);
  const levers = parseAll(LEVERS, get, issues) as Levers;
  const options = parseAll(TOD_OPTIONS, get, issues) as TodEnvelopeOpts;

  const fields = get("fields")
    ?.split(",")
    .map((f) => f.trim())
    .filter(Boolean);

  if (issues.length) throw new ParamError(issues);

  const base = {
    mode,
    programs: [...programs],
    levers,
    tier: options.tier,
    fields: fields?.length ? fields : undefined,
  };

  if (mode === "gauge") {
    // the gauge endpoints default height to 0: the pathway's default
    const parcel = { height: 0, ...lot } as Parcel;
    return { ...base, parcel, opts: options };
  }

  // calculator: the page's lot and toggles, run by feasim's calculator
  const calcLot: CalculatorLot = {
    lot_sqft: lot.lot_sqft as number,
    zone_class: lot.zone_class as string,
    height_limit: lot.height as number,
  };
  const tod: CalculatorTodOpts = Object.fromEntries(
    Object.entries({ ...lot, ...options }).filter(([k]) =>
      CALCULATOR_TOD_FIELDS.includes(k),
    ),
  );
  // the lot as the model sees it: TOD's, if TOD is among the pathways
  const shown: ProgramId = programs.includes("tod") ? "tod" : programs[0];
  return {
    ...base,
    parcel: calculatorParcel(shown, calcLot, tod),
    opts: calculatorEnvelopeOpts(shown, tod),
    calculator: { lot: calcLot, tod },
  };
}

/** Parse a single `program`, required. */
export function parseProgram(params: URLSearchParams): ProgramId {
  const raw = params.get("program");
  if (raw === null) throw new ParamError(["program: required"]);
  const p = parsePathway(raw.trim());
  if (!p)
    throw new ParamError([
      `program: expected one of ${PROGRAMS.join(", ")}, got "${raw}"`,
    ]);
  return p;
}

/** Parse `programs` as a comma list; omitted = every pathway. */
export function parsePrograms(params: URLSearchParams): ProgramId[] {
  const raw = params.get("programs");
  if (raw === null || raw.trim() === "") return [...PROGRAMS];
  const issues: string[] = [];
  const out: ProgramId[] = [];
  for (const part of raw.split(",")) {
    const p = parsePathway(part.trim());
    if (!p)
      issues.push(
        `programs: expected one of ${PROGRAMS.join(", ")}, got "${part.trim()}"`,
      );
    else if (!out.includes(p)) out.push(p);
  }
  if (issues.length) throw new ParamError(issues);
  return out;
}

/** A pathway from a URL segment (case-insensitive), or null. */
export function parsePathway(segment: string): ProgramId | null {
  const p = segment.toLowerCase();
  return PROGRAMS.includes(p as ProgramId) ? (p as ProgramId) : null;
}
