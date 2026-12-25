import { flowJourney } from './flow-summary.js';
/**
 * Coverage as a fold over the graph — what a journey, a segment or a single
 * step is verified by (docs/proposals/tests-surface.md §3.3, §4.2).
 *
 * Kept in its own module on purpose: `journeySummary()` calls it in one line so
 * the tests branch and the journey branch merge without fighting over
 * query.ts (docs/proposals/journey-views-pass-2026-09.md §3).
 *
 * The vocabulary is the swarm's glossary and it is load-bearing, and it is
 * exactly three rungs: **declared only** = a test author claims it and nothing
 * imported or ran · **reached by tests** = a test *body* imports, renders or
 * requests it (static evidence, a floor) · **verified by a run** = a results or
 * coverage report saw it run — or a results report says an end-to-end case
 * passed and the case declares it (`observedBy: 'declaration'`, worded *passed,
 * by its own declaration*: a way of earning the third rung, not a fourth).
 * Nothing below the third rung may wear the word *verified*, and no surface
 * may invent a fourth rung.
 */
import type {
  ConfidenceTier,
  GraphEdge,
  GraphNode,
  ResolutionTechnique,
  TestRef,
  TestRunProject,
  Loc,
} from './graph.js';
import type { GraphIndex, Journey, JourneySummary } from './query.js';
import { flowScreenIds, isDeclaredOnly, journey } from './query.js';
import {
  computeMetric,
  testsCovering,
  EVIDENCE_RANK,
  type MetricValue,
  type MetricScope,
  type CoveringTest,
} from './metrics.js';
import { counted, scopeWord, type Counted, type CountScope } from './counts.js';
import { t, type Register } from './strings.js';
import { freshnessFact, freshnessLabel, codeAtOfIndex, type CodeAt, type FreshnessFact } from './freshness.js';

/**
 * The test counts of one scope as typed counts (docs/COUNTS.md): every number
 * the tests foot, the flow status table's TESTED cell and the business
 * sentence print, with the scope it counts over. `e2e` is the number the
 * reviewers met as `80` on Portfolio, `13` on a screen and `91` on the Tests
 * page — three scopes (this journey · this screen · the source), now each
 * saying which. Every level count breaks down by the three evidence classes,
 * so `80 e2e` carries `0 seen in a run` beside it wherever it is printed.
 */
export interface CoverageCounted {
  /** distinct cases, every level; breakdown by level */
  tests: Counted;
  e2e: Counted;
  unit: Counted;
  integration: Counted;
  /**
   * cases a results report named running over this scope; breakdown: named by a
   * run's coverage · passed, by their own declaration (an e2e `@covers` whose case passed)
   */
  observed: Counted;
  /** coverage reports that saw this scope run — never cases */
  runReports: Counted;
}

/**
 * The run that earned the observed class — kept apart from `run`/`lastRun`,
 * which are the covering tests' own last runs whatever their evidence here. A
 * surface that prints *verified* or *seen by a coverage run* prints this run
 * beside it: `VERIFIED · STALE` sat above `LAST RUN skipped` because the chip
 * came from a 2026-09-22 coverage report and the run line from the covering
 * cases' 2026-09-25 results (pass swarm 2026-09-25, staff engineer's blocker).
 */
export interface CoverageObservation {
  by: 'tests' | 'declaration' | 'runs';
  /** the most recent observing run */
  at: string;
  /** the weakest verdict across the observing refs — a coverage report records `unknown` */
  status: NonNullable<TestRef['run']>['status'];
  freshness: NonNullable<TestRef['run']>['freshness'];
  /** `changed` only: a new commit, or the same commit with a working tree that differs from HEAD */
  changedBy?: NonNullable<TestRef['run']>['changedBy'];
  /** observing cases (named by a results report) and observing coverage reports */
  cases: number;
  reports: number;
  /** of `cases`, the ones that observe by their own declaration (a passed e2e `@covers`) */
  declared?: number;
}

/** One test on a coverage foot — enough to render the chip and open the detail. */
export interface CoverageTestRef {
  id: string;
  name: string;
  level: TestRef['level'];
  runner: TestRef['runner'];
  evidence: 'declared' | 'static' | 'observed';
  /** `declaration`: observed because a results report says this e2e case passed, for what its `@covers` declares — no coverage measured it */
  observedVia?: 'declaration';
  /** the edge came from a run-level node: *reached by the run*, never *by this test* */
  runLevel: boolean;
  status?: NonNullable<TestRef['run']>['status'];
  at?: string;
  freshness?: NonNullable<TestRef['run']>['freshness'];
  /** `changed` only: a new commit, or the same commit with a working tree that differs from HEAD */
  changedBy?: NonNullable<TestRef['run']>['changedBy'];
  stale?: boolean;
  /** the commit the run's report stamp recorded, when it recorded one — the run's side of the freshness sentence */
  commit?: string;
  /** Current code identity for this ref, retained when a gate or role folds refs without the index. */
  codeAt?: CodeAt;
  loc?: Loc;
  /** `.skip`/`.todo`: the case exists and is listed, and it lifts no word and no chip */
  inactive?: boolean;
  /** the Playwright / Nx project of the run behind this case */
  project?: string;
  /** more than one project ran the case: each project's own status and a skip's own reason (core `foldRuns`) */
  projects?: TestRunProject[];
  /** one project ran it and skipped it: the reason its own skip condition wrote */
  reason?: string;
  retries?: number;
  /** the node **in this scope** the test's edge lands on — judge a helper by what it reached */
  reaches: { nodeId: string; name: string; kind: GraphNode['kind'] };
  /** a table reached through an accessor rather than directly: the accessor's node id */
  via?: string;
  /** `reaches` was picked by method name over a set-aside double — the note says which */
  twin?: { note: string; nodeId: string };
  technique?: ResolutionTechnique;
  confidence?: ConfidenceTier;
  note?: string;
  /**
   * The case's own evidence word, by the scope's rule with the case alone as the
   * scope (`caseWord`): what a list prints beside the case's name, so a row never
   * words its evidence differently from the chip above it — *named by a run* and
   * *passed, declared here* were the Map property's own labels for these
   * (swarm round 2, 2026-10-06). Class and key, plus the inseparable joined label when the run predates the code.
   */
  word?: Pick<EvidenceWord, 'cls' | 'key' | 'label'>;
}

/** What one scope (a journey, a segment, a step) is verified by. */
export interface CoverageFacts {
  /** the metric for this scope — value, bound, scopeLabel, evidence and gaps. No consumer recomputes it. */
  metric: MetricValue;
  counts: {
    /** node counts, from the metric */
    nodes: number;
    covered: number;
    unit: number;
    integration: number;
    e2e: number;
    declared: number;
    observed: number;
    /** distinct test **cases** with an observed edge here (run-level nodes apart) */
    observedTests: number;
    /**
     * distinct test cases per level — the foot's line. A run-level node is a report, counted apart.
     * `observed` includes `declaredPassed`: the cases observed by their own declaration.
     */
    tests: {
      unit: number;
      integration: number;
      e2e: number;
      observed: number;
      runLevel: number;
      declaredPassed: number;
    };
  };
  /**
   * The strongest end-to-end evidence on this scope (README, "the `e2e ✓` body
   * rule"): `declared` = a header `@covers` and nothing more · `reached` = a test
   * *body* imports, renders or requests something in scope · `observed` = a run
   * saw it. Inactive cases lift nothing.
   */
  e2e: 'none' | 'declared' | 'reached' | 'observed';
  /** the node and test that lifted the word, and the other journeys whose scope holds that node */
  e2eVia?: {
    nodeId: string;
    name: string;
    testId: string;
    testName: string;
    /** the lifting test's own spec file — carried, never parsed back out of the id by a consumer */
    file?: string;
    line?: number;
    sharedWith: { id: string; name: string }[];
    /** `declaration`: the lifting case is observed because it passed, for what it declares */
    via?: 'declaration';
  };
  /**
   * *Verified* means a run saw it, so this is `e2e === 'observed'` and nothing
   * weaker. `reached` says a Playwright body carries a route literal — those
   * edges are stamped `route-literal` LOW — and a static match is not a
   * verification (swarm 2026-09-23, blocker 6). A consumer that wants to know
   * whether any end-to-end test exists reads `e2e`, which names its own rung.
   */
  verifiedEndToEnd: boolean;
  /** one chip per cell; `observed-stale` when every observed edge's run is `changed` */
  chip: 'none' | 'declared' | 'reached' | 'observed' | 'observed-stale';
  /**
   * Who observed, when anything did: `tests` = a results report named a case
   * and coverage placed it on this code · `declaration` = a results report says
   * an end-to-end case passed, and the case declares (`@covers`) this code — no
   * coverage measured it, so the word is *passed, by its own declaration* ·
   * `runs` = only run-level coverage reports, which say a run reached this code
   * and not which case did. Strongest first: a case a coverage report placed
   * outranks a declaration, which outranks a run with no case named. The class
   * is `observed` in every case; this is how it was earned, and it is the
   * difference between *verified by a run*, *passed, by its own declaration*
   * and *seen by a coverage run*. Absent where nothing observed.
   */
  observedBy?: 'tests' | 'declaration' | 'runs';
  /**
   * The evidence word for this scope, decided **here** so every printer says the
   * same thing: the class a surface styles with, and the catalog key it prints.
   * Four printers used to choose it themselves and two of them did not know
   * about `observedBy`, so one flow read *verified by a run* on the front door
   * and *seen by a coverage run* on the Tests tab at the same sync (visual swarm
   * 2026-09-24, and the acceptance's own ranked item "one evidence word across
   * four printers"). A consumer that needs the shape of the claim reads `chip`;
   * one that needs the words reads this.
   */
  evidenceWord: EvidenceWord;
  /** the cell's one verdict: the word, what the run behind it said, and every case by its own run — `testVerdict()` */
  verdict: TestVerdict;
  /** the numbers of this scope, typed, each naming its scope (docs/COUNTS.md) */
  counted?: CoverageCounted;
  /** the run behind the observed class — present only when something observed */
  observation?: CoverageObservation;
  /**
   * *stale* as a comparison with both sides (`freshness.ts`): over the runs that
   * observed this scope (or, where nothing observed, the covering tests' own
   * runs) — current, stale, no source digest or none, with the sentence key
   * that names the run's commit and the code's. Every surface that prints
   * *stale* prints this sentence beside it.
   */
  freshness?: FreshnessFact;
  /**
   * Flow scopes only, and only where there is a chip to qualify: the flow's
   * design declares screens and code implements **none** of them, so every
   * covering test reached code this flow shares with others. The chip's class
   * is earned by that shared code and says nothing about this flow — a surface
   * prints the absence word *not built* where it would print the chip, and
   * names the evidence as shared (swarm 2026-09-23, blocker 2). Absent on every
   * other scope, and absent on a flow that has built something: a chip that is
   * earned is never weakened.
   */
  sharedEvidence?: { screens: number };
  /**
   * Screen scopes only: the screen is **designed, not built** — it has no code,
   * so no test can reach it and the scope has no verdict (round 2026-10-10,
   * proposal 4; swarm round 2 found *passed · 111 test cases* on a screen the
   * same page called *designed, not built*). The word is the absence word *not
   * built*, `chip` is `none` and `verdict.notBuilt` is set; the counts and the
   * refs are the cases that reach **the routes the screen will call**, scoped
   * `count.scope.route` — what the cases do reach, said with its own scope.
   */
  notBuilt?: true;
  /**
   * Flow scopes only: the journey's **own** declared end-to-end cases (a case whose `@covers` names this journey)
   * that no project passed — the release brief holds the journey on them (`ownCaseHold`, the rule `readiness()`
   * reads). A surface that prints this journey's word beside *passed* prints the brief's reason with it, so *PASSED*
   * never stands alone beside *HOLD* (outsider demo 2026-10-13). A screen not built is said by `builtOnly` instead.
   */
  held?: OwnCaseHold;
  /**
   * The covering tests' runs folded to their weakest verdict — kept for
   * consumers that read it, and **never printed as the cell's verdict**: one
   * skipped case among a hundred made it *skipped* beside a word a passed run
   * earned. Surfaces print `verdict` (the word and its own run) and
   * `verdict.runs` (every case by its run, a breakdown that sums).
   */
  run?: {
    status: NonNullable<TestRef['run']>['status'];
    at: string;
    freshness: NonNullable<TestRef['run']>['freshness'];
    changedBy?: NonNullable<TestRef['run']>['changedBy'];
    projects: string[];
  };
  tests: CoverageTestRef[];
  /** the most recent run behind any covering test */
  lastRun?: {
    at: string;
    status: NonNullable<TestRef['run']>['status'];
    freshness: NonNullable<TestRef['run']>['freshness'];
    stale: boolean;
    changedBy?: NonNullable<TestRef['run']>['changedBy'];
  };
  /** the sentence a surface shows verbatim — including "No test reaches this step" */
  note: string;
}

/**
 * The evidence word: the class a surface styles with (four classes plus the
 * absence, a closed set), the catalog key it prints, and — where tests exist —
 * the business lens's sentence about the run (`journey.biz.testsRun.*`), so no
 * surface derives that clause itself.
 */
export interface EvidenceWord {
  cls: 'none' | 'declared' | 'reached' | 'observed' | 'stale';
  key: string;
  biz?: string;
  /** The historical word joined to its one two-sided freshness sentence; printers use evidenceText(). */
  label?: { professional: string; hud: string; business: string; businessHud: string };
  /**
   * Flow scopes only: the journey is **partly built** — `built` of its `of`
   * declared screens have code — so the word is a verdict over the built
   * screens alone, and build state wins (swarm round 3, finding 3: *passed, by
   * its own declaration* beside *partly built · 3 of 4*). Every surface that
   * prints a journey's word prints *partly built · n of m* first and *over the
   * n built screens* after it (`builtOnlyWords()`). The class is unchanged: the
   * evidence is real, its scope is narrower.
   */
  builtOnly?: { built: number; of: number };
  /**
   * Flow scopes only, on a pass-type word (observed or stale): the release brief holds this journey on its own
   * declared case (`CoverageFacts.held`), and this is the brief's one line in both registers. Every surface that prints
   * the word prints this beside it (`lib/test-chip.js builtOnlyHtml`), so *PASSED* never stands alone beside *HOLD*.
   */
  held?: { text: string; biz: string; full: string; fullBiz: string };
}

function labelledWord(word: EvidenceWord, freshness: FreshnessFact): EvidenceWord {
  if (word.cls !== 'stale' || freshness.state !== 'stale') return word;
  return {
    ...word,
    label: {
      professional: freshnessLabel(t(word.key, 'professional'), freshness),
      hud: freshnessLabel(t(word.key, 'hud'), freshness, 'hud'),
      business: freshnessLabel(t(word.key, 'professional'), freshness, 'professional', true),
      businessHud: freshnessLabel(t(word.key, 'hud'), freshness, 'hud', true),
    },
  };
}

/** The cell's printed word, including the inseparable freshness comparison when its run is older. */
export function evidenceText(word: EvidenceWord, register: Register = 'professional', business = false): string {
  return word.label?.[business ? (register === 'hud' ? 'businessHud' : 'business') : register] ?? t(word.key, register);
}

/** The business proof keeps the core status beside the evidence word, without counting or choosing cases. */
export function verdictText(verdict: TestVerdict, register: Register = 'professional', business = false): string {
  const word = evidenceText(verdict.word, register, business);
  if (!business || verdict.notBuilt) return word;
  const declarationPass =
    verdict.status === 'passed' &&
    ['tests.evidence.declaredPassed', 'tests.evidence.declaredPassedStale'].includes(verdict.word.key);
  const otherStatuses = (['failed', 'flaky'] as const)
    .filter((status) => verdict[status] > 0 && verdict.status !== status)
    .map((status) => t(`tests.run.${status}`, register))
    .join(' · ');
  const statuses = [
    verdict.status && !declarationPass ? t(`tests.run.${verdict.status}`, register) : '',
    otherStatuses
      ? t('tests.biz.otherResults', register)
          .replace('{scope}', t(verdict.scopeWord, register))
          .replace('{statuses}', otherStatuses)
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
  return statuses ? t('tests.biz.verdict', register).replace('{word}', word).replace('{status}', statuses) : word;
}

/** A displayed template title when expanded row values were not indexed. The stored title is never rewritten. */
export function testTitle(name: string): string {
  return (
    name.replace(
      /%%|\$\$|(?<!\w)%(?:[-+# ]*\d*(?:\.\d+)?)?[sdifjoOpcxXuUgGeE#](?!\w)|(?<![\w$])\$[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*/g,
      (token) => (token === '%%' || token === '$$' ? token : t('tests.case.placeholder', 'professional')),
    ) || t('tests.case.unnamed', 'professional')
  );
}

/**
 * The words a journey's verdict carries when it is partly built, as text — the
 * build state before the word and the scope after it. `undefined` for a word
 * with no build qualifier. Read by MCP, the CLI and the readiness CSV so a
 * journey's word reads the same everywhere it is printed.
 */
export function builtOnlyWords(
  word: EvidenceWord | undefined,
  register: Register = 'professional',
): { before: string; after: string } | undefined {
  const b = word?.builtOnly;
  if (!b) return undefined;
  const fill = (k: string) => t(k, register).replace('{n}', String(b.built)).replace('{m}', String(b.of));
  return {
    before: fill('tests.builtOnly.before'),
    after: fill(b.built === 1 ? 'tests.builtOnly.afterOne' : 'tests.builtOnly.after'),
  };
}

/**
 * **The one test verdict of a cell** (swarm 2026-10-05, finding 1: one action
 * carried *passed, by its own declaration · stale*, *their own last run:
 * skipped* and a tip saying *verdict: unknown* at once). Computed here, once,
 * from the same refs every surface reads, and printed as it is by every one of
 * them — the journey's chips, the Sheet's *Verified by*, the timeline and the
 * drill, the Map's property and street, the Tests matrix, MCP and the CLI.
 *
 *  - `word` is the cell's one word: the strongest evidence class over the
 *    active refs (declared < reached < observed), with how it was earned —
 *    exactly `evidenceWord`, never a fourth class and never a seventh absence;
 *  - `status` is what the run **behind that word** said, read over the refs
 *    that earned it and nothing else: a declaration word is earned only by
 *    passed cases, so it never stands beside *unknown* (a coverage report's
 *    missing verdict) or *skipped* (another case's run). Absent when no run
 *    earned the word (*declared only*, *reached by tests*, nothing) or the
 *    only run behind it is a coverage report, which records no verdict;
 *  - `runs` is every case in scope by its own last recorded run — passed ·
 *    failed · skipped · flaky · no run recorded — a breakdown that sums to the
 *    scope's cases (`counted.tests`). It is a count of cases, printed as a
 *    number with its tip, never as a second verdict beside the word.
 */
export interface TestVerdict {
  word: EvidenceWord;
  status?: NonNullable<TestRef['run']>['status'];
  runs: Counted;
  /**
   * The words a chip prints for the scope `runs` counts over (`count.over.*`,
   * core `scopeWord()`): *over this screen*, *over this action*. A test number
   * that can sit beside another prints this on its chip (round 2026-10-10,
   * proposal 4); the long scope words stay in the tip.
   */
  scopeWord: string;
  /**
   * Lifted out of `runs` for the chip, so *passed* never hides them: a chip
   * prints `· n skipped` (and `· n failed`, `· n flaky`) whenever it is not zero.
   * The same numbers as `runs.breakdown`, never another count.
   */
  failed: number;
  skipped: number;
  flaky: number;
  /** the scope is a designed, not-built screen: no word, no status (see `CoverageFacts.notBuilt`) */
  notBuilt?: true;
  /**
   * Cases counted *passed* in `runs` that a project skipped (outsider demo 2026-10-13, F3): they passed where they
   * ran and one project did not run them, by its own written condition — *passed on desktop-1440 · skipped on
   * mobile-390 (the ops console is designed for desktop)*. Said beside the word, never folded into it; absent when
   * no case is split. `n` is a subset of the *passed* part, so the breakdown still sums.
   */
  projectSplit?: ProjectSplit;
}

/** Why the release brief holds a journey on its own declared cases, and which cases — `ownCaseHold`. */
export interface OwnCaseHold {
  /** in the brief's order: a failed case first */
  reasons: ('failed' | 'skipped')[];
  /** each case no project passed, with its projects and their written reasons when more than one ran it */
  cases: {
    id: string;
    name: string;
    status: 'failed' | 'skipped';
    projects?: TestRunProject[];
    where?: { text: string; biz: string; short: string; shortBiz: string; reasons: string[] };
  }[];
  /** the brief's one line (`heldWords`), made here so every printer says the same: code and hybrid, and business; `full` names every case (a tip) */
  words?: { text: string; biz: string; full: string; fullBiz: string };
}

/**
 * The journey's own declared cases — end-to-end cases whose `@covers` names the journey (by design id or node id) —
 * and the hold they make: a case that failed, or that no project passed (skipped everywhere it was asked to run). A
 * case that passed on one project and was skipped on another by its own condition **passed** (`foldRuns`), and is
 * never a hold. The one rule `readiness()` and `CoverageFacts.held` read.
 */
export function ownCaseHold(
  index: GraphIndex,
  flowIds: string[],
  refs: CoverageTestRef[],
): { own: CoverageTestRef[]; hold?: OwnCaseHold } {
  const ids = new Set(flowIds.filter(Boolean));
  const own = refs.filter((t) => {
    if (t.level !== 'e2e' || t.runLevel) return false;
    const d = index.byId.get(t.id)?.test?.declares ?? [];
    return d.some((x) => ids.has(x));
  });
  const cases = own
    .filter((t) => t.status === 'failed' || t.status === 'skipped')
    .map((t) => {
      // more than one project: each with its reason; one project that skipped it: that project and its reason
      const ran =
        t.projects ??
        (t.status === 'skipped' && (t.project || t.reason)
          ? [{ project: t.project ?? '', status: t.status, ...(t.reason ? { reason: t.reason } : {}) }]
          : undefined);
      const where = projectSkipWords(ran);
      return {
        id: t.id,
        name: t.name,
        status: t.status as 'failed' | 'skipped',
        ...(t.projects ? { projects: t.projects } : {}),
        // `short` names the projects alone, for a page that carries the quoted reasons in a tip
        ...(where
          ? {
              where: {
                text: where,
                biz: projectSkipWords(ran, true),
                short: projectSkipWords(ran?.map(({ reason: _r, ...p }) => p)),
                shortBiz: projectSkipWords(
                  ran?.map(({ reason: _r, ...p }) => p),
                  true,
                ),
                reasons: [
                  ...new Set((ran ?? []).filter((p) => p.status === 'skipped' && p.reason).map((p) => p.reason!)),
                ],
              },
            }
          : {}),
      };
    })
    .sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === 'failed' ? -1 : 1));
  if (!cases.length) return { own };
  const reasons = (['failed', 'skipped'] as const).filter((r) => cases.some((c) => c.status === r));
  const hold: OwnCaseHold = { reasons, cases };
  hold.words = {
    text: heldWords(hold),
    biz: heldWords(hold, true),
    full: heldWords(hold, false, 'professional', { full: true }),
    fullBiz: heldWords(hold, true, 'professional', { full: true }),
  };
  return { own, hold };
}

/**
 * The brief's one line for a held journey, as every printer says it: *held in the release brief: its own case was
 * skipped — <case> (skipped on desktop-1440 (live only), mobile-390 (…))*. The reason words are the brief's own
 * (`readiness.hold.*`).
 */
export function heldWords(
  held: OwnCaseHold,
  business = false,
  register: Register = 'professional',
  opts: { full?: boolean } = {},
): string {
  const reason = held.reasons.map((r) => t(`readiness.hold.${r}`, register)).join(' · ');
  const named = (c: OwnCaseHold['cases'][number]) => {
    const where = projectSkipWords(c.projects, business, register);
    return where ? `${c.name} (${where})` : c.name;
  };
  // one line beside a chip is the brief's reason alone; `full` (the tip, the brief) names every case and where it skipped
  const cases = held.cases.map(named).join('; ');
  return fill(t(business ? 'readiness.biz.held.line' : 'readiness.held.line', register), {
    reason: opts.full ? `${reason} — ${cases}` : reason,
  });
}

/** The cases a project skipped while another passed them — `TestVerdict.projectSplit`. */
export interface ProjectSplit {
  n: number;
  passedOn: string[];
  /** each project that skipped, with the distinct reasons its cases' own conditions wrote (empty when none was written) */
  skippedOn: { project: string; reasons: string[] }[];
  /**
   * the one sentence, made here so no printer words it (`projectSplitWords`): the code and hybrid register, and business;
   * `short` / `shortBiz` name the projects alone (a chip row, the quoted reasons in its tip); `skipped` / `skippedBiz` are
   * the skipped projects with their reasons, the tip's fill
   */
  words?: { text: string; biz: string; short: string; shortBiz: string; skipped: string };
}

/** One action's tests, slim: the chip, the word, the typed counts and the observing run — no test list, no metric. */
export interface MomentCoverage {
  chip: CoverageFacts['chip'];
  observedBy?: CoverageFacts['observedBy'];
  evidenceWord: EvidenceWord;
  /** the cell's one verdict — `testVerdict()` */
  verdict: TestVerdict;
  counted: CoverageCounted;
  observation?: CoverageObservation;
  run?: CoverageFacts['run'];
  freshness?: FreshnessFact;
}

export interface JourneyCoverage {
  journey: CoverageFacts;
  /** one entry per segment of the summary, aligned by index */
  segments: CoverageFacts[];
  /**
   * one entry per action: `moments[i][k]` is `segments[i].moments[k]`, over the
   * nodes of the steps inside it — what the Sheet's *Verified by* cell prints,
   * decided here so the viewer never derives an evidence word from refs
   */
  moments?: MomentCoverage[][];
}

/** Per-step coverage the server attaches in `enrichStep` — the journey gutter reads this. */
export interface StepCoverage {
  /**
   * every case that is not end to end — integration cases and coverage reports
   * included. Kept for compatibility; it is not a count of unit cases, which
   * is `counted.unit` (docs/COUNTS.md).
   */
  unit: number;
  e2e: number;
  tests: CoverageTestRef[];
  /** the chip, its word and the typed counts for this one node, scoped `for this part alone` */
  chip?: CoverageFacts['chip'];
  observedBy?: CoverageFacts['observedBy'];
  evidenceWord?: EvidenceWord;
  /** the cell's one verdict — `testVerdict()` */
  verdict?: TestVerdict;
  counted?: CoverageCounted;
  observation?: CoverageObservation;
  /** the freshness fact over this node's tests (`freshness.ts`) — absent when no run is recorded */
  freshness?: FreshnessFact;
  /**
   * The nodes sharing this node's file and line whose tests were read with its
   * own: a route and the handler it calls at the same `file:line` are one place
   * in the code, so they carry one verdict (swarm 2026-10-05: `route.ts:24` read
   * *reached by tests* on the route and *no test reaches this step* on its handler).
   */
  sameLoc?: string[];
  /**
   * The handler a controller method hands its whole body to — the `calls` edge the TS/JS adapter
   * stamps `via: 'delegate'` (a NestJS method that is one `return handler(…)`) — read with this
   * node's own tests the way a same-line twin is, in both directions: the route's specs import the
   * handler, not the controller, and route, method and handler are one place in the code.
   */
  delegates?: string[];
  /** observed evidence exists for this node: the only class allowed to colour lines */
  observed: boolean;
  note: string;
}

/** A `method-name` resolution whose note says a production twin was picked over a double. */
const TWIN_NOTE = /set aside|stepped aside|in-memory|in memory|mock|fake|double|stub/i;

/**
 * The set-aside-double fact behind the node a test reached, when the graph
 * carries one. Exported because the test detail page (03 §4.2) prints the same
 * note beside the same confidence: *"one of these"* is one rule, read once.
 */
export function twinOf(index: GraphIndex, nodeId: string): { note: string; nodeId: string } | undefined {
  for (const e of index.in.get(nodeId) ?? []) {
    if (e.kind !== 'calls' || e.resolution?.technique !== 'method-name') continue;
    const note = e.resolution.note;
    if (note && TWIN_NOTE.test(note)) return { note, nodeId: e.from };
  }
  return undefined;
}

/**
 * One covering test, as a list row. `node` is the node **in scope** the edge
 * landed on, so a reader judges a shared helper's test by what it reached here.
 */
export function toCoverageRef(index: GraphIndex, t: CoveringTest, node: GraphNode | undefined): CoverageTestRef {
  const twin = node ? twinOf(index, node.id) : undefined;
  const code = codeAtOfIndex(index)(t.id.split('::')[0]);
  return {
    id: t.id,
    name: t.name,
    level: t.level,
    runner: t.runner,
    evidence: t.evidence,
    runLevel: t.runLevel,
    ...(t.observedVia ? { observedVia: t.observedVia } : {}),
    ...(t.inactive ? { inactive: true } : {}),
    ...(t.project ? { project: t.project } : {}),
    ...(t.run?.projects ? { projects: t.run.projects } : {}),
    ...(t.run?.reason ? { reason: t.run.reason } : {}),
    ...(code ? { codeAt: code } : {}),
    ...(t.retries != null ? { retries: t.retries } : {}),
    reaches: node
      ? { nodeId: node.id, name: node.name, kind: node.kind }
      : { nodeId: '', name: '', kind: 'unknown' as GraphNode['kind'] },
    ...(twin ? { twin } : {}),
    ...(t.technique ? { technique: t.technique } : {}),
    ...(t.confidence ? { confidence: t.confidence } : {}),
    ...(t.note ? { note: t.note } : {}),
    ...(t.loc ? { loc: t.loc } : {}),
    ...(t.run
      ? {
          status: t.run.status,
          at: t.run.at,
          freshness: t.run.freshness,
          stale: t.run.stale,
          ...(t.run.changedBy ? { changedBy: t.run.changedBy } : {}),
          ...(t.run.commit ? { commit: t.run.commit } : {}),
        }
      : {}),
    word: caseWordOf(
      {
        evidence: t.evidence,
        runLevel: t.runLevel,
        ...(t.observedVia ? { observedVia: t.observedVia } : {}),
        ...(t.run
          ? { freshness: t.run.freshness, at: t.run.at, commit: t.run.commit, changedBy: t.run.changedBy }
          : {}),
      },
      code,
    ),
  };
}

/**
 * One case's word without a fold: the chip and the attribution `evidenceFacts`
 * would decide for the case alone as the scope (`caseWord` — pinned equal by
 * the core tests), cheap enough to stamp on every ref.
 */
function caseWordOf(
  r: Pick<CoverageTestRef, 'evidence' | 'runLevel' | 'observedVia' | 'freshness' | 'at' | 'commit' | 'changedBy'>,
  code?: CodeAt,
): Pick<EvidenceWord, 'cls' | 'key' | 'label'> {
  const observed = r.evidence === 'observed';
  const f = freshnessFact([{ ...r, freshness: r.freshness ?? 'unknown' }], code);
  const chip: CoverageFacts['chip'] = observed
    ? f.state === 'stale'
      ? 'observed-stale'
      : 'observed'
    : r.evidence === 'static'
      ? 'reached'
      : 'declared';
  const by: CoverageFacts['observedBy'] = observed
    ? r.runLevel
      ? 'runs'
      : r.observedVia === 'declaration'
        ? 'declaration'
        : 'tests'
    : undefined;
  const w = evidenceWord(chip, by);
  return {
    cls: w.cls,
    key: w.key,
    ...(w.cls === 'stale' && f.state === 'stale' ? { label: labelledWord(w, f).label } : {}),
  };
}

/**
 * What moved under the `changed` refs of a list: `working-tree` only when every
 * one of them is on the commit its run saw — one run on another commit makes
 * the whole fold a commit change. Undefined when nothing is `changed` or git
 * could not say.
 */
export function changedByOfRefs(
  refs: Pick<CoverageTestRef, 'freshness' | 'changedBy'>[],
): CoverageTestRef['changedBy'] {
  const changed = refs.filter((t) => t.freshness === 'changed');
  if (!changed.length) return undefined;
  if (changed.some((t) => t.changedBy === 'commit')) return 'commit';
  return changed.every((t) => t.changedBy === 'working-tree') ? 'working-tree' : undefined;
}

/** declared · reached · verified — never "verified" for a claim nobody ran. */
function noteFor(tests: CoverageTestRef[], covered: number, nodes: number, what: string): string {
  if (!nodes) return `Nothing in ${what} can carry a test.`;
  if (!tests.length) return `No test reaches ${what}.`;
  const classes = new Set(tests.map((t) => t.evidence));
  const parts: string[] = [];
  if (classes.has('declared')) parts.push('declared by its author');
  if (classes.has('static')) parts.push('inferred from what the test imports or opens');
  const observedRefs = tests.filter((t) => t.evidence === 'observed');
  if (observedRefs.some((t) => t.observedVia !== 'declaration')) parts.push('reached by an observed run');
  if (observedRefs.some((t) => t.observedVia === 'declaration'))
    parts.push('passed in a results report, by its own declaration');
  const stale = observedRefs.some((t) => t.stale);
  const unknown = observedRefs.some((t) => t.freshness === 'unknown');
  const freshness = stale
    ? changedByOfRefs(observedRefs.filter((t) => t.stale)) === 'working-tree'
      ? ' The files changed after the run without a new commit — the working tree differs from HEAD — so it is evidence of the past, not of now.'
      : ' The run is older than the code, so it is evidence of the past, not of now.'
    : unknown
      ? ' The report records no source digest, so whether the code changed since the run is unknown.'
      : '';
  const reach = `${covered} of ${nodes} thing${nodes === 1 ? '' : 's'} in ${what} ${covered === 1 ? 'is' : 'are'} covered`;
  // One clause per level, and a run-level report counted as a report. Folding
  // integration cases and coverage reports into the phrase "unit tests" is how
  // `270 unit tests` came to stand three lines under `252 unit`
  // (swarm 2026-09-23, blocker 5). The clauses count the same `cases` basis as
  // `counts.tests`, so the sentence and the count line cannot diverge.
  const cases = tests.filter((t) => !t.runLevel);
  const clauses: string[] = [];
  const clause = (n: number, one: string): void => {
    if (n) clauses.push(`${n} ${one}${n === 1 ? '' : 's'}`);
  };
  clause(cases.filter((t) => t.level === 'e2e').length, 'end-to-end test');
  clause(cases.filter((t) => t.level === 'unit').length, 'unit test');
  clause(cases.filter((t) => t.level === 'integration').length, 'integration test');
  clause(tests.length - cases.length, 'run-level coverage report');
  const by =
    clauses.length > 1
      ? `${clauses.slice(0, -1).join(', ')} and ${clauses[clauses.length - 1]}`
      : (clauses[0] ?? 'nothing');
  return `${reach} by ${by} — ${parts.join(', ')}.${freshness}`;
}

/**
 * **The one journey scope.** Every denominator printed for a flow — the journey
 * fold, the catalogue matrix row, a test's flow list and `computeMetric` — comes
 * from this list, so the four can never disagree (R9, "one denominator per
 * scope"). `screenIds` must be the flow's **full** screen list
 * (`flowScreenIds`), never the capped one a band happens to draw.
 *
 * No filtering happens here: `computeMetric`'s `isCoverable` is the one
 * predicate, and it is applied once, downstream.
 */
export function journeyScope(index: GraphIndex, j: Journey, screenIds: string[]): string[] {
  const out: string[] = [j.entryId, ...screenIds];
  for (const s of j.steps) {
    if (s.switchedOff) continue; // a call a constant switches off is not what the journey runs
    out.push(s.nodeId);
    for (const g of s.gates) out.push(g.id);
  }
  return [...new Set(out)].filter((id) => index.byId.has(id));
}

/** Every flow's journey scope, computed once per index — what `sharedWith` reads. */
const FLOW_SCOPES = new WeakMap<GraphIndex, { id: string; name: string; ids: Set<string> }[]>();
function flowScopes(index: GraphIndex): { id: string; name: string; ids: Set<string> }[] {
  let cached = FLOW_SCOPES.get(index);
  if (!cached) {
    cached = [];
    for (const n of index.byId.values()) {
      if (n.kind !== 'flow') continue;
      cached.push({
        id: n.id,
        name: n.name,
        ids: new Set(journeyScope(index, flowJourney(index, n.id) ?? journey(index, n.id), flowScreenIds(index, n.id))),
      });
    }
    FLOW_SCOPES.set(index, cached);
  }
  return cached;
}

/** A test body reached something real when its static edge lands on one of these. */
const BODY_KINDS = new Set<GraphNode['kind']>(['route', 'page', 'component', 'function']);

/** worst first: a case is as good as its weakest project, never a majority (03 §3.2). */
const WEAKEST: Record<NonNullable<TestRef['run']>['status'], number> = {
  failed: 5,
  flaky: 4,
  skipped: 3,
  unknown: 2,
  passed: 1,
};
const WEAKEST_FRESHNESS: Record<NonNullable<TestRef['run']>['freshness'], number> = {
  changed: 3,
  unknown: 2,
  unchanged: 1,
};

/**
 * The coverage facts for a set of node ids. One entry point for every scope:
 * a journey, a segment, a flow, a source, a single node.
 */
/** The count scope a metric scope reads as. A moment passes its own (`count.scope.action`). */
const COUNT_SCOPE_OF: Record<MetricScope['kind'], CountScope> = {
  workspace: 'count.scope.workspace',
  source: 'count.scope.source',
  collection: 'count.scope.workspace',
  flow: 'journey.scopeAll',
  segment: 'journey.scopeHere',
  node: 'count.scope.node',
};

/** The chip over a scope's active refs — the strongest class, stale only when every run behind the word is `changed`. */
function chipOf(active: CoverageTestRef[], earning: CoverageTestRef[]): CoverageFacts['chip'] {
  return earning.length
    ? scopeFreshness(earning).state === 'stale'
      ? 'observed-stale'
      : 'observed'
    : active.some((t) => t.evidence === 'static')
      ? 'reached'
      : active.length
        ? 'declared'
        : 'none';
}

/**
 * The evidence facts every scope shares — the chip, who observed, the word,
 * the typed counts and the observing run — from one list of covering refs.
 * `coverageFor` (a journey, a screen, a flow), `stepCoverage` (one node) and
 * the per-action fold all read this, so the three can never say different
 * things about the same refs.
 */
export function evidenceFacts(
  tests: CoverageTestRef[],
  countScope: CountScope,
  source: string,
  code?: (repo?: string) => CodeAt | undefined,
): {
  chip: CoverageFacts['chip'];
  observedBy?: CoverageFacts['observedBy'];
  evidenceWord: EvidenceWord;
  verdict: TestVerdict;
  counted: CoverageCounted;
  observation?: CoverageObservation;
  testCounts: CoverageFacts['counts']['tests'];
  freshness: FreshnessFact;
} {
  const active = tests.filter((t) => !t.inactive);
  // Current evidence of the observed class is considered first; attribution chooses among it.
  // Only the refs earning the resulting word decide its freshness.
  const earning = earningRefs(active);
  const chip = chipOf(active, earning);
  const cases = tests.filter((t) => !t.runLevel);
  const byLevel = (level: TestRef['level']) => cases.filter((t) => t.level === level);
  const isDeclaredPass = (t: CoverageTestRef) => t.evidence === 'observed' && t.observedVia === 'declaration';
  const testCounts = {
    unit: byLevel('unit').length,
    integration: byLevel('integration').length,
    e2e: byLevel('e2e').length,
    observed: cases.filter((t) => t.evidence === 'observed').length,
    runLevel: tests.filter((t) => t.runLevel).length,
    declaredPassed: cases.filter(isDeclaredPass).length,
  };
  // who observed: the strongest attribution among the active observing refs
  const activeObserving = earning;
  const observedBy: CoverageFacts['observedBy'] =
    chip === 'observed' || chip === 'observed-stale'
      ? activeObserving.some((t) => !t.runLevel && !isDeclaredPass(t))
        ? 'tests'
        : activeObserving.some(isDeclaredPass)
          ? 'declaration'
          : 'runs'
      : undefined;
  // the three evidence classes, as a partition of one level's cases — the
  // observed class in its two parts, so a pass by declaration is never printed
  // as a run that was seen reaching the code (and never hidden inside one)
  const byClass = (list: CoverageTestRef[]) => [
    { key: 'count.part.declared', n: list.filter((t) => t.evidence === 'declared').length },
    { key: 'count.part.reached', n: list.filter((t) => t.evidence === 'static').length },
    {
      key: 'count.part.observed',
      n: list.filter((t) => t.evidence === 'observed' && !isDeclaredPass(t) && t.freshness !== 'changed').length,
    },
    ...(list.some((t) => t.evidence === 'observed' && t.freshness === 'changed')
      ? [
          {
            key: 'count.part.observedPast',
            n: list.filter((t) => t.evidence === 'observed' && t.freshness === 'changed').length,
          },
        ]
      : []),
    ...(list.some(isDeclaredPass)
      ? [
          {
            key: 'count.part.declaredPassed',
            n: list.filter((t) => isDeclaredPass(t) && t.freshness !== 'changed').length,
          },
        ]
      : []),
  ];
  const level = (l: TestRef['level'], unit: string, bizUnit?: string): Counted =>
    counted(byLevel(l).length, unit, countScope, `${source}.counts.tests.${l}`, {
      ...(bizUnit ? { bizUnit } : {}),
      breakdown: byClass(byLevel(l)),
    });
  const countedTests: CoverageCounted = {
    tests: counted(cases.length, 'count.unit.cases', countScope, `${source}.counts.tests (unit + integration + e2e)`, {
      bizUnit: 'journey.biz.countTests',
      breakdown: [
        { key: 'journey.testsUnit', n: testCounts.unit },
        { key: 'journey.testsIntegration', n: testCounts.integration },
        { key: 'journey.testsE2e', n: testCounts.e2e },
      ],
    }),
    e2e: level('e2e', 'journey.testsE2e', 'journey.biz.countE2e'),
    unit: level('unit', 'journey.testsUnit'),
    integration: level('integration', 'journey.testsIntegration'),
    observed: counted(
      testCounts.observed,
      'journey.testsObserved',
      countScope,
      `${source}.counts.tests.observed`,
      testCounts.declaredPassed || cases.some((t) => t.evidence === 'observed' && t.freshness === 'changed')
        ? {
            breakdown: byClass(cases.filter((t) => t.evidence === 'observed')).filter(
              (p) => p.key !== 'count.part.declared' && p.key !== 'count.part.reached',
            ),
          }
        : {},
    ),
    runReports: counted(testCounts.runLevel, 'count.unit.runReports', countScope, `${source}.counts.tests.runLevel`),
  };
  // the run that earned the observed class, and only that run: the refs behind
  // the word (`earningRefs`) — a declaration's cases, the cases coverage placed,
  // or the coverage reports when nothing named a case. A coverage report's
  // `unknown` beside a declaration's passed cases made the tip say *verdict:
  // unknown* under *passed, by its own declaration* (swarm 2026-10-05).
  const observing = earning;
  let observation: CoverageObservation | undefined;
  if (observedBy && observing.length) {
    const timed = observing.filter((t) => t.at);
    observation = {
      by: observedBy,
      at:
        timed
          .map((t) => t.at!)
          .sort()
          .at(-1) ?? '',
      status: observing.reduce(
        (worst, t) => (WEAKEST[t.status ?? 'unknown']! > WEAKEST[worst]! ? (t.status ?? 'unknown') : worst),
        'passed' as NonNullable<TestRef['run']>['status'],
      ),
      freshness: observing.reduce(
        (worst, t) =>
          WEAKEST_FRESHNESS[t.freshness ?? 'unknown']! > WEAKEST_FRESHNESS[worst]! ? (t.freshness ?? 'unknown') : worst,
        'unchanged' as NonNullable<TestRef['run']>['freshness'],
      ),
      ...(changedByOfRefs(observing) ? { changedBy: changedByOfRefs(observing) } : {}),
      cases: observing.filter((t) => !t.runLevel).length,
      reports: observing.filter((t) => t.runLevel).length,
      ...(observing.some(isDeclaredPass) ? { declared: observing.filter(isDeclaredPass).length } : {}),
    };
  }
  const word = evidenceWord(chip, observedBy);
  const freshness = scopeFreshness(observing, code);
  // a coverage report records no verdict: the word it earns (*seen by a coverage run*) has no run status beside it
  const verdict = testVerdict(
    tests,
    word,
    observation && observation.by !== 'runs' ? observation.status : undefined,
    countScope,
    source,
    freshness,
  );
  return {
    chip,
    ...(observedBy ? { observedBy } : {}),
    evidenceWord: verdict.word,
    verdict,
    counted: countedTests,
    ...(observation ? { observation } : {}),
    testCounts,
    freshness,
  };
}

/**
 * The freshness fact of a scope: over the runs that observed it — the runs the
 * chip's *stale* is about — or, where nothing observed, over the covering
 * tests' own runs (*their own last run*). Inactive cases read nothing.
 */
export function scopeFreshness(active: CoverageTestRef[], code?: (repo?: string) => CodeAt | undefined): FreshnessFact {
  const observing = active.filter((t) => t.evidence === 'observed' && t.freshness);
  const list = observing.length ? observing : active.filter((t) => t.at && t.freshness);
  return freshnessFact(
    list.map((t) => ({
      freshness: t.freshness!,
      ...(t.changedBy ? { changedBy: t.changedBy } : {}),
      ...(t.at ? { at: t.at } : {}),
      ...(t.commit ? { commit: t.commit } : {}),
      repo: t.id.split('::')[0]!,
    })),
    code ?? ((repo) => list.find((t) => t.id.split('::')[0] === repo)?.codeAt),
  );
}

/** The run parts of a verdict's `runs`, in print order — the source cards' parts (`testsSurface().sources[].counted.cases`). */
const RUN_PARTS = ['passed', 'failed', 'skipped', 'flaky'] as const;

/**
 * The cell's one verdict from its refs (see `TestVerdict`): the word the fold
 * chose, the status of the run behind it, and every case by its own last run.
 * `evidenceFacts` calls it for every scope — a journey, a screen, an action, a
 * step — so no printer derives a verdict for itself.
 */
export function testVerdict(
  tests: CoverageTestRef[],
  word: EvidenceWord,
  status: CoverageObservation['status'] | undefined,
  countScope: CountScope,
  source: string,
  freshness = scopeFreshness(tests),
): TestVerdict {
  word = labelledWord(word, freshness);
  const cases = tests.filter((t) => !t.runLevel);
  const n = (s: string) => cases.filter((t) => t.status === s).length;
  // a verdict nobody recorded and no run at all read as one absence, as on the source cards
  const noRun = cases.filter((t) => !t.status || !(RUN_PARTS as readonly string[]).includes(t.status)).length;
  const runs = counted(
    cases.length,
    'count.unit.cases',
    countScope,
    `${source}.verdict.runs (each case's own last run)`,
    {
      bizUnit: 'journey.biz.countTests',
      breakdown: [
        ...RUN_PARTS.map((s) => ({ key: `count.part.${s}`, n: n(s) })),
        { key: 'count.part.noRun', n: noRun },
      ],
    },
  );
  const projectSplit = projectSplitOf(cases);
  return {
    word,
    ...(status && word.cls !== 'none' && word.cls !== 'declared' && word.cls !== 'reached' ? { status } : {}),
    runs,
    scopeWord: scopeWord(countScope),
    failed: n('failed'),
    skipped: n('skipped'),
    flaky: n('flaky'),
    ...(projectSplit ? { projectSplit } : {}),
  };
}

/** The passed cases a project skipped, folded: which projects passed them, which skipped them and why. */
function projectSplitOf(cases: Pick<CoverageTestRef, 'status' | 'projects'>[]): ProjectSplit | undefined {
  let n = 0;
  const passedOn = new Set<string>();
  const skippedOn = new Map<string, Set<string>>();
  for (const c of cases) {
    if (c.status !== 'passed' || !c.projects?.some((p) => p.status === 'skipped')) continue;
    n++;
    for (const p of c.projects) {
      if (p.status === 'passed') passedOn.add(p.project);
      else if (p.status === 'skipped') {
        const r = skippedOn.get(p.project) ?? new Set<string>();
        if (p.reason) r.add(p.reason);
        skippedOn.set(p.project, r);
      }
    }
  }
  if (!n) return undefined;
  const split: ProjectSplit = {
    n,
    passedOn: [...passedOn].sort(),
    skippedOn: [...skippedOn]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([project, r]) => ({ project, reasons: [...r].sort() })),
  };
  split.words = {
    text: projectSplitWords(split),
    biz: projectSplitWords(split, true),
    short: projectSplitWords(split, false, 'professional', { reasons: false }),
    shortBiz: projectSplitWords(split, true, 'professional', { reasons: false }),
    skipped: projectSkippedList(split),
  };
  return split;
}

/**
 * One case's projects (or a scope's split) as the one sentence every printer uses: *passed on desktop-1440 · skipped
 * on mobile-390 (the ops console is designed for desktop)*; *n of them …* for more than one case; the business twin
 * says *not run on … by its own condition*. A project with several written reasons says how many.
 */
export function projectSplitWords(
  split: ProjectSplit,
  business = false,
  register: Register = 'professional',
  opts: { reasons?: boolean } = {},
): string {
  const skipped =
    opts.reasons === false ? split.skippedOn.map((s) => s.project).join(', ') : projectSkippedList(split, register);
  const key = `tests.${business ? 'biz.' : ''}${split.n === 1 ? 'projectSplit' : 'projectSplitMany'}`;
  return fill(t(key, register), { n: String(split.n), passed: split.passedOn.join(', '), skipped });
}

/** The skipped projects of a split, each with its quoted reason (or how many it wrote): *mobile-390 (…)*. */
function projectSkippedList(split: ProjectSplit, register: Register = 'professional'): string {
  return split.skippedOn
    .map((s) =>
      s.reasons.length === 1
        ? fill(t('tests.projectSkipped', register), { project: s.project, reason: s.reasons[0]! })
        : s.reasons.length > 1
          ? fill(t('tests.projectSkipped', register), {
              project: s.project,
              reason: fill(t('tests.projectReasons', register), { n: String(s.reasons.length) }),
            })
          : s.project,
    )
    .join(', ');
}

/** A case no project passed, by its projects: *skipped on desktop-1440 (live only), mobile-390 (…)* — '' for one project. */
export function projectSkipWords(
  projects: TestRunProject[] | undefined,
  business = false,
  register: Register = 'professional',
): string {
  if (!projects?.length) return '';
  const skipped = projects
    .filter((p) => p.status === 'skipped')
    .map((p) =>
      !p.project
        ? (p.reason ?? '')
        : p.reason
          ? fill(t('tests.projectSkipped', register), { project: p.project, reason: p.reason })
          : p.project,
    )
    .filter(Boolean)
    .join(', ');
  return skipped ? fill(t(business ? 'tests.biz.skippedOn' : 'tests.skippedOn', register), { skipped }) : '';
}

/** A case's projects as a split (passed on one, skipped on another), for `projectSplitWords`; undefined otherwise. */
export function caseProjectSplit(c: Pick<CoverageTestRef, 'status' | 'projects'>): ProjectSplit | undefined {
  return projectSplitOf([c]);
}

const fill = (s: string, vars: Record<string, string>) => s.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);

/**
 * The refs that earned an observed word, strongest attribution first: the
 * cases a results report named and coverage placed (with any passed by their
 * declaration beside them), else the end-to-end cases that passed for what
 * they declare, else the coverage reports that name no case. Empty when
 * nothing observed.
 */
function earningRefs(active: CoverageTestRef[]): CoverageTestRef[] {
  const all = active.filter((t) => t.evidence === 'observed');
  // Attribution ranks within one evidence class. Current evidence of that class must not be
  // hidden by an older case with a stronger attribution: its old pass is not a current verdict.
  const current = all.filter((t) => t.freshness === 'unchanged');
  const observing = current.length ? current : all;
  const isDeclaredPass = (t: CoverageTestRef) => t.observedVia === 'declaration';
  if (observing.some((t) => !t.runLevel && !isDeclaredPass(t))) return observing.filter((t) => !t.runLevel);
  if (observing.some(isDeclaredPass)) return observing.filter(isDeclaredPass);
  return observing;
}

/**
 * `opts.level` keeps the cases of one test level only — the Tests page's level
 * filter, which used to change the header and leave every journey row's
 * evidence at every level (swarm round 2, finding 1.8). The metric is the
 * scope's own and is not filtered; its part for the level is `metric.parts`.
 */
export function coverageFor(
  index: GraphIndex,
  nodeIds: string[],
  scope: MetricScope,
  countScope?: CountScope,
  opts: { level?: TestRef['level'] } = {},
): CoverageFacts {
  const ids = [...new Set(nodeIds)].filter((id) => {
    const n = index.byId.get(id);
    // a declared-but-unbuilt route cannot be "uncovered": there is nothing to test yet
    return !!n && !isDeclaredOnly(n);
  });
  const metric = computeMetric(index, 'test-coverage', { ...scope, nodeIds: ids });
  const byTest = new Map<string, CoverageTestRef>();
  let declared = 0;
  let observed = 0;
  for (const id of ids) {
    const node = index.byId.get(id);
    for (const t of testsCovering(index, id)) {
      if (opts.level && t.level !== opts.level) continue;
      if (t.evidence === 'declared') declared++;
      if (t.evidence === 'observed') observed++;
      const ref = toCoverageRef(index, t, node);
      const existing = byTest.get(t.id);
      // one row per test: keep the strongest class it contributes anywhere in scope
      if (!existing || EVIDENCE_RANK[existing.evidence]! < EVIDENCE_RANK[ref.evidence]!) byTest.set(t.id, ref);
    }
  }
  const tests = [...byTest.values()].sort((a, b) => a.level.localeCompare(b.level) || a.name.localeCompare(b.name));
  const runs = tests.filter((t) => t.at).sort((a, b) => (b.at! > a.at! ? 1 : -1));
  const last = runs[0];
  const what = scope.label ?? 'this';

  // ── the e2e word and its lift (03 §3.5) — an inactive case lifts nothing ──
  const active = tests.filter((t) => !t.inactive);
  const e2eRefs = active.filter((t) => t.level === 'e2e');
  const lifts = (t: CoverageTestRef): 'observed' | 'reached' | 'declared' =>
    t.evidence === 'observed'
      ? 'observed'
      : t.evidence === 'static' && BODY_KINDS.has(t.reaches.kind)
        ? 'reached'
        : 'declared';
  const WORD_RANK = { declared: 1, reached: 2, observed: 3 } as const;
  let e2e: CoverageFacts['e2e'] = 'none';
  let via: CoverageTestRef | undefined;
  for (const t of e2eRefs) {
    const word = lifts(t);
    if (e2e !== 'none' && WORD_RANK[word] < WORD_RANK[e2e as 'declared' | 'reached' | 'observed']) continue;
    // strongest class first, then the lowest line — one deterministic lifting test
    if (e2e !== 'none' && word === e2e && via && (via.loc?.line ?? Infinity) <= (t.loc?.line ?? Infinity)) continue;
    e2e = word;
    via = t;
  }
  const e2eVia = via
    ? {
        nodeId: via.reaches.nodeId,
        name: via.reaches.name,
        testId: via.id,
        testName: via.name,
        ...(via.loc?.path ? { file: via.loc.path } : {}),
        ...(via.loc?.line != null ? { line: via.loc.line } : {}),
        ...(via.observedVia ? { via: via.observedVia } : {}),
        sharedWith:
          scope.kind === 'flow'
            ? flowScopes(index)
                .filter((f) => f.id !== scope.flowId && f.ids.has(via!.reaches.nodeId))
                .map((f) => ({ id: f.id, name: f.name }))
            : [],
      }
    : undefined;

  // ── the chip, the word, the typed counts and the observing run: one helper for every scope ──
  const facts = evidenceFacts(
    tests,
    countScope ?? COUNT_SCOPE_OF[scope.kind],
    `coverageFor(${scope.kind})`,
    codeAtOfIndex(index),
  );
  const chip = facts.chip;

  // ── whose evidence is it? A flow whose design declares screens and has built
  // none of them cannot have been exercised as that flow: every covering test
  // reached code it shares with others. `built` is counted by the same rule the
  // matrix row counts it (`loc` on the screen node), so the two cannot disagree.
  let sharedEvidence: CoverageFacts['sharedEvidence'];
  let builtOnly: EvidenceWord['builtOnly'];
  if (scope.kind === 'flow' && scope.flowId && chip !== 'none') {
    const screenIds = flowScreenIds(index, scope.flowId);
    const built = screenIds.filter((id) => index.byId.get(id)?.loc).length;
    if (screenIds.length && !built) sharedEvidence = { screens: screenIds.length };
    // partly built: the word is a verdict over the built screens only, and says so (swarm round 3, finding 3)
    else if (built < screenIds.length) builtOnly = { built, of: screenIds.length };
  }
  if (builtOnly) {
    facts.evidenceWord = { ...facts.evidenceWord, builtOnly };
    facts.verdict = { ...facts.verdict, word: facts.evidenceWord };
  }
  // the release brief's rule over this journey's own declared cases, carried so a word beside it is never alone
  const held =
    scope.kind === 'flow' && scope.flowId
      ? ownCaseHold(index, [scope.flowId, index.byId.get(scope.flowId)?.design?.id ?? ''], tests).hold
      : undefined;
  if (held?.words && (facts.evidenceWord.cls === 'observed' || facts.evidenceWord.cls === 'stale')) {
    facts.evidenceWord = { ...facts.evidenceWord, held: held.words };
    facts.verdict = { ...facts.verdict, word: facts.evidenceWord };
  }

  // ── the run: the weakest verdict across the covering tests' runs ──
  const withRuns = active.filter((t) => t.at);
  let run: CoverageFacts['run'];
  if (withRuns.length) {
    const status = withRuns.reduce(
      (worst, t) => (WEAKEST[t.status ?? 'unknown']! > WEAKEST[worst]! ? (t.status ?? 'unknown') : worst),
      'passed' as NonNullable<TestRef['run']>['status'],
    );
    const freshness = withRuns.reduce(
      (worst, t) =>
        WEAKEST_FRESHNESS[t.freshness ?? 'unknown']! > WEAKEST_FRESHNESS[worst]! ? (t.freshness ?? 'unknown') : worst,
      'unchanged' as NonNullable<TestRef['run']>['freshness'],
    );
    const changedBy = freshness === 'changed' ? changedByOfRefs(withRuns) : undefined;
    run = {
      status,
      freshness,
      ...(changedBy ? { changedBy } : {}),
      at: withRuns
        .map((t) => t.at!)
        .sort()
        .at(-1)!,
      projects: [...new Set(withRuns.map((t) => t.project).filter((p): p is string => !!p))].sort(),
    };
  }

  // ── counts: distinct test cases per level, the report counted apart ──
  const testCounts = facts.testCounts;

  // a segment's numbers overlap its neighbours' — said once, in the sentence
  const segmentCaveat =
    scope.kind === 'segment' ? ' Segments overlap the journey and each other: they do not add up.' : '';
  const observedBy = facts.observedBy;
  return {
    metric,
    counts: {
      nodes: metric.denominator,
      covered: metric.numerator,
      unit: metric.parts?.['unit']?.numerator ?? 0,
      integration: metric.parts?.['integration']?.numerator ?? 0,
      e2e: metric.parts?.['e2e']?.numerator ?? 0,
      declared,
      observed,
      observedTests: testCounts.observed,
      tests: testCounts,
    },
    e2e,
    ...(e2eVia ? { e2eVia } : {}),
    verifiedEndToEnd: e2e === 'observed',
    chip,
    ...(observedBy ? { observedBy } : {}),
    evidenceWord: facts.evidenceWord,
    verdict: facts.verdict,
    counted: facts.counted,
    ...(facts.observation ? { observation: facts.observation } : {}),
    ...(facts.freshness.state !== 'none' ? { freshness: facts.freshness } : {}),
    ...(sharedEvidence ? { sharedEvidence } : {}),
    ...(held ? { held } : {}),
    ...(run ? { run } : {}),
    tests,
    ...(last?.at
      ? {
          lastRun: {
            at: last.at,
            status: last.status ?? 'unknown',
            freshness: last.freshness ?? 'unknown',
            stale: !!last.stale,
            ...(last.changedBy ? { changedBy: last.changedBy } : {}),
          },
        }
      : {}),
    note: noteFor(tests, metric.numerator, metric.denominator, what) + segmentCaveat,
  };
}

/**
 * The evidence word for a chip and its attribution — one decision, read by the
 * HUD's journey header and tests foot, the flow status table, the Tests tab and
 * MCP. The class is the shape of the claim (four evidence classes, a closed
 * set); the key is what to print.
 *
 * `observed` carried only by run-level coverage earns the run's word, not the
 * case's: a coverage report says a run reached this code and does not say which
 * test did. The class does not change — istanbul coverage **is** observed
 * evidence, and downgrading it would drop a real fact (the Tests tab settled
 * this in B3.3) — only the attribution does. A stale run keeps the stale word
 * whoever observed it: the run being older than the code is the louder fact.
 */
export function evidenceWord(chip: CoverageFacts['chip'], observedBy?: CoverageFacts['observedBy']): EvidenceWord {
  const runs = observedBy === 'runs';
  // a results report says the case passed; the case says what it covers. Worded
  // as exactly that, never as a run seen reaching the code (docs/COUNTS.md §2 #13)
  if (observedBy === 'declaration' && (chip === 'observed' || chip === 'observed-stale'))
    return chip === 'observed-stale'
      ? { cls: 'stale', key: 'tests.evidence.declaredPassedStale', biz: 'journey.biz.testsRun.declaredPassedStale' }
      : { cls: 'observed', key: 'tests.evidence.declaredPassed', biz: 'journey.biz.testsRun.declaredPassed' };
  // *verified* means a results report named a case that ran over this code —
  // stale or not. A coverage report alone says *seen by a coverage run*: until
  // 2026-09-25 a stale one said *verified · stale* on every reference-app screen whose
  // only run was a coverage report, above `0 observed` (pass swarm, staff
  // engineer's blocker). The class stays `stale`; only the attribution moves.
  if (chip === 'observed-stale')
    return runs
      ? { cls: 'stale', key: 'tests.evidence.runSeenStale', biz: 'journey.biz.testsRun.runOnlyStale' }
      : { cls: 'stale', key: 'journey.evidence.stale', biz: 'journey.biz.testsRun.stale' };
  if (chip === 'observed')
    return runs
      ? { cls: 'observed', key: 'tests.evidence.runSeen', biz: 'journey.biz.testsRun.runOnly' }
      : { cls: 'observed', key: 'journey.evidence.observed', biz: 'journey.biz.testsRun.observed' };
  if (chip === 'reached') return { cls: 'reached', key: 'journey.evidence.reached', biz: 'journey.biz.testsRun.none' };
  if (chip === 'declared')
    return { cls: 'declared', key: 'journey.evidence.declared', biz: 'journey.biz.testsRun.none' };
  return { cls: 'none', key: 'journey.absent.noneIndexed' };
}

/**
 * The nodes at this node's own `file:line` that are the same place in the code:
 * a route and the handler it `calls` declared on the route's line (a Next.js
 * `route.ts` exporting `POST`, say). Nothing else — a module, a sibling export on
 * another line, or a caller elsewhere stays its own cell.
 */
export function sameLocTwins(index: GraphIndex, node: GraphNode): string[] {
  const at = node.loc;
  if (!at?.path || at.line == null) return [];
  const same = (n: GraphNode | undefined): boolean =>
    !!n?.loc && n.loc.path === at.path && n.loc.line === at.line && (n.loc.repo ?? '') === (at.repo ?? '');
  const out: string[] = [];
  if (node.kind === 'route') {
    for (const e of index.out.get(node.id) ?? []) {
      if (e.kind === 'calls' && index.byId.get(e.to)?.kind === 'function' && same(index.byId.get(e.to))) out.push(e.to);
    }
  } else if (node.kind === 'function') {
    for (const e of index.in.get(node.id) ?? []) {
      if (e.kind === 'calls' && index.byId.get(e.from)?.kind === 'route' && same(index.byId.get(e.from)))
        out.push(e.from);
    }
  }
  return [...new Set(out)];
}

/**
 * The nodes whose tests are read with this node's own because the code makes them one place:
 * `sameLocTwins` (a route and the handler it calls at the same file:line), and through such a twin
 * the handler a method hands its whole body to — the `calls` edge the TS/JS adapter stamps
 * `via: 'delegate'` for a controller method that is one `return handler(…)`. From the handler's
 * side the same relation is walked backwards (the method, then the method's route), so the three
 * carry one verdict whichever of them a surface asks about. Nothing deeper: a function the handler
 * calls is its own cell, as today.
 */
export function cellTwins(index: GraphIndex, node: GraphNode): { sameLoc: string[]; delegates: string[] } {
  const sameLoc = sameLocTwins(index, node);
  const isDelegate = (e: GraphEdge) => e.kind === 'calls' && e.meta?.via === 'delegate';
  const delegates = new Set<string>();
  for (const id of [node.id, ...sameLoc]) {
    for (const e of index.out.get(id) ?? [])
      if (isDelegate(e) && index.byId.get(e.to)?.kind === 'function') delegates.add(e.to);
  }
  if (node.kind === 'function') {
    for (const e of index.in.get(node.id) ?? []) {
      if (!isDelegate(e)) continue;
      const method = index.byId.get(e.from);
      if (method?.kind !== 'function') continue;
      delegates.add(method.id);
      for (const twin of sameLocTwins(index, method)) delegates.add(twin);
    }
  }
  for (const id of [node.id, ...sameLoc]) delegates.delete(id);
  return { sameLoc, delegates: [...delegates] };
}

/** One step's coverage — what the journey band's foot and the code gutter read. */
export function stepCoverage(index: GraphIndex, nodeId: string): StepCoverage | undefined {
  const node = index.byId.get(nodeId);
  if (!node || isDeclaredOnly(node)) return undefined;
  // one place in the code, one verdict: a route and the handler it calls at the same file and
  // line — and the handler that method only delegates to — read their tests together, each ref
  // once at its strongest
  const { sameLoc: twins, delegates } = cellTwins(index, node);
  const byTest = new Map<string, CoverageTestRef>();
  for (const id of [nodeId, ...twins, ...delegates]) {
    const at = index.byId.get(id);
    for (const t of testsCovering(index, id)) {
      const ref = toCoverageRef(index, t, at);
      const have = byTest.get(t.id);
      if (!have || EVIDENCE_RANK[have.evidence]! < EVIDENCE_RANK[ref.evidence]!) byTest.set(t.id, ref);
    }
  }
  const tests = [...byTest.values()];
  const facts = evidenceFacts(tests, 'count.scope.node', 'stepCoverage()', codeAtOfIndex(index));
  const typed = {
    chip: facts.chip,
    ...(facts.observedBy ? { observedBy: facts.observedBy } : {}),
    evidenceWord: facts.evidenceWord,
    verdict: facts.verdict,
    counted: facts.counted,
    ...(facts.observation ? { observation: facts.observation } : {}),
    ...(facts.freshness.state !== 'none' ? { freshness: facts.freshness } : {}),
    ...(twins.length ? { sameLoc: twins } : {}),
    ...(delegates.length ? { delegates } : {}),
  };
  // nothing reaches it: the chip and the word say so, and six zero counts would only weigh the payload
  if (!tests.length)
    return {
      unit: 0,
      e2e: 0,
      tests: [],
      observed: false,
      note: 'No test reaches this step.',
      chip: facts.chip,
      evidenceWord: facts.evidenceWord,
      verdict: facts.verdict,
    };
  const e2e = tests.filter((t) => t.level === 'e2e').length;
  return {
    unit: tests.length - e2e,
    e2e,
    tests,
    observed: tests.some((t) => t.evidence === 'observed'),
    note: noteFor(tests, 1, 1, node.name),
    ...typed,
  };
}

/**
 * The node ids a segment covers: its screen, its markers and the gates it meets.
 * A marker that folds a run-time choice stands for every candidate behind that
 * call — each is real code a test can reach, so all of them stay in the
 * denominator even though the band draws one place (blocker 3).
 */
function segmentNodeIds(segment: JourneySummary['segments'][number]): string[] {
  return [
    ...(segment.screen ? [segment.screen.id] : []),
    ...segment.markers.flatMap((m) => (m.choice ? m.choice.candidates.map((c) => c.nodeId) : [m.nodeId])),
    ...segment.gates.flatMap((g) => g.places?.map((p) => p.id) ?? [g.id]),
    // a config check is still code the screen's walk runs: it counts toward what tests reach (gates.ts)
    ...(segment.configChecks ?? []).map((g) => g.id),
  ];
}

/**
 * Whether a segment's screen is **designed, not built**: its design says so, or
 * — with no design status — it has no source location. The Map's street draws
 * the same screen as *planned* by the same rule (`lib/map-model.js`).
 */
export function segmentNotBuilt(segment: JourneySummary['segments'][number]): boolean {
  const sc = segment.screen;
  if (!sc) return false;
  return sc.designStatus === 'design-only' || (!sc.designStatus && !sc.loc);
}

/** The routes a not-built screen will call: its call markers and the operations its design declares that a route serves. */
function plannedRouteIds(segment: JourneySummary['segments'][number]): string[] {
  return [
    ...segment.markers
      .filter((m) => m.kind === 'call')
      .flatMap((m) => (m.choice ? m.choice.candidates.map((c) => c.nodeId) : [m.nodeId])),
    ...segment.declaredOnly.map((d) => d.routeId).filter((id): id is string => !!id),
  ];
}

/**
 * One screen's coverage. A built screen reads every node it covers
 * (`segmentNodeIds`). A **designed, not-built** screen has no code, so no test
 * can reach it and it carries no verdict: the facts are the cases that reach
 * the routes it will call, scoped `count.scope.route`, with the absence word
 * *not built* and `notBuilt` set — never *passed* on a screen with no code
 * (swarm round 2, 2026-10-06: *Tracking — paid* read *passed · 111 test cases*).
 */
export function segmentCoverage(
  index: GraphIndex,
  segment: JourneySummary['segments'][number],
  label: string,
): CoverageFacts {
  if (!segmentNotBuilt(segment)) return coverageFor(index, segmentNodeIds(segment), { kind: 'segment', label });
  const reach = coverageFor(index, plannedRouteIds(segment), { kind: 'segment', label }, 'count.scope.route');
  const { observedBy: _by, observation: _obs, e2eVia: _via, ...rest } = reach;
  return {
    ...rest,
    e2e: 'none',
    verifiedEndToEnd: false,
    chip: 'none',
    evidenceWord: NOT_BUILT_WORD,
    verdict: notBuiltVerdict(reach.verdict),
    notBuilt: true,
    note: `${label} is designed, not built: no test can reach a screen with no code.`,
  };
}

const NOT_BUILT_WORD: EvidenceWord = { cls: 'none', key: 'journey.absent.notBuilt' };

/** A verdict on a scope with no code: the absence word, no status — the runs stay, they are the cases' own. */
function notBuiltVerdict(v: TestVerdict): TestVerdict {
  const { status: _status, ...rest } = v;
  return { ...rest, word: NOT_BUILT_WORD, notBuilt: true };
}

/** An action on a designed, not-built screen: the same rule as its screen — no word, no status, the observing run dropped. */
function notBuiltMoment(m: MomentCoverage): MomentCoverage {
  const { observedBy: _by, observation: _obs, ...rest } = m;
  return { ...rest, chip: 'none', evidenceWord: NOT_BUILT_WORD, verdict: notBuiltVerdict(m.verdict) };
}

/**
 * One action's tests: every test reaching a step inside it, each once, with
 * the strongest class it carries there — the same refs the Sheet's *Verified
 * by* cell used to fold for itself in the viewer.
 */
function momentCoverage(index: GraphIndex, stepNode: Map<number, string>, from: number, to: number): MomentCoverage {
  const byTest = new Map<string, CoverageTestRef>();
  const seen = new Set<string>();
  for (let o = from; o <= to; o++) {
    const id = stepNode.get(o);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const node = index.byId.get(id);
    if (!node || isDeclaredOnly(node)) continue;
    for (const t of testsCovering(index, id)) {
      const ref = toCoverageRef(index, t, node);
      const have = byTest.get(t.id);
      if (!have || EVIDENCE_RANK[have.evidence]! < EVIDENCE_RANK[ref.evidence]!) byTest.set(t.id, ref);
    }
  }
  const tests = [...byTest.values()];
  const facts = evidenceFacts(tests, 'count.scope.action', 'journeySummary().coverage.moments', codeAtOfIndex(index));
  const withRuns = tests.filter((t) => !t.inactive && t.at);
  const run: CoverageFacts['run'] | undefined = withRuns.length
    ? {
        status: withRuns.reduce(
          (w, t) => (WEAKEST[t.status ?? 'unknown']! > WEAKEST[w]! ? (t.status ?? 'unknown') : w),
          'passed' as NonNullable<TestRef['run']>['status'],
        ),
        freshness: withRuns.reduce(
          (w, t) =>
            WEAKEST_FRESHNESS[t.freshness ?? 'unknown']! > WEAKEST_FRESHNESS[w]! ? (t.freshness ?? 'unknown') : w,
          'unchanged' as NonNullable<TestRef['run']>['freshness'],
        ),
        ...(changedByOfRefs(withRuns) ? { changedBy: changedByOfRefs(withRuns) } : {}),
        at: withRuns
          .map((t) => t.at!)
          .sort()
          .at(-1)!,
        projects: [...new Set(withRuns.map((t) => t.project).filter((p): p is string => !!p))].sort(),
      }
    : undefined;
  return {
    chip: facts.chip,
    ...(facts.observedBy ? { observedBy: facts.observedBy } : {}),
    evidenceWord: facts.evidenceWord,
    verdict: facts.verdict,
    counted: facts.counted,
    ...(facts.observation ? { observation: facts.observation } : {}),
    ...(run ? { run } : {}),
    ...(facts.freshness.state !== 'none' ? { freshness: facts.freshness } : {}),
  };
}

/**
 * The coverage of one screen of a journey (`seg`), or of one action inside it
 * (`seg` + `action`), with its test list — what the Tests page prints when a
 * door from the journey opens it scoped to that cell (swarm 2026-10-05: *open
 * the list* and the Sheet's tests line dropped the scope). Folded over the same
 * node ids and by the same `evidenceFacts` as `journeyCoverage`'s segment and
 * moment entries, so the page's verdict is the cell's verdict. Undefined when
 * the summary has no such segment or action.
 */
export function cellCoverage(
  index: GraphIndex,
  j: Journey,
  summary: JourneySummary,
  seg: number,
  action?: number,
): { label: string; facts: CoverageFacts } | undefined {
  const sg = summary.segments[seg];
  if (!sg) return undefined;
  const label = sg.screen?.name ?? `step ${sg.index + 1} of ${summary.entry.name}`;
  if (action == null) return { label, facts: segmentCoverage(index, sg, label) };
  const mo = sg.moments[action];
  if (!mo) return undefined;
  const stepNode = new Map(j.steps.map((st) => [st.order, st.nodeId] as const));
  const ids: string[] = [];
  for (let o = mo.from; o <= mo.to; o++) {
    const id = stepNode.get(o);
    if (id) ids.push(id);
  }
  const here = `${label} · ${mo.label}`;
  const facts = coverageFor(index, ids, { kind: 'segment', label: here }, 'count.scope.action');
  if (!segmentNotBuilt(sg)) return { label: here, facts };
  const { observedBy: _by, observation: _obs, e2eVia: _via, ...rest } = facts;
  return {
    label: here,
    facts: {
      ...rest,
      e2e: 'none',
      verifiedEndToEnd: false,
      chip: 'none',
      evidenceWord: NOT_BUILT_WORD,
      verdict: notBuiltVerdict(facts.verdict),
      notBuilt: true,
    },
  };
}

/**
 * The cases behind a table's accessors (`verifiedThrough`) by their own last
 * runs — each case once. A table carries no evidence word (no test touches it),
 * so its foot prints this count and no verdict.
 */
export function viaRuns(refs: CoverageTestRef[]): Counted {
  const once = [...new Map(refs.map((r) => [r.id, r] as const)).values()];
  return testVerdict(
    once,
    { cls: 'none', key: 'journey.absent.noneIndexed' },
    undefined,
    'count.scope.node',
    'verifiedThrough()',
  ).runs;
}

/**
 * One case's own word, by the same rule as a scope's: the case alone as the
 * scope. A list of cases prints this beside each name, so a row never words its
 * evidence differently from the chip above it.
 */
export function caseWord(ref: CoverageTestRef, code?: (repo?: string) => CodeAt | undefined): EvidenceWord {
  // the fold's answer for the case alone; `caseWordOf` (stamped on every ref as `word`) is pinned equal to it
  const word = evidenceFacts([{ ...ref, inactive: false }], 'count.scope.node', 'caseWord()', code).evidenceWord;
  return ref.word?.label && !code ? { ...word, label: ref.word.label } : word;
}

/**
 * The tests fold for a journey: the whole walk, then one entry per segment.
 * Returns undefined when the graph carries no `test` node at all, so a graph
 * ingested before this pass serves byte-identical journeys.
 */
export function journeyCoverage(index: GraphIndex, j: Journey, summary: JourneySummary): JourneyCoverage | undefined {
  let hasTests = false;
  for (const n of index.byId.values()) {
    if (n.kind === 'test') {
      hasTests = true;
      break;
    }
  }
  if (!hasTests) return undefined;
  const label = summary.entry.name;
  // One scope, one denominator (R9): the flow's **full** screen list, not the
  // list this summary's band happened to draw. A non-flow entry (a page, a
  // route) has no `renders` edges, so its own screens stand in.
  const declaredScreens = flowScreenIds(index, j.entryId);
  const journeyIds = journeyScope(index, j, declaredScreens.length ? declaredScreens : summary.user.map((u) => u.id));
  const stepNode = new Map(j.steps.map((st) => [st.order, st.nodeId] as const));
  return {
    journey: coverageFor(index, journeyIds, { kind: 'flow', label, flowId: j.entryId }),
    segments: summary.segments.map((sg) =>
      segmentCoverage(index, sg, sg.screen?.name ?? `step ${sg.index + 1} of ${label}`),
    ),
    moments: summary.segments.map((sg) =>
      sg.moments.map((mo) => {
        const m = momentCoverage(index, stepNode, mo.from, mo.to);
        return segmentNotBuilt(sg) ? notBuiltMoment(m) : m;
      }),
    ),
  };
}

/**
 * `journeySummary()`'s one-line tail: attach the coverage fold and hand the
 * summary back. Additive — a graph with no tests is untouched.
 */
export function withJourneyCoverage(index: GraphIndex, j: Journey, summary: JourneySummary): JourneySummary {
  const coverage = journeyCoverage(index, j, summary);
  if (coverage) summary.coverage = coverage;
  return summary;
}

/** Every `test` node in scope, for the catalogue surfaces. */
export function testNodes(index: GraphIndex, scope?: Set<string> | null): GraphNode[] {
  const out: GraphNode[] = [];
  for (const n of index.byId.values()) {
    if (n.kind !== 'test' || !n.test) continue;
    const repo = n.loc?.repo ?? n.id.split('::')[0]!;
    if (scope && !scope.has(repo)) continue;
    out.push(n);
  }
  return out.sort((a, b) => a.test!.file.localeCompare(b.test!.file) || (a.loc?.line ?? 0) - (b.loc?.line ?? 0));
}
