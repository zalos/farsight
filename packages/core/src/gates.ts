/**
 * One gate, answered (swarm-fixes round 2026-10-05, finding 4): what it is, the
 * words somebody wrote for it, what it sits on, the calls a request goes through
 * to meet it, and the tests that reach it — the fold behind the HUD's gate card,
 * `GET /api/gate`, the MCP `gate` tool and `describe_node`'s gate section. Pure
 * over a `GraphIndex`; every step is a lookup through the edge index.
 *
 * Also the one rule for a **config check**: a guard that checks the process —
 * the settings it was started with — rather than a request. The parser tags it
 * (`config-check`) from the guard's own text; a graph ingested before the tag
 * existed is read the same way from the node's snippet.
 */
import type { GraphNode, Loc } from './graph.js';
import {
  journey,
  humanizeName,
  type GraphIndex,
  type Journey,
  type JourneySummary,
  type JourneyGate,
  type JourneyMoment,
} from './query.js';
import type { GateClass, GateTier, Precondition } from './graph.js';
import { gateTierOf, GATE_CLASS_ORDER, type TierFrom } from './gate-class.js';

function tierOfNode(node: GraphNode): { tier: GateTier; class: GateClass; tierFrom: TierFrom } {
  const t = gateTierOf(node);
  return { tier: t.tier, class: t.class, tierFrom: t.tierFrom };
}
import { testsCovering, EVIDENCE_RANK } from './metrics.js';
import {
  toCoverageRef,
  evidenceFacts,
  type CoverageTestRef,
  type EvidenceWord,
  type CoverageCounted,
  type CoverageFacts,
  type TestVerdict,
} from './coverage.js';
import { counted, countedText, type Counted, type CountScope } from './counts.js';
import { t } from './strings.js';
import { isConfigCheck } from './config-check.js';
import { transitionCreates } from './lifecycle.js';

export { configCheckOf, paramsText, isConfigCheck, CONFIG_CHECK_TAG } from './config-check.js';

/** A gate's name split into the identifier that declared it and the requirement somebody wrote (`requireX: words`). */
export function gateNameParts(name: string): { ident: string; phrase: string } {
  const i = name.indexOf(': ');
  return i > 0 ? { ident: name.slice(0, i), phrase: name.slice(i + 2) } : { ident: '', phrase: name };
}

/** A part a gate card names: enough to print it and open it. */
export interface GatePart {
  id: string;
  kind: GraphNode['kind'];
  name: string;
  loc?: Loc;
}
/** A call the gate stands in front of: the route, and how far below it the gate sits. */
export interface GateCall extends GatePart {
  /** 0 = the gate guards the route itself; n = the guarded part is n calls under the route */
  depth: number;
  method?: string;
  path?: string;
  /** the spec's one-line summary of the operation, when the route is in a contract */
  summary?: string;
  apiId?: string;
}

export interface GateCard {
  gate: GatePart & {
    /** `guard` (who may pass) or `rule` (what the data must look like) */
    gateKind: 'guard' | 'rule';
    /** the identifier and the requirement somebody wrote after the colon of `@guard` */
    ident: string;
    phrase: string;
    /** the plain-language sentence somebody wrote (`@business`), else undefined */
    business?: string;
    /** the first sentence of its doc comment */
    docs?: string;
    /** checks how the app was started, not a request */
    configCheck: boolean;
    /** declared in farsight.config.json rather than found in the code */
    declared: boolean;
    /** who it matters to and why (core gate-class.ts): the tier, the class that gave it, and where the tier came from */
    tier: GateTier;
    class: GateClass;
    tierFrom: TierFrom;
    /** a rule the parser read out of a refusing comparison: the record, the field, what it requires, what happens otherwise */
    precondition?: Precondition;
    project?: string;
  };
  /** what the gate sits on directly — the functions and routes its `guards` / `validates` edges name */
  sitsOn: GatePart[];
  /** the routes a request passes through to meet it, nearest first */
  calls: GateCall[];
  /** the server-rendered pages that meet it on the way to drawing (a config check's usual reach) */
  pages: GatePart[];
  /** every route the graph knows, so a card can say *n of m* */
  routesInGraph: number;
  /** the tests that reach the gate itself or a call it guards, each once with its strongest class */
  tests: CoverageTestRef[];
  /** how many of `tests` reach the gate itself (the rest reach a guarded call) */
  testsOnGate: number;
  chip: CoverageFacts['chip'];
  evidenceWord: EvidenceWord;
  /** the tests' one verdict (`testVerdict()`): the word, what the run behind it said, every case by its own run */
  verdict: TestVerdict;
  counted: {
    sitsOn: Counted;
    calls: Counted;
    pages: Counted;
    tests: CoverageCounted;
  };
  /** the walk up to the calls stopped at its budget: the lists are a floor */
  truncated: boolean;
}

/** How far up from what a gate sits on the walk looks for the routes and pages that reach it. */
export const GATE_REACH_DEPTH = 8;
/** The most parts the walk visits before it stops and says the lists are a floor. */
export const GATE_REACH_BUDGET = 4000;

function partOf(n: GraphNode): GatePart {
  return { id: n.id, kind: n.kind, name: n.name, ...(n.loc ? { loc: n.loc } : {}) };
}
function firstSentence(s: string | undefined): string | undefined {
  const text = String(s ?? '').trim();
  if (!text) return undefined;
  const m = text.match(/^[\s\S]*?[.!?](?=\s|$)/);
  const out = (m ? m[0] : text).replace(/\s+/g, ' ').trim();
  return out.length > 280 ? out.slice(0, 277).replace(/\s+\S*$/, '') + '…' : out;
}
function routeFacts(n: GraphNode): Pick<GateCall, 'method' | 'path' | 'summary' | 'apiId'> {
  const m = /^([A-Z]+)\s+(\S+)/.exec(n.name);
  const c = n.contract;
  return {
    ...(m ? { method: m[1], path: m[2] } : {}),
    ...(c?.summary ? { summary: c.summary } : {}),
    ...(c?.apiId ? { apiId: c.apiId } : {}),
  };
}

/**
 * Everything the gate card says about one gate. Undefined when the id is not a
 * guard or a rule in this graph.
 */
export function gateCard(index: GraphIndex, gateId: string): GateCard | undefined {
  const node = index.byId.get(gateId);
  if (!node || (node.kind !== 'guard' && node.kind !== 'rule')) return undefined;
  const { ident, phrase } = gateNameParts(node.name);
  // authored words only: the docs' first sentence is its own field, so the card can tell the two apart
  const business = node.facets?.business?.description?.trim() || undefined;

  // what it sits on: its own guards / validates edges
  const sitsOn: GatePart[] = [];
  const seenOn = new Set<string>();
  for (const e of index.out.get(gateId) ?? []) {
    if (e.kind !== 'guards' && e.kind !== 'validates') continue;
    const t = index.byId.get(e.to);
    if (!t || seenOn.has(t.id)) continue;
    seenOn.add(t.id);
    sitsOn.push(partOf(t));
  }

  // the calls a request goes through to meet it: up the `calls` and `renders`
  // edges from what it sits on, stopping at the first route or page on each path
  const calls = new Map<string, GateCall>();
  const pages = new Map<string, GatePart>();
  const depthOf = new Map<string, number>();
  let frontier = [...seenOn];
  for (const id of frontier) depthOf.set(id, 0);
  let visited = frontier.length;
  let truncated = false;
  for (let depth = 0; depth <= GATE_REACH_DEPTH && frontier.length; depth++) {
    const next: string[] = [];
    for (const id of frontier) {
      const n = index.byId.get(id);
      if (!n) continue;
      if (n.kind === 'route') {
        if (!calls.has(id)) calls.set(id, { ...partOf(n), depth, ...routeFacts(n) });
        continue;
      }
      if (n.kind === 'page') {
        if (!pages.has(id)) pages.set(id, partOf(n));
        continue;
      }
      if (depth === GATE_REACH_DEPTH) {
        truncated = true;
        continue;
      }
      for (const e of index.in.get(id) ?? []) {
        if (e.kind !== 'calls' && e.kind !== 'renders') continue;
        if (depthOf.has(e.from)) continue;
        if (visited >= GATE_REACH_BUDGET) {
          truncated = true;
          break;
        }
        depthOf.set(e.from, depth + 1);
        visited++;
        next.push(e.from);
      }
    }
    frontier = next;
  }
  const callList = [...calls.values()].sort((a, b) => a.depth - b.depth || a.name.localeCompare(b.name));
  const pageList = [...pages.values()].sort((a, b) => a.name.localeCompare(b.name));
  let routesInGraph = 0;
  for (const n of index.byId.values()) if (n.kind === 'route') routesInGraph++;

  // the tests: the gate's own, then each guarded call's — one row per test, its strongest class
  const byTest = new Map<string, CoverageTestRef>();
  const take = (id: string) => {
    const n = index.byId.get(id);
    for (const t of testsCovering(index, id)) {
      const ref = toCoverageRef(index, t, n);
      const have = byTest.get(t.id);
      if (!have || EVIDENCE_RANK[have.evidence]! < EVIDENCE_RANK[ref.evidence]!) byTest.set(t.id, ref);
    }
  };
  take(gateId);
  const onGate = new Set(byTest.keys());
  for (const c of callList) take(c.id);
  const tests = [...byTest.values()].sort(
    (a, b) =>
      Number(b.reaches.nodeId === gateId) - Number(a.reaches.nodeId === gateId) ||
      a.level.localeCompare(b.level) ||
      a.name.localeCompare(b.name),
  );
  const facts = evidenceFacts(tests, 'count.scope.gate', 'gateCard().tests');

  const src = `gateCard(${gateId})`;
  return {
    gate: {
      ...partOf(node),
      gateKind: node.kind === 'rule' ? 'rule' : 'guard',
      ident,
      phrase: node.precondition?.wordsFrom === 'message' ? gateListWords(index, node) : phrase,
      ...(business ? { business } : {}),
      ...(firstSentence(node.docs) ? { docs: firstSentence(node.docs)! } : {}),
      configCheck: isConfigCheck(node),
      declared: !!node.tags?.includes('declared'),
      ...tierOfNode(node),
      ...(node.precondition
        ? {
            precondition:
              node.precondition.wordsFrom === 'message'
                ? { ...node.precondition, words: gateListWords(index, node) }
                : node.precondition,
          }
        : {}),
      ...(node.project?.name ? { project: node.project.name } : {}),
    },
    sitsOn,
    calls: callList,
    pages: pageList,
    routesInGraph,
    tests,
    testsOnGate: onGate.size,
    chip: facts.chip,
    evidenceWord: facts.evidenceWord,
    verdict: facts.verdict,
    counted: {
      sitsOn: counted(sitsOn.length, 'count.unit.gateSitsOn', 'count.scope.gate', `${src}.sitsOn.length`),
      calls: counted(callList.length, 'count.unit.gateCalls', 'count.scope.gate', `${src}.calls.length`, {
        of: routesInGraph,
        bizUnit: 'count.unit.gateCalls',
        breakdown: [
          { key: 'count.part.gateCallsOwn', n: callList.filter((c) => c.depth === 0).length },
          { key: 'count.part.gateCallsUnder', n: callList.filter((c) => c.depth > 0).length },
        ],
      }),
      pages: counted(pageList.length, 'count.unit.gatePages', 'count.scope.gate', `${src}.pages.length`, {
        bizUnit: 'count.unit.gatePages',
      }),
      tests: facts.counted,
    },
    truncated,
  };
}

// ── what an action needs (gates lane, 2026-10-10) ─────────────────────────────

/** One thing an action needs before it goes through: a gate on its walk, with its tier, its words and its one verdict. */
export interface ActionPrecondition {
  /** the gate's node id (a planned gate's synthetic id) */
  id: string;
  tier: GateTier;
  class: GateClass;
  /** a precondition's record and field, and the values it must / must not hold */
  record?: string;
  field?: string;
  requires?: string[];
  excludes?: string[];
  /** the record is the one the action writes, or one loaded beside it */
  relation?: 'own' | 'related';
  /** the roles or scopes a guard was handed here (`ops.approver`) */
  role?: string;
  /** the words: a precondition's sentence, a guard's `@guard` requirement, else its name */
  words: string;
  wordsFrom: 'business' | 'message' | 'humanize' | 'guard' | 'name';
  /** the gate card's one verdict for it (`gateCard().verdict` — `testVerdict()`): its word and how many tests reach it */
  evidence?: { word: EvidenceWord; tests: number; status?: TestVerdict['status'] };
  /** `path:line` */
  loc?: string;
  planned?: true;
  /** This gate is a configuration declaration rather than an indexed implementation. */
  declared?: true;
  /** The indexed places with these words, preserving every source and protected part. */
  places?: ActionPreconditionPlace[];
  placesCounted?: Counted;
  /** One verdict over all source places, with their reached subset counted separately. */
  verdict?: TestVerdict;
  reachedPlaces?: Counted;
  /** Visible distinctions only when equal requirement words otherwise repeat in one printed list. */
  listDetail?: string;
  listDetailBiz?: string;
}
export type ActionPreconditionPlace = Omit<
  ActionPrecondition,
  'places' | 'placesCounted' | 'verdict' | 'reachedPlaces' | 'listDetail' | 'listDetailBiz'
> & { target: string };

/** Refusal messages describe the rejected case, never an affirmative requirement. */
function refusalWords(words: string, business = false): string {
  const template = t('gate.list.refusedWhen', business ? 'hud' : 'professional');
  const prefix = template.replace('{words}', '');
  return words.startsWith(prefix) ? words : template.replace('{words}', words);
}

/** The gate's requirement, independently of its declaring identifier or file. */
export function gateListWords(index: GraphIndex, gate: Pick<JourneyGate, 'id' | 'name' | 'words'>): string {
  const node = index.byId.get(gate.id);
  const business = node?.facets?.business;
  const parts = gateNameParts(gate.name);
  const generated =
    !!node?.tags?.includes('declared') &&
    business?.description === t('config.nodes.guardDescription', 'professional').replace('{label}', node.name);
  const words = (
    node?.precondition?.words ??
    (parts.ident ? parts.phrase : undefined) ??
    business?.label ??
    (generated ? undefined : business?.description?.split(/(?<=\.)\s/)[0]) ??
    gate.name
  )
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.$/, '');
  return node?.precondition?.wordsFrom === 'message' ? refusalWords(words) : words;
}

export function gatePlacesCounted(n: number, scope: CountScope): Counted {
  return counted(
    n,
    'gate.list.places',
    scope,
    'indexed gate and protected-part pairs with these words, each pair once',
    { bizUnit: 'gate.list.places' },
  );
}

/** Fold displayed requirements, retaining the source facts at each place. */
export function foldPreconditions(
  rows: Iterable<ActionPreconditionPlace>,
  scope: CountScope,
  index?: GraphIndex,
): ActionPrecondition[] {
  const groups = new Map<string, ActionPreconditionPlace[]>();
  for (const row of rows) {
    const words = (typeof row.words === 'string' ? row.words : row.id).replace(/\s+/g, ' ').trim().replace(/\.$/, '');
    const key = JSON.stringify([
      words,
      !!row.planned,
      row.tier,
      row.record,
      row.field,
      [...(row.requires ?? [])].sort(),
      [...(row.excludes ?? [])].sort(),
      row.relation,
      row.role
        ?.split(',')
        .map((r) => r.trim())
        .sort(),
    ]);
    const list = groups.get(key) ?? [];
    if (!list.some((p) => p.id === row.id && p.target === row.target)) list.push({ ...row, words });
    groups.set(key, list);
  }
  return uniquePrintedRequirements(
    [...groups.values()].map((places) => requirementAtPlaces(places, scope, index)),
    scope,
    index,
  );
}

/** One printed group's facts, always retaining the individual places and the shared test verdict. */
function requirementAtPlaces(
  places: ActionPreconditionPlace[],
  scope: CountScope,
  index?: GraphIndex,
): ActionPrecondition {
  const { target: _target, ...first } = places[0]!;
  const priority = { business: 0, policy: 1, technical: 2 };
  const tier = places.reduce((best, p) => (priority[p.tier] < priority[best] ? p.tier : best), first.tier);
  const row: ActionPrecondition = { ...first, tier, places, placesCounted: gatePlacesCounted(places.length, scope) };
  delete row.listDetail;
  delete row.listDetailBiz;
  if (!places.every((p) => p.declared)) delete row.declared;
  for (const key of ['record', 'field', 'requires', 'excludes', 'relation', 'role'] as const)
    if (places.some((p) => detailValue(p, key) !== detailValue(first, key))) delete row[key];
  if (
    ['requires', 'excludes'].some((key) =>
      places.some(
        (p) => detailValue(p, key as 'requires' | 'excludes') !== detailValue(first, key as 'requires' | 'excludes'),
      ),
    )
  ) {
    // A merged display must not turn ambiguous status requirements into a claim that a field is merely nonempty.
    delete row.record;
    delete row.field;
    delete row.requires;
    delete row.excludes;
  }

  // The shared evidence fold calls testVerdict(); the reached subset never claims all places ran.
  if (index) {
    const refs = new Map<string, CoverageTestRef>();
    const reached = new Set<string>();
    for (const p of places) {
      const card = cachedGateCard(index, p.id);
      if (card && !['none', 'declared'].includes(card.verdict.word.cls)) reached.add(`${p.id}\u0000${p.target}`);
      for (const ref of card?.tests ?? []) {
        const old = refs.get(ref.id);
        if (!old || EVIDENCE_RANK[ref.evidence]! > EVIDENCE_RANK[old.evidence]!) refs.set(ref.id, ref);
      }
    }
    const facts = evidenceFacts([...refs.values()], scope, 'foldPreconditions().places');
    row.verdict = facts.verdict;
    row.evidence = {
      word: facts.verdict.word,
      tests: refs.size,
      ...(facts.verdict.status ? { status: facts.verdict.status } : {}),
    };
    row.reachedPlaces = counted(
      reached.size,
      'gate.list.reachedPlaces',
      scope,
      'gateCard().verdict over each indexed gate and protected-part pair',
      {
        of: places.length,
        bizUnit: 'gate.list.reachedPlaces',
        breakdown: [{ key: 'gate.list.reached', n: reached.size }],
      },
    );
  } else if (new Set(places.map((p) => p.id)).size > 1) delete row.evidence;
  return row;
}

const DETAIL_KEYS = ['role', 'record', 'field', 'requires', 'excludes', 'relation', 'tier', 'planned'] as const;
type DetailKey = (typeof DETAIL_KEYS)[number];
function detailValue(p: ActionPreconditionPlace | ActionPrecondition, key: DetailKey): string {
  const v = p[key];
  return (
    JSON.stringify(
      key === 'role' && typeof v === 'string'
        ? v
            .split(',')
            .map((x) => x.trim())
            .sort()
        : Array.isArray(v)
          ? [...v].sort()
          : v,
    ) ?? ''
  );
}
function listDetail(p: ActionPrecondition, keys: DetailKey[], business: boolean): string {
  const reg = business ? 'hud' : 'professional';
  const word = (s: string) => (business ? humanizeName(s.replace(/[.:/]/g, ' ')).toLowerCase() : s);
  const parts: string[] = [];
  for (const key of keys) {
    if (key === 'role' && p.role)
      parts.push(
        p.role
          .split(',')
          .map((r) => word(r.trim()))
          .join(', '),
      );
    else if (key === 'record' && p.record) parts.push(word(p.record));
    else if (key === 'field' && p.field) parts.push(word(p.field));
    else if ((key === 'requires' || key === 'excludes') && p[key]?.length)
      parts.push(
        t(key === 'requires' ? 'gate.list.requiredValues' : 'gate.list.excludedValues', reg).replace(
          '{values}',
          p[key]!.map(word).join(', '),
        ),
      );
    else if (key === 'relation' && p.relation)
      parts.push(t(p.relation === 'own' ? 'gate.list.ownRecord' : 'gate.list.relatedRecord', reg));
    else if (key === 'tier') parts.push(t(`gate.tier.${p.tier}`, reg));
    else if (key === 'planned' && p.planned) parts.push(t('gate.list.planned', reg));
  }
  return parts.join('; ');
}
function roleListWords(role: string): string {
  return role
    .split(',')
    .map((r) => humanizeName(r.trim().replace(/[.:/]/g, ' ')).toLowerCase())
    .join(', ');
}
function requirementLabel(
  p: Pick<ActionPrecondition, 'words' | 'listDetail' | 'listDetailBiz'> &
    Partial<Pick<ActionPrecondition, 'role' | 'wordsFrom'>>,
  business: boolean,
): string {
  const roleWords = p.role ? roleListWords(p.role) : undefined;
  const words =
    p.wordsFrom === 'message'
      ? refusalWords(p.words, business)
      : business && p.wordsFrom === 'name'
        ? roleWords
          ? t('gate.list.rolesFallback', 'hud').replace('{roles}', roleWords)
          : humanizeName(p.words)
        : p.words;
  let detail = business ? p.listDetailBiz : p.listDetail;
  if (business && p.wordsFrom === 'name' && detail === roleWords) detail = undefined;
  return detail
    ? t('gate.list.distinct', business ? 'hud' : 'professional')
        .replace('{words}', words)
        .replace('{detail}', detail)
    : words;
}
/** Equal words get known distinctions; if those cannot be printed distinctly, print their places together. */
function uniquePrintedRequirements(
  rows: ActionPrecondition[],
  scope: CountScope,
  index?: GraphIndex,
): ActionPrecondition[] {
  const byWords = new Map<string, ActionPrecondition[]>();
  for (const row of rows) {
    const list = byWords.get(row.words) ?? [];
    list.push(row);
    byWords.set(row.words, list);
  }
  for (const list of byWords.values())
    if (list.length > 1) {
      const keys = DETAIL_KEYS.filter((key) => new Set(list.map((p) => detailValue(p, key))).size > 1);
      for (const row of list) {
        row.listDetail = listDetail(row, keys, false);
        row.listDetailBiz = listDetail(row, keys, true);
      }
    }
  // Test both registers without place/reach counts: a different count does not distinguish a requirement.
  for (;;) {
    let duplicate: [number, number] | undefined;
    for (const business of [false, true]) {
      const seen = new Map<string, number>();
      for (let i = 0; i < rows.length; i++) {
        const label = requirementLabel(rows[i]!, business);
        const old = seen.get(label);
        if (old != null) {
          duplicate = [old, i];
          break;
        }
        seen.set(label, i);
      }
      if (duplicate) break;
    }
    if (!duplicate) break;
    const [first, other] = duplicate;
    const places = [
      ...new Map(
        [...preconditionPlaces(rows[first]!), ...preconditionPlaces(rows[other]!)].map(
          (p) => [`${p.id}\u0000${p.target}`, p] as const,
        ),
      ).values(),
    ];
    rows[first] = requirementAtPlaces(places, scope, index);
    rows.splice(other, 1);
  }
  for (const business of [false, true])
    if (new Set(rows.map((p) => requirementLabel(p, business))).size !== rows.length)
      throw new Error(t('gate.list.invariant', 'professional'));
  return rows;
}

export function preconditionPlaces(p: ActionPrecondition, target = p.id): ActionPreconditionPlace[] {
  if (p.places) return p.places;
  const { places: _places, placesCounted: _counted, ...row } = p;
  return [{ ...row, target }];
}

/** A displayed requirement with a count only when several indexed places share its words. */
export function gateListText(
  p: Pick<ActionPrecondition, 'words' | 'placesCounted' | 'reachedPlaces' | 'listDetail' | 'listDetailBiz'> &
    Partial<Pick<ActionPrecondition, 'role' | 'wordsFrom'>>,
  business = false,
): string {
  const label = requirementLabel(p, business);
  if (!p.placesCounted || p.placesCounted.n < 2) return label;
  const words = t('gate.list.inPlaces', business ? 'hud' : 'professional')
    .replace('{words}', label)
    .replace('{places}', countedText(p.placesCounted, { lens: business ? 'business' : 'hybrid', scope: false }));
  return p.reachedPlaces
    ? t('gate.list.withReached', business ? 'hud' : 'professional')
        .replace('{words}', words)
        .replace('{reached}', countedText(p.reachedPlaces, { lens: business ? 'business' : 'hybrid', scope: false }))
    : words;
}

/** A single handler property supplied to a wrapper is the action body, not a later hook. */
function soleHandlerCall(index: GraphIndex | undefined, j: Journey, st: Journey['steps'][number]): boolean {
  if (!index || !st.deferred) return false;
  const parent = j.steps
    .slice(0, st.order)
    .reverse()
    .find((p) => p.depth < st.depth);
  const text = parent && index.byId.get(parent.nodeId)?.snippet;
  if (!text || /\/\*|\/\//.test(text)) return false;
  // Deliberately narrow: one object, one function-valued handler, no sibling callbacks or trailing work.
  return (
    /\(\s*\{\s*handler\s*:\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(text) &&
    (text.match(/=>|\bfunction\s*\(/g) ?? []).length === 1 &&
    !/[,;]\s*\w+\s*:\s*(?:async\s*)?(?:\(|function)/.test(text)
  );
}

/** The action's own execution subtree, excluding work supplied by page/container context or run later. */
export function actionPathOrders(
  j: Journey,
  mo: Pick<JourneyMoment, 'callStep' | 'actionStep' | 'to'>,
  index?: GraphIndex,
): Set<number> {
  const root = j.steps.find((s) => s.order === mo.actionStep) ?? j.steps.find((s) => s.order === mo.callStep);
  const orders = new Set<number>();
  if (!root) return orders;
  let excluded: number | undefined;
  for (const st of j.steps) {
    if (st.order < root.order) continue;
    if (st.order > mo.to || (st.order > root.order && st.depth <= root.depth)) break;
    if (excluded != null && st.depth <= excluded) excluded = undefined;
    const node = index?.byId.get(st.nodeId);
    const container = node && /^(?:get|create|make|build)(?:Services|Container|Dependencies)$/.test(node.name);
    if (st.setup || (st.deferred && !soleHandlerCall(index, j, st)) || st.switchedOff || container)
      excluded ??= st.depth;
    if (excluded == null) orders.add(st.order);
  }
  return orders;
}

/** The list may read a sole handler body that the canonical walk records as a later callback.
 * This does not mutate its steps, counts, budgets, coverage or readiness. The extra read is bounded by the
 * remaining default depth and at most 1200 visits in total; only the printed requirements use it.
 */
function callbackPlaces(index: GraphIndex, j: Journey, path: Set<number>): ActionPreconditionPlace[] {
  const places: ActionPreconditionPlace[] = [];
  let remaining = 1200;
  for (const st of j.steps) {
    if (!remaining || !path.has(st.order) || !soleHandlerCall(index, j, st)) continue;
    const body = journey(index, st.nodeId, { maxDepth: Math.max(0, 20 - st.depth), maxSteps: remaining });
    remaining -= body.steps.length;
    const own = actionPathOrders(body, { actionStep: 0, to: body.steps.at(-1)?.order ?? 0 }, index);
    for (const step of body.steps)
      if (own.has(step.order))
        for (const gate of step.gates)
          if (!gate.config && !gate.planned) places.push({ ...preconditionOf(index, gate), target: step.nodeId });
  }
  return places;
}

/** Checks on an explicitly rooted node path, used when Ask names a route or function itself. */
export function preconditionsOnPath(index: GraphIndex, j: Journey, scope: CountScope): ActionPrecondition[] {
  const path = actionPathOrders(j, { actionStep: j.steps[0]?.order ?? 0, to: j.steps.at(-1)?.order ?? 0 }, index);
  const places: ActionPreconditionPlace[] = [];
  for (const st of j.steps)
    if (path.has(st.order))
      for (const gate of st.gates)
        if (!gate.config && !gate.planned) places.push({ ...preconditionOf(index, gate), target: st.nodeId });
  return foldPreconditions([...places, ...callbackPlaces(index, j, path)], scope, index);
}

/** Compact step labels use the same word/place fold as the action list; raw journey steps are unchanged. */
export function gateListForStep(index: GraphIndex, gates: JourneyGate[], target: string): JourneyGate[] {
  const byId = new Map(gates.map((g) => [g.id, g]));
  return foldPreconditions(
    gates.map((g) => ({ ...preconditionOf(index, g), target })),
    'count.scope.node',
    index,
  ).map((p) => ({ ...byId.get(p.id)!, name: gateListText(p), words: p.words }));
}
/** A record move the action makes, and whether the code checks the status it moves from. */
export interface ActionMove {
  operation?: 'create' | 'update';
  writeSite?: string;
  unread?: ('operation' | 'prior')[];
  record: string;
  table: string;
  field: string;
  from?: string;
  fromAny?: string[];
  to: string;
  by: string;
  /** the code compares the prior status (a guard clause or a transition table): false = *not checked by the code* */
  checked: boolean;
  /** the record is written in its first declared status: it is being created, with nothing to move from */
  creates?: true;
  /**
   * how many calls under the action's own call the writer runs (0 = the action's call is the writer): the action
   * that calls the writer most directly is the one a surface names first (lane moves, 2026-10-13)
   */
  hops?: number;
  /** one arm of a ternary of literal statuses: the condition the code writes this status under */
  when?: string;
}
/** A move the action's code would make, under a call a constant switches off: listed, never credited. */
export interface SwitchedOffMove extends ActionMove {
  flag: string;
  value: boolean;
  at: string;
}
/** What one action needs, in the order a reader meets it: who, the record's own state, the records around it, policy, then the technical checks. */
export interface ActionPreconditions {
  /** the route the action calls, else the function that starts it */
  action: string;
  moves: ActionMove[];
  /** the moves its code holds under a call a constant switches off — named *switched off*, never credited. Absent when none */
  switchedOff?: SwitchedOffMove[];
  preconditions: ActionPrecondition[];
  /** the preconditions counted, each once, by tier (scope: one action) */
  counted: Counted;
}

/** How far under an action's call a writer still makes the action's own move. */
export const MOVE_DEPTH = 2;
const CLASS_RANK = new Map<GateClass, number>(GATE_CLASS_ORDER.map((c, i) => [c, i]));
const LIST_CARDS = new WeakMap<GraphIndex, Map<string, GateCard | undefined>>();
function cachedGateCard(index: GraphIndex, id: string): GateCard | undefined {
  let cards = LIST_CARDS.get(index);
  if (!cards) {
    cards = new Map();
    LIST_CARDS.set(index, cards);
  }
  if (!cards.has(id)) cards.set(id, gateCard(index, id));
  return cards.get(id);
}
const CARD_FACTS = new WeakMap<GraphIndex, Map<string, ActionPrecondition['evidence'] | null>>();
/** The gate card's verdict for one gate, folded once per index. */
function evidenceOf(index: GraphIndex, id: string): ActionPrecondition['evidence'] | undefined {
  let m = CARD_FACTS.get(index);
  if (!m) {
    m = new Map();
    CARD_FACTS.set(index, m);
  }
  if (m.has(id)) return m.get(id) ?? undefined;
  const card = cachedGateCard(index, id);
  const ev = card
    ? {
        word: card.verdict.word,
        tests: card.tests.length,
        ...(card.verdict.status ? { status: card.verdict.status } : {}),
      }
    : null;
  m.set(id, ev);
  return ev ?? undefined;
}

/** One gate of the walk as a thing the action needs. */
function preconditionOf(index: GraphIndex, g: JourneyGate): ActionPrecondition {
  const node = index.byId.get(g.id);
  const t = node ? gateTierOf(node) : { tier: g.tier ?? 'business', class: g.class ?? 'authorisation' };
  const pre = node?.precondition;
  const { ident, phrase } = gateNameParts(g.name);
  const words = gateListWords(index, g);
  const loc = pre ? `${pre.path}:${pre.line}` : node?.loc ? `${node.loc.path}:${node.loc.line}` : undefined;
  const ev = node ? evidenceOf(index, g.id) : undefined;
  return {
    id: g.id,
    tier: g.tier ?? t.tier,
    class: g.class ?? t.class,
    ...(pre
      ? {
          record: pre.record,
          field: pre.field,
          requires: pre.requires,
          ...(pre.excludes ? { excludes: pre.excludes } : {}),
          relation: pre.relation,
        }
      : {}),
    ...(g.requires ? { role: g.requires } : {}),
    words,
    wordsFrom: pre ? pre.wordsFrom : phrase && ident ? 'guard' : node?.facets?.business ? 'business' : 'name',
    ...(ev ? { evidence: ev } : {}),
    ...(loc ? { loc } : {}),
    ...(g.planned ? { planned: true as const } : {}),
    ...(node?.tags?.includes('declared') ? { declared: true as const } : {}),
  };
}

/** The order the hand-off reads: identity → authorisation → the record's own state → related records → completeness → policy → technical. */
function needOrder(a: ActionPrecondition, b: ActionPrecondition): number {
  const r = (x: ActionPrecondition) => (CLASS_RANK.get(x.class) ?? 99) * 2 + (x.relation === 'related' ? 1 : 0);
  return r(a) - r(b);
}

/**
 * Every moment's `preconditions`: the gates its steps meet (config checks apart, as everywhere), each
 * once, with tier, class, words and the gate card's verdict; and the record moves it makes, each
 * saying whether the code checks the status it moves from. Pure over the walk; the verdict is the
 * gate card's own, folded once per gate per index.
 */
/** writer id → the lifecycle moves it performs, folded once per index */
const MOVES_BY_WRITER = new WeakMap<
  GraphIndex,
  Map<string, { table: GraphNode; tr: NonNullable<GraphNode['lifecycle']>['transitions'][number] }[]>
>();
export function movesByWriter(
  index: GraphIndex,
): Map<string, { table: GraphNode; tr: NonNullable<GraphNode['lifecycle']>['transitions'][number] }[]> {
  let m = MOVES_BY_WRITER.get(index);
  if (m) return m;
  m = new Map();
  for (const n of index.byId.values()) {
    if (n.kind !== 'table' || !n.lifecycle) continue;
    for (const tr of n.lifecycle.transitions) {
      const l = m.get(tr.by) ?? [];
      l.push({ table: n, tr });
      m.set(tr.by, l);
    }
  }
  MOVES_BY_WRITER.set(index, m);
  return m;
}

/**
 * The moves a switched-off call would make: the writer it names, or a writer it calls within the move depth over
 * live edges. Never credited — a surface lists them as *switched off by <flag>*.
 */
function switchedOffMoves(
  index: GraphIndex,
  nodeId: string,
  sw: { flag: string; value: boolean; at: string },
): SwitchedOffMove[] {
  const byWriter = movesByWriter(index);
  const out: SwitchedOffMove[] = [];
  const seen = new Set<string>();
  let frontier = [nodeId];
  for (let hop = 0; hop <= MOVE_DEPTH && frontier.length; hop++) {
    const next: string[] = [];
    for (const id of frontier) {
      if (seen.has(id)) continue;
      seen.add(id);
      for (const { table, tr } of byWriter.get(id) ?? []) {
        if (
          out.some(
            (m) =>
              m.table === table.id &&
              m.to === tr.to &&
              m.by === tr.by &&
              m.from === tr.from &&
              m.writeSite === tr.writeSite,
          )
        )
          continue;
        const creates = transitionCreates(table.lifecycle!, tr);
        out.push({
          record: table.name,
          table: table.id,
          field: table.lifecycle!.field,
          ...(tr.from ? { from: tr.from } : {}),
          ...(tr.fromAny ? { fromAny: tr.fromAny } : {}),
          to: tr.to,
          by: tr.by,
          checked: creates || !!tr.from || !!tr.fromAny?.length || !!tr.checked,
          ...(tr.operation ? { operation: tr.operation } : {}),
          ...(tr.writeSite ? { writeSite: tr.writeSite } : {}),
          ...(tr.unread ? { unread: tr.unread } : {}),
          ...(creates ? { creates: true as const } : {}),
          hops: hop,
          ...sw,
        });
      }
      for (const e of index.out.get(id) ?? [])
        if (e.kind === 'calls' && !e.meta?.inactive && !e.meta?.deferred) next.push(e.to);
    }
    frontier = next;
  }
  return out;
}

/** The handler a route's own file exports, run by the route node: the route's body, not a call under it. */
function isRouteBody(
  index: GraphIndex,
  st: Journey['steps'][number],
  stepAt: Map<number, Journey['steps'][number]>,
): boolean {
  if (st.via !== 'calls' || st.depth === 0) return false;
  const n = index.byId.get(st.nodeId);
  if (!n || n.kind !== 'function') return false;
  // the parent is the latest earlier step one level up (pre-order)
  for (let o = st.order - 1; o >= 0; o--) {
    const p = stepAt.get(o);
    if (!p || p.depth >= st.depth) continue;
    const pn = index.byId.get(p.nodeId);
    return pn?.kind === 'route' && !!pn.loc?.path && pn.loc.path === n.loc?.path;
  }
  return false;
}

export function withJourneyPreconditions(index: GraphIndex, j: Journey, summary: JourneySummary): JourneySummary {
  const stepAt = new Map(j.steps.map((s) => [s.order, s] as const));
  for (const sg of summary.segments) {
    for (const mo of sg.moments) {
      const seen = new Map<string, ActionPreconditionPlace>();
      const path = actionPathOrders(j, mo, index);
      const root = stepAt.get(mo.actionStep ?? mo.callStep ?? -1);
      let parentDepth = root ? root.depth - 1 : -1;
      for (let i = j.steps.length - 1; root && i >= 0 && parentDepth >= 0; i--) {
        const st = j.steps[i]!;
        if (st.order >= root.order || st.depth !== parentDepth) continue;
        parentDepth--;
        if (st.setup || st.deferred || st.switchedOff || index.byId.get(st.nodeId)?.kind !== 'component') continue;
        for (const g of st.gates)
          if (!g.config) seen.set(`${g.id}\u0000${st.nodeId}`, { ...preconditionOf(index, g), target: st.nodeId });
      }

      // the writers a move is the action's own: the call and up to two calls under it (an outbox
      // drained later, three calls down, is the machinery's state, not this action's move)
      const callDepth = mo.callStep != null ? stepAt.get(mo.callStep)?.depth : stepAt.get(mo.actionStep)?.depth;
      // a route's own body (the handler its file exports, which the route node calls) is the route, not a call under
      // it: the hops below it count from the route (lane moves, 2026-10-13 — a Next.js route file put the service's
      // writer three calls down, and the move to Paid was credited to nothing)
      let bodyDepth: number | undefined;
      const hopsAt = (st: Journey['steps'][number]): number => {
        if (callDepth == null) return 0;
        if (bodyDepth != null && st.depth <= bodyDepth) bodyDepth = undefined;
        return Math.max(0, st.depth - callDepth - (bodyDepth != null ? 1 : 0));
      };
      const inRange = new Set<string>();
      /** writer id → how many calls under the action's call it first runs */
      const hopsOf = new Map<string, number>();
      const tables: GraphNode[] = [];
      const off: SwitchedOffMove[] = [];
      for (let o = mo.from; o <= mo.to; o++) {
        const st = stepAt.get(o);
        if (!st) continue;
        // a call a constant switches off runs nothing: its moves are listed apart, its gates stand in front of nothing
        if (st.switchedOff) {
          for (const m of switchedOffMoves(index, st.nodeId, st.switchedOff))
            if (!off.some((x) => x.table === m.table && x.to === m.to && x.by === m.by)) off.push(m);
          continue;
        }
        const h = hopsAt(st);
        // the boot and the work that runs later are not this action's own move
        if (h <= MOVE_DEPTH && !st.setup && !st.deferred) {
          inRange.add(st.nodeId);
          if (!hopsOf.has(st.nodeId) || hopsOf.get(st.nodeId)! > h) hopsOf.set(st.nodeId, h);
        }
        if (bodyDepth == null && callDepth != null && isRouteBody(index, st, stepAt)) bodyDepth = st.depth;
        const n = index.byId.get(st.nodeId);
        if (n?.kind === 'table' && n.lifecycle && !tables.includes(n)) tables.push(n);
        for (const g of st.gates) {
          const key = `${g.id}\u0000${st.nodeId}`;
          if (!path.has(st.order) || g.config || seen.has(key)) continue;
          seen.set(key, { ...preconditionOf(index, g), target: st.nodeId });
        }
      }
      const rawNeeds = [...seen.values(), ...callbackPlaces(index, j, path)].sort(needOrder);
      const needs = foldPreconditions(rawNeeds, 'count.scope.action', index);
      const moves: ActionMove[] = [];
      // the records the moment walks into, then the records its in-range writers move (a writer reached again, its
      // subtree not walked twice, still makes its move: every live path, never only the first the walk met)
      const byWriter = movesByWriter(index);
      for (const id of inRange)
        for (const { table } of byWriter.get(id) ?? []) if (!tables.includes(table)) tables.push(table);
      for (const t of tables) {
        for (const tr of t.lifecycle!.transitions) {
          if (!inRange.has(tr.by)) continue;
          // a record written in its first status is being created: there is no status to move from
          const creates = transitionCreates(t.lifecycle!, tr);
          const checked =
            creates ||
            !!tr.from ||
            !!tr.fromAny?.length ||
            !!tr.checked ||
            (!tr.unread?.includes('prior') &&
              rawNeeds.some(
                (p) =>
                  p.relation === 'own' &&
                  p.field &&
                  index.byId.get(p.id)?.precondition?.table === t.id &&
                  p.field.replace(/_/g, '').toLowerCase() === t.lifecycle!.field.replace(/_/g, '').toLowerCase() &&
                  !!p.requires?.length,
              ));
          if (
            moves.some(
              (m) =>
                m.table === t.id &&
                m.to === tr.to &&
                m.by === tr.by &&
                m.from === tr.from &&
                m.writeSite === tr.writeSite,
            )
          )
            continue;
          moves.push({
            record: t.name,
            table: t.id,
            field: t.lifecycle!.field,
            ...(tr.from ? { from: tr.from } : {}),
            ...(tr.fromAny ? { fromAny: tr.fromAny } : {}),
            to: tr.to,
            by: tr.by,
            checked,
            ...(tr.operation ? { operation: tr.operation } : {}),
            ...(tr.writeSite ? { writeSite: tr.writeSite } : {}),
            ...(tr.unread ? { unread: tr.unread } : {}),
            ...(creates ? { creates: true as const } : {}),
            hops: hopsOf.get(tr.by) ?? 0,
            ...(tr.when ? { when: tr.when } : {}),
          });
        }
      }
      // a move the action makes live is never also listed as switched off
      const offOnly = off.filter((m) => !moves.some((x) => x.table === m.table && x.to === m.to && x.by === m.by));
      if (!needs.length && !moves.length && !offOnly.length) continue;
      const callNode = mo.callStep != null ? stepAt.get(mo.callStep)?.nodeId : undefined;
      const action = callNode ?? stepAt.get(mo.actionStep)?.nodeId ?? '';
      const tiers = (k: GateTier) => needs.filter((p) => p.tier === k).length;
      mo.preconditions = {
        action,
        moves,
        ...(offOnly.length ? { switchedOff: offOnly } : {}),
        preconditions: needs,
        counted: counted(
          needs.length,
          'count.unit.preconditions',
          'count.scope.action',
          `journeySummary().segments[${sg.index}].moments[${mo.index}].preconditions`,
          {
            bizUnit: 'count.unit.preconditions',
            breakdown: [
              { key: 'count.part.tierBusiness', n: tiers('business') },
              { key: 'count.part.tierPolicy', n: tiers('policy') },
              { key: 'count.unit.gatesTechnical', n: tiers('technical') },
            ],
          },
        ),
      };
    }
  }
  return summary;
}
