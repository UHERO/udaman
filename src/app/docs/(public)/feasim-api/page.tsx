import { BILL7_MAX_HEIGHT, ENVELOPE_STATUS_INFO } from "@uhero/feasim";

import {
  TableOfContents,
  type TocItem,
} from "@/components/docs/table-of-contents";
import { CodeBlock, CopyBlock, P } from "@/components/typography";
import {
  EXAMPLES,
  KEY_RESULT_FIELDS,
  OVERALL_RULE_TEXT,
  PATHWAY_INFO,
  RESULT_FIELD_COUNT,
  VERDICT_BANDS,
} from "@/lib/feasim/docs-content";
import {
  CALCULATOR_LOT_FIELDS,
  CALCULATOR_TOD,
  FEASIM_VERSION,
  LEVERS,
  ParamError,
  PARCEL_FIELDS,
  parseFeasimQuery,
  parsePrograms,
  PROGRAMS,
  TOD_OPTIONS,
  type ParamSpec,
} from "@/lib/feasim/params";
import { rateLimitPerMinute } from "@/lib/feasim/rate-limit";
import {
  CACHE_MAX_AGE,
  defaultsResponse,
  echo,
  MODEL,
  NO_VERDICT_STATUSES,
  runPathway,
} from "@/lib/feasim/run";

const tocItems: TocItem[] = [
  { id: "examples", label: "Quick Start", level: 2 },
  { id: "overview", label: "Overview", level: 2 },
  { id: "gauge-vs-calculator", label: "Gauge vs. Calculator", level: 2 },
  { id: "endpoints", label: "Endpoints", level: 2 },
  { id: "accepts", label: "Parameters by Pathway", level: 2 },
  { id: "responses", label: "Responses", level: 2 },
  { id: "resp-pathway", label: "/{mode}/{pathway}", level: 3 },
  { id: "resp-compare", label: "/{mode}/compare", level: 3 },
  { id: "resp-defaults", label: "/defaults", level: 3 },
  { id: "verdict", label: "Verdict", level: 2 },
  { id: "errors", label: "Errors", level: 2 },
  { id: "versioning", label: "Versioning", level: 2 },
];

// ── live examples: computed from the model at render, so never stale ──

const RESPONSE_EXAMPLE = `/gauge/bill7?${EXAMPLES["/gauge/bill7"]}&fields=max_units,affordable_units,dev_roc,pre_construction_subsidy,rlv_sqft`;
const COMPARE_EXAMPLE = `/gauge/compare?${EXAMPLES["/gauge/compare"]}`;
const ERROR_EXAMPLE =
  "/gauge/bill6?lot_sqft=20000&zone_class=bmx3&grant_type=pre_construct&land_cots=200&permanent_rate=0";

const query = (path: string) => new URLSearchParams(path.split("?")[1]);

function exampleResponse() {
  const req = parseFeasimQuery(query(RESPONSE_EXAMPLE), "gauge", ["bill7"]);
  return { ...echo(req), ...runPathway("bill7", req) };
}

function exampleCompare() {
  const params = query(COMPARE_EXAMPLE);
  const programs = parsePrograms(params);
  const req = parseFeasimQuery(params, "gauge", programs, ["programs"]);
  return {
    ...echo(req),
    programs,
    results: programs.map((p) => runPathway(p, req)),
  };
}

function exampleError() {
  try {
    parseFeasimQuery(query(ERROR_EXAMPLE), "gauge", ["bill6"]);
  } catch (e) {
    if (e instanceof ParamError)
      return { error: "Invalid parameters", issues: e.issues };
  }
  return null;
}

/** Lot fields every endpoint requires, and those only the calculator does. */
const GAUGE_REQUIRED = Object.entries(PARCEL_FIELDS)
  .filter(([, f]) => f.required)
  .map(([n]) => n);
const CALCULATOR_ALSO_REQUIRED = CALCULATOR_LOT_FIELDS.filter(
  (n) => !GAUGE_REQUIRED.includes(n),
);

// ── what each endpoint accepts, from the parameter catalogs ──────────

type Spec = ParamSpec & { modes?: readonly string[]; required?: boolean };

const LOT_AND_OPTIONS = Object.entries({
  ...PARCEL_FIELDS,
  ...TOD_OPTIONS,
}) as [string, Spec][];
const LEVER_ENTRIES = Object.entries(LEVERS) as [string, Spec][];

const gaugeOnly = (s: Spec) => !!s.modes && !s.modes.includes("calculator");

/** Inputs with no mode or pathway restriction: every model endpoint takes them. */
const isUniversal = ([, s]: [string, Spec]) => !s.pathways && !gaugeOnly(s);

/** Inputs only some endpoints take: the accept/reject matrix. */
const RESTRICTED_LOT = LOT_AND_OPTIONS.filter((e) => !isUniversal(e));
const RESTRICTED_LEVERS = LEVER_ENTRIES.filter((e) => !isUniversal(e));

type Cell = "both" | "gauge" | null;
function cell(spec: Spec, program: (typeof PROGRAMS)[number]): Cell {
  if (spec.pathways && !spec.pathways.includes(program)) return null;
  return gaugeOnly(spec) ? "gauge" : "both";
}

// ── one dropdown per endpoint: request, accepted inputs, response ────

type Mode = "gauge" | "calculator";

/** Does `mode` on any of `programs` accept this input? */
const accepts = (spec: Spec, mode: Mode, programs: readonly string[]) =>
  (!spec.modes || spec.modes.includes(mode)) &&
  (!spec.pathways || spec.pathways.some((p) => programs.includes(p)));

/**
 * The inputs an endpoint accepts as a copyable list: required, those only
 * some endpoints take, and those every model endpoint takes.
 */
function acceptedText(
  mode: Mode,
  programs: readonly (typeof PROGRAMS)[number][],
  extra: string[] = [],
) {
  const required = [
    ...GAUGE_REQUIRED,
    ...(mode === "calculator" ? CALCULATOR_ALSO_REQUIRED : []),
  ];
  const all = [...LOT_AND_OPTIONS, ...LEVER_ENTRIES].filter(
    ([n, s]) => !required.includes(n) && accepts(s, mode, programs),
  );
  const specific = all.filter((e) => !isUniversal(e)).map(([n]) => n);
  const common = all.filter(isUniversal).map(([n]) => n);
  const line = (names: string[]) => names.join(", ");
  return [
    `# required\n${line(required)}`,
    ...(extra.length ? [`# this endpoint\n${line(extra)}`] : []),
    ...(specific.length
      ? [
          `# ${programs.length === 1 ? "also accepted here (not by every endpoint)" : "accepted for the pathways that read them"}\n${line(specific)}`,
        ]
      : []),
    `# accepted by every endpoint\n${line(["fields", ...common])}`,
  ].join("\n\n");
}

type EndpointExample = {
  path: string;
  title: string;
  key: boolean;
  accepted: string;
  response: unknown;
};

function endpointExamples(): EndpointExample[] {
  const out: EndpointExample[] = [];
  for (const p of PROGRAMS)
    for (const mode of ["gauge", "calculator"] as const) {
      const path = `/${mode}/${p}`;
      const req = parseFeasimQuery(new URLSearchParams(EXAMPLES[path]), mode, [
        p,
      ]);
      out.push({
        path,
        title: `${PATHWAY_INFO[p].name}, ${mode}`,
        key: true,
        accepted: acceptedText(mode, [p]),
        response: { ...echo(req), ...runPathway(p, req) },
      });
    }
  for (const mode of ["gauge", "calculator"] as const) {
    const path = `/${mode}/compare`;
    const params = new URLSearchParams(EXAMPLES[path]);
    const programs = parsePrograms(params);
    const req = parseFeasimQuery(params, mode, programs, ["programs"]);
    out.push({
      path,
      title: `Several pathways, ${mode}`,
      key: true,
      accepted: acceptedText(mode, PROGRAMS, ["programs"]),
      response: {
        ...echo(req),
        programs,
        results: programs.map((x) => runPathway(x, req)),
      },
    });
  }
  out.push({
    path: "/defaults",
    title: "Default assumptions and lever catalog",
    key: false,
    accepted: "# optional\nprogram",
    response: defaultsResponse(new URLSearchParams(EXAMPLES["/defaults"])),
  });
  return out;
}

/** A request as a curl command, with the key header where one is needed. */
function curlFor(e: EndpointExample) {
  const url = `${process.env.AUTH_URL}/api/feasim${e.path}?${EXAMPLES[e.path]}`;
  return e.key
    ? `curl -H "Authorization: Bearer $UHERO_API_KEY" \\\n  "${url}"`
    : `curl "${url}"`;
}

function ExampleLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="mt-3 mb-1 text-[11px] font-medium tracking-wide text-stone-500 uppercase dark:text-stone-400">
      {children}
    </div>
  );
}

function EndpointDropdown({ e }: { e: EndpointExample }) {
  const json = JSON.stringify(e.response, null, 2);
  return (
    <details className="group my-2 rounded-lg border border-stone-200 dark:border-stone-700">
      <summary className="flex cursor-pointer flex-wrap items-baseline gap-2 px-3 py-2 select-none hover:bg-stone-50 dark:hover:bg-stone-800/50">
        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200">
          GET
        </span>
        <code className="text-sm font-semibold text-stone-900 dark:text-stone-100">
          /api/feasim{e.path}
        </code>
        <span className="text-sm text-stone-500 dark:text-stone-400">
          {e.title}
        </span>
      </summary>
      <div className="border-t border-stone-200 px-3 pb-1 dark:border-stone-700">
        <ExampleLabel>Request</ExampleLabel>
        <CopyBlock
          text={curlFor(e)}
          className="my-0 text-xs whitespace-pre-wrap"
        >
          {curlFor(e)}
        </CopyBlock>
        <ExampleLabel>Parameters</ExampleLabel>
        <CopyBlock
          text={e.accepted}
          className="my-0 text-xs whitespace-pre-wrap"
        >
          {e.accepted}
        </CopyBlock>
        <ExampleLabel>Response</ExampleLabel>
        <CopyBlock text={json} className="my-0 mb-2 text-xs">
          <div className="max-h-96 overflow-auto break-normal whitespace-pre">
            {json}
          </div>
        </CopyBlock>
      </div>
    </details>
  );
}

// ── small components ─────────────────────────────────────────────────

const CODE_CLASS =
  "rounded bg-stone-100 px-1 py-0.5 text-[0.85em] text-stone-800 dark:bg-stone-800 dark:text-stone-200";

function C({ children }: { children: React.ReactNode }) {
  return <code className={CODE_CLASS}>{children}</code>;
}

function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-10">
      <h2
        id={id}
        className="scroll-mt-20 text-2xl font-semibold text-stone-800 dark:text-stone-100"
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

function SubSection({
  id,
  title,
  children,
}: {
  id: string;
  title: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-8">
      <h3
        id={id}
        className="scroll-mt-20 font-mono text-lg font-semibold text-stone-800 dark:text-stone-100"
      >
        {title}
      </h3>
      {children}
    </section>
  );
}

function Table({
  head,
  children,
}: {
  head?: React.ReactNode[];
  children: React.ReactNode;
}) {
  return (
    <div className="my-4 overflow-x-auto rounded-lg border border-stone-200 dark:border-stone-700">
      <table className="w-full text-left text-sm">
        {head && (
          <thead className="bg-stone-50 text-stone-600 dark:bg-stone-800/50 dark:text-stone-300">
            <tr>
              {head.map((h, i) => (
                <th key={i} className="px-3 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody className="divide-y divide-stone-200 align-top text-stone-600 dark:divide-stone-700 dark:text-stone-300">
          {children}
        </tbody>
      </table>
    </div>
  );
}

/** A response's top-level fields: name and what it holds. */
function FieldTable({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <Table head={["Field", "Contains"]}>
      {rows.map(([name, d]) => (
        <tr key={name}>
          <td className="px-3 py-2 font-mono text-xs whitespace-nowrap text-stone-900 dark:text-stone-100">
            {name}
          </td>
          <td className="px-3 py-2">{d}</td>
        </tr>
      ))}
    </Table>
  );
}

function Collapsible({
  summary,
  children,
}: {
  summary: string;
  children: React.ReactNode;
}) {
  return (
    <details className="group my-4 rounded-lg border border-stone-200 dark:border-stone-700">
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-stone-700 select-none hover:bg-stone-50 dark:text-stone-200 dark:hover:bg-stone-800/50">
        {summary}
      </summary>
      <div className="border-t border-stone-200 px-3 py-3 dark:border-stone-700">
        {children}
      </div>
    </details>
  );
}

const GAUGE_TONE =
  "bg-ublue/10 text-ublue ring-1 ring-ublue/30 ring-inset dark:bg-ublue/30 dark:text-sky-100 dark:ring-ublue/70";

function MatrixCell({ value }: { value: Cell }) {
  if (value === "both")
    return (
      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
        ✓
      </span>
    );
  if (value === "gauge")
    return (
      <span
        className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${GAUGE_TONE}`}
      >
        gauge
      </span>
    );
  return <span className="text-stone-300 dark:text-stone-600">—</span>;
}

function MatrixRows({
  label,
  rows,
}: {
  label: string;
  rows: [string, Spec][];
}) {
  return (
    <>
      <tr className="bg-stone-50/60 dark:bg-stone-800/30">
        <td
          colSpan={PROGRAMS.length + 1}
          className="px-3 py-1.5 text-[11px] font-medium tracking-wide text-stone-500 uppercase dark:text-stone-400"
        >
          {label}
        </td>
      </tr>
      {rows.map(([name, spec]) => (
        <tr key={name}>
          <td className="px-3 py-1.5 font-mono text-xs whitespace-nowrap text-stone-900 dark:text-stone-100">
            {name}
          </td>
          {PROGRAMS.map((p) => (
            <td key={p} className="px-3 py-1.5 text-center">
              <MatrixCell value={cell(spec, p)} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

const ENDPOINTS: {
  path: string;
  does: string;
  accepts: React.ReactNode;
  returns: React.ReactNode;
  key: boolean;
}[] = [
  {
    path: "/gauge/{pathway}",
    does: "A real parcel under one pathway",
    accepts: "Lot, options and levers that pathway reads",
    returns: (
      <a className="underline" href="#resp-pathway">
        One result
      </a>
    ),
    key: true,
  },
  {
    path: "/calculator/{pathway}",
    does: "A hypothetical project under one pathway",
    accepts: "The same, minus gauge-only lot fields",
    returns: (
      <a className="underline" href="#resp-pathway">
        One result
      </a>
    ),
    key: true,
  },
  {
    path: "/gauge/compare",
    does: "A real parcel under several pathways",
    accepts: (
      <>
        <C>programs</C>, plus any input one of them reads
      </>
    ),
    returns: (
      <a className="underline" href="#resp-compare">
        A <C>results</C> array
      </a>
    ),
    key: true,
  },
  {
    path: "/calculator/compare",
    does: "A hypothetical project under several pathways",
    accepts: (
      <>
        <C>programs</C>, plus any input one of them reads
      </>
    ),
    returns: (
      <a className="underline" href="#resp-compare">
        A <C>results</C> array
      </a>
    ),
    key: true,
  },
  {
    path: "/defaults",
    does: "Default assumptions and the lever catalog",
    accepts: (
      <>
        <C>program</C> (optional)
      </>
    ),
    returns: (
      <a className="underline" href="#resp-defaults">
        Defaults and levers
      </a>
    ),
    key: false,
  },
];

// ── page ─────────────────────────────────────────────────────────────

export const metadata = {
  title: "feasim API",
  description:
    "REST API for UHERO's housing development feasibility model (@uhero/feasim).",
};

export default function FeasimApiPage() {
  const response = exampleResponse();
  const compare = exampleCompare();
  const error = exampleError();
  const examples = endpointExamples();

  return (
    <div className="flex flex-1 gap-8 p-4 pt-0">
      <article className="max-w-3xl min-w-0 flex-1">
        <h1 className="text-3xl font-bold text-stone-800 dark:text-stone-100">
          feasim API
        </h1>
        <P>
          GET endpoints for UHERO&apos;s development feasibility model,{" "}
          <a
            className="underline"
            href="https://github.com/UHERO/feasim"
            target="_blank"
            rel="noreferrer"
          >
            @uhero/feasim
          </a>{" "}
          v{FEASIM_VERSION}. Given a lot on Oʻahu and a policy pathway, the
          model works out what a developer could build and runs the pro forma —
          units, costs, rents, financing, returns, residual land value, ending
          with a strong / marginal / poor verdict.
        </P>

        <Section id="examples" title="Quick Start">
          <P>
            Each endpoint and its respective request and response structure.
            Each one lists the parameters it accepts, varied by pathway. For
            more:{" "}
            <a className="underline" href="#overview">
              API keys and rate limits
            </a>
            ,{" "}
            <a className="underline" href="#gauge-vs-calculator">
              gauge vs. calculator
            </a>
            ,{" "}
            <a className="underline" href="#accepts">
              parameters by pathway
            </a>
            ,{" "}
            <a className="underline" href="#responses">
              response fields
            </a>
            ,{" "}
            <a className="underline" href="#verdict">
              the verdict
            </a>{" "}
            and{" "}
            <a className="underline" href="#errors">
              errors
            </a>
            .
          </P>
          {examples.map((e) => (
            <EndpointDropdown key={e.path} e={e} />
          ))}
        </Section>

        <Section id="overview" title="Overview">
          <P>
            Every endpoint is a <strong>read-only GET</strong> with parameters
            in the query string. Endpoints that run the model require a{" "}
            <strong>UHERO API key</strong>, sent as{" "}
            <C>Authorization: Bearer &lt;key&gt;</C> and issued by UHERO on
            request to{" "}
            <a className="underline" href="mailto:wood2@hawaii.edu">
              wood2@hawaii.edu
            </a>
            .
          </P>
          <P>
            Each key may make{" "}
            <strong>{rateLimitPerMinute()} requests a minute</strong>. Responses
            carry <C>X-RateLimit-Remaining</C> and <C>X-RateLimit-Reset</C>{" "}
            (seconds); over the limit is a <C>429</C> with <C>Retry-After</C>.
            Responses can be cached for {CACHE_MAX_AGE / 60} minutes.
          </P>
          <P>
            The API runs <strong>one lot per request</strong> and has no batch
            endpoint. Each key allows {rateLimitPerMinute()} requests a minute,
            shared by everyone using a site, so anything that maps more than a
            few hundred parcels (especially if parameters change often) should
            install the{" "}
            <a
              className="underline"
              href={`https://www.npmjs.com/package/${MODEL.package}`}
            >
              {MODEL.package}
            </a>{" "}
            package (version {FEASIM_VERSION}) and run the model in the app
            instead.
          </P>

          <CodeBlock>{`curl -H "Authorization: Bearer $UHERO_API_KEY" \\\n  "${process.env.AUTH_URL}/api/feasim/gauge/bill6?${EXAMPLES["/gauge/bill6"]}"`}</CodeBlock>
        </Section>

        <Section id="gauge-vs-calculator" title="Gauge vs. Calculator">
          <P>
            <strong>Gauge</strong> answers{" "}
            <em>what could this real lot build?</em>, as the Simulator&apos;s
            Citywide View does. The pathway&apos;s rules apply as written, so
            Bill 7 is capped at {BILL7_MAX_HEIGHT} ft and a lot that
            doesn&apos;t qualify for TOD comes back <C>ineligible</C>.
          </P>
          <P>
            <strong>Calculator</strong> answers{" "}
            <em>how would this project perform?</em>, as the Simulator&apos;s
            Project View does. The height is used as given (Bill 7 can go past{" "}
            {BILL7_MAX_HEIGHT} ft). For TOD it assumes a fully urban site and,
            unless the request says otherwise,{" "}
            <C>tod_regime={CALCULATOR_TOD.tod_regime}</C>,{" "}
            <C>tier={CALCULATOR_TOD.tier}</C> and{" "}
            <C>tod_precinct={CALCULATOR_TOD.tod_precinct}</C>. No parking
            exemption applies.
          </P>
        </Section>

        <Section id="endpoints" title="Endpoints">
          <P>
            All paths are under <C>/api/feasim</C>. <C>{"{pathway}"}</C> is one
            of{" "}
            {PROGRAMS.map((p, i) => (
              <span key={p}>
                {i > 0 && ", "}
                <C>{p}</C>
              </span>
            ))}{" "}
            (case-insensitive).
          </P>
          <Table head={["Endpoint", "Runs", "Accepts", "Returns", "Key"]}>
            {ENDPOINTS.map((e) => (
              <tr key={e.path}>
                <td className="px-3 py-2 font-mono text-xs whitespace-nowrap text-stone-900 dark:text-stone-100">
                  {e.path}
                </td>
                <td className="px-3 py-2">{e.does}</td>
                <td className="px-3 py-2">{e.accepts}</td>
                <td className="px-3 py-2">{e.returns}</td>
                <td className="px-3 py-2">{e.key ? "Yes" : "No"}</td>
              </tr>
            ))}
          </Table>
          <Table head={["Pathway", "Name", "Models"]}>
            {PROGRAMS.map((p) => (
              <tr key={p}>
                <td className="px-3 py-2 font-mono text-xs font-semibold text-stone-900 dark:text-stone-100">
                  {p}
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {PATHWAY_INFO[p].name}
                </td>
                <td className="px-3 py-2 text-xs">{PATHWAY_INFO[p].about}</td>
              </tr>
            ))}
          </Table>
        </Section>

        <Section id="accepts" title="Parameters by Pathway">
          <P>
            Parameters only some pathways take. ✓ = gauge and calculator,{" "}
            <MatrixCell value="gauge" /> = gauge only, — = not accepted.
          </P>
          <Table head={["Parameter", ...PROGRAMS]}>
            <MatrixRows label="Lot & options" rows={RESTRICTED_LOT} />
            <MatrixRows label="Levers" rows={RESTRICTED_LEVERS} />
          </Table>
        </Section>

        <Section id="responses" title="Responses">
          <P>
            Every response is JSON. Values the model can&apos;t compute (an
            undefined IRR, say) are <C>null</C>.
          </P>

          <SubSection id="resp-pathway" title="/{mode}/{pathway}">
            <FieldTable
              rows={[
                [
                  "model",
                  <>
                    <C>package</C> and <C>version</C> of the model that ran
                  </>,
                ],
                [
                  "mode",
                  <>
                    <C>gauge</C> or <C>calculator</C>
                  </>,
                ],
                [
                  "parcel",
                  "The lot as the model ran it (e.g. the zone in its standard spelling)",
                ],
                [
                  "tier, density_bonus",
                  <>
                    The TOD options, or <C>null</C>
                  </>,
                ],
                ["program", "The pathway"],
                ["levers", "The levers from the request this pathway applied"],
                [
                  "envelope",
                  <>
                    The size limits used: <C>height_limit</C>, <C>max_far</C>,
                    and pathway-specific fields (for TOD, <C>status</C> says
                    whether the lot qualifies)
                  </>,
                ],
                [
                  "verdict",
                  <>
                    <C>overall</C> and each scored metric as strong / marginal /
                    poor, plus <C>rlv_ratio</C>; <C>null</C> where nothing is
                    built (see{" "}
                    <a className="underline" href="#verdict">
                      Verdict
                    </a>
                    )
                  </>,
                ],
                [
                  "result",
                  <>
                    All {RESULT_FIELD_COUNT} pro forma fields, or only those
                    named in <C>fields</C>
                  </>,
                ],
              ]}
            />
            <CodeBlock>{`GET /api/feasim${RESPONSE_EXAMPLE}\n\n${JSON.stringify(response, null, 2)}`}</CodeBlock>
            <Collapsible summary="Commonly used result fields">
              <Table>
                {Object.entries(KEY_RESULT_FIELDS).map(([k, d]) => (
                  <tr key={k}>
                    <td className="px-3 py-2 font-mono text-xs whitespace-nowrap">
                      {k}
                    </td>
                    <td className="px-3 py-2">{d}</td>
                  </tr>
                ))}
              </Table>
            </Collapsible>
          </SubSection>

          <SubSection id="resp-compare" title="/{mode}/compare">
            <P>
              The same <C>model</C>, <C>mode</C>, <C>parcel</C>, <C>tier</C> and{" "}
              <C>density_bonus</C>, then:
            </P>
            <FieldTable
              rows={[
                ["programs", "The pathways that ran, in order"],
                [
                  "results",
                  <>
                    One object per pathway with <C>program</C>, <C>levers</C>,{" "}
                    <C>envelope</C>, <C>verdict</C> and <C>result</C>, as above
                  </>,
                ],
              ]}
            />
            <Collapsible summary="Example compare response">
              <CodeBlock>{`GET /api/feasim${COMPARE_EXAMPLE}\n\n${JSON.stringify(compare, null, 2)}`}</CodeBlock>
            </Collapsible>
            <P>
              Under TOD, leave results whose <C>envelope.status</C> is{" "}
              {NO_VERDICT_STATUSES.map((st, i) => (
                <span key={st}>
                  {i > 0 && " or "}
                  <C>{st}</C>
                </span>
              ))}{" "}
              out of totals.
            </P>
          </SubSection>

          <SubSection id="resp-defaults" title="/defaults">
            <P>
              No key needed; cacheable by anyone.{" "}
              <a
                className="underline"
                href={`/api/feasim/defaults?${EXAMPLES["/defaults"]}`}
              >
                Try it
              </a>
              .
            </P>
            <FieldTable
              rows={[
                ["model", "The model version"],
                ["programs", "Every pathway id"],
                [
                  "tod_tiers",
                  <>
                    The values <C>tier</C> takes
                  </>,
                ],
                [
                  "defaults",
                  <>
                    Each pathway&apos;s default inputs, keyed by pathway (only
                    the one asked for with <C>program</C>)
                  </>,
                ],
                [
                  "levers",
                  "The lever catalog: type, range, description and pathways of each",
                ],
              ]}
            />
          </SubSection>
        </Section>

        <Section id="verdict" title="Verdict">
          <P>{VERDICT_BANDS.length} metrics are scored:</P>
          <Table head={["Metric", "Scored"]}>
            {VERDICT_BANDS.map((b) => (
              <tr key={b.metric}>
                <td className="px-3 py-2 font-mono text-xs">{b.metric}</td>
                <td className="px-3 py-2">{b.description}</td>
              </tr>
            ))}
          </Table>
          <P>
            <C>overall</C> is {OVERALL_RULE_TEXT}.
          </P>
          <P>
            Where nothing is built, <C>verdict</C> is <C>null</C> rather than a
            score of zeros:
          </P>
          <ul className="mt-2 list-disc space-y-1 pl-6 text-stone-600 dark:text-stone-300">
            {NO_VERDICT_STATUSES.map((st) => (
              <li key={st}>
                <C>{st}</C>: {ENVELOPE_STATUS_INFO[st].description}
              </li>
            ))}
          </ul>
        </Section>

        <Section id="errors" title="Errors">
          <Table head={["Status", "When"]}>
            {(
              [
                ["400", "Any parameter problem; every problem is listed"],
                ["401", "Missing or unknown API key"],
                ["404", "Unknown pathway"],
                [
                  "429",
                  <>
                    Rate limit exceeded; see <C>Retry-After</C>
                  </>,
                ],
              ] as [string, React.ReactNode][]
            ).map(([code, when]) => (
              <tr key={code}>
                <td className="px-3 py-2 font-mono text-xs">{code}</td>
                <td className="px-3 py-2">{when}</td>
              </tr>
            ))}
          </Table>
          <P>
            Errors have the shape <C>{"{ error, issues: string[] }"}</C>:
          </P>
          <CodeBlock>{`GET /api/feasim${ERROR_EXAMPLE}\n\n${JSON.stringify(error, null, 2)}`}</CodeBlock>
        </Section>

        <Section id="versioning" title="Versioning">
          <P>
            Model updates change results even when the API doesn&apos;t: a new
            fee or rule moves the numbers. Every response reports{" "}
            <C>model.version</C>; the API is pinned to v{FEASIM_VERSION}. The{" "}
            <a
              className="underline"
              href="https://github.com/UHERO/feasim/blob/main/CHANGELOG.md"
              target="_blank"
              rel="noreferrer"
            >
              changelog
            </a>{" "}
            and the{" "}
            <a
              className="underline"
              href="https://github.com/UHERO/feasim/blob/main/docs/README.md"
              target="_blank"
              rel="noreferrer"
            >
              model documentation
            </a>{" "}
            describe how each pathway is modeled.
          </P>
        </Section>
      </article>

      <aside className="hidden w-56 shrink-0 lg:block">
        <div className="sticky top-20">
          <TableOfContents items={tocItems} />
        </div>
      </aside>
    </div>
  );
}
