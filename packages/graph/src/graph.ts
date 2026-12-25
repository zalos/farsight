/**
 * The Semantic Graph — the single contract every language adapter emits into
 * and every GUI lens reads from. See docs/ARCHITECTURE.md.
 */

export type NodeKind =
  | 'repo'
  | 'module'
  | 'file'
  | 'class'
  | 'function'
  | 'component' // UI component (React etc.)
  | 'page' // application/UI route (React Router, Angular routes…)
  | 'route' // HTTP endpoint
  | 'table' // database table / model
  | 'queue' // message topic / queue
  | 'rule' // validation rule / schema
  | 'guard' // auth / permission check
  | 'flag' // feature flag
  | 'external' // third-party service (an HTTP call to another host)
  | 'api' // an API surface: one OpenAPI/Swagger document (contains its route nodes)
  | 'design' // a design source: one screens manifest / Figma file (contains its screen nodes)
  | 'flow' // a named user flow from a design manifest: an ordered set of screens — a feature, and a journey entry
  | 'test' // one test case (it/test), or a synthetic run-level node for a report with no per-test attribution
  | 'work' // a work item from a tracker (Jira issue, Azure DevOps work item) — id work::<sourceId>::<key>, no loc
  | 'package' // a dependency: a third-party package or a workspace library — id `${repo}::package::${name}`, no loc (see PackageRef)
  | 'doc' // a markdown document inside the source that something cites — id `${repo}::doc::${path}`, no loc (see DocRef)
  | 'unknown'; // the "?" stub: a call the graph could not resolve to any indexed source

export type EdgeKind =
  | 'contains'
  | 'imports'
  | 'calls'
  | 'references' // a known function used as a value, with no execution implied
  | 'renders'
  | 'http' // client call site -> route (possibly cross-repo)
  | 'publishes'
  | 'consumes'
  | 'reads'
  | 'writes'
  | 'validates'
  | 'guards'
  | 'covers' // a test -> what it verifies; meta.evidence says declared | static | observed
  | 'tracks' // a work item -> what it is about; meta.via says declared | commit | branch | url
  | 'cites'; // a node -> a `doc` node it cites (a flow's docs, an ADR named in a sentence); meta.via says docs | text

/** Source location — powers IDE deep links (vscode://file/...). */
export interface Loc {
  repo: string;
  path: string;
  line: number;
  col?: number;
  /** Last line of the declaration's span (`line(node.end)`) — lets consumers slice whole bodies, not snippets. */
  endLine?: number;
}

/** One selectable arm of a branch point. */
export interface BranchArm {
  /** 'then' | 'else' | "case 'x'" | 'default' | 'try' | 'catch' | 'taken' */
  label: string;
  /** Condition that selects this arm: "speed >= 98", "!(speed >= 98)", "no exception thrown". */
  requires: string;
  /** First line of the arm's span (1-based, inclusive). */
  line: number;
  /** Last line of the arm's span. */
  endLine: number;
  /** Plain-language label for this arm, from a `// @business …` comment directive. */
  business?: string;
}

/** A decision point inside a function/component/route body. Static conditions only — what must hold, not what happened. */
export interface BranchPoint {
  kind: 'if' | 'switch' | 'ternary' | 'logical' | 'catch';
  /** Line of the test / discriminant / `try`. */
  line: number;
  /** Source text of the test, whitespace-collapsed, ≤120 chars. */
  condition: string;
  /** Some arm ends in return/throw — guard-clause shape. */
  exits?: true;
  /** Plain-language label for this fork, from a `// @business …` comment directive. */
  business?: string;
  arms: BranchArm[];
}

// ── API contracts: what a spec (OpenAPI/Swagger) declares about a route ──
// A spec is documentation about HTTP endpoints, so it augments the same
// `route` node ids the code adapters emit (docs augment, never replace).
// `status` says which evidence exists; `drift` is computed once by
// core/openapi.ts reconcile() and stored so every consumer shows one truth.

export type DriftKind =
  | 'spec-only' //                declared in the spec, no implementation found
  | 'code-only' //                implemented, missing from the spec (only stamped when the repo has a spec)
  | 'security-missing-in-code' // spec requires security; no guard on the route
  | 'security-missing-in-spec' // route is guarded; spec declares no security (only when the spec uses security at all)
  | 'security-mismatch' //        both sides gate it, but the scopes the spec names are not the ones the code enforces
  | 'deprecated-in-spec-only' //  spec marks it deprecated; code carries no deprecated tag
  | 'body-undeclared' //          code validates a request body the spec does not describe
  | 'body-unvalidated' //         spec requires a body; no validation rule is attached to the route
  | 'security-declared-only'; //  farsight.config.json declares a gate on the route; the code enforces none the parser can see

export interface ContractParam {
  name: string;
  in: 'path' | 'query' | 'header' | 'cookie';
  required?: boolean;
  type?: string;
  description?: string;
}

export interface OperationContract {
  /** both = declared + implemented · spec-only = declared, no implementation in a repo that has code · code-only = implemented, missing from the repo's spec · declared = from a spec-only source (no code to compare — not a gap) */
  status: 'both' | 'spec-only' | 'code-only' | 'declared';
  /** owning `api` node id (or the implied surface id `<repo>::api::implemented`) */
  apiId: string;
  /** where the operation sits in the spec file — powers the ⧉ deep link into the spec */
  spec?: { path: string; line?: number; operationId?: string };
  summary?: string;
  description?: string;
  deprecated?: boolean;
  tags?: string[];
  params?: ContractParam[];
  requestBody?: { contentType?: string; schema?: string; required?: boolean; fields?: string[] };
  responses?: { status: string; description?: string; schema?: string }[];
  /** flattened security requirements: "bearer", "oauth2: billing:write" */
  security?: string[];
  /** server base paths the spec prefixes (`/v1`) — lets consumers match `fetch('/v1/x')` to `/x` */
  servers?: string[];
  /** operation-level `x-*` extensions, verbatim (`x-phase: 2`, `x-internal: true`) — scalars are mirrored as tags (`phase:2`, `internal`) */
  extensions?: Record<string, unknown>;
  drift?: { kind: DriftKind; message: string }[];
}

/** A harvested reference that is a link, not prose: `@see <url>`, `@design <url|id>`. Prose stays in `docs`. */
export interface NodeLink {
  /** doc = a repo-relative document (`ref`), opened with the ⧉ editor link like a source line */
  kind: 'see' | 'design' | 'doc';
  url?: string;
  /** a non-URL target: a symbol, a design id ("SCR-07"), a repo-relative doc path */
  ref?: string;
  /** the H1 of a repo-relative doc, read at ingest — the anchor's human title */
  title?: string;
}

/**
 * page/component nodes: where this screen was designed and how the design and
 * the code relate. From a `@design` annotation or a design manifest source.
 * Never carries image bytes — an `image` is a reference the server resolves.
 */
export interface DesignRef {
  /** both = designed + built · design-only = designed, not built · code-only = built, no design row (only when a manifest exists) */
  status: 'both' | 'design-only' | 'code-only';
  origin: 'annotation' | 'manifest';
  /** owning `design` node id (the manifest / Figma file) — absent for a bare @design annotation */
  designId?: string;
  /** stable id the docs use ("SCR-07") */
  id?: string;
  name?: string;
  /** Figma node id ("26-9") */
  nodeId?: string;
  url?: string;
  /** a repo-relative image, or a Figma render the server caches — resolved by /api/design/image, never inlined */
  image?: { kind: 'file' | 'figma'; path?: string };
  /** design-side last-modified; `freshness` says where it came from */
  lastModified?: string;
  freshness?: 'figma' | 'manifest';
  /** operationIds the design says this screen uses */
  operations?: string[];
  phase?: string;
  /** flow nodes only: the flows this one requires first / leads to next (manifest flow ids) — linked journeys */
  requires?: string[];
  leadsTo?: string[];
  /**
   * flow nodes: who the flow is for (one persona or several); screen nodes: the persona the manifest's screen row
   * names (`screens[].persona`), which places the screen in that person's lane whatever its journey says
   */
  persona?: string | string[];
  /** flow nodes only: who answers for it (absent prints as an absence word) */
  owner?: string;
  /** flow nodes only: the group the manifest puts it in under its persona(s), and its order there (journey-organisation-and-config-files.md §4.1) */
  group?: string;
  order?: number;
  /** flow nodes only: where the flow sits in its manifest's `flows[]` (0-based) — the author's order, which ties and absent `order`s fall back to */
  position?: number;
  /**
   * screen nodes only: the numbered steps its spec and tests name (`SCR-07.2`). A step with `by` is done outside
   * the code — by a person, a partner or another system (`who`, `where` in the team's words) — a declared build
   * state of its own, never a gate and never a verdict (`offPlatformSteps` in core decisions.ts)
   */
  steps?: DesignStep[];
  /** design nodes only: the product surfaces the manifest scopes, drawn or not */
  surfaces?: { id: string; name: string; status?: 'built' | 'partly built' | 'not started'; description?: string }[];
  drift?: { kind: DesignDriftKind; message: string }[];
}

/** One numbered step of a designed screen (`SCR-07.2`), as the manifest writes it. */
export interface DesignStep {
  id: string;
  name: string;
  operation?: string;
  /** done outside the code: by a person, a partner, or another system — absent: the code is meant to do it */
  by?: 'person' | 'partner' | 'external';
  /** who does it, in the team's words, or a persona id or a party external's name */
  who?: string;
  /** where it happens, in the team's words (*by email*, *in the ERP*) */
  where?: string;
}

/**
 * `doc` nodes only: a markdown document inside the source that a flow, a decision or a sentence cites — read once
 * at ingest. `quote` is the document's first paragraph **verbatim** (cut at a word near 400 characters, never
 * reworded); nothing is summarised and nothing is generated.
 */
export interface DocRef {
  /** source-relative path */
  path: string;
  /** the first `#` heading, as written */
  title?: string;
  /** the first paragraph after the heading, verbatim, at most ~400 characters (`cut` says when it was cut) */
  quote?: string;
  cut?: true;
  /** a `Status:` line, when the document has one (an ADR's *Accepted 2026-07-06*), as written */
  status?: string;
}

/**
 * A decision a source declares (`screens.json → decisions[]`, overridden by `farsight.config.json → decisions[]`
 * field by field): the team's own words for a choice it made or left open. Joined to the code by `DECISION(<id>)`
 * comments. A declaration, printed as one — never an evidence class, never an absence word.
 */
export interface DecisionDecl {
  id: string;
  title: string;
  state: 'open' | 'decided';
  /** `YYYY-MM-DD`, when `state` is decided */
  decided?: string;
  owner?: string;
  /** the team's words, quoted as written */
  summary?: string;
  /** a source-relative document, optionally `#anchor` */
  doc?: string;
  /** node ids or design screen ids the decision bears on */
  affects?: string[];
}

/** One place the code names a decision: a `DECISION(<id>)` comment, on or above the node it sits in. */
export interface DecisionSite {
  path: string;
  line: number;
  /** the node the comment sits on or in; absent for a module-level comment (`symbol` names what is under it) */
  nodeId?: string;
  /** the declaration under a comment that is not a node — a module-level flag constant's name */
  symbol?: string;
  /** the rest of the comment line after the id, as written */
  text?: string;
}

/** One decision of a source as folded at ingest: the declaration (when there is one) and where the code names it. */
export interface DecisionRow {
  id: string;
  title?: string;
  state?: 'open' | 'decided';
  decided?: string;
  owner?: string;
  summary?: string;
  doc?: string;
  affects?: string[];
  /** declared by a manifest or the config (`from`); false = the code names it and nothing declares it */
  declared: boolean;
  from?: string;
  /** the code's `DECISION(<id>)` comments */
  sites: DecisionSite[];
  /** node ids the decision bears on: each site's node, and every `affects` entry that resolved */
  nodes: string[];
  /** the `doc` read at ingest: its `doc` node id, title and first paragraph (verbatim) */
  docRef?: { nodeId: string; path: string; anchor?: string; title?: string; quote?: string; cut?: true };
}

/** `GraphFragment.meta.decisions`: every decision a source declares or its code names, and the notes. */
export interface DecisionsMeta {
  decisions: DecisionRow[];
  /** one sentence per thing set aside: an id declared twice with different titles, an id in code nothing declares, an affects entry that resolved to nothing */
  notes: string[];
}

export type DesignDriftKind =
  | 'design-only' //            designed, no page/component at that route
  | 'code-only' //              page exists, no design row (manifest present)
  | 'operation-not-in-spec' //  manifest names an operationId no contract declares
  | 'operation-unreached' //    built page never reaches an operation the design says it uses
  | 'operation-undeclared' //   built page calls an operation the design does not list
  | 'screen-unknown' //         a flow names a screen id the manifest does not define
  | 'flow-unknown'; //          a flow's requires/leadsTo names a flow id the manifest does not define

// ── tests: what verifies this, and how do we know ──────────────────────────
// docs/proposals/tests-surface.md §3.1. A `test` node is one test case; a
// `covers` edge says what it verifies and carries its evidence class. Claims
// (@covers) are never rendered as observations (a coverage report).
//
// Documented `meta` keys on a `covers` edge (GraphEdge.meta, untyped by design):
//   evidence : 'declared' | 'static' | 'observed'  — frozen; the printed word for `static` is *reached*
//   inactive : true                                — the case is .skip/.todo; the edge lifts no chip
//   match    : 'name+line' | 'name' | 'line±1'     — observed edges: how the coverage hit met the node
//   signal · helper · line · hits                  — how a static/observed edge was found

/** Shared literal type also keeps recursive test-run schema generation unambiguous. */
export type TestRunStatus = 'passed' | 'failed' | 'skipped' | 'flaky' | 'unknown';

/** What one test run said about one test — joined to the graph by node id + a source digest. */
export interface TestRun {
  /** report file digest or the reporter's run id */
  id: string;
  /** ISO timestamp the report recorded */
  at: string;
  /** `flaky` = the reporter retried and the case ended green; it is not `passed` and never prints as one */
  status: TestRunStatus;
  durationMs?: number;
  /** retries the reporter recorded (Playwright: results.length - 1) */
  retries?: number;
  /** the Playwright / Nx project this run belongs to — one TestRun per project */
  project?: string;
  /** how the report row was joined to the node: an exact full name, or a `.each` template turned into a pattern */
  join?: 'exact' | 'each-template';
  /** `.each` only: how many expanded rows this template joined */
  rows?: number;
  /** the repo content digest (or legacy sourceHash) at run time, when the reporter recorded one */
  sourceDigest?: string;
  /**
   * unchanged = a recorded sourceDigest equals the fragment's · changed = it differs ·
   * unknown = no digest was recorded. A file mtime alone never proves freshness
   * (swarm review 2026-09-14 §3-C.1), so `unknown` is the honest default.
   */
  freshness: 'unchanged' | 'changed' | 'unknown';
  /** freshness === 'changed' — the source moved after the run. `unknown` is not stale and not fresh. */
  stale: boolean;
  /**
   * `changed` only: **what** moved. `commit` = the checkout is on a different
   * commit than the one the run saw · `working-tree` = the same commit, and the
   * files differ — the working tree differs from HEAD (uncommitted edits at the
   * run or now), which no commit list will show. Decided from the commit the
   * stamp recorded when it has one, otherwise from HEAD's commit time against the
   * run's time (a HEAD committed before the run was already checked out).
   * Absent when git could not be asked. The Tests and Changes surfaces say the
   * same thing from it (story swarm 2026-09-25: *the code changed after this
   * run* beside a Changes spine at one commit for 27 syncs).
   */
  changedBy?: 'commit' | 'working-tree';
  /** the commit the report's stamp recorded (`farsight.commit`), when it recorded one */
  commit?: string;
  /** repo-relative path to the html/json report for the ⧉ link */
  report?: string;
  /**
   * A skipped row only: the reason the case's own skip condition wrote (Playwright's `skip` / `fixme` annotation,
   * a reporter's skip message) — *the ops console is designed for desktop*. Quoted, never paraphrased.
   */
  reason?: string;
  /**
   * The fold only (`foldRuns`), when more than one project ran the case: each project's own status and, for a skip,
   * its reason — so *passed* on a case skipped on one project by its own condition still says where it did not run.
   */
  projects?: TestRunProject[];
}

/** One project's run of a case, as the fold keeps it. */
export interface TestRunProject {
  project: string;
  status: TestRunStatus;
  reason?: string;
}

/** `test` nodes only: what kind of test this is and where it sits — like `contract` on a route. */
export interface TestRef {
  level: 'unit' | 'integration' | 'e2e';
  runner: 'vitest' | 'jest' | 'node:test' | 'playwright' | 'cypress' | 'junit' | 'other';
  /** describe path, outermost first */
  suite: string[];
  /** Playwright project / Nx project */
  project?: string;
  /** repo-relative spec path (loc.path is the same; kept for grouping) */
  file: string;
  /** raw @covers values as written, resolved or not */
  declares?: string[];
  /** @covers values nothing in the graph matched — drawn as orphans, never silently dropped */
  unresolved?: string[];
  /** true for the synthetic run-level node a report with no per-test attribution hangs off */
  runLevel?: boolean;
  /** last observed run, joined by test id */
  run?: TestRun;
  /** every run seen for this case, one per project; `run` stays and is the fold — older consumers keep working */
  runs?: TestRun[];
  /** .skip / .todo: the case exists, its static edges carry `meta.inactive` and lift no chip */
  inactive?: boolean;
  /** run-level nodes only: the repo-relative files the coverage report contains (hit or not) — the whole-scope exactness rule reads it */
  files?: string[];
}

/** What was read to produce the `covers` edges of a fragment — printed next to freshness. */
export interface TestsMeta {
  /** spec files claimed as tests */
  files: number;
  /** test cases extracted */
  cases: number;
  /** covers edges by evidence class */
  edges: { declared: number; static: number; observed: number };
  /** test cases a results report was joined to (status/duration on the node) */
  runs: number;
  /**
   * One entry per matched report file, plus (from the named-gaps pass) one per configured
   * glob that matched nothing. `glob`/`matched`/`reason` and the join counts are optional
   * because a graph written by an older build has neither.
   */
  reports: {
    kind: 'results' | 'coverage';
    runner: string;
    level: string;
    freshness: TestRun['freshness'];
    /** absent on a glob that matched no file */
    path?: string;
    /** the configured glob this entry came from */
    glob?: string;
    /** how many files that glob matched */
    matched?: number;
    /** why this entry reads the way it does */
    reason?: 'ok' | 'no-match' | 'unreadable' | 'empty' | 'no-digest' | 'digest-changed';
    /** `digest-changed` only: a new commit, or the same commit with a working tree that differs (`TestRun.changedBy`) */
    changedBy?: 'commit' | 'working-tree';
    /** the commit the report's stamp recorded (`farsight.commit`), when it recorded one — the run's side of the freshness sentence */
    commit?: string;
    mtime?: string;
    runId?: string;
    /** results reports: test cases this report was joined to */
    joined?: number;
    /** results reports: rows the report itself carried */
    rows?: number;
    /**
     * results reports: rows that reached no test node at all — the run saw a case
     * this graph does not index. `rows - joined` cannot answer it (one row may join
     * several nodes, and the rows of one `.each` template fold into a single run),
     * so the count is recorded on its own. Absent on a graph written before this.
     */
    unjoined?: number;
    /** coverage reports: observed covers edges this report produced */
    edges?: number;
    /** `.each` templates joined / left unjoined by this report */
    eachJoined?: number;
    eachUnjoined?: number;
  }[];
  /**
   * Structured, ordered and uncapped — every blind spot as data, so a consumer can
   * name the glob and the paths instead of re-parsing a sentence. Optional: an
   * older graph has only `blindSpots`.
   */
  gaps?: {
    kind:
      | 'missing-artefact'
      | 'unreadable'
      | 'empty'
      | 'unresolved-claim'
      | 'unjoined-each'
      | 'no-digest'
      | 'digest-changed'
      | 'no-config';
    level?: string;
    reportKind?: 'results' | 'coverage';
    glob?: string;
    paths: string[];
    /** the sentence `blindSpots` carries for this gap */
    text: string;
  }[];
  /** one honest sentence per gap — "No unit coverage report found; declared and static evidence only" */
  blindSpots: string[];
  /** the content digest the fragment was ingested at — what a stamped report must equal */
  sourceDigest?: string;
  /**
   * HEAD when this read compared a stamped report with the code — the code's side of
   * every freshness sentence (core `freshness.ts`). Absent when no report recorded a
   * digest, or git could not be asked.
   */
  head?: { sha: string; at?: string };
}

/**
 * `external` nodes only: which third-party system this is and how we knew it.
 * Three sources, one node (the clarity-phase plan §1):
 * an SDK specifier the parser recognises, a non-literal `fetch` behind a constant
 * host, or a `farsight.config.json → externals` declaration.
 */
export type ExternalKind = 'erp' | 'ocr' | 'files' | 'email' | 'queue' | 'db' | 'http' | 'party';

export interface ExternalRef {
  kind: ExternalKind;
  /** how this external was known: the SDK specifier, the host constant, or farsight.config.json */
  source: 'sdk' | 'host' | 'config';
  /** the client class the edges come through (BcClient · AzureDocumentIntelligenceProvider · AzureBlobFileStore) */
  via?: string;
  /** the package specifier (sdk) or the constant's name (host) */
  ref?: string;
  /**
   * this external is used as a data store — the app reads from it and writes to it, so a journey
   * draws it like a record. Default from the kind (`erp` · `db` · `files` are stores; `ocr` · `http`
   * are not; `email` · `queue` are messages), overridden by `farsight.config.json → externals[].store`.
   */
  store?: true;
  /**
   * `kind: 'party'` only — a counterparty the app hands work to outside its code (a payment partner, the client):
   * declared in `farsight.config.json → externals[]` with no `import`, so no code reaches it. `role` is the team's
   * words for what it does; `persona` a declared persona id it is (the client who also uses a portal).
   */
  role?: string;
  persona?: string;
}

/** The kinds of data store a record (or a store-like external) lives in. */
export type StoreKind = 'sql' | 'document' | 'files' | 'erp' | 'other';
/** A database engine, when the code or the config names one. */
export type StoreEngine = 'postgres' | 'mysql' | 'sqlite' | 'mssql' | 'mongodb';
/**
 * How a store was known — code first, config last; the first rule that applies wins and nothing is guessed
 * (docs/proposals/data-stores.md §3.1):
 * - `factory`    — the table was declared with an engine-specific factory (`pgTable` · `mysqlTable` · `sqliteTable`)
 * - `sdk`        — exactly one SQL driver package is imported anywhere in the repo (`pg`, `mysql2`, …); two different
 *                  drivers name nothing
 * - `datasource` — a `schema.prisma` `datasource { provider = … }` block
 * - `jpa`        — Java: `spring.datasource.url` in `application.properties` / `.yml`, engine from the jdbc prefix
 * - `config`     — `farsight.config.json → stores[]` (tables the code left unnamed) or a store-like `externals[]` entry
 */
export type StoreVia = 'factory' | 'sdk' | 'datasource' | 'jpa' | 'config';

/** `table` nodes, and `external` nodes that are stores: which data store this lives in and how we know. */
export interface StoreRef {
  /** the store's name in words: 'Postgres', 'Business Central', 'Azure Blob Storage' — a product name or a config word */
  name: string;
  kind: StoreKind;
  engine?: StoreEngine;
  via: StoreVia;
  /** what the rule read: 'pgTable' · 'pg' · 'schema.prisma' · 'spring.datasource.url' · the config entry */
  ref?: string;
}

// ── stories: a component shown on its own (docs/ARCHITECTURE.md ADR 9) ─────
// A story file is code — `*.stories.*` in Component Story Format — so the
// stories pass reads it at ingest and puts each story on the component node it
// renders, whether or not any Storybook runs. A running Storybook is only the
// renderer: the server probes its `/index.json` and maps entries onto the same
// ids. Stories are an attribute of the component, not nodes of their own: a
// story has no behaviour a journey, an impact walk or a coverage denominator
// would read, and it is always about exactly one component.

/** One story (CSF named export) of a component. */
export interface StoryRef {
  /** the Storybook story id, computed the way Storybook computes it: sanitize(title) + '--' + sanitize(name from export) */
  id: string;
  /** the name a person reads: the story's `name:`, else the export name in start case ("As Link") */
  name: string;
  /** the story's `title:` (`Primitives/Button`), or the auto-title Storybook derives from the path */
  title?: string;
  /** 'meta' = written in the file's default export; 'auto' = derived from the path the way Storybook would */
  titleFrom?: 'meta' | 'auto';
  /** the CSF export name ("AsLink") */
  exportName: string;
  /** repo-relative story file */
  file: string;
  line: number;
  /** the JSDoc above the story export — what the author says this story shows */
  docs?: string;
  /** repo-relative config dir of the Storybook whose stories globs collect this file; absent when none does */
  storybook?: string;
}

/** One Storybook a repo carries: where its config lives, and where it runs when it runs. Farsight never starts it. */
export interface StorybookRef {
  /** repo-relative `.storybook` directory */
  configDir: string;
  /** repo-relative directory Storybook resolves `importPath`/`componentPath` against (default: the config dir's parent) */
  root: string;
  /** where it is served when it runs — absent when nothing said and nothing could be read */
  url?: string;
  /** config = farsight.config.json · script = a port read from project.json/package.json · default = Storybook's own default port */
  urlFrom?: 'config' | 'script' | 'default';
  /** the command that starts it, for the not-running sentence */
  command?: string;
  /** a display name */
  name?: string;
  /** config = declared in farsight.config.json · discovered = a `.storybook/main.*` found in the repo */
  source: 'config' | 'discovered';
  /** the `stories` globs its main file declares, relative to the config dir, as written */
  globs?: string[];
}

/** What the stories pass read, per repo — printed next to the stories themselves. */
export interface StoriesMeta {
  storybooks: StorybookRef[];
  /** story files read */
  files: number;
  /** stories put on a component node */
  stories: number;
  /** components that carry at least one story */
  components: number;
  /** story files whose stories reached no node — kept, never dropped, so a reader can fix the name */
  unresolved: {
    file: string;
    reason: 'no-component' | 'component-unresolved' | 'unparsed';
    component?: string;
    stories: number;
  }[];
}

/** What the store pass read, per repo (parsers/src/stores.ts) — the evidence behind each table's `store`, and what named nothing. */
export interface StoresMeta {
  /** SQL driver packages the code imports, with how many files import each — the `sdk` rule's evidence */
  drivers?: { spec: string; files: number }[];
  /** how many table nodes got a store from each rule */
  named?: Partial<Record<StoreVia, number>>;
  /** table nodes no rule named a store for */
  unnamed?: number;
  /** one sentence per rule that read something and named nothing on purpose (two drivers, an env() provider…) */
  notes?: string[];
}

/**
 * A route declaration the TS/JS adapter recognised and did not turn into a route, or a declared
 * entry point that disagrees with the decorators beside it — named, never guessed
 * (code-parser/src/nest.ts). `non-literal-path`: a `@Controller` / `@Get` path from a constant or a
 * template with a hole; `all-verb`: `@All`; `global-prefix` / `versioning` / `router-module`: a prefix
 * or version the app applies at boot that the recorded routes do not carry; `entrypoint-mismatch`:
 * an `@entrypoint http:VERB /path` naming a route the decorators do not (the decorators win).
 */
export interface RouteGap {
  kind:
    | 'non-literal-path'
    | 'all-verb'
    | 'global-prefix'
    | 'router-module'
    | 'versioning'
    | 'entrypoint-mismatch'
    | 'delegate-unmatched';
  /** repo-relative file of the decorator or call */
  path: string;
  line: number;
  /** the declaration it is about: `OrdersController.approveOrder`, or the call (`app.setGlobalPrefix`) */
  name: string;
  /** one sentence saying what was not read and what the recorded routes therefore lack */
  text: string;
}

/** What the route readers set aside, per repo — present only when something was. */
export interface RoutesMeta {
  gaps: RouteGap[];
}

/** One OpenAPI document, whether applied or awaiting registration. */
export interface OpenApiDocument {
  path: string;
  title: string;
  version: string;
  operations: number;
  origin: 'file' | 'config' | 'settings';
}

/** OpenAPI documents read for one source. Candidates never add routes or contracts. */
export interface OpenApiMeta {
  applied: OpenApiDocument[];
  candidates: OpenApiDocument[];
}

/** One rule's bounded run. Counts describe distinct graph additions, not repeated matches. */
export interface PatternRuleReport {
  id: string;
  file: string;
  matched: number;
  nodes: number;
  edges: number;
  unresolved: { path: string; line: number; capture: string }[];
  skipped: { path: string; reason: string }[];
  /** Unresolved references beyond the retained detail cap; absent means zero. */
  unresolvedOmitted?: number;
  /** Skipped inputs beyond the retained detail cap; absent means zero. */
  skippedOmitted?: number;
}

/** Pattern evidence retained once per source, without every match's captures or text. */
export interface PatternsMeta {
  rules: PatternRuleReport[];
}

// ── dependencies: packages as nodes (docs/proposals/dependencies-and-nx.md §2.1) ──
// A `package` node is one dependency of one source: a third-party package (`zod`, `@scope/pkg`)
// or a workspace library a path alias / workspace package name resolves to. The edges into it are
// `imports` edges: one from the importing file's `module` node (`${repo}::module::${path}`, the
// *where it is included* fact) and one from each function/component whose body uses an imported
// binding (the fact an impact walk needs to reach journeys).
//
// Documented `meta` keys on an `imports` edge into a package (GraphEdge.meta, untyped by design):
//   specifier : the text the code wrote (`lodash/fp`)        line : the import's line in the importer's file
//   subpath   : what follows the package name (`fp`)          names : the imported names, comma-joined
//   typeOnly  : `import type` — erased at build               form : 'import' | 'reexport' | 'require' | 'dynamic'
//   use       : true on a function → package edge (the line is then the first use in the body)

/** Where a dependency is declared: one `package.json` and the range it writes. */
export interface PackageDeclaration {
  /** repo-relative path of the package.json */
  path: string;
  /** the range as written (`^3.23.8`, `workspace:*`) */
  range: string;
  field: 'dependencies' | 'devDependencies' | 'peerDependencies' | 'optionalDependencies';
}

/** package nodes: which dependency this is and where it is declared. */
export interface PackageRef {
  /** workspace = resolved to a directory inside the indexed source (a path alias or a workspace package name) */
  scope: 'third-party' | 'workspace';
  /** the declared range — when every declaration agrees; else the one nearest the source root (`declarations` keeps all) */
  version?: string;
  /** the package.json paths that declare it, repo-relative, sorted */
  declaredIn?: string[];
  /** declared only in devDependencies */
  dev?: true;
  /** workspace: the project (or workspace package name) it resolves to */
  project?: string;
  /** workspace: the repo-relative directory it resolves to */
  root?: string;
  /** every declaration, so two package.json files that disagree both stay visible */
  declarations?: PackageDeclaration[];
  /** this package is also a configured SDK external: the `external` node it names (the external keeps its node) */
  externalId?: string;
  /** one sentence when something about it is missing: imported but declared in no package.json above the importer */
  note?: string;
}

/** Fragment meta: what the import pass read and set aside on purpose. */
export interface PackagesMeta {
  /** Node built-ins the code imports (`node:fs`, `path`), with how many files import each — never package nodes */
  builtins?: { spec: string; files: number }[];
  /** bare specifiers that matched a tsconfig path alias but resolved to no file — never guessed into a package */
  unresolvedAliases?: number;
  /** package nodes imported but declared in no package.json above any importer */
  undeclared?: number;
}

// ── projects: which workspace project a node belongs to (docs/proposals/dependencies-and-nx.md §2.2) ──
// Read once per source by parsers/src/shared/projects.ts: NX (`nx.json` + every `project.json` and every
// `package.json` with an `nx` key or inside the root `workspaces` globs), plain workspaces, or one project
// per source. Tags are kept as written; a tag *dimension* (`scope:` → domain) is how a lens groups them.
// The project graph is a fold over the one graph (core/projects.ts), never a second store.

/** What kind of project NX says this is; `e2e` is an application project whose name or tags say it tests another. */
export type ProjectType = 'application' | 'library' | 'e2e';

/** On every node whose file lies under a project root (the longest root wins). */
export interface ProjectRef {
  name: string;
  /** source-relative project root (`libs/billing/ui`; `.` for a whole source) */
  root: string;
  type?: ProjectType;
  /** the project's tags as written (`scope:billing`, `type:ui`) — absent when it has none */
  tags?: string[];
}

/** One project of a source, as discovery read it. */
export interface ProjectDecl {
  name: string;
  root: string;
  type?: ProjectType;
  tags: string[];
  /** NX `implicitDependencies` — project names, exclusions (`!x`) left out */
  implicitDependencies?: string[];
  /** NX `sourceRoot`, when written */
  sourceRoot?: string;
  /** where the project was read: a `project.json`, a `package.json` (an `nx` key or a workspaces glob), or the source itself */
  via: 'project.json' | 'package.json' | 'source';
}

/** A tag dimension: the tags starting with `prefix` give the node a value under `key` (`scope:billing` → domain billing). */
export interface TagDimension {
  key: string;
  prefix: string;
  label: string;
}

/** Imports from one project's files into another's, read at ingest from the import statements themselves. */
export interface ProjectImports {
  from: string;
  to: string;
  /** import statements in `from`'s files that resolve to a file of `to` */
  imports: number;
  /** files of `from` carrying at least one of them */
  files: number;
  /** the files with the most such imports, most first (at most five) */
  top: { path: string; imports: number }[];
}

/** What the projects pass read, per source — `GraphFragment.meta.projects`. */
export interface ProjectsMeta {
  tool: 'nx' | 'workspaces' | 'none';
  projects: ProjectDecl[];
  tagDimensions: TagDimension[];
  /** words for tag values per dimension key (`type` → `data-access` → *Data access*), from farsight.config.json */
  tagValues?: Record<string, Record<string, string>>;
  /** project → project imports between their files (the project graph adds `implicitDependencies` on top) */
  imports?: ProjectImports[];
  /** one sentence per thing read and set aside (a project.json that is not JSON, two projects with one name) */
  notes?: string[];
  /**
   * project → project dependencies NX's own project graph records, read from the file NX wrote
   * (`.nx/workspace-data/project-graph.json`, an older cache path, or `farsight.config.json →
   * projects.graphFile`) — never by running NX. Only names discovery found count; `npm:` targets are
   * the dependencies pass's. The imports read from the files stay the primary evidence; this augments.
   */
  dependencies?: NxProjectDependency[];
  /** the NX project-graph file that was read: its source-relative path, the projects and dependencies it named that counted */
  graphFile?: { path: string; projects: number; dependencies: number };
}

/**
 * A persona a manifest or a config declares — `{ id, name, description? }`, in the order it is shown. Two optional
 * slots place a screen with the person who uses it (lane persona, 2026-10-13): `routes` — route globs (`/ops/**`)
 * matched against a screen's route, the persona whose most specific glob matches wins; `signsInWith` — the guards
 * (by name, the part before `: `, or node id) that sign this persona in, so an identity guard a screen's code meets
 * names its persona.
 */
export interface JourneyPersonaDecl {
  id: string;
  name: string;
  description?: string;
  routes?: string[];
  signsInWith?: string[];
}
/** Where a screen's persona came from, strongest first: its own manifest row, a persona's `routes`, the identity guard its code meets, its journey. */
export type PersonaFrom = 'screen' | 'routes' | 'guard' | 'journey';
/** A group of journeys under a persona; with `persona` it exists under that persona only. */
export interface JourneyGroupDecl {
  id: string;
  name: string;
  description?: string;
  persona?: string;
}
/**
 * A storyline — a named chain of journeys across features and personas (round-2026-10-05 §2): the whole life of
 * one business thing, an invoice from upload to payment. `journeys` are flow ids of the same source, in order.
 */
export interface JourneyStorylineDecl {
  id: string;
  name: string;
  description?: string;
  journeys: (string | JourneyStorylineEntryDecl)[];
  /** the lanes the swimlane layout names or overrides (round 2026-10-10 §2) — derived lanes draw without them */
  lanes?: JourneyStorylineLaneDecl[];
  /** hand-offs the swimlane layout draws when the graph finds both ends (round 2026-10-10 §2) */
  handoffs?: JourneyStorylineHandoffDecl[];
}
/**
 * One lane of a storyline's swimlane layout, as a manifest or a config names it (round 2026-10-10 §2): a lane is a
 * persona's (`persona`, a declared persona id) or a store's (`store`, the name the code or the config gives it).
 * `name` replaces the lane's word, `surface` is a second line (where that person works). Lanes are derived from the
 * graph; an entry only names, orders or overrides one — an entry the graph cannot find is a note, never a lane.
 */
export interface JourneyStorylineLaneDecl {
  id: string;
  persona?: string;
  store?: string;
  surface?: string;
  name?: string;
}
/**
 * A hand-off the swimlane layout draws (round 2026-10-10 §2): `from` / `to` are a lane id or a screen of a journey of
 * the storyline written `<journey id>#<n>` (its n-th screen, 1-based). `moves` — the screen moves the record into
 * `status` in a store lane; `seen` — a screen in another lane reads the record in `status`. Drawn only when the graph
 * finds both ends; otherwise a note.
 */
export interface JourneyStorylineHandoffDecl {
  from: string;
  to: string;
  kind: 'moves' | 'seen';
  status?: string;
  when?: string;
}
/**
 * One entry of a storyline's `journeys` list written as an object (swarm-fixes 2026-10-05 §6): `{ id }` alone is a
 * step like a bare id; with `branchOf` it is a **branch** — a journey that leaves the chain at that step only when
 * `when` holds (a correction, a rejection, a hold), and comes back at `rejoins` when it gives one. A branch is a fact
 * the design declares, never guessed from the code.
 */
export interface JourneyStorylineEntryDecl {
  id: string;
  branchOf?: string;
  when?: string;
  rejoins?: string;
}
/** A declared branch of a storyline, its ids resolved to flow ids the source declares. */
export interface JourneyStorylineBranch {
  id: string;
  branchOf: string;
  when: string;
  rejoins?: string;
}
/** A config entry that places a flow a manifest declared: only the fields it gives override the manifest's. */
export interface JourneyFlowPlacement {
  id: string;
  persona?: string | string[];
  group?: string;
  order?: number;
}

/**
 * How one source's journeys are organised — `GraphFragment.meta.journeys`, folded at ingest from every
 * manifest's `personas[]` / `groups[]` and the config's `journeys` block (core design.ts `journeysMetaOf`).
 * The flows themselves stay on their `flow` nodes; this carries the declarations and the config's overrides.
 */
export interface JourneysMeta {
  /** declared personas in the order they are shown; `from` = the manifest or config path that declared it (the config when it named it) */
  personas: {
    id: string;
    name: string;
    description?: string;
    declared: boolean;
    from: string;
    routes?: string[];
    signsInWith?: string[];
  }[];
  groups: { id: string; name: string; description?: string; persona?: string; declared: boolean; from: string }[];
  /** the config's placements, by flow id — only flows a manifest declared */
  flows: Record<string, { persona?: string | string[]; group?: string; order?: number; from: string; index: number }>;
  /**
   * declared storylines in the order they are shown: each a chain of flow ids of this source, in order (only ids a
   * manifest declares — any other is a note); `from` = the manifest or config path that gave the words. Absent on a
   * graph ingested before storylines existed.
   */
  storylines?: {
    id: string;
    name: string;
    description?: string;
    journeys: string[];
    /** the branches it declares, in the order written: each leaves the chain at a step of `journeys` (absent: none) */
    branches?: JourneyStorylineBranch[];
    /** the lanes and hand-offs the swimlane layout names (absent: none — every lane is derived) */
    lanes?: JourneyStorylineLaneDecl[];
    handoffs?: JourneyStorylineHandoffDecl[];
    declared: true;
    from: string;
    notes?: string[];
  }[];
  /** one sentence per thing set aside (a config flow id no manifest declares) */
  notes: string[];
}

/** One dependency NX's project graph records (`static` an import NX read, `dynamic` a lazy `import()`, `implicit` declared). */
export interface NxProjectDependency {
  from: string;
  to: string;
  type: 'static' | 'dynamic' | 'implicit';
  via: 'nx-graph';
}

/**
 * A record's status lifecycle, read from the code (parsers/src/lifecycle.ts): the statuses one
 * field of the record may hold, in the order the code declares them, and each move between them
 * that a function performs. Never drawn by hand and never guessed: a status is listed only because
 * a declaration names it, a transition only with the function that writes it, and `from` only when
 * that function compares the field to exactly one prior status.
 */
export interface RecordLifecycle {
  /** the field the statuses live in, as the code spells it (`status`, `bc_sync_status`) */
  field: string;
  /** in declared order */
  statuses: string[];
  transitions: LifecycleTransition[];
  /** where the statuses are declared; the first is the declaration whose order `statuses` keeps */
  provenance: LifecycleSource[];
  /** the words people use for the statuses and the overlays they see, from `farsight.config.json → lifecycle` (absent: none given) */
  names?: LifecycleNames;
}
/**
 * What config named for one record's lifecycle (round 2026-10-10 §3), resolved at ingest against what the
 * code declares: only statuses in `statuses` carry a word, only tables the graph has carry an overlay.
 */
export interface LifecycleNames {
  /** persona id → status → the word that persona's people use for it */
  views: Record<string, Record<string, string>>;
  /** conditions a person sees that are not a status: a row in another table, in the order written */
  overlays: LifecycleOverlay[];
  /** the config files that gave them, root first */
  from: string[];
}
export interface LifecycleOverlay {
  /** the word a person uses (`Needs changes`) */
  name: string;
  /** when it holds, as the config says it (`an open row`) */
  when: string;
  /** the table as the config named it, and the table node it resolved to */
  table: string;
  tableId: string;
}
export interface LifecycleTransition {
  /** The write operation read from the code. Absent in older graphs or when the operation is not known. */
  operation?: 'create' | 'update';
  /** Source span within this writer, shared by the alternative outcomes of one conditional write. */
  writeSite?: string;
  /** The writer checks this record's current status, including a runtime compare-and-set prior. */
  checked?: true;
  /** Parts of this write the reader could not establish; absence preserves older graph behaviour. */
  unread?: ('operation' | 'prior')[];
  /** the status the writer checks first, when it compares the field to exactly one */
  from?: string;
  to: string;
  /** node id of the function that writes it */
  by: string;
  /** how it writes: `x.status = 'A'`, an update call's patch, a SQL `UPDATE … SET status = 'A'` */
  via: 'assignment' | 'update-call' | 'sql';
  /** the write's line in the writer's file */
  line?: number;
  /**
   * the statuses a transition table lets the record leave for `to`, when the writer goes through
   * one (`guard(from, 'APPROVED')` over `const T = { VERIFIED: ['APPROVED', …], … }`), read inverted
   * (parsers/src/lifecycle.ts `transitionTables`). `from` is set too when the table names exactly one.
   */
  fromAny?: string[];
  /** one arm of a ternary of two literal statuses (`submitter ? 'ACTIVE' : 'PENDING'`): the condition, in words */
  when?: string;
}
export interface LifecycleSource {
  /** a SQL CHECK on the column, a `const … as const` array, a `z.enum`, a string-literal union, a TS `enum` */
  kind: 'sql-check' | 'const-array' | 'zod-enum' | 'union' | 'ts-enum';
  name?: string;
  path: string;
  line: number;
}

/**
 * What a gate protects (core gate-class.ts `gateClass`): who may go on (identity, authorisation), the
 * state of the record and the records around it, that nothing is missing (completeness), policy
 * (integrity, data protection), and the technical checks (input shape, platform). `configuration`
 * is a check on how the app was started; `action-gate` is a use-case marked `@guard` that writes a
 * record's status — the action itself, never a gate on itself.
 */
export type GateClass =
  | 'identity'
  | 'authorisation'
  | 'record-state'
  | 'completeness'
  | 'integrity'
  | 'data-protection'
  | 'input'
  | 'platform'
  | 'configuration'
  | 'action-gate';
/** Who a gate matters to: `business` + `policy` are what the business register lists, `technical` folds. */
export type GateTier = 'business' | 'policy' | 'technical';

/**
 * A precondition the code enforces before an action (parsers/src/preconditions.ts): a comparison on a
 * status, kind, type, flag or list of a record, whose arm refuses — a throw, a refusing return, a 4xx
 * helper, or a push into a list one throw refuses. Carried by a `rule` node tagged `precondition`
 * that `validates` the action.
 */
export interface Precondition {
  /** the record: its table name when the graph knows it, else the word the code uses for it */
  record: string;
  /** the table node id, when the record resolved to one */
  table?: string;
  /** the field compared (`status`, `bc_sync_status`, `lines`) */
  field: string;
  /** the values the field must hold (`['ACTIVE']`); for `kind: 'present'` the empty list */
  requires: string[];
  /** the values it must not hold (`['PENDING', 'REJECTED']`) */
  excludes?: string[];
  /** a status/kind compare, a list that must not be empty, a flag that must be set or clear */
  kind: 'state' | 'present' | 'flag';
  /** what happens otherwise: `409 conflict`, `throw`, `return` */
  else: string;
  /** how the code refuses: a guard clause, a blocker list one throw refuses, a transition table */
  via: 'guard-clause' | 'blocker-list' | 'transition-table';
  /** the comparison's line in `path` (the function it sits in may be one hop from the action) */
  path: string;
  line: number;
  /** the class it is (`record-state`, `completeness`) — the tier follows from it */
  class: GateClass;
  tier: GateTier;
  /** the sentence: the `@business` arm label, else the refusal's own message, else words from the names */
  words: string;
  wordsFrom: 'business' | 'message' | 'humanize';
  /** the action it guards (node id) */
  action: string;
  /** the record is the one the action writes (`own`) or one it loaded beside it (`related`) */
  relation: 'own' | 'related';
}

export interface GraphNode {
  id: string;
  kind: NodeKind;
  name: string;
  lang?: string;
  loc?: Loc;
  docs?: string;
  signature?: string;
  /** First lines of the implementation — code lens preview. Code is the source of truth. */
  snippet?: string;
  /** Logical group (JSDoc @group, or file-derived). Groups collapse in the GUI and expand on demand. */
  group?: string;
  tags: string[];
  /** Decision points inside a function/component/route body — Journey forks. */
  branches?: BranchPoint[];
  /** route nodes only: what an OpenAPI/Swagger spec declares about this endpoint + drift vs the code. */
  contract?: OperationContract;
  /** harvested references that are links (`@see <url>`, `@design`) — rendered as anchors, never as prose */
  links?: NodeLink[];
  /** page/component nodes: the design this screen was built from (or should be) — see DesignRef */
  design?: DesignRef;
  /** test nodes only: level/runner/suite and the last observed run — see TestRef */
  test?: TestRef;
  /** external nodes only: which third-party system this is and how we knew it — see ExternalRef */
  external?: ExternalRef;
  /** table nodes, and external nodes that are stores: the data store this lives in and how we know — see StoreRef */
  store?: StoreRef;
  /** table nodes: the statuses one field of the record holds and the functions that move it between them — see RecordLifecycle */
  lifecycle?: RecordLifecycle;
  /** rule nodes tagged `precondition`: the record, the field, what it requires and what happens otherwise — see Precondition */
  precondition?: Precondition;
  /** guard and rule nodes: a tier somebody set — `farsight.config.json → gateTiers` or `@guard[tier]` — over the one the class gives (core gate-class.ts) */
  gateTier?: { tier: GateTier; from: 'config' | 'annotation' };
  /** component/page nodes: the stories that render this component on its own — see StoryRef */
  stories?: StoryRef[];
  /** package nodes only: which dependency this is, where it is declared and at what range — see PackageRef */
  package?: PackageRef;
  /** every node under a workspace project's root: which project, its type and its tags — see ProjectRef */
  project?: ProjectRef;
  /** doc nodes only: the document's path, title and first paragraph, verbatim — see DocRef */
  doc?: DocRef;
  /** the decision ids a `DECISION(<id>)` comment or a decision's `affects` puts on this node (details: `meta.decisions`) */
  decisions?: string[];
  /** Lens-specific presentation data, e.g. business-friendly labels. */
  facets?: {
    /** label overrides the business-lens name (glossary); description is the plain-language summary (@business). */
    business?: { label?: string; description?: string };
  };
}

// ── resolution: how do we know this edge exists, and how sure are we ──
// Types land here in P1 because the frozen diff contract (farsight-diff v1)
// carries them; adapters start stamping every edge in P4.
export type ResolutionTechnique =
  | 'static-import' //   HIGH   — importer resolved on disk / tsconfig paths / workspace pkg
  | 'fetch→route' //     HIGH   — client call site stitched to a route by method+path
  | 'db-builder' //      HIGH   — Drizzle/JPA builder chain or repository method
  | 'annotation-scan' // HIGH   — @guard/@entrypoint/@covers, Spring annotations
  | 'raw-sql' //         HIGH   — the table name was read out of a SQL statement the code runs (shared/sql.ts)
  | 'same-file' //       HIGH   — the callee is declared in the caller's own file (a sibling function, this.method())
  | 'jsx-render' //      HIGH   — the rendered component is a JSX element written in the caller's own body
  | 'DI-binding' //      MEDIUM — Java field-type → implementing bean
  | 'detected' //        MEDIUM — the adapter recognised the edge from a shape (a middleware name, a file convention); nobody declared it
  | 'import-resolution' // MEDIUM/HIGH — a test's import of the symbol it exercises (HIGH when it also calls it)
  | 'route-literal' //   MEDIUM — a string literal in a test (page.goto('/x'), request.post('/x')) matched to a page/route
  | 'coverage-report' // HIGH   — a coverage/results report observed the node executing
  | 'method-name' //     MEDIUM — a member call resolved to the one class method of that name (mock / in-memory twins set aside)
  | 'interface' //       MEDIUM — a member call resolved through the receiver's declared type to its production implementer
  | 'hook-binding' //    MEDIUM — this.<field>.<path>.<fn>() resolved to the function expression bound at `new C({ … })`
  | 'sdk-import' //      MEDIUM — a function that uses an imported SDK binding reaches the SDK's system
  | 'constant-host' //   MEDIUM — a non-literal fetch inside a class whose base URL starts with a constant host
  | 'name-match' //     LOW    — last-resort symbol name match
  | 'work-key' //        MEDIUM — a work-item key read from a commit subject, a branch name or a tracker URL (core/work-graph.ts)
  | 'callback-prop' //   MEDIUM — a function a parent hands a single-site child component as a prop, credited to the child that runs it (parsers/src/callback-props.ts)
  | 'precondition' //   HIGH   — a refusing comparison on a record's status, kind, flag or list, credited to the action it stands in front of (parsers/src/preconditions.ts)
  | 'flag-gate' //      HIGH   — a call under a module-level `const X = true|false` whose value means it does not run (`meta.inactive`); the technique it resolved by is kept in the note (parsers/src/flag-gates.ts)
  | 'config-pattern'; // HIGH/MEDIUM — a declared pattern matched source syntax (HIGH) or a text line (MEDIUM); the note names the rule and site

export type ConfidenceTier = 'HIGH' | 'MEDIUM' | 'LOW';

export interface EdgeResolution {
  status: 'resolved' | 'heuristic' | 'unresolved';
  technique: ResolutionTechnique;
  confidence: ConfidenceTier;
  /** unresolved only: what we considered and rejected/couldn't reach. May be empty — that is the point. */
  candidates?: string[];
  /** resolved/heuristic only: the other implementers an interface/hook resolution set aside (doubles included) — never walked, always printed */
  alternatives?: string[];
  note?: string;
}

export interface GraphEdge {
  id: string;
  kind: EdgeKind;
  from: string;
  to: string;
  /**
   * Adapter-specific facts about the edge. Three keys are part of the shared
   * contract (the clarity-phase plan §1):
   * - `deferred: true` — the edge was made inside a function expression that is
   *   an object-literal property value (a hook, a callback stored for later);
   *   journeys do not descend it, `impact_of` reports it separately.
   * - `origin: 'setup'` — the edge leaves the setup closure (container
   *   construction); journeys print the boot once instead of under every request.
   * - `tx: true` — the edge was made inside a withOps/withTenant/withTx callback
   *   (the drill's transaction boundary).
   * - `whenFlag` / `whenValue` / `whenAt` — the call sits under a branch on a module-level
   *   `const X = true|false` (the constant, its value, `path:line`); `inactive: true` when that
   *   value means the call does not run. Journeys name an inactive step *switched off* and never
   *   descend it; nothing that credits a writer or a reach counts it (parsers/src/flag-gates.ts).
   */
  meta?: Record<string, string | number | boolean>;
  /** absent === legacy/unstamped (adapters stamp every edge from P4 onward) */
  resolution?: EdgeResolution;
  /** Individual syntax sites retained alongside the existing relationship-level edge. */
  occurrences?: EdgeOccurrence[];
}

/** Additive source evidence; identity is stable for a source, span and relationship. */
export interface EdgeOccurrence {
  id: string;
  loc: Loc;
  /** Offsets into the decoded source string, in UTF-16 code units, end exclusive. */
  span?: { start: number; end: number };
  /** Available syntactic conditions, not a claim to exhaustive execution paths. */
  conditions?: string[];
  meta?: Record<string, string | number | boolean>;
  resolution?: EdgeResolution;
}

/** A saved or derived subgraph — a "quest" in the GUI. */
export interface Flow {
  id: string;
  name: string;
  entryIds: string[];
  nodeIds: string[];
  edgeIds: string[];
}

/**
 * The farsight.config.json files one source holds and what came of them
 * (docs/proposals/journey-organisation-and-config-files.md §5.3). The root file speaks for the
 * whole source; a nested (scoped) file only for the code under its folder, with its paths
 * relative to that folder.
 */
export interface ConfigMeta {
  /** root first, then by folder depth, then by path; `fields` = the keys the file gave, `ignored` = the ones not applied */
  files: {
    path: string;
    dir: string;
    root: boolean;
    fields: string[];
    ignored: string[];
    from?: 'workspace';
    frameworks?: FrameworkAliasSummary;
    /** Declarations supplied by this file, absent when none; no copied source text. */
    nodes?: { kind: 'route' | 'guard' | 'external' | 'queue'; name: string; business?: string; notes?: string[] }[];
  }[];
  /** two files said different things about one key; `kept` is the file whose word stands */
  conflicts: {
    kind: 'glossary' | 'guard' | 'external' | 'store' | 'tag' | 'lifecycle' | 'gateTier' | 'decision' | 'field';
    key: string;
    files: string[];
    kept: string;
    /** The losing declaration came from workspace settings. */
    from?: 'workspace';
  }[];
  /** unreadable files, ignored root-only fields, paths that left the source */
  notes: string[];
  /**
   * The glossary the files give, one entry per key (the widest file's word where two disagree: a nested file's
   * word holds only under its folder), in the files' order — root first: the words this application leans on,
   * for the front door's strip (round 2026-10-10). Absent when no file gives a glossary.
   */
  glossary?: { key: string; label: string; description?: string; file: string }[];
}

/** What a language adapter returns for one repo. */
export interface GraphFragment {
  repo: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  /**
   * Freshness signal: how many source files were parsed, a hash over their paths+mtimes
   * (`sourceHash`), and a hash over their contents (`sourceDigest`) — the digest is what a
   * reporter must stamp for "unchanged since the run" to be provable (files.ts contentDigest).
   */
  meta?: {
    files: number;
    sourceHash: string;
    sourceDigest?: string;
    tests?: TestsMeta;
    stories?: StoriesMeta;
    stores?: StoresMeta;
    packages?: PackagesMeta;
    projects?: ProjectsMeta;
    config?: ConfigMeta;
    journeys?: JourneysMeta;
    decisions?: DecisionsMeta;
    routes?: RoutesMeta;
    openapi?: OpenApiMeta;
    patterns?: PatternsMeta;
  };
  /** OpenAPI documents that were found but could not be read — reported, never fatal. */
  specErrors?: string[];
  /** true when a farsight.config.json (at the root or nested) was applied by ingestRepo */
  configApplied?: boolean;
}

/** Only configured alias names, retained once per config file for the shared config list. */
export type FrameworkAliasSummary = Partial<
  Record<
    | 'spring.mappings'
    | 'spring.security'
    | 'spring.listeners'
    | 'spring.delegates'
    | 'nest.verbs'
    | 'nest.guards'
    | 'express.middleware',
    string[]
  >
>;

/** Names interpreted by the built-in framework readers. Configuration only; never stamped on graph elements. */
export interface FrameworksConfig {
  spring?: {
    /** Annotation name → fixed HTTP verb or selector. Java normally uses pair:name; arg:0 equals pair:value, while arg:1 is reachable only through syntax recovery. */
    mappings?: Record<string, { method: string; path: string }>;
    security?: Record<string, { label: string; tier?: GateTier; requires?: string }>;
    delegates?: string[];
    listeners?: Record<string, string>;
  };
  nest?: {
    verbs?: Record<string, string>;
    guards?: Record<string, { label: string; tier?: GateTier; requires?: string }>;
  };
  express?: {
    middleware?: Record<string, { label: string; tier?: GateTier; requires?: string }>;
  };
}

export interface ExternalDecl {
  /**
   * a bare package specifier, or `<repo-relative path>::<Class>` — the client class the external is reached through.
   * Absent only on `kind: 'party'`: a counterparty no code reaches (a payment partner, the client)
   */
  import?: string;
  name: string;
  kind: ExternalKind;
  /** this external is (true) or is not (false) used as a data store — overrides the default from the kind (`erp` · `db` · `files` are) */
  store?: boolean;
  /** `kind: 'party'` only: what it does, in the team's words (*pays the vendor on our instruction*) */
  role?: string;
  /** `kind: 'party'` only: a declared persona id it also is (the client who uses a portal) */
  persona?: string;
}
