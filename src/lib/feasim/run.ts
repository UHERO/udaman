import type { NextRequest } from "next/server";
import {
  calcParcel,
  calcSingle,
  calculatorEnvelopeOpts,
  calculatorInputs,
  calculatorParcel,
  DEFAULT_INPUTS,
  ENVELOPE_STATUS_INFO,
  equityMultipleLevel,
  InvalidInputError,
  irrLevel,
  OUTPUT_FIELD_NAMES,
  overallLevel,
  parcelInputs,
  pathwayEnvelope,
  rlvLevel,
  rlvRatio,
  rocLevel,
  VERDICT_THRESHOLDS,
  type EnvelopeStatus,
  type ParcelOutput,
  type ProgramId,
  type SliderInputs,
} from "@uhero/feasim";

import { authenticate } from "./auth";
import {
  FEASIM_VERSION,
  LEVERS,
  leversFor,
  ParamError,
  parseFeasimQuery,
  parsePathway,
  parseProgram,
  parsePrograms,
  PROGRAMS,
  TOD_TIERS,
  type FeasimMode,
  type ParsedRequest,
} from "./params";

export const MODEL = {
  package: "@uhero/feasim",
  version: FEASIM_VERSION,
} as const;

/**
 * The model inputs a pathway runs on: in gauge mode parcelInputs on the
 * caller's parcel (what calcParcel runs), in calculator mode feasim's
 * calculatorInputs (what the calculator page runs).
 */
function modelInputs(program: ProgramId, req: ParsedRequest): SliderInputs {
  const levers = leversFor(program, req.levers);
  return req.calculator
    ? calculatorInputs(program, req.calculator.lot, levers, req.calculator.tod)
    : parcelInputs(program, req.parcel, levers, req.opts);
}

/**
 * Envelope statuses that get no verdict: those feasim leaves out of totals
 * (ENVELOPE_STATUS_INFO, counted: false), where nothing is built — the
 * pathway doesn't apply to the lot (not_applicable) or the parcel has no
 * height to model (not_modeled) — so the metrics would only score zeros.
 * `verdict` is null.
 */
export const NO_VERDICT_STATUSES = (
  Object.entries(ENVELOPE_STATUS_INFO) as [
    EnvelopeStatus,
    { counted: boolean },
  ][]
)
  .filter(([, info]) => !info.counted)
  .map(([status]) => status);

/**
 * The verdict's metrics: each of feasim's VERDICT_THRESHOLDS, with the
 * response field the API reports it as and feasim's function scoring it.
 * Keyed by the thresholds, so a metric feasim adds fails the typecheck
 * until it's here.
 */
export const VERDICT_METRICS = {
  roc: { field: "return_on_cost", level: rocLevel },
  rlv: { field: "residual_land_value", level: rlvLevel },
  equity_multiple: { field: "equity_multiple", level: equityMultipleLevel },
  irr: { field: "levered_irr", level: irrLevel },
} as const satisfies Record<
  keyof typeof VERDICT_THRESHOLDS,
  { field: string; level: (r: ParcelOutput) => unknown }
>;

/** The verdict on a result, or null where its envelope gets none. */
export function verdictFor(
  result: ParcelOutput,
  status: EnvelopeStatus | undefined,
) {
  if (status && NO_VERDICT_STATUSES.includes(status)) return null;
  return {
    overall: overallLevel(result),
    ...Object.fromEntries(
      Object.values(VERDICT_METRICS).map((m) => [m.field, m.level(result)]),
    ),
    rlv_ratio: rlvRatio(result),
  };
}

/**
 * One pathway's result: envelope, verdict and pro forma. Gauge mode runs
 * calcParcel, as the Citywide View does; calculator mode runs calcSingle on
 * calculatorInputs, as the Project View does. The tests check both against
 * feasim's own fixtures.
 */
export function runPathway(program: ProgramId, req: ParsedRequest) {
  const levers = leversFor(program, req.levers);
  const inputs = modelInputs(program, req);
  const result = req.calculator
    ? calcSingle(inputs)
    : calcParcel(program, req.parcel, levers, req.opts);
  const { parcel, opts } = req.calculator
    ? {
        parcel: calculatorParcel(
          program,
          req.calculator.lot,
          req.calculator.tod,
        ),
        opts: calculatorEnvelopeOpts(program, req.calculator.tod),
      }
    : req;
  // the envelope the model ran: the pathway's, with the height limit and
  // FAR the inputs carry (a lever, or the calculator's height, on top)
  const envelope = {
    ...pathwayEnvelope(program, parcel, opts),
    height_limit: inputs.height_limit,
    max_far: inputs.max_far,
  };
  return {
    program,
    levers,
    envelope,
    verdict: verdictFor(result, envelope.status),
    result: selectFields(result, req.fields),
  };
}

/** Only the requested result fields, checked against feasim's list. */
function selectFields(result: ParcelOutput, fields?: string[]) {
  if (!fields) return result;
  const names = OUTPUT_FIELD_NAMES as string[];
  const unknown = fields.filter((f) => !names.includes(f));
  if (unknown.length) {
    throw new ParamError(
      unknown.map((f) => `fields: "${f}" is not a result field`),
    );
  }
  const all = result as unknown as Record<string, unknown>;
  return Object.fromEntries(fields.map((f) => [f, all[f] ?? null]));
}

/**
 * Public reference responses (/defaults) are the
 * same for everyone: cacheable anywhere and readable from any origin.
 */
/** How long responses may be cached, seconds. */
export const CACHE_MAX_AGE = 3600;

const PUBLIC_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Cache-Control": `public, max-age=${CACHE_MAX_AGE}`,
};

/**
 * Model results are deterministic for a model version and query, but are
 * served per API key: the client may cache them, a shared cache may not.
 * CORS comes from the key's application (see auth.ts).
 */
const KEYED_HEADERS = { "Cache-Control": `private, max-age=${CACHE_MAX_AGE}` };

/**
 * JSON response; non-finite numbers (e.g. an undefined IRR) become null.
 * `keyed` responses carry the auth headers instead of public ones.
 */
function json(body: unknown, status = 200, keyed?: Record<string, string>) {
  const headers: Record<string, string> = keyed
    ? status === 200
      ? { ...KEYED_HEADERS, ...keyed }
      : keyed
    : status === 200
      ? PUBLIC_HEADERS
      : { "Access-Control-Allow-Origin": "*" };
  return Response.json(body, { status, headers });
}

/**
 * Run a handler, mapping ParamError to a 400 with every issue listed. The
 * model's own InvalidInputError is a 400 too: parseFeasimQuery should catch
 * everything first, but if a feasim release tightens a rule, the caller gets
 * the model's reason rather than a 500. Its fields are prefixed with the
 * calcParcel argument ("levers.land_cost"); the prefix is dropped to match
 * the query parameter names.
 */
export function handle(fn: () => unknown, keyed?: Record<string, string>) {
  try {
    return json(fn(), 200, keyed);
  } catch (err) {
    const issues =
      err instanceof ParamError
        ? err.issues
        : err instanceof InvalidInputError
          ? err.errors.map(
              ({ field, message }) =>
                `${field.replace(/^(parcel|levers|opts)\./, "") || "input"}: ${message}`,
            )
          : null;
    if (issues)
      return json({ error: "Invalid parameters", issues }, 400, keyed);
    throw err;
  }
}

/**
 * The /defaults body: each pathway's default inputs (only `program`'s, if
 * given) and the lever catalog. Public; needs no key.
 */
export function defaultsResponse(params: URLSearchParams) {
  const defaults = params.has("program")
    ? (() => {
        const program = parseProgram(params);
        return { [program]: DEFAULT_INPUTS[program] };
      })()
    : DEFAULT_INPUTS;
  return {
    model: MODEL,
    programs: PROGRAMS,
    tod_tiers: TOD_TIERS,
    defaults,
    levers: LEVERS,
  };
}

/** What the caller asked for, as the API read it. */
export function echo(req: ParsedRequest) {
  return {
    model: MODEL,
    mode: req.mode,
    parcel: req.parcel,
    tier: req.tier ?? null,
    density_bonus: req.opts.density_bonus ?? null,
  };
}
type PathwayContext = { params: Promise<{ pathway: string }> };

/**
 * GET handler for /api/feasim/{mode}/{pathway}: one lot under one pathway,
 * accepting only the inputs that pathway's model reads. Needs an API key.
 */
export function pathwayHandler(mode: FeasimMode) {
  return async (request: NextRequest, { params }: PathwayContext) => {
    const auth = await authenticate(request);
    if (!auth.ok) return auth.response;
    const { pathway } = await params;
    const program = parsePathway(pathway);
    if (!program) {
      return json(
        {
          error: "Not found",
          issues: [
            `"${pathway}" is not a pathway; use one of ${PROGRAMS.join(", ")}, or compare`,
          ],
        },
        404,
        auth.headers,
      );
    }
    return handle(() => {
      const req = parseFeasimQuery(request.nextUrl.searchParams, mode, [
        program,
      ]);
      return { ...echo(req), ...runPathway(program, req) };
    }, auth.headers);
  };
}

/**
 * GET handler for /api/feasim/{mode}/compare: one lot under several
 * pathways (`programs`, default all). A lever is accepted if any selected
 * pathway reads it, and each result reports the levers it applied. Needs
 * an API key.
 */
export function compareHandler(mode: FeasimMode) {
  return async (request: NextRequest) => {
    const auth = await authenticate(request);
    if (!auth.ok) return auth.response;
    return handle(() => {
      const params = request.nextUrl.searchParams;
      // a bad `programs` still checks the rest, against every pathway, so
      // one 400 lists every problem
      let programs: ProgramId[] = [...PROGRAMS];
      const issues: string[] = [];
      try {
        programs = parsePrograms(params);
      } catch (err) {
        if (!(err instanceof ParamError)) throw err;
        issues.push(...err.issues);
      }
      let req: ParsedRequest | undefined;
      try {
        req = parseFeasimQuery(params, mode, programs, ["programs"]);
      } catch (err) {
        if (!(err instanceof ParamError)) throw err;
        issues.push(...err.issues);
      }
      if (issues.length || !req) throw new ParamError(issues);
      return {
        ...echo(req),
        programs,
        results: programs.map((program) => runPathway(program, req)),
      };
    }, auth.headers);
  };
}
