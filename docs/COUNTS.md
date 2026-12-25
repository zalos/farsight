# The counts ledger

> Every number Farsight prints, where it comes from, what it counts and what it counts over. Open it before you
> print a number, change one, or answer a reader who says two numbers disagree. Source of truth for the rule
> *"no number moves without evidence, and every number names what it counts and the scope it counts over"*.

**The rule.** One concept → one number everywhere. Two numbers → two names and a printed scope.

**How it is enforced.** The folds hand out each number as a `Counted` (`packages/core/src/counts.ts`), beside the
plain numeric field it always had. A `Counted` carries its words, its scope and the field it was read from, so a
surface never chooses them. `packages/core/test/counts.test.ts` pins the decisions below;
`countedProblems()` rejects a count whose keys are missing or undefined, whose scope is not in `COUNT_SCOPES`, or
whose breakdown does not sum to it. Lint RULE 5 covers every `count.*` key, so a scope or a part can be printed
in the business lens.

Measured on the reference app's graph (its `graph.json`, sync 64, source `0a88031`) and the dogfood graph (sync 45),
2026-09-25, against the core on branch `fix/counts-ledger`. The journey used throughout is the reference app's
**POC — vendor invoice, end to end** (`example-app::flow::poc-vendor-invoice`).

---

## 1. The `Counted` contract — how a surface wires it

```ts
interface CountPart { key: string; n: number; label?: string }   // key: catalog key with {n}; label: a name out of the graph
interface Counted {
  n: number;
  of?: number;         // "6 of 11": the unit prints {m}
  unit: string;        // catalog key the hybrid and code lenses print, with {n} (and {m}); its define = WHAT IT COUNTS
  bizUnit?: string;    // key the business lens prints. ABSENT = the business lens does not print this number
  scope: string;       // one of COUNT_SCOPES; its words + define = WHAT IT COUNTS OVER
  source: string;      // the core function and field it came from, e.g. "journeySummary().counts.called"
  breakdown?: CountPart[];   // a partition: the parts always sum to n
}
```

**Scopes** (`COUNT_SCOPES`, closed): `journey.scopeAll` *across this journey* · `journey.scopeHere` *on this
screen* · `count.scope.action` *in this action* · `count.scope.node` *for this part alone* · `count.scope.source`
*in this source* · `count.scope.selection` *in the sources and level selected* · `count.scope.workspace` *across
every source in scope* · `count.scope.component` *this component's own* · `count.scope.parts` *on the parts it
renders* · `count.scope.storybook` *in this Storybook* · `count.scope.workSource` *in this work source* ·
`count.scope.workSources` *across the work sources listed* · `count.scope.workSync` *in this sync* ·
`count.scope.workItem` *on this item* (the four work scopes joined 2026-09-30 with `packages/work`). `count.scope.route` *on the routes it will call* joined 2026-10-10: the scope of the cases a designed, not-built screen's routes are reached by (§4 below). The eight `sentinel.viewer.scope.*` scopes (*of the scans kept* · *in this scan* · *in this stage* · *in this check* · *in this review* · *in this exchange* · *in this output* · *in this try*) joined 2026-10-28 with Sentinel's read model for the viewer (§ Sentinel read model below).

**Printing it** (what `numberTip()` needs, nothing more):

```js
const key = lens === 'business' ? c.bizUnit : c.unit;            // no bizUnit in business → do not print the number
const one = c.n === 1 && STRINGS[key + 'One'] ? key + 'One' : key;  // core: countKey(key, n)
const words = t(one).replace('{n}', c.n).replace('{m}', c.of);    // "13 actions"
// the tip: what it counts · the scope · the split · where it came from
tip = [def(c.unit), t(c.scope) + ' — ' + def(c.scope),
       (c.breakdown || []).map((p) => (p.label ? p.label + ' · ' : '') + t(p.n === 1 && STRINGS[p.key + 'One'] ? p.key + 'One' : p.key).replace('{n}', p.n)).join(' · '),
       c.source /* code lens */];
```

The CLI and MCP use the core's own printers: `countedText(c, { lens })` → `13 actions across this journey`;
`countedLine([...], { lens })` → `across this journey: 11 screens · 34 gates & rules (25 gates · 9 validation
rules) · …` (the scope said once per run of counts that share it); `breakdownText(c)`.

**Where the typed counts are** (all additive — every existing field is unchanged):

| endpoint / fold | typed counts |
|---|---|
| `GET /api/journey?entry=` · `journeySummary()` | `summary.counted.{screens, screensReached, built, steps, planned, gates, gatesBusiness, gatesTechnical, checks, decisions, notInWords, inWords, actions, again, declaredNotCalled, actionStops, systems, setup, deferred, repeats, cutPoints, choices}` |
| | `summary.segments[i].counted.{actionStops, actions, gates, gatesBusiness, gatesTechnical, checks, decisions, notInWords, inWords}` (scope *on this screen*) |
| | `summary.coverage.journey` and `summary.coverage.segments[i]`: `.counted.{tests, e2e, unit, integration, observed, runReports}`, `.observation`, `.evidenceWord.{cls, key, biz}` |
| | `summary.coverage.moments[i][k]` — **new**, one slim entry per action (`segments[i].moments[k]`): `{chip, observedBy?, evidenceWord, counted, observation?, run?}`, scope *in this action* |
| | `steps[n].coverage` (a node): `.chip`, `.evidenceWord`, and when a test reaches it `.counted`, `.observation` (scope *for this part alone*) |
| `GET /api/tests[?scope=&level=]` · `testsSurface(index, scope, meta, { level })` | `counted.{cases, files, sources, reached}` (scope *in the sources and level selected*, or *across every source in scope* unfiltered); `counts` now follows `?level=`; `countsAll` = the unfiltered counts, present only under a level; `level` |
| | `sources[].runs.{passed, failed, skipped, flaky, unknown, noRun}` (sums to `cases`) and `sources[].counted.{cases, files}` (scope *in this source*; cases broken down by verdict) |
| | `sources[].counted.passedByDeclaration` (e2e cards with a passed case, scope *in this source*): `runs.passed`, broken down by what each passed case declares (§2 #13) · `sources[].lastRun.changedBy` · `counts.declaredPassed` (covers edges) |
| | `journeys[].coverage` and `?flow=` → `coverage`: the same `counted` / `observation` as the journey fold |
| `GET /api/tests?node=` · `stepCoverage()` | `coverage.{chip, evidenceWord, counted, observation}` |
| `GET /api/stories?node=` · `storyCounts(index, id, byNode)` | `counts.{own, docs, parts}` + `parts: [node ids]` (the chips to draw, in order) |
| `GET /api/stories` · `storybookLive()` | `storybooks[].counted.matched` (n of entries, breakdown stories · docs pages) |
| `coverage.evidenceWord(chip, observedBy)` | now also returns `biz` — the `journey.biz.testsRun.*` sentence for the business foot; `observedBy: 'declaration'` → `tests.evidence.declaredPassed(Stale)` (§2 #13) |
| every coverage fold (`coverage.counted`) | `.e2e` / `.unit` / `.integration` breakdowns retain the evidence classes, with `count.part.observedPast` separating cases whose observed run predates the code and `count.part.declaredPassed` naming current passes by declaration; `.observed` uses the same current/earlier split: `count.part.observed` · `count.part.declaredPassed` · `count.part.observedPast` (the earlier part only when present); `counts.tests.declaredPassed`; `observation.{by: 'declaration', declared, changedBy}`; `run.changedBy` |

---

## 2. The contradictions the 2026-09-25 swarm met, and the decision each got

| # | printed, and where | measured on the reference app | what each counts | decision |
|---|---|---|---|---|
| 1 | `13 actions` / `13 things the user can do` (header) vs `ACTION 1 OF 31 IN THIS JOURNEY` (Drill) vs `13 called · 14 declared, not called` (Portfolio) | called 13 · again 2 · declared-not-called 14 · drill columns 31 = **15** calls the code makes (13 + 2 again) + **14** calls only declared (planned continuations) + **2** screens with nothing to call | header & Portfolio: distinct operations code calls (`counts.called`); Drill: every moment on the rail (`segments[].moments`), occurrences | **Two concepts → two names.** `counted.actions` (13, *actions*) and `counted.actionStops` (31, **stops**, breakdown 15 · 14 · 2). `journey.drill.actionOf` now reads *stop {n} of {t} on this journey*. Pinned: `stopsCalled = actions + again` (holds on all 10 the reference app's flows). Same on a page entry: *Invoice submittal (OCR confirm)* is 9 actions, 10 stops — the storyboard card's *actions 1–10* is stops |
| 2 | `118 checks in the code were not written in plain language` (business) vs `90 technical conditions not translated` (hybrid/code); per screen 8 vs 5, 3 vs 2 | technical 90 + conditions on a gate nobody labelled 28 = 118; screen 2: 5 + 3 = 8 | business folded the 28 guard-class decisions in; hybrid drew them as decisions and left them out | **One concept → one number.** `counted.notInWords` = 118 in every register (unit *conditions not in plain language*, biz *conditions in the code were not written in plain language*), breakdown `journey.untranslated` 90 · `count.part.gateConditions` 28. Segments partition it (Σ = 118). Business sentence no longer says *checks* (that is the header's word for meetings of a gate) and has a singular |
| 3 | `34 gates` (header) vs `GATES & RULES 34` (lane tab) | 25 gates + 9 validation rules, distinct by name | the same number, always gates **and** rules | **One concept, one name.** `journey.countGates` now reads *{n} gates & rules* (singular *1 gate or rule*); `counted.gates` breaks down 25 · 9 |
| 4 | `146 checks` beside `118 checks … not in plain language` | 146 = meetings of the 34 gates & rules; 118 = conditions | two concepts sharing one word | the condition sentence says *conditions*; *checks* is only the meetings |
| 5 | e2e `80` (Portfolio) vs `91 cases` (Tests) vs `13 e2e` (screen 1) | 80 = distinct e2e cases reaching the POC journey scope (39 declared only · 41 reached · **0 seen in a run**); 91 = every e2e case in the reference app's e2e source (15 files, **91 with no run recorded**); 13 = e2e cases reaching screen 1, all 13 declared only | three scopes | **Three numbers, three printed scopes.** `coverage.journey.counted.e2e` (*across this journey*), `coverage.segments[i].counted.e2e` (*on this screen*), `sources[].counted.cases` (*in this source*). Every level count breaks down by the three evidence classes, so `80 e2e` travels with `0 seen in a run` |
| 6 | `VERIFIED · STALE` above `0 observed · LAST RUN skipped/unknown`; business *"A run reached this code"*; Tests: *no reference-app e2e run observed* | the chip came from 13 **coverage reports** of 2026-09-22 (status unknown, digest changed); the run line from the covering **cases'** 2026-09-25 results (633 unit passed, 6 integration skipped, no digest) | *verified* was printed for a run-level coverage report | ***Verified* has one meaning: a results report named a test case that ran over this code.** A coverage report alone is *seen by a coverage run* (`tests.evidence.runSeen`) and, stale, **`tests.evidence.runSeenStale` *seen by a coverage run · stale*** — never *verified*. `evidenceWord.biz` gives the business sentence (`journey.biz.testsRun.runOnlyStale`: *A coverage run reached this code before its latest change, and it does not say which test did*). New `coverage.observation` = the run that earned the word (`by: runs, 13 reports, 2026-09-22, unknown, changed`); `run` / `lastRun` stay, and are *the covering tests' own last run*. The three evidence classes are unchanged — no fourth |
| 7 | `IN WORDS · 0` above visible words | the tab draws 11 lines (each screen's sentence) and 0 decisions in words | the count was decisions of class *business* only | **The count is what the tab draws.** `counted.inWords` = 11 (11 screens described in words · 0 named only · 0 decisions in words), per screen too |
| 8 | Tests, E2E filter: header `5825 · 0 unit · 0 integration · 368 e2e / 431 spec files in 4 sources` | dogfood: all levels 5825 cases / 431 files / 10 cards over 4 repos; e2e 368 / **45** files / 4 repos; scope=farsight + e2e: 37 cases, **37 passed** | `counts` ignored `?level=`; `sources` counted cards, printed as *sources* | **The API returns the header for the filtered set.** `testsSurface(…, { level })`: `counts` follows the level, `countsAll` keeps the rest, `counted.sources` counts repos. Cards carry `runs` (the missing *did it pass*) |
| 9 | Inspector: `STORIES · NONE INDEXED — No story renders this component` then twelve chips; `STORIES · 3` over four tabs | Submit-confirmed page: own 0, parts 21 (5 parts); Reassurance strip: 3 stories + 1 docs page | own stories vs the parts' stories; stories vs docs pages | **Three numbers, three names.** `storyCounts()`: `own` (*this component's own*), `docs` (*docs pages*, tabs not stories), `parts` (*on the parts it renders*, broken down by part) |
| 10 | Portfolio catalogue `379 of 379 listed stories matched` | 320 stories + 59 docs pages | entries, called stories | `stories.catalogue.matched` reads *stories and docs pages*; `storybooks[].counted.matched` breaks it down |
| 11 | `6 of 11 built` (hybrid) vs `6 built` (business) | same number | one concept, two forms | `counted.built` carries `of`; `journey.biz.countBuilt` is *{n} of {m} built* |
| 12 | `1 checks …`, `1 screens · 1 things the user can do`, `1 sources` | — | plurals built by `.replace('{n}')` | every new unit has a `…One`; `journey.biz.untranslatedOne`, `journey.biz.countScreensOne`, `journey.biz.countActionsOne`, `count.unit.sourcesOne` exist. The viewer prints through `countKey()` |

**The story swarm (2026-09-25, `the 2026-09-25 story-swarm review`) met two more; decided on `fix/e2e-evidence-agrees`, 2026-09-27, measured on the reference app's sync 71 (source `4bd6244`).**

| # | printed, and where | measured on the reference app | what each counts | decision |
|---|---|---|---|---|
| 13 | Tests card `example-app · e2e … 89 passed` vs every Portfolio row, the journey header's tests tip and every matrix row `0 seen in a run` (8 of 8 reviewers) | the e2e source: 91 cases, `runs` 89 passed · 2 no run; 324 declared covers edges, **320** of them from a case that passed; 0 observed edges. POC flow before: `80 e2e (39 declared only · 41 reached by tests · 0 seen in a run)`, word *seen by a coverage run · stale* (13 coverage reports) | the card: cases by their report's verdict; the flow: cases by evidence class — and the fold credited an e2e case as observed **only through coverage data**, which a Playwright run never produces | **The ledger's one meaning of *verified* applies to a declaration.** A declared e2e case whose results-report verdict is `passed` is observed **for what it declares** (`testsCovering()` → `observedVia: 'declaration'`; `observedBy: 'declaration'`; word `tests.evidence.declaredPassed` *passed, by its own declaration*). Failed, flaky, skipped, unrun and inactive cases stay declared. The class set stays three: it is a way of earning *observed*, never a fourth class; the frozen matrix rows keep the edge's stored class (`declared`) beside its `status: passed`. POC after: `80 e2e (0 declared only · 5 reached by tests · 0 seen in a run · 75 passed, by their own declaration)`, word *passed, by its own declaration*. Where the numbers still differ the card says why: `89 passed in the report: 89 declare something this workspace knows · 0 declare only what nothing here matches · 0 declare nothing` (`sources[].counted.passedByDeclaration`); a flow counts only the cases whose declaration lands in its scope (*across this journey*). A pass by declaration measures no line, so it never makes the metric exact |
| 14 | Tests freshness *the code changed after this run* beside a Changes spine at `0a88031` for 27 syncs (3 reviewers) | 14 coverage reports stamped 2026-09-22 (`digest-changed`); HEAD then `0a88031`, committed 2026-09-20 — so the files differed from HEAD (uncommitted config edits), not by a commit. Today HEAD is `4bd6244` (committed 2026-09-25), so the same reports now read *commit* | the report's recorded content digest against the source's; the spine: the commit each sync recorded | **Say what moved.** `TestRun.changedBy` (`commit` · `working-tree`), from the stamp's new `farsight.commit` when it has one, else HEAD's commit time against the run's (a HEAD committed before the run was already checked out). `working-tree` prints `tests.freshness.changedTree` *working tree differs from HEAD* on every Tests card, run chip and report row, the journey evidence tip, MCP `test_coverage` and `farsight tests list`/`import`. The snapshot store now records each source's content digest (`snapshot_source.source_digest`), and a sync on the same commit whose digest moved is a spine row of its own, note `tree-changed` *same commit — the working tree differs from HEAD*, not *re-indexed … no new commits*. Syncs from before this column cannot tell the two apart and say nothing new |

---

## 3. The ledger — every number, by surface

Columns: **printed** (the reference app's POC unless noted) · **source** (core fold → field; `C:` = the typed count) · **counts**
· **scope** · **siblings** (what looks like the same concept, and why it is or is not).

### Journey header — hybrid / code (`jrnHeaderHtml`)

| printed | source | counts | scope | siblings |
|---|---|---|---|---|
| `11 screens` | `summary.counts.screens` · C:`counted.screens` | screens the journey runs through (a screen met twice is one) | journey | business `11 screens`: same number |
| `6 of 11 built` | viewer rule over `summary.user` · C:`counted.built` (`of`) | screens whose design reconciled to code (else: a source location) | journey | Journeys list `11 built` = the **manifest's** 18 screens, not this flow's; business `6 built` = same number (now same form) |
| `943 visits` (code; was *steps* until 2026-10-05) | `counts.steps` · C:`counted.steps` (no `bizUnit`) | walk nodes, re-visits included, planned excluded | journey | never printed in business; a count, never a position — *step* is the storyline's word only |
| `30 planned` | `counts.planned` · C:`counted.planned` | walk steps from the contract, not code | journey | not the 14 *declared, not called* (operations) nor the 14 declared stops (moments) |
| `34 gates` → **`34 gates & rules`** | `counts.gates` · C:`counted.gates` | distinct kind-and-name pairs (the earlier example was 25 guards · 9 rules) | journey | lane tab *Gates & rules 34*: same number. Since the gates lane (2026-10-10) the header prints it as the two numbers below, and it sits in their tips |
| **`18 that matter to the business · 8 technical checks`** (gates lane 2026-10-10) | C:`counted.gatesBusiness` · C:`counted.gatesTechnical` — `query.ts` puts `tier` on every journey gate (core `gate-class.ts` `gateTierOf`) | the same distinct gates & rules, split by tier: business + policy (breakdown `count.part.tierBusiness` · `tierPolicy`) and technical (breakdown `count.part.classInput` · `classPlatform`) | journey | **a partition of `gates`**: `gatesBusiness + gatesTechnical = gates`, pinned by `counts.test.ts`. A gate from an older build carries no tier and counts as business |
| `146 checks` | `counts.checks` · C:`counted.checks` | meetings of those 34 (Σ per-screen counts) | journey | not the 118 conditions |
| `28 decisions` | `counts.decisions` · C:`counted.decisions` | decisions drawn in hybrid/code: 0 in words + 28 gate conditions nobody labelled | journey | lane tab *Decisions 28*: same; the 28 are also a part of `notInWords` (same population, same key) |
| `1 start-up` · `6 afterwards` | `counts.setup` / `counts.deferred` · C:`counted.setup` / `.deferred` | boot steps named once; deferred work registered here | journey | — |
| `7 systems` | `summary.systems.length` · C:`counted.systems` | system rows of the band | journey | business prints their names (*touches …*) |
| `90 technical conditions not translated` → **`118 conditions not in plain language`** | `business.untranslated.count` + `.guardsUnlabelled` · C:`counted.notInWords` | see §2 #2 | journey | business: same number |
| `2 places where one of several runs` | `counts.choices` · C:`counted.choices` | call sites with several implementations | journey | — |
| `357 repeats` (code) | `counts.repeats` · C:`counted.repeats` | walk re-visits not re-walked | journey | not `again` (calls made again: 2) |
| `311 forks` chip | `forkCount` (walk) | branch points met by the walk | journey | not decisions (28) nor conditions (118): the forks drawer's list, every class |
| `13 actions` | `counts.called` · C:`counted.actions` | distinct operations code calls | journey | Drill `31` = stops (§2 #1); Portfolio `13 called`: same |
| `2 of them run again later` | `counts.again` · C:`counted.again` | those calls made again on a later screen | journey | `actions + again = 15` = the stops' *calls the code makes* |
| `14 declared, not called` | `counts.declaredNotCalled` · C:`counted.declaredNotCalled` | operations only the contract/design names, once each | journey | the 14 *calls only declared* stops happen to be 14 too on this flow; they count occurrences |
| `seen by a coverage run · stale` (was `verified · stale`) | `coverage.journey.evidenceWord` | the evidence class and its attribution | journey | §2 #6 |
| `e2e reached` | `coverage.journey.e2e` | the strongest e2e rung | journey | not a run |

### Journey header — business (`journey.biz.header` + clauses)

`11 screens · 6 built · 13 things the user can do · touches …` then `2 of them run again later`, `14 declared, not
called`, the evidence word, `118 checks … not written in plain language`. Same sources as above; the viewer lane
should print `counted.{screens, built, actions}` with their `bizUnit` (fixes `6 built` → `6 of 11 built` and
`1 screens · 1 things`) and `counted.notInWords` with `journey.biz.untranslated(One)`.

### The business lane (tabs, per-screen headings)

| printed | source | counts | scope | siblings |
|---|---|---|---|---|
| `IN WORDS 0` → **`11`** | viewer `jrnBizCounts().words` → C:`counted.inWords` | lines the view draws | journey | per screen C:`segments[i].counted.inWords` |
| `GATES & RULES 34` | `counts.gates` | = header | journey | per-screen list heading: `segments[i].counted.gates` (*on this screen*; a gate met on 3 screens counts on each); per screen the tiers too, `segments[i].counted.gatesBusiness` / `.gatesTechnical` (scope `journey.scopeHere`, same partition) |
| business register: *Who may 2 · The record must be 1 · + 1 technical check* | the list's own rows (`jrnGateTiers`, viewer) over `segments[i].gates[].tier` / `.class` | the rows of one action's or one screen's list, by tier: who may = identity + authorisation (sign-in checks with one wording folded to one row, times summed), the record must be = record state + completeness, policy, technical (folded) | action / screen | rows across the groups = the list's rows; the screen-wide list adds a legend *business n · policy n · technical n* |
| `DECISIONS 28` | `counts.decisions` | = header | journey | per screen `segments[i].counted.decisions` |
| `8 conditions … not in plain language` (screen 2) | viewer `sg.untranslated + unlabelled` (lens-dependent) → C:`segments[i].counted.notInWords` | §2 #2 | screen | hybrid printed 5: now 8 in both |

### The table · the action stop (the journey page's Timeline · Sheet · Storyboard · Drill until 2026-10-10; on the Map since — docs/MAP-VIEWER.md *The five stops*)

| printed | source | counts | scope | siblings |
|---|---|---|---|---|
| column head `1 call · 4 gates · 3 decisions · 3 repeats` | `segments[i].counts.{calls, gates, decisions, repeats}` | this screen's | screen | business prints `calls`/`repeats` (developer units) — viewer lane |
| tests foot `tests: 13 e2e · 22 unit · 0 integration · 0 observed` | `coverage.segments[i].counts.tests` · C:`coverage.segments[i].counted` | distinct cases reaching the screen, per level, any evidence class | screen | Portfolio's 80 is the journey's; Tests' 91 the source's |
| `LAST RUN skipped / unknown` | `coverage.segments[i].run` | weakest verdict over the covering cases' own runs | screen | **not** the run behind the chip: that is `observation` |
| business `Checked by tests — 35 tests reach this, 13 of them from end to end. A run reached this code…` | `counts.tests` + viewer `runKey` → `evidenceWord.biz` | cases (every level), e2e cases | screen | the run clause now comes from `evidenceWord.biz` |
| Sheet *Verified by* cell, one chip `72 test cases · over this action · <word> · n skipped` (2026-10-10; was the label `IN THIS ACTION` above) + `by level: 3 e2e · 69 unit …` / business `Checked by tests — 72 tests reach this…` | `coverage.moments[i][k]` · C:`counted.tests` (scope `count.scope.action`) | every case reaching **any** step of the action | action — printed as the label above the counts (`jrnFootScopeHtml`, from the `Counted`'s own scope) | the step's own foot below; the viewer's copy of the evidence rule (`strings.js evidenceWord`) should go |
| step foot (drill inspector head, TESTS tab) one chip `n test cases · over this part alone · <word>`, or `no test is known to reach this part` (2026-10-10) | `steps[i].coverage` (`stepCoverage()`) · C:`counted.tests` (scope `count.scope.node`) | cases reaching this one node | node | **2026-09-27:** when it is `0` and the action's is not, the foot prints `journey.tests.widerScope` — *72 test cases reach the action it belongs to — none of them reaches this part itself* (`jrnStepActionFacts`, the action's `Counted` with its tip). The reference app's submit handler read *no test reaches this step* beside the action's *72* with neither scope named (story swarm finding 4). Impact's *1 tests reach them* is a third scope — the things that use this part, hop 1 — worded by `impact.js` (another lane) |
| Storyboard `stops 1–9` (was *actions 1–9*) · ledger `stop 3 of 9 on this screen` | `segments[i].moments.length` | stops on the screen | screen | C:`segments[i].counted.actionStops`; `.actions` is the distinct ones |
| Drill `action 1 of 31` → **`stop 1 of 31 on this journey`** | `jrnDrillActions(sum)` = the Sheet's columns (`jrnSheetModel(sum).cols`, each screen in rank order) = Σ moments · C:`counted.actionStops` | §2 #1 | journey | since 2026-10-05 the rail walks the Sheet's order, so stop n is column n |
| Sheet corner `layer ↓ · stop →` + `6 stops` (business `part of the system ↓ · stop →`) | C:`summary.counted.actionStops` | the Sheet's columns | journey | **2026-10-05 (swarm finding 3):** *5 actions* sat above six numbered columns (*15 actions* beside *stop 1 of 23*). The columns are stops; the header's actions are one named part of them: `actions + again + declared + nothing to call = stops = columns` (pinned in `core/test/counts.test.ts`) |
| drawer head `stop 2 of 6 · call` (was `STEP 232`) | `jrnStopOf(order)`: the marker's moment → its index in `jrnSheetModel(sum).cols` | the stop a part sits in | journey | the walk's own index is no longer printed anywhere; a part outside every stop prints its kind word alone |
| absence word in an empty cell — `not involved` / `not reached` / `none indexed` (business: `takes no part in this` / `the walk did not get there` / `nothing of this kind was found here`) | `segments[i].absent.moments[mo][systemKey]`, `.kinds[mo][kind]`, `.screen[systemKey]`, `summary.absentKinds` — core `journeyAbsence()` | a word, not a number: one per (action, layer) fact | action · screen (ladder folds) · journey (drill's always-present rows) | **2026-09-27, one word per fact:** the reference app's submission flow printed *not involved* (Timeline) and *none indexed* (Sheet) on 43 of the 60 cells both draw. The rule now lives once in core `absenceWord()`: `none indexed` only for a kind the whole journey has none of; `not reached` when a cut inside the action sits on an earlier system; else `not involved`. Rows, sheet, ladder, drill lanes and storyboard ledger all print `jrnAbsentWord()` / `jrnAbsentKindWord()` |
| `n cut` / `n cut points` | `counts.cutPoints`, `segments[i].counts.cutPoints`, `marker.cut` | subtrees not followed (call depth/render depth/visits) | journey / screen / marker | repeats counted apart |
| `n of m built` on linked journeys | `summary.links.*.{built, screens}` | the linked flow's screens with a source location | that flow | same rule as `counted.built` bar the design-status branch |

### Journeys list (`/api/design`)

`10 flows, 18 screens, 18 designed, 11 built, 7 not built, 0 not designed, 18 drift` — `designSurface().counts`,
scope **the manifest** (every screen it names). A flow's `6 of 11 built` is that flow's screens. No contradiction;
not yet typed. Every count on the Designs card carries a tip (`plainTip`, 2026-09-27): its define (the
`design.count.*` entry), the scope *across this design manifest* (`design.scope.manifest`), `/api/design · sync N`.
**Drift** is one per difference found over every screen **and flow** the manifest names, and a screen not built yet
is one of them — so it is not a defect count. Its tip splits it by kind (`screens[].drift[].kind` +
`flows[].drift[].kind`, words `design.drift.<kind>`), and the rows sum to it: the reference app's sync 71 `26 drift` = 15
*designed, not built* + 8 *operation never reached from this screen* + 3 *screen calls an operation the design does
not list*. A screen row's `⚠ n drift` has the same tip over that screen (`design.scope.screen`).

### Portfolio (`portfolio.js`, per row: `/api/design`, `/api/journey`, `/api/tests?flow=`)

| printed | source | counts | scope | siblings |
|---|---|---|---|---|
| `partly built · 6 of 11` | `/api/design` flow `built/total` | manifest-resolved screens | flow | header `6 of 11 built`: same |
| `13 called · 14 declared, not called` | `summary.counts.{called, declaredNotCalled}` | = header | journey | = header |
| `passed, by its own declaration` (was `seen by a coverage run · stale`) + `80 e2e · 354 unit · 5 integration` | `/api/tests?flow=` → `coverage.{evidenceWord, counts.tests}` · C:`coverage.counted.{e2e, unit, integration}` | distinct cases reaching the flow | journey | Tests card 91 = source; print the scope and the class split |
| `75 of the end-to-end tests passed, by their own declaration` (then `n … seen in a run` only when non-zero, or when nothing passed by declaration) | C:`coverage.counted.e2e` parts `count.part.declaredPassed` / `count.part.observed` | e2e cases reaching the flow, by how *observed* was earned | journey | Tests card `89 passed in the report` = the source's; §2 #13 |
| `Components on show · 379 of 379 …` | `storybooks[].counts.resolved` of stories+docs · C:`storybooks[].counted.matched` | index entries matched | one Storybook | §2 #10 |
| catalogue card `n stories` | viewer: live list filtered to `type: story` | the component's own stories | component | `storyCounts().own` |

### Inspector

| printed | source | counts | scope | siblings |
|---|---|---|---|---|
| `STORIES · 3` | viewer `list.filter(type story).length` · C:`/api/stories?node=` → `counts.own` | own stories | component | tabs = `own + docs` (4); `counts.docs` |
| `NONE INDEXED` + chips `Submission wizard · 12 stories` | `n.stories` of `screenStoryIds()` · C:`counts.parts` (+ `parts` ids) | the parts' stories | parts | must be labelled as the parts', not the node's |
| tests foot on a node | `steps[n].coverage` / `/api/tests?node=` | cases reaching this node | node | `StepCoverage.unit` counts **every non-e2e ref, integration cases and coverage reports included** — kept for compatibility, flagged here; `counted.unit` is the unit cases |

### APIs (`/api/apis` → `apiSurface().counts`)

Ad-hoc API comparisons print `reconcile().policy.metrics.advisoryNotes`, a `Counted` in `surf.scope.api` over the comparison's advisory observations: distinct unnamed technical guards, per-operation naming differences, per-operation unbound validation observations and unmatched tier declarations. Each guard, observation or declaration once; its four-part breakdown sums to the note count. Each `technical-guard-summary` also carries `operationsCounted` (`api.policy.guardOperations`, same scope), counting each guarded operation once for that guard. Its per-operation breakdown sums to its total; the operation list is retained in JSON and omitted from the default words. These notes are outside `counts.drift` and outside the existing strict `policy.counts.notes` category, which continues to count matched-operation differences. Detected business/policy guards not named by the spec and spec-named controls not read in code remain drift.

`35 operations · 27 implemented · 8 not implemented · what differs 19` — scope one API (its spec + the code).
`consumers 25`, `gated 25`. The page says *these counts overlap* where they do.

`implemented` retains the contract's code-side total, including hand-made routes: matching a specification does not
prove implementation. When a person contributes routes, `counts.implementedBreakdown` partitions that total into
`count.part.apiFoundInCode` and `count.part.apiDeclaredByPerson`; the parts sum to `implemented`. Attaching configuration
to a reader route stays in the code part, while a hand-made route with a supplied location stays in the person part.
`apiImplementedCount(counts)` wraps the total, denominator and breakdown in a `Counted` with scope `surf.scope.api`,
source `apiSurface().counts.implemented / .operations`, and re-check `farsight api list` / `api_surface`; the CLI prints
the evidence breakdown beside the table and defines `impl` in its legend. The reconcile report carries the same
optional breakdown. Other legacy API totals remain untyped.

### Change impact (`/api/impact` → `impactOf()`; drawer, journey IMPACT tab, CLI `impact`, MCP `impact_of`)

| printed | source | counts | scope | siblings |
|---|---|---|---|---|
| `5 use it directly · 14 more reach it through those · 24 more at 3 hops` | `hops[i].found` | dependents first met at that distance | one distance | **never summed** — the report carries no total |
| hop head `14 · 8 function · 4 guard …` | `hops[i].found`, `hops[i].byKind` | the same, by kind | one distance | `nodes.length` is *listed*; a capped hop prints both |
| label *on what uses this part* (`impact.scope`) | — | names the panel's scope, printed first in every register | the parts that use this one, and their tests | the foot's *for this part alone* and the verified-by's *in this action* are other scopes |
| `tests reaching what uses it directly: 1 e2e` | `impactTestsReaching(report, 1)` · viewer `impTestsReaching` | distinct tests covering hop-1 nodes | hop 1 | — |
| `tests reaching hops 1–N, each test once: …` | `impactTestsReaching(report, N)` (core; the viewer's copy is tested against it) | **the union** of tests covering anything listed at hops 1..N, each once | hops 1..N | used to print only the tests *new* at hop N under a *so far* label (the reference app's submit `POST` at 4 hops: 1 · 8 · 42 · 22 printed, union 1 · 9 · 51 · 73) — fixed 2026-09-27 |
| business `1 thing uses … in 1 action across 1 of 10 journeys` | `hops[0].found`, `flows` of hop-1 nodes | direct users, distinct actions, flows | hop 1 | each part has its singular (`impact.biz.*One`) |
| *not walked* `n more one hop further out, behind k stops` | a second `impactOf` at `hops + 1` | the next ring, as a set | the next distance | cut points' `behind` overlap and are never added |

### Changes (`/api/changes`, `/api/history` → `history.ts`)

The **sync status line** a source carries in Settings (`settings.sources[].status`, written by `POST /api/sync`) says
`history N commits indexed · k new this sync` — N is `SnapshotDb.commitCount(repo)`, the same rows the Changes notes
count over (*242 of 282 never ingested*: 282 is N), k what this sync's incremental read added. Until 2026-10-05 it
said `history 0 commits read` (k alone) beside a Changes page of 282 commits (swarm 2026-10-05, four roles).

`51 of 66 commits were never ingested by any sync` (`spine.unindexed` of `spine.commits`, scope: the commit range
read), `n files touched`, `n renamed`, `n of them byte-identical`, `n shown of t` (`chrome.shownOf`, the table's
fold). Not typed yet. A spine row on the same commit as the sync before it whose recorded content digest differs
reads `tree-changed` (*same commit — the working tree differs from HEAD*) and is never folded into a run of
re-indexes; the notes' `n re-indexed on a newer build` adds `(k of them read a working tree that differs from HEAD)`
(§2 #14).

`GET /api/history/touching?repo=&nodes=` (the Map's Changes tab) answers the commits that changed a set of parts with
`counted.commits` — scope *on this screen*, split by how each was matched (lines · file) — and `read`, the commits the
history holds for the repository (see `### Map`, Property).

### Tests (`/api/tests`)

| printed | source | counts | scope | siblings |
|---|---|---|---|---|
| strip `5825 cases · 431 spec files · 10 journeys · 10 sources` (dogfood) | `counts.cases/files`, `journeys.length`, **`sources.length`** | cases, files, flows; *sources* was **source × level cards** (10 cards, 4 repos) | selection | C:`counted.{cases, files, sources}` — `sources` counts repos |
| KPI *Tests indexed* `5825 · 0 unit · 0 integration · 368 e2e` under E2E | `counts.cases` (unfiltered) over card sums (filtered) | §2 #8 | selection | now both follow the level |
| KPI `… spec files in 4 sources` | `counts.files` + `sources.length` | as above | selection | C:`counted.files`, `counted.sources` |
| KPI *Reached by tests* `≥ 49%` | `metric` | coverable nodes any test reaches | selection | under a level, C:`counted.reached` is that level's part (`metric.parts[level]`): e2e reaches 38 of 791 on the reference app |
| KPI *Journeys with e2e* `9 · reached 9 · observed 0 · declared 0 · none 1` (the reference app) | `journeys[].e2e` tallied in the viewer | flows by e2e rung | selection | — |
| card `example-app · e2e · 15 spec files · 91 cases` | `sources[]` · C:`sources[].counted.cases` | cases in one source at one level | source | now with verdicts: `91 with no run recorded`; farsight e2e `37 passed` |
| card `89 passed in the report · 89 declare something this workspace knows` (e2e only) | C:`sources[].counted.passedByDeclaration` | passed cases by what they declare (known · only unmatched · nothing) | source | a flow's `n passed, by their own declaration` counts the part of *declare something known* that lands in its scope (§2 #13) |
| card freshness sentence | `sources[].fresh` (core `freshness.ts` `freshnessFact()`) → `fresh.sentence.*`; `sources[].freshness` is the same answer as one line | the card's cases' own runs, one state: *current as of sync N* · *stale — ran on commit X; the code is at Y* · *no source digest* + the stamp recipe | source | **one card per source × level × runner** since 2026-10-05 (an e2e level of Playwright runs was badged VITEST by 21 vitest specs under `e2e/`, and said *no source digest* and *changed since the run* at once); a run-level report joins its runner's card or its level's biggest; the card's blind spots are its level's minus the freshness findings of results reports whose runs sit on another card; `counts.sources` counts these cards |
| KPI *Last runs* per level | each card's `fresh` | one date + one freshness word per card | source × level | a level with two runners prints both, the runner named (code lenses) |
| matrix *Observed* `0 tests · 75 passed, by their own declaration · 13 run reports` | `coverage.counts.tests.{observed, declaredPassed, runLevel}` | observed cases split by how, and reports | journey | `tests.observedSplitDecl`; `tests.observedSplit` when nothing passed by declaration |
| suites row `3 passed · date · digest matches` | `suites[].counts` | one spec file's cases by verdict | file | — |
| *Orphans · n* | `counts.orphans` | tests covering nothing + unresolved claims | selection | follows the level now |
| blind spots `6 kinds · 38 findings` | `gaps[]` folded in the viewer | recorded gaps | selection | — |

### Chrome

`122 shown of 1678` (`chrome.shownOf`, `graph-render.js`: the Code map's filtered node count over the scoped
graph), `sync 64` (`meta.sync`), `type to search n nodes…` (`palette.hint`: every node loaded), `synced: n
nodes, e edges` (settings, the last sync's totals). Not contradictory; not typed.

**Tag chips** (`buildChips()` in `shell.js`): `test · 1439` counts the **nodes tagged** `test` in scope, and every
test node is tagged — the cases *and* the run-level coverage reports (`test.runLevel`). The Tests page's
*tests indexed* `1429` counts **cases** (`counts.cases`, coverage reports apart). On the reference app the 10 between
them are its 10 coverage reports. Both now say their unit: the chip's tip splits it `1429 test cases · 10 coverage
reports` (only when every tagged node is a test, so the split adds up), and the *tests indexed* define says a report
is not a case (lane N, 2026-10-03).

### MCP and CLI

| tool / command | prints | from |
|---|---|---|
| MCP `journey` header | `across this journey: 11 screens · 6 of 11 built · 34 gates & rules (25 gates · 9 validation rules) · 146 checks · 28 decisions · 118 conditions not in plain language (90 technical conditions not translated · 28 gate conditions nobody labelled) · 13 actions · 2 of them run again later · 14 declared, not called · 31 stops (15 calls the code makes · 14 calls only declared · 2 screens with nothing to call) · 15 record(s) · 0 message(s)` | `countedLine(summary.counted…)`; under `view:"business"` the business words (*118 conditions in the code were not written in plain language*, *13 things the user can do*) |
| MCP `journey view:"business"` per screen | `n conditions in the code were not written in plain language (…)` | `segments[i].counted.notInWords` |
| MCP `test_coverage flow:` | `tests: across this journey: 439 test cases (354 unit · 5 integration · 80 e2e) · 75 observed · 13 coverage reports` (the `75 observed` tip/`raw` breakdown: 0 seen in a run · 75 passed, by their own declaration) · `e2e: 80 e2e across this journey (0 declared only · 5 reached by tests · 0 seen in a run · 75 passed, by their own declaration)` · `observed by: 75 end-to-end case(s) a results report says passed, by their own declaration (@covers) …` · `the covering tests' own last run: …` (a `changed` run on its own commit: *the working tree differs from HEAD*) | `coverage.counted`, `coverage.observation`, `coverage.run` |
| MCP `test_coverage` (catalogue), `graph_overview` tests line | cases/files/sources with scope; each source with its verdict split | `testsSurface(…, { level })`; `level:` now filters the header too |
| MCP evidence per test | a run-level report reads *seen by a coverage run*, a named case *verified by a run*, a declared e2e case that passed *passed, by its own declaration* | `test_coverage` `evWord` |
| `farsight tests list [--level]` | header with scope, filtered by `--level`, and `covers edge(s): declared 324 (320 by an end-to-end case that passed — observed, by its own declaration) · …`; each source with its verdict split; an e2e source adds `89 passed in the report: …` | same fold; `counts.declaredPassed`, `sources[].counted.passedByDeclaration` |
| `farsight stories --node <id>` | `this component's own: n stories · n docs pages — on the parts it renders: n stories on its parts (…)` | `storyCounts()`; `--json` adds `counts` + `parts` |

### Work items (`packages/work` `words.ts`; CLI `farsight work`)

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| items | `count.unit.workItems` *n work items* (both) | `count.scope.workSource` when one source is listed, else `count.scope.workSources` | `workItemsCounted()` over `WorkCache.listItems()` | every cached item not deleted by the tracker, once; breakdown by the tracker's own state category (`count.part.workTodo · workInProgress · workDone · workRemoved`) — a partition |
| sent | `count.unit.workPulled` *n items the tracker sent* (both) | `count.scope.workSync` | `syncCounted(SyncReport).pulled` | distinct items on the pages one sync received, changed or not |
| changed | `count.unit.workChanged` *n items changed* (both) | `count.scope.workSync` | `syncCounted().changed` | items whose cached record differs after the sync (a new `item_rev` interval), new ones included |
| gone | `count.unit.workGone` *n items gone from the tracker* (both) | `count.scope.workSync` | `syncCounted().gone` | items the tracker reported deleted that the cache still listed |
| comments | `count.unit.workComments` (both) | `count.scope.workItem` | `itemCounted().comments` | `WorkItem.comments` as last synced |
| field changes | `count.unit.workChanges` (hybrid/code only) | `count.scope.workItem` | `itemCounted().changes` | `WorkItem.history` entries |
| writes waiting for a person | `count.unit.workQueued` (both) | `count.scope.workSource` | `outboxCounted().queued` over `WorkCache.listOutbox()` | outbox intents in `queued` — asked for, held for a person's confirmation, never sent |
| writes in conflict | `count.unit.workConflicts` (both) | `count.scope.workSource` | `outboxCounted().conflicts` | outbox intents in `conflict` — not sent because the item moved on the tracker |
| links to the graph | `count.unit.workLinks` (both) | `count.scope.workItem` | `itemCounted().links` over `WorkCache.linksFor()` | work ↔ graph links with provenance; work ↔ work links (`WorkItem.links`) are listed, not counted |

**MCP (`packages/mcp/src/work.ts`).** `work_sync` prints what `farsight work sync` prints, per source. `work_items`
prints the items line (scope *in this work source* / *across the work sources listed*, then the filters in words)
and per row *n links to the graph · n commits* (`countedText` without scope; *commits not indexed* when the spine
cannot say). `work_item` prints *on this item: n comments*, *n field changes*, *n links to the graph* — the links
count here is **graph `tracks` edges out of the work node plus `WorkCache.linksFor`, one per node** (the CLI's
`work show` counts the cache's links alone) — and, when the build's catalog has `work.count.commits` /
`work.count.touched`, *on this item: n commits · n nodes touched* (distinct commits naming the key on the spine;
distinct graph nodes their hunks touched, recorded or computed now with `nodesInHunks`). `work_links` prints the
items tracking a node *for this part alone* (`count.scope.node`) or a flow and its screens *across this journey*
(`journey.scopeAll`), each with the state-category partition. `work_changes` prints, per commit, the touched nodes
by kind and **impact per hop**: each dependent once at its nearest hop over every touched node, hop by hop, never
summed, *a floor* when any seed's report was — a plain number per hop, not yet a `Counted` (no unit for
*dependents at hop n* exists in the catalog; see §4). `graph_overview` prints the items line per source.

`farsight work sync` prints *in this sync: sent · changed · gone* and *in this work source: n work items (…)*;
`work status` per source *in this work source: n work items (…) · n writes waiting for a person · n writes in conflict*;
`work list` the items line; `work show` *on this item: comments · field changes · links to the graph*; `work links`
the links count. Freshness is a sentence, never a number: *synced 3 minutes ago* · *source unreachable since …
— showing the cache* · *credential expired — showing the cache* · *never synced* (`freshnessText()`).

### Work items in the graph (`/api/work*`; core `work-graph.ts`, server `work.ts`)

The item counts and their state parts are the same Counted as `farsight work` (`count.unit.workItems`,
`count.part.work*`): one concept, one number. What the graph side adds is how an item reaches the code.

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| items (`/api/work`) | `count.unit.workItems` (both) | `count.scope.workSources` | `itemsByState()` over the filtered `WorkCache.listItems()` of the configured sources | the items the filter lets through, each once; breakdown by state category — a partition |
| items per source card | `count.unit.workItems` (both) | `count.scope.workSource` | `itemsByState()` in `sourceCard()` | every cached item of that source, unfiltered |
| sources (`/api/work`) | `work.count.sources` *n tracker sources* (both) | `count.scope.workspace` | settings `sources[type=work]`, enabled | configured work sources, whether or not they synced |
| items on a node (`/api/work/links`) | `count.unit.workItems` (both) | `count.scope.node` | `itemsByState()` over items with a `tracks` edge into the node | items tracking this one node — not its callers, not its file |
| items on a flow (`/api/work/flow/<id>`) | `count.unit.workItems` (both); `byState` the same number | `journey.scopeAll` | `itemsByState()` over items tracking the flow node or a screen it `renders` | each item once however many of the flow's screens it tracks; a commit link to code under a screen does not count here (that is the journey's code, not the flow's declaration) |
| links (ItemSummary) | `count.unit.workLinks` (both) | `count.scope.workItem` | `itemSummaryOf()` over `strongestLinks()` of the graph's `tracks` edges | nodes this item tracks, each once (the strongest link per node); breakdown by how it is known: `work.count.via.declared · commit · branch · url` — a partition |
| commits (ItemSummary, item detail) | `work.count.commits` *n commits name it* (both) | `count.scope.workItem` | `SnapshotDb.keyCommitCounts()` over `commit_key` | distinct (repo, sha) naming the key by subject, body, branch, merge or tracker URL — only commits the spine read (a sync reads at most 500 per repository) |
| touched (item detail) | `work.count.touched` *n parts its commits changed* (both) | `count.scope.workItem` | `touchedCount()` over `commit_node` | distinct nodes the naming commits' hunks changed, credited to the definition a changed line starts in or sits under (the graph has no end lines, so the nearest definition above the hunk); breakdown by node kind (`work.count.touchedKind`, labelled parts) — a partition. File-granular (all nodes of the file) only when no hunk could be read; each commit says `resolved: hunk | file` |

The two findings (`work.finding.doneNotBuilt`, `work.finding.todoButCommitted[One]`) carry their number inside
the sentence (*INV-5 is to do; 1 commit names it*) — the same `commits` number above, never a second count.

### WORK surface and work chips (`surfaces/work.js`, `work-chips.js`)

The HUD prints the Counted of the table above as it arrives — `countedHtml()`, the tip being the count's own define,
scope, endpoint and breakdown — and computes none of its own: a filter asks `/api/work` again, so the counts follow it.

| number | printed as | where |
|---|---|---|
| items, sources (`/api/work`) | `count.unit.workItems` · `work.count.sources` | the strip's counts line |
| items per source card | `count.unit.workItems` with its state breakdown | each source card |
| links, commits (ItemSummary) | the bare number with its Counted tip; the business lens heads the column *code changes* (`work.hud.col.commitsBiz`) | the list's LINKED and COMMITS cells |
| touched (item detail) | `work.count.touched` with its by-kind breakdown | *What this work changed* heading on the item pane |
| items on a flow | `count.unit.workItems`, then the breakdown's own part words (*1 in progress · 2 done*) — they add up to it | the chip on a Portfolio row and in the journey's head on the Map (the street and the table); not drawn at 0 |
| items on a node | the bare number with its Counted tip | the inspector's *Tracked work* heading; not drawn at 0 |

The e2e stub (`e2e/tests/work-stub.ts`) builds the same shapes with the same keys where they exist, and
`work.hud.count.*` / `work.hud.scope.flow|node` stand-ins where it predates them.

### Map (`surfaces/map.js`, `lib/map-model.js`: `/api/design` flows, one `/api/journey` per journey)

The map computes no number of its own: every chip is a `Counted` the journey summary typed, printed with
`countedHtml(c, '/api/journey')` and its tip. Before a journey's walk lands, its cover says *reading this journey…*
(`map.cover.loading`) — the design rows' `built/total` are not typed and are not printed here. Since the clarity pass
(2026-10-04) the board's card prints only the `built` status chip, the *at risk* mark and *→ n*; every other journey
number below is in the street head, from the journey-fitted stop up — no count changed meaning.

| printed | source | counts | scope | where |
|---|---|---|---|---|
| `3 screens` | C:`summary.counted.screens` (breakdown `count.part.screensReached` · `count.part.screensNotReached`) | screens the journey names — its design's, else the walk's — in order, each once | journey | street head; the tip splits it into reached by the walk / not reached |
| `10 reached` | C:`summary.counted.screensReached` | named screens a segment of the walk opens on, each once — the street's screens | journey | head beside `14 screens`, drawn only when fewer than the screens named (lane N, 2026-10-03; on the reference app's POC journey 14 named · 10 reached · 23 stops, the drill's unit) |
| `2 of 3 built` | C:`summary.counted.built` | named screens a page in the code serves, of how many | journey | street head; warm when not all are built. On the board's card (clarity pass 2026-10-04) the same Counted, same tip, in words: *built* · *partly built · 2 of 3* · *designed, not built* (`map.cover.status.*`) |
| `→ 2` | `plainTip(n, 'map.cover.leadsOf', 'map.fold.scopeJourney', '/api/journey')` ← the *leads to* lines `drawLinks` draws from each journey's `summary.links` (`fillLeadMarks`; a pair that lead to each other counts at both ends) | journeys this one leads to, each once; the tip names them | journey | the board's card; not drawn at 0 |
| `3 journeys` | `plainTip(n, 'map.band.journeys', 'map.band.scope', '/api/design' or '/api/journeys')` ← `layoutDistricts` band `n` | journeys drawn in the band — banded by persona a journey for two people is in both bands (its card and an echo), so the bands can sum past the board's journeys | one band | each band panel's header |
| `5 actions` | C:`summary.counted.actions` | distinct operations the code calls | journey | street head |
| `6 gates & rules` | C:`summary.counted.gates` (breakdown guards · rules) | checkpoints on the walk | journey | street head |
| `7 test cases` + its evidence word | C:`summary.coverage.journey.counted.tests` (breakdown unit · integration · e2e) beside `summary.coverage.journey.evidenceWord` (`lib/map-chips.js` `mapTestsChips`) | distinct cases reaching the journey, and the class of the strongest evidence | journey | street head; the word is the Portfolio's for the same fold (`/api/tests?flow=` and `/api/journey` agree on all 18 of the reference app's journeys), *not built* on `sharedEvidence`; never a count of tests without its class |
| `owner · Billing team` · `reaches the ERP · Example ERP` | `/api/design` flow `owner`; `summary.systems[].externalKind === 'erp'` (else a declared approve/post/sync operation: *ERP hand-off declared, not built*) | not counts — the Portfolio's Owner and Reaches-the-ERP columns, same rule | journey | street head; absent when the manifest names nobody or nothing reaches an ERP |
| `1 declared, not called` | C:`summary.counted.declaredNotCalled` | operations named and not called | journey | street head; not drawn at 0 |
| `1 data store` | C:`summary.counted.stores` (breakdown holding records · outside systems) | data stores the journey touches, each once by name — a database its records live in (named by the code or the settings), an outside system it uses as a store; a record whose store nobody named is not counted | journey | street head; not drawn at 0 |
| work chip | C:`/api/work/flow/<id>` `counts.items` | as the Portfolio's | flow | street head; not drawn at 0 or without a work source |
| `1 action` · `2 gates & rules` · `4 test cases` + evidence word on a screen | C:`segment.counted.actions` · C:`segment.counted.gates` · C:`summary.coverage.segments[i].counted.tests` beside `coverage.segments[i].evidenceWord` (`MapScreen.chips.evidence`) | as the journey's, over one screen | screen (`journey.scopeHere`) | screen card; the business lens leaves out a zero; a non-zero tests count always carries its word |
| ordinal `1` `2` `3` | the screen's place in `summary.segments` | a position, not a count (`map.screen.ordinal`) | journey | screen card |
| `×0.95` | the board's scale | not a count — the zoom (`map.zoom`) | the board | bottom right |
| `▸ 5 more` beside a call | `plainTip(n, 'map.fold.data', 'map.fold.scopeCall', '/api/journey')`: the call's own data markers (`MapCall.data`, from the segment's record · message · external markers) beyond the 3 drawn | records, messages and third parties this call reaches that are folded | one call on one screen | the street's plumbing; drawn only when 2 or more are folded |
| `▸ 2 more calls` under a screen | `plainTip(n, 'map.fold.calls', 'map.fold.scopeScreen', '/api/journey')`: the screen's own call rows (`MapScreen.calls`, the segment's call markers once each, plus declared rows) beyond the 4 drawn | calls this screen makes that are folded | one screen | the street's plumbing; drawn only when 2 or more are folded |

The plumbing prints no other number: a call, a record, a message and a third party are drawn once per screen that reaches
them, so the same record appears under two screens while the journey's own counts still count it once.

The stores (docs/proposals/data-stores.md) print one number on the map, *n data stores* in the street head
(`summary.counted.stores`, above, with its tip); the legend lists the stores by name (`summary.system.stores`, else
the street's own data) and the property groups its data rows by store, neither with a count — the map does not count
stores itself.


#### Property (`surfaces/map-property.js`, `lib/map-property-model.js` → `counts`)

Every number the property prints is a `Counted` the `/api/journey` answer (or `/api/work/links`) already carries,
handed on as the same object — `packages/server/test/map-property-model.test.ts` asserts identity, not equality. A
tab whose subject nothing types prints **no number**: Overview, UX, Route and Changes (the Changes tab's commit group prints its own `Counted` on its head once it has loaded, never on the tab).

| printed | source | counts | scope | siblings |
|---|---|---|---|---|
| Gates tab `5` · Gates head · Overview chip `5 gates & rules` | `summary.segments[i].counted.gates` | distinct kind-and-name pairs on this screen, with their source places retained | screen | the journey's head's `gates & rules` (the Map's table head) is the journey's; the rows under the head are the same list (`jrnGatesShown`), so rows and number agree. In the business register the rows group by tier (*Who may* · *The record must be* · *Policy* · *+ n technical checks*, `jrnGateTiers`) — the same rows, grouped |
| APIs tab `5` · APIs head · Overview chip `5 actions` | `segments[i].counted.actions` | distinct operations code calls on this screen | screen | the street's call chip (same object); New invoice prints `1` above **two** rows — the second is a *declared, never called* row (`MapCall.evidence: 'declared'`), which the number does not count, and its chip says so |
| Screen-card and drill declared-action list | `summary.walkCuts[].declared` from `journey.declaredNotReached`, unique by operation within the screen | available resolved declared operations this limited walk did not reach; switched-off and unbuilt actions stay apart | screen on this journey (`journey.scopeHere`) | separate from `counted.actions` and the drill’s reached stops; only a nonzero count prints on a card. A zero-loss cut stays off cards and business views, with one neutral note in the screen’s code inspector. A screen without a card keeps its warning in the journey head only when a declared action was lost. |
| APIs tab `1` on a screen not built · Overview chip `1 stop` | `segments[i].counted.actionStops` | the stops the design declares (breakdown: 0 called · 1 declared · 0 no call) | screen | Discard draft; never `actions`, which is 0 there |
| Gates · Decisions head `3` · Overview chip `3 decisions` | `segments[i].counted.decisions` | decisions drawn on this screen | screen | not printed in the business register when some decisions are guard-class (the rows then are fewer than the number) |
| Tests tab `5` · Cases head · Overview chip `5 test cases` | `coverage.segments[i].counted.tests` | cases (unit + integration + e2e) whose walk reaches the screen | screen | the case rows listed are the cases counted; coverage runs that name no case are listed apart under `counted.runReports` |
| Coverage runs head `1` | `coverage.segments[i].counted.runReports` | coverage reports that touched the screen's code and name no case | screen | not a case; never in the tab's number |
| the tests foot (`… e2e · … unit · … integration · … observed`, the evidence chip, *their own last runs* `N test cases`) | `coverage.segments[i]` through `jrnFoldFacts` | as the journey's tests foot | screen (`journey.scopeHere`, printed above the counts) | the same fold the journey's foot reads; never recomputed |
| Work tab `N` · Work head | `/api/work/links?node=<page>` → `counts.items` | work items linked to the screen's page node, by state | node (`count.scope.node`) | the journey head's work chip (the Map's street and table) counts the whole flow (`/api/work/flow`); asked only when a work source is configured |
| `×2` beside a gate | `segments[i].gates[].count` (viewer, `plainTip` → `map.prop.times`) | times the walk of this screen met that checkpoint | screen | Σ over the rows is the screen's `counted.checks` |
| `2 more that nobody put in plain words` (business) | `jrnGatesShown(rows).mute` (viewer, `plainTip` → `map.prop.gates.mute`) | gates on the screen whose only name is the code's | screen | drawn + mute = `counted.gates` |
| `screen 2 of 3 reached · Billing cycle` | the position in `model.screens`; the `3` is C:`summary.counted.screensReached` (same object, `placeOf()`) when it counts the street's rows, else the rows with a plain tip | a position among the screens the walk reached | journey | the cover's `screens` counts the named ones; the drill's `stop n of t` counts stops — three units, three names |
| `14 declared, 4 not reached` (only when the design names screens the walk missed) | C:`summary.counted.screens` · `summary.user` minus the segments' screens (`placeOf().notReached`, `plainTip` → `count.part.screensNotReached`, rows: each screen with `journey.absent.notReached` or `.notBuilt`) | named screens; named screens no segment opens on | journey | the second number's rows are the not-reached part of the screens breakdown |
| Changes · *Commits that touched this screen's parts* head `12` | C:`/api/history/touching` `counted.commits` (breakdown `count.part.commitLines` · `count.part.commitFile`) | distinct commits that changed the page, a component it draws or a handler its calls reach, among the commits read for the source (`read`) | screen (`journey.scopeHere`) | matched by lines where a keyed commit's hunks were resolved (`commit_node`), else by file (`commit_file`, whole-path suffix); `read: 0` prints *no commit history has been read*, not *none* |
| `3 more parts` on a commit row | viewer: the commit's `parts` beyond the three named (`plainTip` → `map.prop.changes.partsMore`) | parts of this screen the commit changed | screen | — |
| `show all 273` under a capped list | the list's own `Counted` (`counted.tests`, `counted.gates`, `counted.decisions`, `counted.runReports`, `counts.items`) when it counts exactly the rows; else the rows on screen (viewer, `plainTip` → `map.prop.listRows`) | the rows the list holds | screen | the tab's number when the list is the tab's subject; never a number of its own |
| `19 stories on 5 parts` (more than three parts with stories) | viewer over `node.stories` of `screenStoryIds()` (`plainTip` → `map.prop.storiesN` with the per-part breakdown; `map.prop.storyParts`) | stories on the parts of the screen that have any · those parts | screen | opened, each part's chip prints its own `n stories` |
| `3 more` in *also in* | viewer: other flows rendering the page beyond the three shown (`plainTip` → `map.prop.alsoN`) | journeys | the graph | — |

---

#### Affected (`surfaces/map-affected.js`: `/api/impact?direction=upstream&tests=1&reach=1` → core `affected.ts` `affectedReach()`)

The Affected mode (map pass 2, lane I) prints only the reach's own `Counted`s, one answer per seed. With several
seeds (a work item or commit touching several parts) each answer is kept apart: the bar prints no count, a badge's
tip names each part and how it reaches the place, and the tab reads one seed at a time. Nothing is added across
seeds or across hops. Scope `count.scope.affected` (*on what reaches it*) is new with this table: the thing
picked, what uses it as far out as the distance chosen, and the journeys and screens whose own path meets either.

| printed | source | counts | scope | where |
|---|---|---|---|---|
| `in 3 journeys` (was *3 journeys reach it*; round 2 reads it after the screens) | C:`reach.counted.journeys` (breakdown by distance first met: `count.part.reachSelf` · `reachDirect` · `reachThrough` · `reachFar`) | journeys whose walk (steps, their gates, the screens) meets the seed — *its path meets it*, not a distance — or meets a node the report lists, at the fewest hop; each once. The same journey set `journeysReaching()` (deps) reads | affected | the mode bar (one seed only), the Affected tab |
| `2 screens reach it (reached by walks)` · the tab's number | C:`reach.counted.screens` (same breakdown, each page at the fewest hop any of its journeys meets it) | **distinct pages** whose own segment of a walk meets the seed or a listed node; a page four journeys share is one screen (round 2 — it counted four, and could exceed the screens the manifest declares). `reach.screens` keeps one row per journey, which the tab and the list group by page | affected | the mode bar (one seed only), the property's head, the Affected tab and its tab count |
| `6 calls reach it` | C:`reach.counted.calls` (same breakdown); **no `bizUnit`** | routes in the report's hop sets, and the seed when it is one | affected | the Affected tab, hybrid and code only |
| `5 tests reach what uses it` + `within how far N` | C:`reach.counted.tests` = `impactTestsReaching(report, budget).total` (breakdown by the distance each test is first met) | the union the impact panel, the CLI and the MCP print for hops 1..budget, each test once | affected | the Affected tab; per distance the tab lists the tests first met there (business: `n tests first met here`, a `plainTip` with the levels) |
| `2 more parts not asked` | viewer: a change's touched parts beyond the 8 asked about (`plainTip` → `map.affected.partsMore`) | parts of the indexed code the change touched and the board did not ask about | the change | the mode bar; the picture is then a floor |
| `≥ a floor: …` | `report.bound` + `uncertainty.note` (business: `impact.biz.floor` with its reasons) | not a count — the bound, as the impact panel prints it | — | the Affected tab |
| *nothing more past N* | viewer: `furthestHop(entries)` < the distance asked (`lib/map-affected-model.js`) | not a count — says a longer reach adds nothing, so the stepper's identical numbers are not silent | — | the mode bar |
| list rows (`list these`, CSV, JSON `farsight-affected v0`) | viewer `affectedRows(entries)` over the same answers | per seed and distance: journeys (owner from the design manifest), screens once each with their journeys, the owners, the tests first met there — the same rows in the panel and in both copies; `copied N rows` counts them | affected | the list panel; JSON v0 is **not frozen** |
| `the tests to run · 83` (2026-10-11, round-3 swarm) | viewer `affectedTests(affectedRows(entries))` | the test rows of the list, each test once across seeds at its nearest distance — the same union as the Affected tab's tests count when one seed is asked; each row carries `spec` · `line` (from the case's `loc`) · `level` · `lastRun` (the case's own last run; empty for a coverage run reached as a whole) · `at`, the columns CSV and JSON v0 gained additively | affected | the list, now a panel of the dock (LIST THESE) |
| `n behind it` on a stop | `report.cutPoints[].behind` | as the impact panel's | one stop | the tab's *not walked*, hybrid and code; business names each stop without a number |

#### A change's affected set (`farsight affected`, MCP `affected`, the PR comment → core `affected.ts` `affectedRange()`, frozen `farsight-affected v1`)

One document for a commit range or a pull request: the parts its changed lines sit in are hop 0 together, one
impact report per part, folded by fewest hop. Every number is a `Counted` scoped `count.scope.affected`; the
document's `counted` block carries them and `docs/contracts/farsight-affected-v1.md` says what each may claim.

| printed | source | counts | scope | where |
|---|---|---|---|---|
| `3 commits` | C:`doc.counted.commits` | the commits the range holds (`from..to`, or the pull request's own) | affected | CLI, comment head |
| `4 files changed` | C:`doc.counted.files` (breakdown `count.part.fileAdded` · `fileModified` · `fileDeleted`) | files changed base → head, each once | affected | CLI, comment head |
| `2 parts changed` | C:`doc.counted.changed` (breakdown `count.part.commitLines` · `commitFile`) | definitions a changed line starts in or sits under (`nodesTouched`), a floor | affected | CLI, comment head |
| `in 2 journeys` | C:`doc.counted.journeys` (breakdown by distance, as the Map's) | journeys whose walk meets a changed part (hop 0) or a node the reports list | affected | *Journeys touched* |
| `2 screens reach it` | C:`doc.counted.screens` | distinct pages whose own part of a walk meets one | affected | *Journeys touched* |
| `3 gates and rules on the changed path` | C:`doc.counted.gates` (breakdown `count.part.gateChanged` · `gateOnPath`) | checks met by an action (moment) of a hop-0 journey whose own steps run a changed part, and checks that changed themselves; each once | affected | *On the changed path* |
| `3 record writes on the changed path` | C:`doc.counted.writes` | (record, writer) pairs written by those actions; the status moves from the record's lifecycle for that writer | affected | *On the changed path* |
| `2 calls on the changed path` | C:`doc.counted.contracts` (same breakdown as gates) | routes those actions call, and routes that changed | affected | *On the changed path* |
| `2 test cases to run` | C:`doc.counted.tests` (breakdown = `testVerdict().runs`: passed · failed · skipped · flaky · no run recorded) | distinct cases covering a changed part (hop 0), whose own file changed (hop 0), or covering what uses one (hop n); each once at its nearest hop. Whole-run reports are `run_level`, not cases | affected | *Tests to run*, the check's line |
| `1 passed · 1 skipped · 0 failed · last run … · n commits since` | `doc.verdict` (`testVerdict()` over the cases) + `history` after `last_run` | every listed case by its own last run; the head's commits after the newest | affected | the verdict line, the check |

#### Release readiness (`GET /api/readiness?storyline=&repo=`, `farsight readiness`, `#/readiness/<storyline>` → core `readiness.ts` `readiness()`)

| printed | source | counts | scope | where |
|---|---|---|---|---|
| `6 journeys` (business and hybrid; the rows) | C:`counted.steps` (unit `count.unit.journeys`; breakdown `count.part.storylineSteps` · `storylineBranches`) | the storyline's steps and branches, one row each | storyline | the summary strip |
| `2 ship` · `4 hold` | C:`counted.ship` / `counted.hold` (hold's breakdown by first reason: `count.part.holdNotBuilt` · `holdFailed` · `holdSkipped` · `holdPastEvidence`) | rows with no hold reason / with one; they sum to the rows. **A row holds when all evidence earning its word predates the code, on a screen not built, or on one of its own declared cases** (an end-to-end case whose `@covers` names the journey) failed or skipped, and names that case (`rows[].holdCases`); any other skipped or failed case in scope is a note on the row (`rows[].notes`, `readiness.note.*`), never a hold (swarm round 3). **A case passed on one project and skipped on another by its own written condition passed** (core `foldRuns`, outsider demo 2026-10-13, F3): it is a note (`rows[].notes.projectSkips`, `readiness.note.projectSkip`), and a hold on a case no project passed names each project and its quoted reason (`holdCases[].projects` · `where`) | storyline | the summary strip |
| `12 distinct skipped cases` · *distinct* | C:`counted.skipped` | distinct cases over the storyline whose own last run skipped them — the rows count a shared case on each journey, so they add up to more (the reference app: 12 here, 46 on the rows); the *distinct* word's tip lists each row's own count, the rows added up and the distinct total (`distinct.skipped`) | storyline | the summary strip |
| `5 distinct gates no test is known to reach` · *distinct* | C:`counted.unreached` | distinct gates on the storyline's screens whose gate card lists no case; the rows add up to more (8 on the reference app); tip as above (`distinct.unreached`) | storyline | the summary strip |
| `5 gates and rules` | C:`counted.rules` | distinct gates and rules the storyline's screens meet | storyline | the rules register heading |
| per row: `n / m` skipped / never run · `k / g` gates · commits since green | `rows[].skipped` · `.unrun` (the journey's `testVerdict().runs` parts) · `.gates.unreached` of `.gates.n` · `.commitsSince` (`SnapshotDb.commitsTouching` in the recorded ancestry from the run’s commit to the current code; null, printed as *not indexed* for this range if either endpoint or an intervening parent is unread) | the journey's own scope (`journey.scopeAll`) | journey | the table |
| per rule: `n screens` · `n cases` | `rules[].screens` · `.tests` (the gate card's cases, run-level reports apart) | the storyline's screens that meet it · cases reaching it or a call it guards; the register reads business tier first, then policy, then technical, and within a tier the fewest cases first (swarm round 3) | gate | the register |

#### Risk headline and scope words (round 2, `surfaces/map.js` `riskCounteds()`)

| printed | source | counts | scope | where |
|---|---|---|---|---|
| `2 journeys stale` | viewer Counted `count.unit.riskStale` ← each journey's `summary.coverage.journey.evidenceWord.cls === 'stale'` | journeys whose evidence word is *stale* (the card's at-risk mark); each once | the board the address names: `count.scope.storyline` with `?storyline=`, else `count.scope.workspace` — printed beside the title (`.map-risk-scope`) and redrawn when the storyline moves (swarm round 3: the bar read the whole app or one storyline by how you arrived, and said neither) | the risk line over the board, once every walk has landed; not drawn at 0 |
| `1 not fully built` | viewer Counted `count.unit.riskNotBuilt` ← `summary.counted.built` with `n < of` | journeys with at least one screen designed and not built | as above | the same line |
| `1 reaches the ERP` | viewer Counted `count.unit.riskErp` ← `erpReached(summary)` (the head's ERP chip) | journeys whose calls reach the ERP | as above | the same line |
| *on this journey* | `map.screen.onJourney` (words + tip, no number) | names the scope of the screen card's and the property's numbers: this screen's part of this journey's walk — the same screen on another journey prints its own | — | the screen card's chips, the property's head |

#### Swimlanes (round 2026-10-10 §2; `surfaces/map-lanes.js` over `lib/map-lanes-model.js` `laneLayout()`)

| printed | source | counts | scope | where |
|---|---|---|---|---|
| `3 lanes` | viewer Counted `lanes.count.lanes` ← `laneLayout().lanes` | the lanes drawn; breakdown `lanes.part.personaLanes` · `lanes.part.partyLanes` (only when a party lane is drawn) · `lanes.part.storeLanes` partitions them | `count.scope.storyline` | the lanes board's header |
| `1 done here` | viewer Counted `party.lane.count` ← `lib/parties-model.js partyLaneCount()` | the off-platform cards in one party's lane (manifest `steps[].by` whose `who` names a party external) | `count.scope.storyline` · `journey.scopeAll` for one journey | a party lane's head |
| `2 done outside the code` | viewer Counted `count.unit.offPlatform` ← `lib/parties-model.js offPlatformCounted()` | the off-platform cards the lanes draw, each declared step once | `count.scope.storyline` · `journey.scopeAll` | breakdown `count.part.offPlatformPerson` · `…Partner` · `…External`, summing to `n`; the lanes' footer; never a screen, never in `lanes.count.distinctScreens` |
| `4 screens · in this lane` | viewer Counted `lanes.count.screens` ← the stages whose lane is this one | stage cards in one persona lane (a screen met again on the main path is one card; a branch's screen is its own card); breakdown `lanes.part.mainPath` · `lanes.part.branch` | `lanes.scope.lane` | a persona lane's head |
| `3 writes · in this storyline` | viewer Counted `lanes.count.writes` ← the store lane's pills + its folded records | each status the storyline's code moves a record of this store into, once per record/status, plus each other record it writes; own-write breakdown status moves · other records written · folded writes, plus `lanes.count.supportingWrites` for writes marked supporting only | `count.scope.storyline`, or `journey.scopeAll` for one journey | the full total stays unchanged; every part sums to it; supporting lifecycle statuses retain the write unit rather than counting their record once; unmarked lanes keep their original breakdown keys |
| business: `2 writes` and `1 sign-in or bookkeeping write` | `lane.writeCounts.domain` (`lanes.count.domainWrites`) + `.supporting` (`lanes.count.supportingWrites`) | the same lane's write total, partitioned by the served record markers' `supporting`; a record with any non-supporting write in this scope is in the main part, including when that occurrence follows a supporting one | the full lane total's scope | business prints the main part (when nonzero) and the supporting part separately; technical views print the full total with the partition in its details; folded records remain in the same part; every displayed number is a Counted with its own summing breakdown; supporting details split moves · other writes · writes in folded records (`lanes.part.supportingMoves` · `…supportingRecords` · `…supportingFolded`) |
| `13 writes · across this journey` (one journey's lanes, 2026-10-11) | the same Counted over a storyline of one journey (`laneLayout` with `kind: 'journey'`, `m.single`) | the same, over the journey | `journey.scopeAll` — never `count.scope.storyline` (round-3 swarm: *in this storyline* was said of one journey); the footer's journeys · screens · built · branches and the header's lanes count take the same scope | a store lane's head on the journey stop's *lanes* layout |
| `3 journeys` | the tree's own `storyline.counts.journeys` (`/api/journeys`) | the storyline's steps and branches, each once | `count.scope.storyline` | the lanes footer |
| `3 screens` | viewer Counted `lanes.count.distinctScreens` ← the stages by design id | the storyline's different screens, branches included, each once however many journeys reach it; breakdown `lanes.part.built` · `lanes.part.notBuilt` | `count.scope.storyline` | the lanes footer |
| `2 of 3 built` | viewer Counted `lanes.count.built` (`n` of `of`) ← the same screens' state | screens a page serves, of every screen the storyline names | `count.scope.storyline` | the lanes footer |
| `1 branch` | viewer Counted `lanes.count.branches` ← `storyline.branches` | the storyline's declared branches | `count.scope.storyline` | the lanes footer |
| a stage's test chip | the street's own `mapTestsChips(segment tests, coverage fold)` for that screen | as on the street (§ Map) — the screen's first journey's fold | as on the street | each stage card |
| `2 notes` | `laneLayout().notes` (words, tip lists each) | lanes and hand-offs the design names that the graph cannot find; none is drawn | — | the lanes footer, only when there are any |

### Projects (`/api/projects` → core `projects.ts` `projectGraph()` / `appClosure()`; MCP `graph_overview`)

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| projects | `count.unit.projects` *n projects* (both) | `count.scope.workspace` | `projectGraph().counts.projects` over `meta.projects[repo].projects` | each project of every source listed (or the one `?repo=` names), once; breakdown by type — `count.part.projectsApp · projectsLib · projectsE2e · projectsUntyped`, a partition |
| projects per dimension | `count.unit.projects` (both) | `count.scope.workspace` | `projectGraph().counts.byDimension[key]` | the same projects, split by the values they carry under one tag dimension (`count.part.withTag` labelled with the value's word; two values in one dimension join into one label) plus `count.part.noTag` — a partition |
| project dependencies | `count.unit.projectDeps` *n project dependencies* (both) | `count.scope.workspace` | `projectGraph().counts.dependencies` over `meta.projects.imports` + `implicitDependencies` + `meta.projects.dependencies` (NX's project graph) | ordered project pairs, each once; breakdown `count.part.depsImported` (an import shows it) · `count.part.depsDeclared` (only `implicitDependencies` says it) · `count.part.depsNxGraph` (only NX's project-graph file records it) — a partition |
| parts of a project | `count.unit.parts` *n parts of the code* (both) | `count.scope.project` | `ProjectRow.nodes` — nodes whose `project` names it | graph nodes stamped with the project, once each; breakdown by node kind (`count.part.ofKind`, labelled with the kind) |
| import statements of a dependency | `count.unit.importStatements` (hybrid/code only) | `count.scope.project` | `ProjectDependency.count` = `meta.projects.imports[].imports` | import lines in the importing project's files that resolve to a file of the other project (0 for a dependency only declared) |
| projects it depends on | `count.unit.projectsDependedOn` (both) | `count.scope.project` | `appClosure().count` | projects reached from this one over dependencies, directly or through another, each once; the project itself not counted |

`count.scope.project` is new with this table: one workspace project — its own files, and for its dependencies the
projects they import or it declares. `graph_overview` prints the projects line only when a source has a workspace
tool (`nx` or `workspaces`): *nx · 8 projects (2 applications · 5 libraries · 1 e2e) · 10 project dependencies —
Domain: Billing 5 · Shared 2 · Operations 1 — Type: …* (the `examples/nx-workspace` graph).

### Dependencies (`/api/deps` → core `deps.ts` `packagesOf()` / `importersOf()`; CLI `farsight deps`; MCP `describe_node`, `graph_overview`)

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| packages | `count.unit.packages` *n packages* (hybrid/code only) | `count.scope.workspace` | `packagesOf().packages` over the `package` nodes the filters let through (`/api/deps` recounts after `?scope=`; `graph_overview` counts every package node) | each package node once — one package per source that imports it, so `react` in two sources is two; breakdown `count.part.packagesThirdParty` · `count.part.packagesWorkspace` — a partition. Node built-ins are never counted (`meta.packages[repo].builtins` lists them apart) |
| files that import it | `count.unit.importers` *n files import it* (hybrid/code only) | `count.scope.package` | `DepsRow.importers` / `importersOf().importers` — `module` nodes with an `imports` edge to the package | source files of that source that import the package, each once however many times they name it; on `where` the breakdown is by project (when the graph carries projects) else by source, labelled — a partition. Test and story files are not read for this |
| journeys it reaches | `count.unit.journeysReached` *n journeys reach it* (both) | `count.scope.package` | `DepsRow.journeys` = `journeysReaching()`: `impactOf(package, 2 hops)` and every flow whose `journey()` walk (steps, their gates, its screens) meets a listed node | journeys, each once. A floor: plumbing and rendered primitives are listed by the walk and not opened, so a package only plumbing uses (the invoice example's `date-fns` in its formatter) reaches 0 |

`count.scope.package` is new with this table (*for this package*): one package as one source imports it — every
file of that source that imports it, wherever it sits. The ranges (`DepsRow.versions`: where · range · declaring
package.json) are facts, not counts, and print beside the row.

### Journeys (`/api/journeys` → core `journeys.ts` `journeyTree()`; MCP `journeys`, `graph_overview`; CLI `farsight journeys`)

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| journeys in the tree | `count.unit.journeys` *n journeys* (both) | `count.scope.workspace` | `journeyTree().counts.journeys` — distinct flow node ids over `designSurface()` in scope | each flow once, however many personas show it |
| personas | `count.unit.personas` *n personas* (both) | `count.scope.workspace` | `journeyTree().counts.personas` | persona headings shown: declared ones with a journey, undeclared values, derived prefixes, and the trailing *Not grouped* when something sits there |
| groups | `count.unit.groups` *n groups* (both) | `count.scope.workspace` | `journeyTree().counts.groups` | group sections shown, one per persona a group appears under (*Access* under two personas is two), *Other journeys* included |
| journeys under a persona | `count.unit.journeys` (both) | `count.scope.persona` | `JourneyPersona.counts.journeys` | the journeys listed under that persona; equals the sum of its groups' counts. A journey for two personas is counted in each, once in the tree |
| journeys in a group | `count.unit.journeys` (both) | `count.scope.group` | `JourneyGroup.counts.journeys` | the journeys listed in that group under that persona |
| built journeys | `count.unit.journeysBuilt` *n of m journeys built* (both) | `count.scope.persona` / `count.scope.group` | `counts.built` on a persona or a group | journeys whose every screen exists in code (`status: both`), of the journeys beside it; a partly built journey is not built |
| screens by who uses them | `count.unit.personaScreens` *n screens* (both) | `count.scope.workspace` | `journeyTree().counts.screens` — `JourneyRow.screenPersonas` (core `personaOfScreen`) over every journey in scope | each screen of a declared journey once (its first journey's placement); breakdown by where its persona came from — `count.part.personaFromScreen` (its own row, `screens[].persona`) · `personaFromRoutes` (a persona's `routes` glob) · `personaFromGuard` (the identity guard its code meets signs one persona in) · `personaFromJourney` (its journey's first persona) — a partition; printed by `farsight journeys` / MCP `journeys` when a part other than the journey's is non-zero |
| screens a persona uses | `count.unit.personaScreens` (both) | `count.scope.persona` | `JourneyPersona.counts.screens` | the screens of every journey in scope whose persona is this one, each once, with the same breakdown — an operator's screen in a journey listed only under the contractor counts for the operator; the personas' counts sum to the tree's |
| storylines | `count.unit.storylines` *n storylines* (hud *n questlines*) | `count.scope.workspace` | `journeyTree().counts.storylines` | storylines declared by the sources in scope, one per id (a second source's same id is a note) |
| journeys in a storyline | `count.unit.journeys` (both) | `count.scope.storyline` | `JourneyStoryline.counts.journeys` | the storyline's steps and branches: journeys it names that a manifest declares and the tree draws in scope, each once; with a branch, a breakdown `count.part.storylineSteps` (*n on the main path*) · `count.part.storylineBranches` (*n branches*) |
| built journeys in a storyline | `count.unit.journeysBuilt` (both) | `count.scope.storyline` | `JourneyStoryline.counts.built` | its steps and branches whose every screen exists in code, of them all |
| a storyline's test evidence (Map band header) | `count.unit.storylineObserved` *n of m journeys with a run's evidence* (both) | `count.scope.storyline` | `storylineEvidence()` (`lib/map-model.js`) over each journey's `summary.coverage.journey.evidenceWord` | `n` = journeys whose word is `observed` (stale evidence is counted apart), `of` = every journey on the board; breakdown `count.part.evRun` · `evPast` (earlier evidence) · `evPartly` (declared or reached only) · `evNone` (no test) · `evUnread` (not read yet) partitions them |
| *step n of m* (the Map's street head and crumb, Map card tip) · *journey n of m* (business lens) | `journeys.storyline.stepOf` / `bizStepOf`, `map.storyline.step` | one storyline | `stepIndex + 1` of `storyline.journeys.length` (`storylineOf()` in the viewer, `storylinePlacements()` in core) | a position, not a count — no `Counted`; its tip says what it is |
| *screen n of m* (Map crumb, the screen and action stops) | `map.crumb.screen` | one journey | the street row's index + 1 of `streetModel().screens.length` | a position, not a count — no `Counted`; its tip says what it is |
| *action n of m* (Map crumb, the action stop's screen strip) | `map.crumb.action` | one screen | the action's place in `screenActions()` (`lib/journey-model.js`: the Sheet's stops of that screen, in the manifest's order) + 1 of their number | a position, not a count; *stop n of t* (`journey.drill.actionOf`) is the same action among the journey's stops |
| a storyline band's *n journeys* (Map) | `map.band.journeys` | `count.scope.storyline` | `layoutDistricts().bands[0].n` over `storylineModel()` | the steps the board draws (a step out of scope is skipped) |

`count.scope.persona` (*for this persona*) and `count.scope.group` (*in this group*) are new with this table;
`count.scope.storyline` (*in this storyline*, hud *in this questline*) came with storylines (round 2026-10-05 §2). The
example graphs: `examples/invoice-app` — *3 journeys · 1 storyline · 2 personas · 3 groups* (Billing 3, Operations 1:
*Draft and send* is under both; the storyline *An invoice, end to end* chains *Start a new invoice* → *Billing cycle*
with *Draft and send* as a branch off the first, back to the second: *3 journeys (2 on the main path · 1 branch)*); `examples/nx-workspace` — *4
journeys · 1 storyline · 2 personas · 4 groups* (*A billing day* chains the four across both apps' manifests).
`pickJourneys()` (the `persona` / `group` / `storyline` filters) recounts the tree-level numbers over what it keeps;
a storyline is kept whole when a persona or group filter keeps one of its steps. The summary line prints the
storylines only when there is one.

### Code map by project and package (`surfaces/codemap-projects.js`, `lib/codemap-model.js`; lane C)

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| parts in a box | `codemap.group.parts` *n parts shown* (both) | `codemap.group.scope` *in this box, as filtered* | `foldGroups()` over `displayNodes()` | the cards one box of the grouped map draws after scope, filters and focus; a folded file group counts each part it folds **under that part's own kind and only in its own project's box** (round 2: a group spanning projects is drawn once per project — a box used to count another project's parts); test files are file cards (drawn with *show files*), so the inspector's *parts of the code*, which counts tests and checks, is larger. Breakdown by kind (`kindWord`) — a partition (the unit test pins it). Not the project's own size: that is *parts of a project* above, on the project's inspector |
| import statements on an arrow (App and its related) | `count.unit.importStatements` (hybrid/code only) | `count.scope.project` | `/api/projects` `dependencies[].count` | the same `ProjectDependency.count` as the Projects table; an arrow with 0 says *declared only* (`codemap.view.declared`) instead of a number |
| projects in a tag box | `count.unit.projects` (both) | `count.scope.workspace` | `meta.projects[repo].projects` filtered by the box's value | the projects carrying the value in that dimension, each once (the tag box's inspector) |
| projects that use this one | `count.unit.projects` (both) | `count.scope.project` | `/api/projects/<name>` `dependents.length` | the projects depending on it, each once (the project inspector's *Used by*) |
| shown / hidden (status bar) | `chrome.shownOf` | `tip.stats.scope` | `statsBreakdown()` | gains three reasons: `tip.stats.files` (file cards, drawn only with *show files*), `tip.stats.packages` (*hide packages*), `tip.stats.filtered` (a code map filter or view). Still a partition of the graph's total |

The project picker (`lib/multi-pick.js`) prints three numbers. Its match count, *n of m projects* (also *tag values*,
*packages*: `codemap.pick.countProjects` · `countTags` · `countPackages`), is plain words with its define as the tip:
the options the words typed leave, out of every option the list holds over the sources in scope — not a `Counted`. A
project option's number is *parts of a project* above (`count.unit.parts`, `count.scope.project`), folded on the page
from `GraphNode.project` the way `projectGraph()` folds `ProjectRow.nodes` (module nodes not counted; breakdown by
kind). A tag value's number is *projects in a tag box* (`count.unit.projects`, `count.scope.workspace`) over the
projects in scope.

The package inspector prints `DepsRow.importers` and `DepsRow.journeys` as they arrive from `/api/deps/where`
(the Dependencies table); the project inspector prints `ProjectRow.nodes` and `appClosure().count` (the Projects
table). Nothing on the code map counts packages or projects a second way.

### Config files (`/api/config`, MCP `config_files` + `graph_overview`, CLI `farsight config list` → core `config-files.ts` `configCounts()`)

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| config files per source | `count.unit.configFiles` *n config files* (both) | `count.scope.source` | `configCounts().files` over `meta.config[repo].files`, written by parsers `loadWorkspaceConfig` | every `farsight.config.json` of one source that could be read, each once; breakdown `count.part.configRoot` *for the whole source* (0 or 1) · `count.part.configScoped` *for one folder* · `count.part.configWorkspace` *from workspace settings* (0 or 1) — a partition. The workspace overlay is source-wide and is not counted as a folder. A file that is not valid JSON is not counted; it is a note |
| workspace overlays per source | `count.part.configWorkspace` *from workspace settings* (both) | `count.scope.source` | `configCounts().files.breakdown` over `meta.config[repo].files` with `from: 'workspace'` | the source-wide workspace overlay, counted once when present; kept apart from the repository root file and nested folders |
| conflicts per source | `count.unit.configConflicts` *n conflicts* (both) | `count.scope.source` | `configCounts().conflicts` over `meta.config[repo].conflicts` | one per (kind, key): a glossary key two nesting files word differently, a function one file already made a guard that a later guard rule names, a second declaration of an external import, a store name declared again as another kind or engine, a table two files list under different stores — however many files take part |
| applied OpenAPI documents | `count.unit.openapiApplied` (both) | `count.scope.source` | `openApiCounts().applied` over `meta.openapi[repo].applied` | each applied document once, whether found by name/folder, declared in source config or registered in workspace settings |
| candidate OpenAPI documents | `count.unit.openapiCandidates` (both) | `count.scope.source` | `openApiCounts().candidates` over `meta.openapi[repo].candidates` | each parsed, unregistered document once; ignored documents do not count and candidates add no nodes or edges |
| declared operations per document | `count.unit.openapiOperations` (both) | `count.scope.document` | `openApiCounts().operations[path]` over `meta.openapi[repo]` | the document's path × method pairs, including local references, counted by `specOperations`; never an implementation claim |

`graph_overview` prints the line only for a source that holds more than its root file (or has a conflict or a note):
*config: nx-workspace — 3 config files (1 for the whole source · 2 for one folder) · 1 conflict · 1 note(s)* (the
`examples/nx-workspace` graph). `count.scope.source` was the tests' scope (*at one test level*); its define now says
what a source holds in general, with the test level as the tests' case.

### Gate card (`lib/gate-card.js` over `/api/gate` → core `gates.ts` `gateCard()`; MCP `gate`, `describe_node`'s gate section)

Swarm-fixes 2026-10-05, finding 4. One card for every gate click, the same numbers whichever surface opened it.
Every number is a `Counted` with scope `count.scope.gate` (*for this gate*: the gate itself and the calls a request
goes through to meet it).

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| calls it guards | `count.unit.gateCalls` *n of m calls* (both) | `count.scope.gate` | `gateCard().calls.length`, `of` = every route in the graph | routes a request goes through to meet the gate, each once: up the `calls` / `renders` edges from what the gate sits on, stopping at the first route on each path (≤ 8 calls up, ≤ 4 000 parts visited — past that the card says *at least these*); breakdown `count.part.gateCallsOwn` *guards directly* (the gate's own `guards` edge lands on the route) · `count.part.gateCallsUnder` *reach it further down* — a partition |
| pages that meet it | `count.unit.gatePages` *n pages* (both) | `count.scope.gate` | `gateCard().pages.length` | server-rendered pages the same walk stops at — where a config check is usually met |
| parts it sits on | `count.unit.gateSitsOn` *n parts it sits on* (both) | `count.scope.gate` | `gateCard().sitsOn.length` | the targets of the gate's own `guards` / `validates` edges, each once |
| tests that reach it | `count.unit.cases` (business `journey.biz.countTests`) | `count.scope.gate` | `gateCard().counted.tests` = `evidenceFacts()` over the tests of the gate and of each guarded call | one row per test, the strongest class it carries on any of those nodes; breakdown by level; the evidence chip beside it is the same fold's `evidenceWord` |

**Tier** (gates lane 2026-10-10) — not a number: the card's *Tier* line is `gateCard().gate.{tier, class, tierFrom}`
(core `gate-class.ts`): *business · a record must be in a state (invoices.status = draft) · tier from the kind of check*.
The code form is printed outside the business register; `tierFrom` is `class`, `config` (`farsight.config.json →
gateTiers`) or `annotation` (`@guard[tier]`).

**Config checks** (core `config-check.ts`): a guard whose own text reads the process environment and takes no
request (`requireSession(req)` reading `env.APP_BASE_URL` is a gate; `resolveOpsDevLogin(requested, env)` is a config
check). It is no longer one of a screen's gates:

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| config checks (journey) | `count.unit.configChecks` *n config checks* (both) | `journey.scopeAll` | `summary.counts.configChecks` · C:`counted.configChecks` | distinct config checks the walk met, each once |
| config checks (screen) | same | `journey.scopeHere` | `segments[i].configChecks.length` · C:`segments[i].counted.configChecks` | the screen's own, listed under *Config checks* (journey lists) and *Config checks met on the way* (the Map property's Gates tab) |

**The number that moved, with its evidence.** On the reference app's graph (sync 106) *Submit an invoice with OCR
confirm* printed `28 gates & rules`; it prints **`25 gates & rules · 3 config checks`**; its first screen 24 → **21**
and its second 23 → **20**. The three are `resolveEmailDelivery`, `resolveOpsDevLogin` and `resolveOpsOidc`, each
`guards → loadWebEnv`, which the page reaches through `serverContext()` — not through any of its calls. `checks`
(meetings) drop by the same meetings. Segment coverage still counts a config check's node (it is code the screen's
walk runs), so no tests number moves.

### Who may do what (`/api/roles` → core `roles.ts` `roleTable()`; MCP `roles`, CLI `farsight roles`, `#/roles`, the gate card's *who may do what*)

Outsider round 2026-10-13, F4. Every number is a `Counted` over `count.scope.workspace` (the sources in scope), narrowed
by the query (`role`, `action`, `guard`, `flow`) — the rows it prints are what it counts.

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| actions behind a role check | `count.unit.roleActions` (both) | `count.scope.workspace` | `roleTable().rows.length` | routes (or a server function nothing routes to) a guard with a `meta.requires` on any of its `guards` edges stands in front of, each once (a route and the handler it inherits the edge from are one); breakdown `count.part.rolesRead` · `count.part.rolesUnread` (the guard sits on it, its list is not a named list) — a partition |
| roles | `count.unit.roles` (both) | `count.scope.workspace` | `roleTable().roles.length` | distinct role strings in any row's list |
| reached by a passed case | `count.unit.roleActionsPassed` *n of m* (both) | `count.scope.workspace` | `roleTable().rows` with a case (not a coverage run, not skipped in the file) whose own last run passed | each case by its own run, as `verdict.runs` counts; the row's verdict word stays the one `testVerdict()` |

**A gate at every action it guards** (F2) moves no count: `segments[i].gates` is grouped by kind and name, with every source gate retained in `places[]` and
`counts.gates` = `gates.length`; each gate carries `at[]`, one entry per meeting with that call site's `requires`, and
an action's cell lists the gates whose `at` falls inside it (`gatesInRange` / `jrnGatesIn`). On the reference app's
*verify and approve* the role guard now stands under every operator action of the review screen, approve's with
`ops.approver` alone (it stood only under the first action, with the union of every action's roles). The per-action
lists (the table's gates cell, the drill, `jrnChecksHtml`) therefore grow by the gates the fold used to leave on the
first action only — those counts are the action's own (`count.scope.action`).

### Preconditions and tiers (gates lane 2026-10-10 — parsers `preconditions.ts`, core `gate-class.ts`, core `gates.ts` `withJourneyPreconditions`)

A **precondition** is a `rule` node the parser built out of a refusing comparison — on the status, kind, flag or
list of the record an action writes or one it loaded beside it — that `validates` the action (technique
`precondition`). It is a gate like any other, so it is counted in `gates` and in its tier.

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| things an action needs | `count.unit.preconditions` *n things it needs* (both) | `count.scope.action` | `segments[i].moments[k].preconditions.counted` | requirement words on the action's own call subtree, once per wording, tier and record/field/value/role requirement; planned facts stay separate. Config checks, setup, later callbacks and page/container construction are outside this printed list; a sole handler callback is the action body. Gates on component ancestors of the action are retained without traversing their sibling actions. The canonical segment gates, counts, readiness and coverage retain setup/deferred gates. Breakdown `count.part.tierBusiness` · `count.part.tierPolicy` · `count.unit.gatesTechnical` remains a partition. Repeated wording retains every indexed place; known role, record, field, value and tier differences are printed when equal base words would repeat. If those details are indistinguishable in either register, one printed entry retains their summed distinct places and source facts |
| `6 places` beside one requirement | `gate.list.places` (both) | the same action, screen or journey scope as the list | each printed group's `placesCounted`, with every source in `places[]` | unique gate-node/protected-part pairs, each once however often the walk revisits it. Role lists and evidence stay on their places; one place's proof is never presented as proof of every implementation |
| places reached in a folded requirement | `gate.list.reachedPlaces` (both) | the same scope as the printed list | each group's `reachedPlaces` | unique gate-node/protected-part pairs with reached or observed test evidence on their gate card (an unrun declaration earns no reach credit); `of` is all places, breakdown `gate.list.reached` sums to the reached subset. The shared `evidenceFacts()` → `testVerdict()` supplies the group's evidence word from its distinct test references; no place is credited by another place's test |
| gates that matter / technical checks | see § Journey header | `journey.scopeAll` / `journey.scopeHere` | `counted.gatesBusiness` / `.gatesTechnical` | a partition of `gates` |

Not numbers, on the same answer: each need's `verdict` is the shared `testVerdict()` over its source cards' distinct test references; each place keeps its own evidence, and the reached subset is printed beside the group; each record move the action makes says `checked` — false prints
*not checked by the code* (the code never compares the status it moves from); a move into the record's first
declared status is a creation (`creates`), never unchecked.

**The numbers that moved, with their evidence** — the reference app ingested read-only from its source with the
main build and with this lane's (scratchpad, 2026-10-10):

| journey | before | after |
|---|---|---|
| verify & approve | 24 gates & rules · 3 config checks | **26** gates & rules = **18 that matter to the business** (16 business · 2 policy) · **8 technical checks** (6 input · 2 platform) · 3 config checks |
| submit | 24 · 4 config checks | 24 = **15 · 9** · 3 config checks (`submitDraftInvoice` is an action, no longer a config check) |
| vendor-account review | 16 · 3 | 16 = **6 · 10** · 3 |
| vendor-ID link | 19 · 3 | 19 = **10 · 9** · 3 |
| paid | 24 · 3 | 24 = **17 · 7** · 3 |

Approve went 24 → 26: four preconditions joined (*the ERP draft is synced*, *the invoice's status is verified,
under review or pending client approval* from the transition table, *the vendor account is ACTIVE*, *the identity
link is not PENDING or REJECTED*) and two actions marked `@guard` left (`approveOpsInvoice`, `verifyOpsInvoice` —
the actions themselves). The approve action needs, in order: signed in (×2 wordings) · the approver role
(`OPS_INVOICE_ACTION_ROLES.approve` → `ops.approver`) · the four preconditions · the transition guard · submit
readiness · four-eyes · OCR vendor-name agreement, and + 4 technical checks.

### Lifecycle (`GraphNode.lifecycle` → core `lifecycle.ts` `lifecycleCounts()`; `/api/journey` `lifecycles[]`, the journey's head on the Map (street and table) and the Map property's Overview, MCP `describe_node`)

The statuses one field of a record (a table node) may hold, read from the code by parsers `lifecycle.ts`: a SQL `CHECK (status IN (…))` on the column, or a `const … as const` list, a `z.enum`, a string-literal union or a string `enum` a field of that name is declared with, binding the record only when every status written to it fits that one declaration. A move is listed only with the function that writes it; `from` only when that function compares the status to exactly one prior status in an `if` that says what it was. Scope `count.scope.node` — one record, alone.

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| statuses | `lifecycle.count.statuses` *n statuses* (both) | `count.scope.node` | `lifecycleCounts().statuses` over `lifecycle.statuses` | the declared statuses of the record's status field, each once, in declared order; breakdown `lifecycle.part.written` *some code moves into* · `lifecycle.part.unwritten` *no code moves into* — a partition |
| moves with a writer | `lifecycle.count.transitions` *n moves with a writer* (both) | `count.scope.node` | `lifecycleCounts().transitions` over `lifecycle.transitions` | each stored transition outcome, identified by from, to, writer and a conditional write site when known; alternatives of one conditional write share `writeSite` and form one tour hand-off with multiple outcomes. Breakdown `lifecycle.part.withFrom` *check the status first* includes a literal `from` or extracted `checked` evidence for a runtime prior; `lifecycle.part.noFrom` is the rest — a partition. Older graphs without the new evidence retain their existing count. |
| statuses no code moves into | `lifecycle.count.unwritten` *n statuses no code moves into* (both) | `count.scope.node` | `lifecycleCounts().unwritten` = statuses − `transitions[].to` | the declared statuses no function writes (an initial status set by a column default or an INSERT parameter is one of them — the literal is not in the code). Said *into* since swarm round 3: *Draft* read *no code moves to* beside a drawn *Draft → Submitted*; a move may leave a status nothing moves into. The strip draws an arrow from every status a move leaves — the one its writer checks (`from`) or any its table of moves lets it leave (`fromAny`, on the mover since round 3) — and the table prints *from …* under each mover |

**One record read by a persona** (round 2026-10-10 §3; core `lifecycleViews()` → `/api/journey` `lifecycles[].views[]`, `GET /api/lifecycle`, the strip and its *what each one means* table). The same record and scope; the words for each status come from `farsight.config.json → lifecycle.<record>.views.<persona>` (else the constant through `humanizeName`), the statuses and the moves from the code. The strip prints *statuses · moved · unmoved* in business and *statuses · moves with a writer · statuses no code moves to* in code and hybrid.

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| statuses | `lifecycle.count.statuses` (both) | `count.scope.node` | `lifecycleViews().counts.statuses` | the same number as above; breakdown written · unwritten — a partition |
| moved | `lifecycle.count.moved` *n some code moves to* / `lifecycle.biz.moved` *n that the app moves* | `count.scope.node` | `counts.moved` = statuses ∩ `transitions[].to` | the declared statuses at least one function writes — `moved + unmoved = statuses` |
| unmoved | `lifecycle.count.unwritten` / `lifecycle.biz.unmoved` *n nothing moves yet* | `count.scope.node` | `counts.unmoved` = statuses − `transitions[].to` | the same set as *statuses no code moves to*, in business words |
| overlays | `lifecycle.count.overlays` *n conditions that are not a status* (both) | `count.scope.node` | `counts.overlays` over `lifecycle.names.overlays` | the config's overlays whose table the graph has (one it does not is a note, never a row); not printed on the strip — the table draws them as rows |

**Every live path, the direct one first; switched-off paths apart** (lane moves, 2026-10-13). A move's writer may run
from several actions. No surface takes the first place the walk met: each action whose live call path reaches the writer
is a place, ranked by how many calls under the action's own call the writer runs (`ActionMove.hops`; a route's own
handler counts as the route), then journey order. The surfaces name the first and fold the rest behind *also reached
from n* (`lifecycle.alsoReached`, `ask.set.also` — `count.unit.places`, scope `count.scope.node`, the places after the
first, each screen · action once). A call under a constant whose value means it does not run (`meta.inactive`, parsers
`flag-gates.ts`) is never a place and never counted in what an action moves or reaches: it is listed as *switched off by
<flag> = <value>* (`LifecycleMover.switchedOff`, `ActionPreconditions.switchedOff`, `JourneyMoment.switchedOff`). The
lanes' *needs N* chip's tip lists the N, one row per precondition with its tier and evidence (business folds the
technical ones into one row), so the rows add up to N.

### Switches (core `switches.ts` `switchesOf()`; MCP `graph_overview` one line + one per switch, `describe_node` on a record, the Map property's Overview)

A switch is a module-level `const X = true|false` that a branch tests before a call (`calls` edges carrying
`meta.whenFlag`), read from the code — never a hand-kept list.

| number | unit / bizUnit | scope | source | counts |
|---|---|---|---|---|
| switches | `count.unit.switches` *n switches* (both) | `count.scope.source` | `switchesOf().counted` over `edges[].meta.whenFlag` | each constant once (name + declaration); breakdown `count.part.switchesOff` *switched off* (its value stops at least one call it guards) · `count.part.switchesOn` *on* — a partition |
| calls one switch decides | `switch.calls` *n calls* | `count.scope.node` | `Switch.counted` over the switch's `calls` edges | each caller → callee once; breakdown `count.part.switchCallsOff` · `count.part.switchCallsOn` — a partition |

### Freshness — *stale* is a comparison (core `freshness.ts`; swarm-fixes 2026-10-05, finding 2)

Freshness is a sentence with two sides, never a bare word and never a number of its own. `freshnessFact(runs, code)`
decides one state for any list of runs: **current** (some run's recorded digest is still the code's) · **stale**
(every run is older than the code — the same rule as the chip's `observed-stale`) · **no source digest** (no run
compared; *not* stale) · **none**. The fact carries the run's side (`ranAt`, `ranOn.commit` from the report stamp's
`farsight.commit`) and the code's (`codeAt.commit` = `meta.tests[repo].head`, else a one-source graph's
`meta.commit`; `codeAt.sync` = `meta.sync`), and the catalog keys of its word, its sentence (`fresh.sentence.*`), its
business sentence (`journey.biz.fresh.*`) and its recipe (`fresh.recipe.rerun` · `fresh.recipe.stamp`). The code side is
registered per index (`setFreshnessMeta`) by the server, MCP and the CLI.

| printed | source | compares | scope | where |
|---|---|---|---|---|
| `stale — the tests ran on commit ffe2759 (2026-10-04); the code is at commit 4632734 now` | `coverage.freshness` | the runs that observed the scope (else the covering tests' own runs) vs the code read | journey · segment · action · step | the journey's count line on the Map's table head (`.jrn-fresh`), the evidence chip's tip (journey, Map, Portfolio row, Tests matrix) |
| `current as of sync 106 — the tests ran on the code as it is now` | `coverage.freshness` | as above | as above | as above — a current journey says so instead of saying nothing |
| `no source digest was recorded — the tests ran on …` + the stamp recipe | `sources[].fresh` / `coverage.freshness` | runs with no recorded digest | source card · scope | Tests cards |
| `runs read: n current · n older than the code · n with no source digest` | `fresh.runs` | the runs the answer is computed over; sums to them | the fact's scope | the freshness tip (`count.part.fresh*`) |
| Map *at risk* `18 journeys stale` + `against the code at commit X (sync N) — every one of these runs is from D or before` | each journey's `coverage.journey.freshness` | printed once when every stale journey compares with one commit | board | `riskCounteds()`; each card's *stale* mark carries its own journey's fact as its tip |

### One test verdict per cell (swarm 2026-10-05, finding 1 — core `coverage.ts` `testVerdict()`)

One action read *passed, by its own declaration · stale*, *their own last run: skipped* and a tip saying *verdict:
unknown* at once; the Tests matrix printed PASSED beside *skipped* on every row; `route.ts:24` read *reached by tests*
on the route and *no test reaches this step* on its handler. The decision: **the cell's verdict is computed once, in
core, and every surface prints it** — the journey's count line (the Map's table head), the table's *Verified by*, the street's screen chips, the
drill and the inspector foot, the Map's property *Tests* tab and street chips, the Tests matrix, the scoped Tests page,
MCP `test_coverage` and `farsight tests matrix`.

| field | what it is | rule |
|---|---|---|
| `verdict.word` | the evidence word (`evidenceWord(chip, observedBy)`) | the strongest class over the active refs; the closed set of words is unchanged |
| `verdict.status` | what the run **behind the word** said | read over the refs that earned the word only (`earningRefs`: cases coverage placed, else cases passed by their own declaration, else coverage reports). A declaration word stands only beside *passed*; a coverage report records no verdict, so *seen by a coverage run* has none; absent for *declared only*, *reached by tests* and nothing. `observation` is folded over the same refs, so the tip's *verdict* row is this status, and the chip is *stale* only when every earning ref's run is `changed` |
| `verdict.runs` | C: every case of the cell by its own last run — `count.unit.cases`, the cell's scope, breakdown `count.part.passed` · `failed` · `skipped` · `flaky` · `noRun` (an `unknown` verdict and no run read as one absence, as on the source cards) | sums to `counted.tests`. Printed as *their own last runs* `N test cases` with the split in its tip — a count, never a second verdict. `run` (the weakest over every covering case) stays in the payload and is no longer printed as a verdict |
| `steps[n].coverage.sameLoc` | the route ↔ handler at the same `file:line` (`sameLocTwins`) | one place in the code, one verdict: `stepCoverage` reads their tests together |
| `steps[n].coverageViaRuns` | C: a table's accessors' cases by their own runs (`viaRuns`) | a table has no word; its foot prints this count and no verdict |
| `GET /api/tests?flow=&seg=n[&action=k]` · `?node=` · `?flow=&lean=1&cases=1` | the cell a journey's door opened (`cellCoverage`) with its cases, each with `word` (`caseWord`, the scope rule over that case alone) | the page's verdict equals the Sheet's for the same cell (pinned by a core test and a server test) |

### State of play (`/api/state` → core `state-of-play.ts` `stateOfPlay()`; the front door, MCP `graph_overview`, CLI `farsight state`)

The front door's first answer (round 2026-10-10, proposal 5). **No new count**: each number is an existing fold's,
summed over the sources in scope, typed as a `Counted` with scope `count.scope.workspace` and a `recheck` — the CLI line
(and MCP tool) that prints the same number again. The business register prints every count that has a `bizUnit` and
none of the re-check commands.

| field | unit | what it counts | from | re-check |
|---|---|---|---|---|
| `built.journeys` | `count.unit.journeysBuilt` (`of`) | journeys whose every screen is built, of the journeys the designs declare (each flow once) | `designSurface().flows[].status` | `farsight state` · `graph_overview` |
| `built.screens` | `state.unit.screensBuilt` (`of`) | screens built, of the screens the designs declare (code-only pages left out) | `designSurface().counts.built / .designed` | `farsight design list` · `design_surface` |
| `built.operations` | `state.unit.operations` or `state.unit.operationsSupplied` (`of`; no business unit) | operations found in code or declared by a person, of every operation on the API surfaces; when hand-made declarations contribute, a disjoint breakdown of `count.part.apiFoundInCode` + `count.part.apiDeclaredByPerson` sums to the total | `apiSurface().counts.implemented / .operations` | `farsight api list` · `api_surface` |
| `built.storylines` · `built.branches` | `count.unit.storylines` · `count.part.storylineBranches` | storylines, and the branches they declare | `journeyTree().storylines[].branches` | `farsight journeys` · `journeys` |
| `validated.byVerdict[].journeys` | `count.unit.journeys` + the word (`verdict.word.key`, lane V's words) | the **fully built** journeys by their one test verdict, strongest class first — build state wins (swarm round 3: *10 of 18 journeys built* beside *17 journeys passed*) | `testsSurface().journeys[].coverage.verdict.word` | `farsight tests matrix` · `test_coverage` |
| `validated.notFullyBuilt` | `state.unit.journeysBuiltOnly` *n journeys not fully built, so no journey verdict* | journeys with a screen designed and not built, whatever their word: counted apart, never under one | breakdown `count.part.partlyBuilt` (`verdict.word.builtOnly`) · `count.part.noScreenBuilt` (`coverage.sharedEvidence`) | `farsight tests matrix` · `test_coverage` |
| `validated.heldInBrief` | `state.unit.journeysHeld` *n journeys held in the release brief by their own case* | **fully built** journeys whose word is pass-type and whose own declared end-to-end case failed or passed on no project (`EvidenceWord.held`, core `ownCaseHold` — the rule `readiness()` reads): counted apart, never under *passed* (outsider demo 2026-10-13, F3) | `testsSurface().journeys[].coverage.verdict.word.held` | `farsight tests matrix` · `test_coverage` |
| `validated.lastE2e` | not a count: the newest end-to-end run and its one freshness fact | `freshnessFact()` over every active end-to-end case's run | `testNodes()` → `freshness.ts` | — |
| `validated.cases` | `count.unit.cases` (business `journey.biz.countTests`) | every case by its own last run: passed · failed · skipped · flaky · no run recorded (sums to the cases) | `testsSurface().sources[].runs` | `farsight tests list` · `test_coverage` |
| `open.screensNotBuilt` | `state.unit.screensNotBuilt` | screens a design declares that no code builds (first five named in `notBuiltNames`) | `designSurface().counts.designOnly` | `farsight design list` · `design_surface` |
| `open.operationsNotImplemented` | `state.unit.operationsNotImplemented` (no business unit) | operations a contract declares that no code serves; a spec-only source is not a gap and is left out | `apiSurface().counts.notImplemented` | `farsight api list` · `api_surface` |
| `open.blindSpots` | `state.unit.blindSpots` | the tests catalogue's blind-spot sentences (`blindSpotSentences`) | `testsSurface().blindSpots` | `farsight tests list` · `test_coverage` |
| `open.drift` | `state.unit.drift` | differences between a design manifest and the code | `designSurface().counts.drift` | `farsight design list` · `design_surface` |
| `open.history` | the history fact, below | | | |

### The history sentence (core `history.ts` `historyFact()` / `historySentence()`; finding 2.1)

Settings printed *history 282 commits indexed* and Changes *242 of 282 never ingested*: two halves of one fact, read
as a contradiction by seven reviewers. One fold, one sentence, printed by Settings (each source's sync status line,
filled after the sync's snapshot is written so this sync's commit counts as ingested), Changes (the spine's first
note, `spineSentences().unindexed`) and the front door: **`n commits read into history · k ingested by a sync · m not
yet`**.

| field | unit | what it counts | rule |
|---|---|---|---|
| `read` | `history.fact.read` | commits read from git for the sources (`commitSpine().commits`, summed) | breakdown `history.fact.ingested` + `history.fact.notYet` = `read` |
| `ingested` | `history.fact.ingested` (`of` = read) | of those, the ones a sync built a graph from | `read − notYet` |
| `notYet` | `history.fact.notYet` (`of` = read) | of those, the ones no sync ingested (`commitSpine().unindexed`) — *not indexed* | never printed as *never* |
| `agents` | `history.fact.agents` (`of` = read) | of those, the ones whose co-author trailer names an AI assistant (core `agentOfMessage` → `commit.agent`; `commitSpine().agents`, summed) — *n of m commits made with an agent* (round 2026-10-10, proposal 9) | breakdown by assistant name (`history.fact.agentNamed`, `label` = the trailer's name, from `SnapshotDb.agentCounts`), only when the names sum to `n`; absent on a store read before the column existed (re-read on the next sync); re-check `farsight history --agents`. Printed by the front door's state of play, `graph_overview` and the session-start context; the Changes rows and the Map's Changes tab say *made with an agent · <name>* per commit. No session link is read or printed. |

### Compare (`/api/compare` → core `storyline-diff.ts` `storylineDiff()`; the Map's compare panel and chips, MCP `storyline_diff`, CLI `farsight diff --storyline`)

Two syncs of one storyline set side by side (round 2026-10-10, proposal 7). The scope is new, **`count.scope.compare`**
(*over this storyline, between the two syncs*): the journeys and branches either sync declares for the storyline and
what their walks reach. Every change is one of five kinds — a closed set (`DELTA_KINDS`), never a sixth.

| number | field | what it counts | rule |
|---|---|---|---|
| `7 changes` | `counted.deltas` (`count.unit.deltas`) | the deltas between the two syncs | breakdown `count.part.delta.built` · `.gate` · `.writer` · `.contract` · `.verdict` — the five kinds, zeros included, summing to `n`; a uniquely moved gate still counts its removed and added records, though the words fold them into one line. Contract facts use the whole API surface for the operations either walk reaches; optional walk limits and not-compared marks do not add kinds |
| `3 of 3 journeys changed` | `counted.journeys` (`count.unit.journeysChanged`, `of` = the journeys either sync draws) | journeys whose card carries at least one chip | `byJourney.length` |
| `+2 gates` / `−1 gate` | `byJourney[].kinds.gate.added` / `.removed` | gate pairs (a gate and the call or action it stands in front of) present at one sync only, on this journey's walk | one pair counted once per journey; planned gates and config checks never count |
| `now built · 3 of 3` | `byJourney[].built` | the journey's screens a page serves **at the later sync**, out of its screens | the chip appears only when a built delta touches the journey |
| `+1 writer` | `byJourney[].kinds.writer` | (record, status, writer) moves present at one sync only, on a record the storyline reaches at both or a cut hid at one end, credited to the journeys whose walk runs the writer | lifecycle facts come from the whole indexed record; a cut cannot make a real writer change uncertain. A record that joined or left the storyline without a cut is not a writer change |
| `contract +1 operation` · `contract · 1 changed` | `byJourney[].kinds.contract` | operations the journey reaches, by `operationId` else method and path (`{id}` = `:id`), added to / taken off / changed on the contract | `changed` = the contract status moved (spec-only → both reads *now built*) or its params, request, answers or security did |
| `passed → skipped` | `byJourney[].verdict` | the journey's one verdict (`testVerdict()`) at each end: the status, else the word; the skip counts when only they moved | freshness is never a verdict change (*stale* folds into its class) |

### Walk me through it, and Ask (`/api/tour` → core `tour.ts` `tourOf()`; `/api/ask` → core `ask.ts` `ask()` / `pathBetween()`; the Map's walk panel, the front door's Ask box, MCP `tour` / `ask`, CLI `farsight tour` / `ask`)

The walk and the answers print **no number of their own making** beyond the five below: every other number in a
sentence is a count another fold already types — a screen's or an action's verdict (`testVerdict().runs`, scoped *over
this screen* / *over this action*), a writer's (`stepCoverage().verdict.runs`, *over this part alone*), a gate's
(`gateCard().verdict.runs`, *over this gate*) — carried on the clause as `counted` / `evidence` and printed with its
tip (round 2026-10-10, proposal 8: *nothing is printed that the graph cannot cite*). A position — *stop n of m*, *(stop
2)*, *screen 2, action 6* — is not a count. One scope is new, **`count.scope.path`** (*on this chain*). The reading line (*I read that as: …*) prints no number.

| number | field | what it counts | scope | rule |
|---|---|---|---|---|
| `5 stops` (*stop n of m*'s m) | `tour.counted.stops` (`count.unit.tourStops`) | the walk's stops: one per journey screen position, referencing an earlier stop for identical facts while retaining facts that differ on this journey, then one per move a screen's actions make to a record (each `table · status · writer` once), then one per step the design says is done outside the code (each `screen · step` once) | `count.scope.storyline` · `journey.scopeAll` for one journey | breakdown `count.part.tourScreens` · `count.part.tourScreenRefs` (when nonzero) · `count.part.tourHandoffs` · `count.part.tourOffPlatform` (only when there is one), summing to `n` |
| `(+n more places)` / `(+n more actions)` in a replanned cut warning | `journeyCutWarning().countedPlaces` / `.countedActions` (`count.unit.walkPlacesOmitted` / `walkActionsOmitted`) | distinct named cut places beyond the first three / resolved declared actions not reached beyond the first three, separately | `journey.scopeHere` for a screen stop; `journey.scopeAll` for the whole journey | each remainder immediately follows its own list; repeats and unresolved operations are excluded; plain DFS warnings retain the existing combined `counted` / `walkWarningOmitted` wording |
| cut drawer totals and bounded preview | `GET /api/journey` · `cutSummary.{total,shown,byReason,groups[].counted}` | omitted non-repeat frontiers, all scoped frontiers / previewed frontiers, plus complete partitions by reason and by screen/action/reason | `journey.scopeAll` / each owning `journey.scopeHere` | full cut records stay in core; served details preview at most 32 raw frontiers and 32 segment frontiers; `steps=0` omits both arrays; the drawer fetches the bounded preview on open |
| `1 request destination this build could not match` (a screen stop) | clause `counted` (`tour.count.unmatchedRequests`) | distinct unknown HTTP target nodes, each normalized destination pattern once, not fetch invocations or outside systems; partition: literal path not matched / host not read | `journey.scopeHere` | the clause is `technicalOnly`; business omits this count and its exclusive references. An unread host has a separate business uncertainty sentence; genuine external nodes keep their own systems line |
| `2 record writes (1 write to its own record · 1 supporting record write)` | `recordOperationCounts().counted` (`tour.count.recordWrites`) | distinct written records; non-supporting occurrences take precedence for the same record | `journey.scopeHere` for tour, `count.scope.action` for ask/MCP | the business sentence prints only its supporting part as sign-in or bookkeeping records; the number’s tip keeps the full total with `tour.part.domainWrites` + `tour.count.supportWrites` summing to it; marker `supporting` carries per-occurrence identity-guard/explicit-mark attribution; an action-gate counts as identity only when called via a guard edge; folded repeats retain earlier proven record facts |
| `2 record reads (1 read of its own record · 1 supporting record read)` | `recordOperationCounts().counted` (`tour.count.recordReads`) | distinct read records in the printed scope; tour omits records already named as writes unless the screen has its own read and only a supporting write | same scope as the owning write/read sentence | `tour.part.domainReads` + `tour.count.supportReads` sums to the total in the number’s tip; the business sentence prints only its supporting part; technical details keep every record name; business citations name domain records or the screen |
| `…and 2 technical checks` (a screen stop) | clause `counted` (`count.unit.gatesTechnical`) | distinct preconditions of tier technical on the screen's actions | `journey.scopeHere` | the business and policy ones are listed by their words beside it, never counted twice |
| `…and 4 technical checks` (a hand-off, an answer's *must be true first*) | clause `counted` (`count.unit.gatesTechnical`) | the same, on the one action that makes the move | `count.scope.action` | the action's `preconditions.counted` technical part |
| `in 5 hops` / `in 5 links` (business) | `PathResult.counted` (`ask.unit.pathLinks`, biz `ask.biz.pathLinks`) | the links of the shortest chain from one part to another: calls, requests, renders, reads, writes, sends, receives | `count.scope.path` | breadth first over the edge index; `more` (`count.unit.paths`) = other chains of the same length, capped at 9 |
| `2 others` (*read as X in Y — the words also match …*) | lead `counted` (`ask.unit.alsoMatch`) | the parts the question's words match as well as the one Ask answered for: the same kind, as good a match, another node (swarm round 3: *which tests reach loadDraft* answered one of two unnamed) | `count.scope.question` (new) | listed by name and place, the first five cited |
| `12 checks` (*what guards …*) | lead `counted` (`count.unit.checks`) | distinct requirements (words, tier and record/field/value/role requirements) on an action, call or screen, with their source places retained; a record names each writing action and that action's own list | `count.scope.action` · `journey.scopeHere` · `count.scope.node` | breakdown `count.part.tierBusiness` · `tierPolicy` · `tierTechnical`, summing to `n`; a named route or function is read from its own rooted walk, not every broader journey moment that contains it |
| `2 more places` (*where is … set to …*) | lead `counted` (`count.unit.places`) | other actions on journeys whose walk makes the same move, after the first one named | `count.scope.node` | each action once |
| `27 actions behind a role check` (*who may do what*) | lead `counted` — `roleTable().counted.actions` (`count.unit.roleActions`, core `roles.ts`) | the actions a role check guards, the role list read from the code | `count.scope.workspace` | the role × action table's own count, reused; a graph whose roles are only literal arguments counts its guarded calls the same way (`allRoleRows`) |
| `3 places` (*what the code holds whose words meet …*) | lead `counted` (`ask.unit.configures`) | config checks, settings files, set-up screens, records with matching fields and switched actions whose words meet the question's | `count.scope.question` | each node once; matching fields of one record share one row; catalogue keys are omitted; manifest-named screens rank first; *what can be configured* (no thing named) counts every one |
| `11 screens reach the correction request` (*what happens …*) | section `counted` (`ask.unit.screensReach`) | the screens whose walk reaches the record, each once | `count.scope.node` | the first six named, the rest `+n` |

### Swarm round 3 (2026-10-11): build state, the runs sentence, scope words on positions and not-in-words counts

- **A partly built journey's word** carries `EvidenceWord.builtOnly = { built, of }` (core `coverageFor` over a flow:
  `0 < built < screens`, the matrix row's `loc` rule). Not a count of its own: every printer of a journey's word —
  the head's test chip, the storyline and board cards, the Portfolio row, the Tests matrix cell, the readiness
  verdict — prints *partly built · n of m* before it and *over the n built screens* after it, without the pass colour.
- **The runs line is one sentence** — `testChipHtml` prints *by their own last runs: 389 passed · 9 skipped · 3 with no
  run recorded* (the parts of `verdict.runs`, which sum to the chip's number) whenever a part is not *passed*, and the
  word's basis *29 end-to-end cases that declare it, each passed* (`observation.cases`, `journey.obs.passed`) beside
  the word — never a bare *29 of them passed* that read as 29 of the 401. (The synthesis proposed *29 passed · 362 no
  run recorded*: on the reference app 389 of the 401 cases passed on their own runs; the 29 are the declaring cases.)
- **Positions say what they are a position in**: the crumb's and the screen strip's *action k of m* (the screen's
  actions); the caption under the strip `map.act.onScreen` *action k of m on this screen*; the drill's rail
  `journey.drill.actionOf` *stop n of t on this journey*; the walk `tour.stopOf` *stop n of m on this walk*. Pinned in
  core `position-words.test.ts`.
- **Conditions not in plain language** print their scope words beside the number on every panel (`lib/scope-words.js`,
  the viewer's copy of `SCOPE_WORDS`, pinned equal by `server/test/scope-words.test.ts`): *over this journey* · *over
  this screen* · *over this action*.

### Decisions, work done outside the code, parties (the 2026-10-13 outsider round, F8 — core `decisions.ts`; `/api/decisions`, MCP `decisions` + `graph_overview`, CLI `farsight decisions`)

A decision is a declaration the team wrote (manifest `decisions[]`, config `decisions[]`) joined to the code's
`DECISION(<id>)` comments; it is printed as one, never as evidence. Off-platform steps (`steps[].by`) are a build state
of their own — never a gate, never a verdict, never a screen.

| number | field | what it counts | scope | rule |
|---|---|---|---|---|
| `7 decisions` | `decisionsCounted().decisions` (`count.unit.decisions`) | every decision a source declares, and every id a `DECISION(<id>)` comment names that nothing declares, each once | `count.scope.workspace` | breakdown `count.part.decisionsOpen` · `…Decided` · `…CodeOnly` (by state), summing to `n`; `recheck` `farsight decisions` · MCP `decisions` |
| (the same 7) | `decisionsCounted().cited` (`count.unit.decisions`) | the same decisions, split by whether a comment in the code names them | `count.scope.workspace` | breakdown `count.part.decisionsCited` · `…Uncited` — a second partition of the same number, printed beside the first, never summed with it |
| `1 done outside the code` | `summary.counted.offPlatform` / `segment.counted.offPlatform` (`count.unit.offPlatform`) | the steps the design says a person, a partner or another system does on the journey's screens (each `screen · step` once) / on one screen | `journey.scopeAll` / `journey.scopeHere` | breakdown `count.part.offPlatformPerson` · `…Partner` · `…External`; absent when nothing is declared |
| `1 party` | `count.unit.parties` | party externals a source declares (`externals[]` with `kind: 'party'`, no import) | `count.scope.workspace` | catalog unit for a list of parties; a party is listed in `summary.system.externals` with `party: true` and no ops |

## 4. Open — found, not changed here

- **The journey prints the typed counts** (`fix/journey-numbers-and-words`, 2026-09-25). The header
  is five groups — `counted.screens` + `.built`, `.actions` (tip: `.again`, `.declaredNotCalled`, `.actionStops`,
  `.planned`, `.setup`, `.deferred`, `.choices`, `.systems`), `.gates` (tip: `.checks`, `.decisions`),
  `.notInWords` (short words `count.unit.notInWords` in every lens; the tip heads with the business sentence),
  and `coverage.journey.counted.tests` with the evidence chip and `observation` beside it — plus `.steps` in the
  code lens. The lane tabs read `counted.inWords / .gates / .decisions`; the column heads `segments[i].counted`;
  the Sheet's *Verified by* cell `coverage.moments[i][k]`; the Drill's `stop n of t` `counted.actionStops`; every
  one carries its tip (`jrnCountedTip` in `surfaces/journeys.js`).
- **The other surfaces print the typed counts** (`fix/surfaces-numbers-and-words`, same day): Tests (`counted`,
  `countsAll`, `sources[].runs`, #8), the inspector's stories (own · docs · parts, #9), the catalogue (#10) and the
  Portfolio's flow rows (`summary.counted.{actions, declaredNotCalled, built}`, `coverage.counted`, #5 and #6) —
  through `lib/counted.js` (docs/MAP-VIEWER.md). The catalog word changes (*gates & rules*, *stop n of t*,
  *seen by a coverage run · stale*, *conditions … not written in plain language*, *stories and docs pages*) reach
  every surface on their own.
- `packages/server/public/app/strings.js` `evidenceWord()` no longer derives anything: it returns the core's
  `evidenceWord` or the absence word. A table reached only through its accessors gets no class word (the core
  gives none) — the foot counts what reaches it and says so.
- `StepCoverage.unit` is not a unit count (see Inspector). `verifiedBy()` in `tests.ts` returns every covering
  ref, declared ones included — its name claims more than it returns. Both kept for compatibility.
- Journeys list, APIs, Changes and chrome counts are recorded but not yet typed.
- `/api/journey` for the POC flow grew from 5.0 MB to 5.8 MB (+15%): 426 steps carry a typed `counted`
  (~1.3 KB each) and 31 actions a slim coverage entry (54 KB together).
- **MCP `work_changes` impact per hop is a plain number** (2026-09-30). Each dependent once at its nearest hop over
  every touched node, never summed — but the catalog has no unit for *dependents at hop n*, so it is not a
  `Counted` yet. It needs a core unit (and a scope for *what a work item's commits touched*) before it can be one.

## 4. Every test number carries its scope (2026-10-10)

The 2026-10-06 swarm met one screen as *323 cases · passed* (Map property), *no test reaches this part · 125 reach
the action* (drawer), *2 tests* (impact) and *16* (gate card): four true numbers over four scopes, none named on the
number itself. **The rule: a test number that can sit beside another prints its scope on its chip; the tip keeps the
breakdown.** One chip prints every test number (`lib/test-chip.js testChipHtml`): the count (`counted.tests`, its tip),
the scope's chip words, the cell's one word (`testVerdict()`), and `· n failed · n skipped · n flaky` whenever not zero.

In business journey, tour, role, gate and common-chip proof, the line prints its evidence word and
`TestVerdict.status`, including freshness when needed. A declaration word already saying *passed* does not repeat
that status. Other failed or flaky covering cases appear in one scoped clause, for example
*other tests over this journey: failed · flaky*, using `TestVerdict.scopeWord` and its existing failure/flaky fields.
Skipped cases stay in hybrid/code. No new status fold is made. Test totals,
run breakdowns, implicit case-name lists and the `Tests:` heading remain in hybrid/code on those proof surfaces;
no count or denominator changes. The business tooltip omits case/report totals and quoted case names too.
A designed, not-built screen keeps its absence word, without a status for code that does not exist. Unreached
screen lists and zero-case absence words remain visible. Displayed parameterised titles mark real unresolved
printf or `$name` tokens with `…`; ordinary spacing and punctuation stay exact, and exports keep the stored title.

The impact narrative and Affected test-group summary still retain their existing scoped test totals: their
projection has per-case refs and counts, without an aggregate core `TestVerdict`. Those two counters need that
projection before they can use the same proof without a viewer status fold. Explicit case catalogue/detail
views continue to name their cases.

| chip words (`count.over.*`, core `SCOPE_WORDS` / `scopeWord()`) | the scope (`COUNT_SCOPES`) | printed by |
|---|---|---|
| *over this journey* | `journey.scopeAll` | the journey's count line on the Map's table head (with *distinct*), Map journey head and board cards, Tests matrix cell, Portfolio |
| *over this screen* | `journey.scopeHere` | Map street screens (the storyboard's successor), Map property headline chip and Overview |
| *over this action* | `count.scope.action` | Sheet *Verified by*, the Tests page opened on an action |
| *over this part alone* | `count.scope.node` | the drill's step foot, the drawer |
| *over this gate* | `count.scope.gate` | gate card *tests that reach it* |
| *over the route it will call* | `count.scope.route` | a designed, not-built screen (below) |
| *over what this change reaches* | `count.scope.affected` | the Map's Affected tab |
| *among what uses it directly* · *among everything listed up to this distance* | `surf.scope.hop1` · `surf.scope.hopsSoFar` | change impact's tests line (untyped, its scope key printed as its chip words) |

- **The verdict carries them.** `TestVerdict.scopeWord` (the chip words' key) and `failed · skipped · flaky`, lifted out
  of `verdict.runs.breakdown` — the same numbers, never another count (`packages/core/test/scope-words.test.ts`).
  *Passed* keeps its word; the skips sit beside it.
- **One phrasing for the declaration verdict.** `tests.evidence.declaredPassed` *passed, by its own declaration*,
  printed from the verdict everywhere. Retired: the Map property's per-case *named by a run* and *passed, declared
  here* (each case row now prints its own evidence word, core `caseWord`, stamped on every ref as `word`), the run
  line's *n tests named by a run* (now *n cases passed* for a declaration, *n cases ran* for a case coverage placed),
  and the foot's *{n} observed* (the observed split stays in the tests count's tip).
- **A designed, not-built screen has no verdict** (core `segmentCoverage()`, `CoverageFacts.notBuilt`,
  `TestVerdict.notBuilt`): word *not built* (one of the six absence words), no status, no observing run; its counts
  are the cases that reach the routes it will call, scoped `count.scope.route`. Its actions follow it. The chip reads
  *designed, not built · no test can reach a screen with no code · n test cases · over the route it will call*.
- **The absence word is a floor.** *no test is known to reach this part / action / screen / it* (was *no test reaches*):
  a test this build could not read is not counted.
- **Distinct.** The journey header's tests chip says *distinct*; its tip is the per-screen table — actions, gates &
  rules and test cases per screen, their sum and the journey's distinct total (`distinctArgs()`, read off
  `segments[i].counted` and `coverage.segments[i].counted.tests`). On the fixture's Billing cycle: actions 1 + 5 + 0 = 6
  vs 5, gates 2 + 5 + 1 = 8 vs 6, cases 4 + 5 + 0 = 9 vs 7.
- **The Map property's one sentence of scopes** (`testsScopeLine()`): *n over its action X · m over the gate Y · k over
  the page's own code* — the actions' numbers are the core's `coverage.moments`, the gate and page numbers the
  screen's own refs by the node in scope they landed on; parts overlap and are never summed.
- **The Tests matrix's level filter filters its rows** (`coverageFor(…, { level })`): a row reads that level's cases;
  a journey no case of that level reaches is left out and counted (`journeysLeftOut`, *n journeys no unit test is known
  to reach*); the e2e column is not drawn under a unit or integration filter.
- **The frozen matrix CSV** gains two appended columns (additive): `evidence_word` — the case's own word as the screen
  prints it — and `verdict` — its run status where a named case's run earned the word, `''` otherwise
  (`docs/contracts/farsight-tests-matrix-v1.md`). The optional appended `evidence_label` carries the current printed word joined to core’s two-sided freshness sentence when its run is older; `evidence_word` retains the frozen v1 vocabulary.

For evidence labels and readiness, current observed evidence is considered before attribution. A current coverage report therefore keeps a journey current beside an older declared pass; among eligible runs, named-case coverage still outranks declaration, which outranks report-only coverage. A static or declared-only case’s own old run never earns an observed word, a stale cell label or a freshness hold. State-of-play groups retain each distinct joined run/code label.

### Echo memory portal (`POST /api/memory/browse`)

| number | unit | scope | source | what it counts |
|---|---|---|---|---|
| returned memories | `echo.portal.countShown` / `echo.portal.countShownOne` (both registers) | `echo.portal.scope` — this response before a browser topic filter | `echo.portal.browse.memories` in `createMemoryPortal()` | Exact returned records in one bounded, identity-scoped response. Each record once. This is neither the whole store size nor a total across accumulated pages. Upstream global facets/totals are not displayed. |

## 5. A case several projects ran (outsider demo 2026-10-13, F3)

A case run under more than one project (Playwright's `desktop-1440` and `mobile-390`) has one `TestRun` per project in
`runs[]` and one fold in `run` (core `test-runs.ts` `foldRuns`, re-applied by `buildIndex` to a graph an older build
wrote): **failed or flaky on any project is the case's status; otherwise passed on any project is passed; otherwise the
weakest.** The fold keeps `projects[]` (each project's status and, for a skip, the `reason` its own condition wrote —
Playwright's `skip`/`fixme` annotation, JUnit's `<skipped message>`). No count changes shape: such a case is in the
*passed* part of every `runs` breakdown, and `TestVerdict.projectSplit` (`n` cases, a subset of *passed*) says the
split beside it — *passed on desktop-1440 · skipped on mobile-390 (…)* (`tests.projectSplit` / `tests.projectSplitMany`,
business `tests.biz.*`), printed by `lib/test-chip.js projectSplitHtml` and MCP's *their own last runs* line. On the
reference app's 2026-10-08 report six cases have this shape; before the fold they read *skipped* and held every
journey of the invoice storyline.


### API diff delivery policy

Raw `ReconcileResult.counts` remains unchanged. `policy.counts.planned` counts spec-only operations
proven later than the selected phase; `internal` counts code-only operations explicitly declared internal.
`missing = specOnly - planned`; `undocumented = codeOnly - internal`; `notes` counts matched contract
drift entries (not operations and not advisory naming observations). Policy `drift` sums missing,
undocumented and notes. The report's operation lists retain all raw evidence.

Policy planned/internal metrics use the existing catalog scope `surf.scope.api` (registered in COUNT_SCOPES):
one reconciled API, restricted to the sources the diff compares. Each metric carries its source fold.

Design reconciliation’s `codeOnly` count and `drift` exclude unclaimed pages tagged `fallback`. Those pages are listed in `fallbacks` without introducing a new displayed count; a manifest-declared fallback participates in the ordinary built-screen and drift counts.

### Sentinel report counts (`sentinel-report/draft-1`, folded by `packages/sentinel/src/reports/document.ts`)

PR 19's report fold computes these and every rendering (JSON, Markdown, offline HTML, SARIF) prints them from the
document, never recomputed. Canonical accepted runs supply the report. Each slot is a
`ReportCount` with exactly core's `Counted` shape (`n`, optional `of`, `unit`, optional `bizUnit`, `scope`, `source`,
a `breakdown` of labelled parts that sums to `n`, optional `recheck`); every key is a shared-catalog key
(`strings-sentinel-report.ts`, or an existing core `count.unit.*`), the three `sentinel.scope.*` scopes are in
`COUNT_SCOPES`, and core's own `countedProblems` is run over the valid fixture's counts. The contract validator
(`packages/sentinel/src/validate.ts`) checks that a breakdown sums, that `n` never exceeds `of`, and that each count
tied to listed rows equals those rows.

| number | unit | scope | what it counts | the validator holds it to |
|---|---|---|---|---|
| findings | `sentinel.count.findings` · business `sentinel.count.issues` | `sentinel.scope.report` — one saved report at its pinned ledger sequence and evaluation time | Grouped findings the report lists; several checks that saw one weakness are one finding. Breakdown by severity (`sentinel.count.part.critical` … `.info`) | `findings.length` |
| observations | `sentinel.count.observations` | `sentinel.scope.report` | Producer claims before grouping, each once; one finding can rest on several | distinct `observationIds` across the findings |
| gaps in the checks | `sentinel.count.gaps` | `sentinel.scope.report` | Checks that did not cover their scope: unsupported, not run, error or partial | `gaps.length` |
| planned checks | `sentinel.count.plannedChecks` | `sentinel.scope.report` | Every planned check (one rule over one part of the code), whether it ran, was unsupported or was not needed | breakdown and `of` only (no listed rows) |
| control answers | `sentinel.count.controlAnswers` | `sentinel.scope.report` — accepted source inspections in this report | One row per captured route/page and inspected property, partitioned into established, partial and not run; never a finding or assessment | The three state parts sum to the count; `recheck.cli` regenerates the report |
| structural call queries | `sentinel.paths.count.queries` | `sentinel.scope.report` — exact requested pairs in authenticated accepted structural task output | Each pair once, broken down as reported by the pinned query: reached, search ended within the graph, or stopped at a frontier. Separate from findings, observations and security coverage | Sum of `structuralPaths[].evidence.results.length`; each outcome part equals its listed rows; `recheck.cli` regenerates the full JSON report |
| model observations | `sentinel.count.reviewObservations` | `sentinel.scope.report` — the accepted model review publications of this report's run | Cited claims a model review stage proposed (`reviews[]`, each read back through its accepted review publication), each once. Listed beside the findings, never grouped into them, never coverage, and never part of the findings, observations or gaps counts; present only when the run planned a model review | `reviews.length`; `recheck.cli` regenerates the full JSON report |
| review turns used | `sentinel.count.reviewTurns` when the brokered cap is known; `sentinel.count.reviewTurnsCapUnknown` for native review | `sentinel.viewer.scope.review` — the one published review unit | Brokered: `review-record.totals.steps` of the admitted `spec.budget.maxSteps`. Native: retained agent `provenance.turns`, with **no denominator** because the native record does not retain the actual cap; the words say *turn cap not recorded*. Reaching a cap is not evidence of complete inspection | `reviews[].progress.turns`; the report's `recheck.cli` regenerates the same retained facts |
| assigned files read | `sentinel.count.reviewFilesRead` | `sentinel.viewer.scope.review` — the one published review unit | Distinct captured files the brokered record lists as inspected, or the native review's read-tool record lists in `filesRead`, out of `PlanWork.inputs` assigned to that review. An opened file is not a completed security check | `reviews[].progress.filesRead`; `of` is the assigned captured file count; `recheck.cli` regenerates the report |
| files the native model declared inspected | `sentinel.count.reviewModelInspected` | `sentinel.viewer.scope.review` — the one published native review unit | Distinct assigned captured files in native `output.inspected`, out of the same assigned files. This is a model claim, counted separately from authenticated read-tool activity | `reviews[].progress.modelInspected`; `of` is the assigned captured file count; `recheck.cli` regenerates the report |
| seen by no check | `sentinel.count.seenByNoStage`, printed *n of m captured files* | `sentinel.scope.inventory` — the snapshot's captured inventory before any check ran | The **exact** number of included inventory entries no completed stage covered, out of `of` included entries. Always printed, **including 0**, so an empty result never hides unread files | breakdown and `of` only |
| folders never listed | `sentinel.count.unknownBoundaries` | `sentinel.scope.inventory` | Directory boundaries whose descendants were never enumerated because capture was refused or could not read them (`refused`, `unreadable`); a folder excluded by policy is out of scope, not unknown, and is not counted (`inventory.unknownScopeBoundaries`, `service/full-report.ts`). Unknown scope: **counted apart, never added to the exact count above and never read as zero files** | breakdown and `of` only |
| baseline findings not continued | `sentinel.count.historical` | `sentinel.scope.report` | Baseline findings no current finding continues, broken down by comparison label (`sentinel.count.part.resolvedByComparableCheck`, `.removedSurface`, `.unassessedInCurrentScope`, `.changedDetection`, `.incomparableConditions`, `.changedEvidence` for an ambiguous pairing). Only *fixed and rechecked* says the issue is gone | `historical.length`; present only with a baseline |
| screens · journeys · personas a finding or gap is placed on | `sentinel.count.screens` · `count.unit.journeys` · `count.unit.personas` | `sentinel.scope.finding` — one finding's (or gap's) placement | Each **unique** screen, journey and persona from the pinned application context, counted once however many paths meet it. An unbound placement (`binding` not `matched`) places nothing and says why | distinct `id`s in `place.screens` / `journeys` / `personas` |

Placement screens are broken down into `sentinel.count.part.directUse` and `sentinel.count.part.potentialImpact`; when a
place lists fewer rows than it reaches, `of` carries the full count. Placement IDs are canonical graph node IDs (`repo::path::name`), not ledger IDs. Placement reachability is navigation
evidence, never proof of exploitation. The source on every count is `sentinel report fold draft-1` (placement: `sentinel place fold draft-1`); a `recheck`
command arrives with the Sentinel CLI.

### Sentinel immutable service inspection counts (ADR 48)

`RunInspection.counts` counts the sanitized copied rows, not findings or coverage. The unit keys
`sentinel.service.count.works`, `.attempts`, `.inputs` and `.outputs` have both registers and definitions;
the shared scope is `sentinel.scope.inspection`. `source` names `ReadonlyViews.inspect.<collection>`.
A work is one admitted unit; an attempt is one recorded attempt for those units; an input is one unit/input
association (the same captured file used by two units counts twice); an output is one recorded attempt/output
association, with `accepted` separately stating whether that exact attempt owns the accepted publication.
A reference-only prerequisite adds no row or count. Pagination never recomputes these totals from current work.

### Sentinel imported-report counts (`sentinel-import-view/draft-1`, `sentinel-import-page/draft-1`)

The owner `evidence` commands project the accepted import separately from scan findings. The public view reuses
`ReportCount` and the two-register catalog. Whole-document withholding preserves counts and generated structural
identities while removing caller-controlled text; these counts never imply a successful scan or mitigation.

| Count | Unit key | Scope | Source and meaning | Recheck |
|---|---|---|---|---|
| imported claims | `sentinel.evidence.claims` | `sentinel.evidence.countScope` — one accepted imported report | Authenticated normalized `claims.length`, before document withholding | `farsight-sentinel evidence read <candidateDigest> --json` |
| imported exchanges | `sentinel.evidence.exchanges` | same accepted import | Authenticated normalized `exchanges.length`; imported statements, not independently observed requests | same read command |
| imported cookies | `sentinel.evidence.cookies` | same accepted import | Authenticated normalized `cookies.length`; imported records, not cryptographic or session-safety proof | same read command |
| import operations in this page | `sentinel.evidence.operations` | `sentinel.evidence.pageScope` — returned metadata page only | Returned `items.length` from the bounded operation page, including its actual states; not the full history or verified payload availability | `farsight-sentinel evidence list <runId> --source <sourceId> --json` with the same cursor/limit |

The private list query uses stable generated operation identity, explicit binding predicate and limit, at most
100 rows. Metadata says `not-evaluated`; it does not perform a full payload/privacy proof for every historic
operation. Read one candidate to obtain a currently validated, privacy-projected import.


### Sentinel owner decision metadata pages

| number | unit | scope | what it counts | recheck |
|---|---|---|---|---|
| owner decision operations in this page | `sentinel.decision.operations` | `sentinel.decision.pageScope` — only this returned metadata page | Returned `items.length`, at most 100, for proposals bound to the requested run and recorded revision. Proposed/approved is recorded history; availability stays `not-evaluated`. This is neither all history nor a count of evaluated or mitigated findings. | `farsight-sentinel decision list <runId> --json` with the same cursor/limit |

The page cursor is bound to the actual owner history head, workspace, store and run revision. Read a decision to
obtain its current evidence/privacy projection; a metadata row does not establish retained evidence availability.

### Sentinel configured preparation preview counts (ADR 48)

`ConfigurationPreview.counts` contains configured rule-family counts before capture or readiness discovery.
`selectedRules` counts each effective requested/mandatory family once, from
`PreparationController.preview.effectivePolicy.rules`; `mandatoryRules` counts distinct adopted mandatory families,
from `PreparationController.preview.adoptedSettings.mandatoryRules`. Both use the catalog scope
`sentinel.preparation.scope.configuration` and their matching two-register unit keys
`sentinel.preparation.count.selectedRules` / `.mandatoryRules`. They are core `Counted` shapes and do not count
captured files, executable checks, supported adapters or findings. No exact source-scope claim is made before capture.

### Sentinel read model for the viewer (`sentinel-viewer-scans/draft-1`, `-scan/draft-1`, `-stage/draft-1`, `-unit/draft-1`)

The SCANS · PIPELINE · STAGE answers Sentinel's loopback host serves the viewer (`GET /api/sentinel/scans`,
`/scans/before/<n>`, `/scans/<run id>`, `/scans/<run id>/stages/<stage>`, `/scans/<run id>/stages/<stage>/units/<k>`,
`/scans/<run id>/report[/<format>]`; lane L-UX U-1). The pure fold is
`packages/sentinel/src/transport/http/read-model.ts`; the records it reads are gathered inside the held owner service by
`packages/sentinel/src/owner-ui/scans.ts`. **One source per number, named, never refolded:** a count another fold already
prints is copied as that fold printed it (its own `source` and `scope`); the read model folds only what nothing else
counts. Every `source` below names the fold; the read model's own sources start `sentinel viewer read model draft-1 ·`.
A scan is addressed by its run id. Its number is a display ordinal only: its place in the order the store created its
runs (the ledger's `run-created` events, which are never deleted), exact and stable, so the list pages backwards by
number (`before/<n>` lists the scans numbered below `n`, 64 to a page).

| number | unit (business) | scope | what it counts, and from where |
|---|---|---|---|
| scans kept | `sentinel.viewer.count.scans` | `sentinel.viewer.scope.scans` | Every run the store created (`run-created` events) |
| scans shown | `sentinel.viewer.count.scansShown` (*n of m*) | `sentinel.viewer.scope.scans` | The runs on this page, of every run kept |
| sources | `sentinel.viewer.count.sources` | `sentinel.viewer.scope.scan` | The sources the scan's snapshot captured |
| stages of a scan | `sentinel.viewer.count.stages` | `sentinel.viewer.scope.scan` | Work units of the bootstrap and current plan revisions grouped by their stage contract (the stage id until the declared pipeline, P-3), partitioned by status (`sentinel.viewer.count.part.*`: done · reused · running · waiting · held · failed · not run) |
| agentic stages | `sentinel.viewer.count.agentic` (`.checkedByModel`) | `sentinel.viewer.scope.scan` | Stages whose work kind is agentic (a model review) |
| findings | `sentinel.count.findings` (`sentinel.count.issues`) | `sentinel.scope.report` | **Copied** from the shareable report fold's `counts.findings` (`fullReportFormat`, the same document `report` prints); absent with `sentinel.viewer.absent.notFinished`, `.reportUnavailable` or `.notCounted` |
| captured files seen by no check | `sentinel.count.seenByNoStage` | `sentinel.scope.inventory` | **Copied** from the same report's `counts.seenByNoStage`; its `of` is every captured file. The read model counts no captured files of its own |
| folders never listed | — | — | **Not shown.** The preview report (`service/local.ts`) and the full report (`full-report.ts`) count it differently today (L-VERIFY measured 1 and 0 on one scan), so the answer carries `null` with `absent.unknownScopeBoundaries = sentinel.viewer.absent.foldsDisagree` until the report work reconciles the two folds |
| required checks covered | `sentinel.viewer.count.requiredCovered` (*n of m*) | `sentinel.viewer.scope.scan` | `canonicalResult` facts `requiredComplete` of `requiredChecks`, the numbers `run` and `status` print; absent for a preview (`sentinel.service.previewNotCoverage`) or an unfinished scan |
| model observations | `sentinel.viewer.count.modelObservations` (`.modelNotes`) | scan · stage · check or review | Observations in the accepted review records (`readPublishedInstructions`), each once; 0 when no stage is agentic; withheld under a secret match. The report does not project them yet (#194); when P-6 does, this copies the report's |
| checks or reviews of a stage | `sentinel.viewer.count.checks` (a tool or built-in stage) · `sentinel.viewer.count.reviews` (an agent stage) | `sentinel.viewer.scope.stage` | The stage's work units, partitioned by status like the stages. A *check* here is one run of the tool over its part of the source and may cover several of the report's planned checks |
| files of a check or review | `sentinel.viewer.count.files` | `sentinel.viewer.scope.check` · `.review` | The unit's file scopes, else its pinned inputs; a general review's reviewed files |
| attempts | `sentinel.viewer.count.attempts` (`.tries`) | stage · check or review | Ledger attempts of the stage's units (`ledger.listAttempts`); reused work carries none here (its tries are the earlier scan's) |
| captured files given | `sentinel.viewer.count.inputs` | stage · check or review | The plan units' pinned inputs, each file once per unit given it. A review is *given* its files; what its model asked to read is the next row |
| files the model read | `sentinel.viewer.count.inspected` (*n of m*) | stage · review | The files the accepted review record's inspection ledger says Sentinel served the model because it asked (`record.inspected`), each once per review; `of` is the files those reviews were given (the row above). Absent for a stage that is not a review, or until every review's record is read |
| findings of a stage | `sentinel.count.findings` (`sentinel.count.issues`) | `sentinel.viewer.scope.stage` | A partition of the report's findings by the adapter the plan pins for each finding's rule (`pins.rules`); the stages' parts sum to the scan's findings |
| tokens in · out | `sentinel.viewer.count.tokensIn` · `.tokensOut` (no business words) | stage · check or review · `sentinel.viewer.scope.turn` | Attempt usage the provider reported, summed (stage, check or review); one review operation's usage (turn). Absent, never 0, when no try reported it |
| turns | `sentinel.viewer.count.turns` (`.exchanges`), or `.turnsOf` (`.exchangesOf`, *n of m*) | stage · check or review | Operations in the accepted review records; `of` is the turns the admitted review spec allowed (a native stage's `turns`, else the session's `maxSteps`), summed over the stage's reviews, when every spec was read |
| unfinished reviews | `sentinel.viewer.count.unfinished` (*n of m*) | `sentinel.viewer.scope.stage` | Reviews whose accepted record's `outcome` is `unfinished` (the model gave no final answer), of the stage's reviews. A stage whose reviews all ended unfinished prints *unfinished* with its turns instead of *done*; one whose reviews disagree prints this count |
| files one request named · claims of a reply | `sentinel.viewer.count.files` · `.claims` (no business words) | `sentinel.viewer.scope.turn` | The assignment's file list; the model's final answer's claims |
| bytes | `sentinel.viewer.count.bytes` (no business words) | turn · stage · review · `sentinel.viewer.scope.output` · `.attempt` | A review operation's recorded input bytes; the prompt's and each skill's recorded bytes; a retained output's decoded size (`ledger.objectsOf`); an invocation's memory limit |
| processes | `sentinel.viewer.count.processes` (no business words) | `sentinel.viewer.scope.attempt` | The process limit a worker's authenticated invocation record names |
| citations | `sentinel.viewer.count.citations` | `sentinel.viewer.scope.check` · `.review` | Evidence locations one model observation cites |

Three measures carry their scope and source the same way: a **duration** (`ms`; scan: created to completed; stage and
check or review: first try's start to last try's end, absent while running; a stage's deadline from its work envelope;
an invocation's time limit) and a **cost** (`basis`: `none` when no model ran,
`recorded` when every model try was priced at the owner's rates — the amounts added exactly as decimals —, `unobserved`
when any was not (a subscription CLI), `mixed` across currencies; never `0` for an unobserved price), and a **CPU share**
(`value`, `sentinel.viewer.measure.cpus`, scope `sentinel.viewer.scope.attempt`: the CPU limit an invocation record names,
which need not be whole).

What a try ran is read from its own retained invocation record (`sentinel-invocation/draft-1` for a worker,
`sentinel-operation-invocation/draft-1` for Sentinel's own in-process operation), authenticated against the attempt,
its work, the owner epoch and the pinned adapter before any field is used; never from today's registry, which only
says whether it still holds the exact pinned adapter. A worker's argv leaves with host paths and token arguments
scrubbed.

The PIPELINE stop's edit mode (`GET /api/sentinel/pipeline`, `sentinel-viewer-pipeline/draft-1`, lane L-UX U-3) prints
**no count**: a row's and the drawer's *Stage n* is the stage's place in the file's declaration order, a position like
*stage n of m*, not a number of anything; what a check says (*reuses* · *changed* · *runs again* · *added*, *problem*)
is a word per stage, never a tally; a budget field is the value the file holds, printed as written.

### Settings draft and source sync counts

`settings-model.js` folds the existing settings fields without adding graph fields. Settings prints every count
through `countedHtml`, with its source and scope in the tip.

| number | unit | scope | source |
|---|---|---|---|
| lessons | `settings.count.lessons` | `count.scope.workspace` | `lessonsCounted()` over the current draft’s `lessons`; breakdown pinned + unpinned sums to the total |
| pinned lessons | `settings.count.pinned` | `count.scope.workspace` | draft `lessons[].pinned` |
| parts and connections read | `settings.count.parts`, `settings.count.connections` | `count.scope.source` | `sourceStatus()` reads the node/edge totals from the saved sync status, never from today’s filtered graph |
| history | existing `history.fact.read/ingested/notYet` plus `settings.count.newHistory/forgotten/resolved` | `count.scope.source` | the saved history sentence, with ingested + not yet partitioning commits read |
| tracker sync and links | `settings.count.sent/changed/gone/links` | `count.scope.workSync` for sync results, `count.scope.workSource` for links | the saved work-source result; changed and removed are separate measures, not a partition of sent |
| cached work items | `count.unit.workItems` | `count.scope.workSource` | `sourceStatus()` reads the item total from the saved work-source sync status |

The source card maps the saved result to a defined status. The workspace graph refresh date appears once,
formatted for the reader’s locale. These are the last recorded sync’s totals, not fresh live measurements.

### Pattern rules (ADR 49)

`patternCounts(meta.patterns[repo], repo)` supplies one row per configured rule, in report order. Equal ids in different config
files remain separate rows. The CLI config list and pattern test, MCP config files/overview/test, and Settings config
report read these same Counteds; `GET /api/config` carries them as `patternCounts` beside `patterns`.
The closed scope registry adds `count.scope.pattern`: **for this pattern rule**, over its selected files in its source
and config folder. The count tooltip cites that scope and the report field.

| printed number (code / business) | report field | what counts |
|---|---|---|
| matches | `rules[].matched` | one syntax query match or matching text line; repeated sites in different rules belong to each rule |
| nodes added / parts added | `rules[].nodes` | distinct new graph nodes added by this rule; existing ids and entrypoint tagging add zero |
| edges added / connections added | `rules[].edges` | distinct new `(kind, from, to)` relationships added by this rule; existing relationships add zero |
| unresolved references | `rules[].unresolved.length + (rules[].unresolvedOmitted ?? 0)` | unresolved capture or handler references, deduplicated within one match; several can belong to one match |
| skipped inputs | `rules[].skipped.length + (rules[].skippedOmitted ?? 0)` | files or declarations set aside with a reason; one budget note records the stopping point, not a count of unvisited files |

Each rule retains at most 100 unresolved rows and 100 skipped rows, with capture values capped at 512 characters.
Optional `unresolvedOmitted` and `skippedOmitted` fields count the remaining rows; absent means zero. The total counts above
include those rows. CLI, MCP and Settings print each nonzero omitted count after its detail list as **… and N more**,
using `count.unit.patternUnresolvedOmitted` or `count.unit.patternSkippedOmitted` in both registers, the same
`count.scope.pattern` scope, and the corresponding named source's `rules[index].unresolvedOmitted` or `skippedOmitted`.

These counts describe parsing and declarations. They confer no test-run, coverage or release-readiness credit.

The pattern report's `Counted.source` names the actual source and the rule's array index. Its Settings section heading
uses **in this source**; individual number tips retain **for this pattern rule**. `patternMatchCounts(total, returned, repo)`
also supplies the explicit dry-run detail cap, separate from per-rule matches:

| printed number | unit key | scope and source | what counts |
|---|---|---|---|
| matches returned | `count.unit.patternReturned` | `count.scope.source`; named source's `patterns test.matches.returned` | details included in this response, at most 1000, unresolved first |
| matches omitted | `count.unit.patternOmitted` | `count.scope.source`; named source's `patterns test.matches.omitted` | processed matches minus returned details; not unvisited files or matches beyond a stopped budget |


### Settings overlay forms

The Patterns form's dry-run summary uses `settings-model.patternTestCounted()` over the response from
`POST /api/patterns/test`. The GET and POST return the same report/count shapes. A draft POST tests exactly one
rule; a match count is a processed match, not evidence that a handler resolved or a rule is correct.

| on screen | unit (both registers) | scope | source | what it counts |
|---|---|---|---|---|
| rules tested | `count.unit.rules` | `count.scope.source` | `patterns test.report.rules.length` | rule report rows returned in this dry run |
| matches | `count.unit.matches` | `count.scope.pattern` | `patterns test.report.rules[].matched` | processed matches across the returned rules; breakdown by rule id sums to the total |

Returned and omitted match details retain `patternMatchCounts()` and their existing units above. Skipped diagnostic
omissions use the rule's existing `count.scope.pattern` Counted. The OpenAPI form reuses `openApiCounts()` from
`GET /api/config` for applied/candidate documents and operations, with the source/document scopes registered above.
No form derives a graph total from the number of editable draft rows. All these counts print through `countedHtml`
with their endpoint, unit, scope and source-field tooltip.
