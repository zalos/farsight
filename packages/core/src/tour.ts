import { recordOperationCounts, recordOperationBusinessVars } from './record-attribution.js';
/**
 * Walk me through it (round 2026-10-10, proposal 8): a guided walk over a storyline or one journey, **assembled
 * from the graph, never written**. One stop per journey screen position, referencing earlier stops when a screen
 * was already shown, and one per hand-off — a move the code makes to a record (core gates.ts
 * `ActionPreconditions.moves`, the same moves the lanes draw). Every sentence is a catalog template
 * (`strings-tour.ts`) filled with what the graph holds — a screen's `@business` sentence or its design
 * description, the records its actions read and write and the store each lives in, the checks that matter to the
 * business on its actions (the gate tiers), the one test verdict with its scope (`testVerdict()`), and for a
 * hand-off who moves the record to what, what must be true first and whether the code checks the status it moves
 * from — and every clause carries the node ids it cites, the `Counted` behind any number and the verdict behind
 * any evidence word. A clause that refers back to an earlier stop says which (*(stop 2)*).
 *
 * The decision this follows (proposal 8): **nothing is printed that the graph cannot cite**. A model phrasing
 * pass is not part of this module; ask.ts carries the one named extension point for it.
 *
 * Pure over the index; each journey's walk and summary are folded once per index (`flowSummary`).
 */
import type { GraphNode, GateTier, JourneysMeta } from './graph.js';
import { type GraphIndex, type Journey, type JourneySegment, type JourneyMoment, humanizeName } from './query.js';
import { journeyCutScreens } from './journey-cuts.js';
import { journeyTree, personaOfScreen, type JourneyRow, type JourneyStoryline, type JourneyTree } from './journeys.js';
import { counted, countKey, scopeWord, breakdownText, type Counted } from './counts.js';
import { t as tr, type Register } from './strings.js';

/** A catalog word in the professional register unless another is named (the tour's text is the professional register's). */
const t = (key: string, reg: Register = 'professional'): string => tr(key, reg);
import { verdictText, stepCoverage, segmentNotBuilt, type TestVerdict } from './coverage.js';
import {
  gateCard,
  gateNameParts,
  foldPreconditions,
  preconditionPlaces,
  gateListText,
  gateListWords,
  type ActionMove,
} from './gates.js';
import { lifecycleViews, lifecycleMoveKey, type LifecyclePersona } from './lifecycle.js';
import { unmatchedRequestCount, unmatchedRequestKind } from './request-uncertainty.js';
import type { OffPlatformStep } from './decisions.js';

/** One clause of a stop: a template, its fills, the sentence in each lens, and what it cites. */
export interface TourClause {
  /** Case-level proof is available in the hybrid and code registers. */
  technicalOnly?: true;
  /** the catalog key the sentence is printed from (hybrid and code lenses) */
  key: string;
  vars: Record<string, string>;
  /** the business register's twin, when the hybrid sentence names code */
  bizKey?: string;
  /** the fills the business register prints: the twin's own, each with its code said in words (`codeFree`) */
  bizVars: Record<string, string>;
  /** the sentence in the professional register: `text` for hybrid and code, `biz` for business */
  text: string;
  biz: string;
  /** the graph node ids this clause was read from — never empty */
  cites: string[];
  /** the one verdict behind an evidence word in the sentence */
  evidence?: TestVerdict;
  /** the count behind a number in the sentence */
  counted?: Counted;
  /** Separate remainders when a cut warning prints both places and actions. */
  countedPlaces?: Counted;
  countedActions?: Counted;
  /** the earlier stop (1-based) this clause refers back to */
  refers?: number;
  /** a gap the reader should see: a move the code does not check */
  warn?: true;
  /** a precondition's tier */
  tier?: GateTier;
  /** what kind of clause it is, for a surface that groups them */
  role:
    | 'refer'
    | 'words'
    | 'who'
    | 'actions'
    | 'data'
    | 'needs'
    | 'need'
    | 'decision'
    | 'technical'
    | 'verdict'
    | 'move'
    | 'check'
    | 'warning';
}

/** One stop of the walk. */
export interface TourStop {
  /** 1-based */
  n: number;
  /** An earlier stop showed this screen; this journey keeps its position and any differing facts. */
  shownAt?: number;
  /** `offPlatform`: something the design says a person, a partner or another system does here outside the code */
  kind: 'screen' | 'handoff' | 'offPlatform';
  /** an `offPlatform` stop's declared step: who does it and where, and the party it names */
  offPlatform?: OffPlatformStep;
  title: { text: string; biz: string };
  sub: { text: string; biz: string };
  journey: { id: string; name: string; step?: number; branch?: { of: string; ofName: string; when: string } };
  screen: { id: string; name: string; ordinal: number; of: number };
  /** the action a hand-off is made by (1-based ordinal among the screen's actions, as the Map's address counts it) */
  action?: { nodeId: string; label: string; ordinal: number };
  /** a hand-off's move */
  move?: {
    record: string;
    table: string;
    status: string;
    word: string;
    from?: string;
    by: string;
    checked: boolean;
    creates?: true;
    outcomes?: { to: string; when?: string }[];
  };
  persona?: { id: string; name: string };
  clauses: TourClause[];
  /** every node the stop cites, in the order its clauses cite them, each once */
  referenced: string[];
  prev: number | null;
  next: number | null;
  /** where the Map frames this stop: the journey, the screen (1-based) and, for a hand-off, the call that makes the move */
  place: { flowId: string; screen: number; node?: string };
}

/** What a cited node is, for the chips: its kind, its name as the code spells it, its name in words, where it is. */
export interface TourNodeRef {
  kind: GraphNode['kind'];
  name: string;
  words: string;
  loc?: string;
}

export interface Tour {
  target: { kind: 'storyline' | 'flow'; id: string; name: string; repo: string; description?: string };
  persona?: { id: string; name: string };
  stops: TourStop[];
  nodes: Record<string, TourNodeRef>;
  counted: { stops: Counted };
  /** always true: every sentence is a template filled from the graph */
  derived: true;
  notes: string[];
  /** Structured cut notes, also carried by screen clauses for the WALK. */
  cutWarnings?: TourClause[];
}

const SRC = 'core tour.ts tourOf';

// ── the walks, folded once per index ────────────────────────────────────────────────────────────────────

import { flowSummary } from './flow-summary.js';
export { flowSummary } from './flow-summary.js';

/** The moments of a segment in the order the screen prints them (the manifest's rank, else walk order). */
export function rankOrder(sg: JourneySegment): JourneyMoment[] {
  const ms = sg.moments.slice();
  if (!ms.some((mo) => mo.rank != null)) return ms;
  return ms.sort((a, b) => (a.rank ?? a.index) - (b.rank ?? b.index));
}
/** The 1-based place an action is printed at inside its screen — the Map address's `action=`. */
export function actionOrdinal(sg: JourneySegment, mo: JourneyMoment): number {
  return rankOrder(sg).findIndex((x) => x.index === mo.index) + 1;
}

// ── words ────────────────────────────────────────────────────────────────────────────────────────────

/** Fill `{name}` placeholders. */
export function fillWords(s: string, vars: Record<string, string>): string {
  let out = s;
  for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(v);
  return out;
}
const fill = (key: string, vars: Record<string, string>, reg: Register = 'professional') =>
  fillWords(t(key, reg), vars);
/** The business register's fills: each with its code said in words; a count and a stop number stay as they are. */
export function bizWords(vars: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(vars))
    out[k] = k === 'count' || k === 'stop' || k === 'runs' || k === 'word' || k === 'scope' ? v : codeFree(v);
  return out;
}

/**
 * A sentence with its code said in words, for the business register — the viewer's `unCode()` (store.js) in core:
 * a document id in brackets goes, a backticked span and an identifier read as words (`entraSession` → *entra
 * session*, `UNDER_REVIEW` → *under review*), a path or a file reads as its name, a method and a path as the route's
 * words. Every other lens keeps the sentence as written.
 */
/**
 * An HTTP status the code answers with, said in words (`http.word.*`): *401 without an operator session* reads *a
 * refusal (nobody is signed in) without an operator session*. Only a status a sentence uses as an answer — after
 * *answers*, *returns* or *with*, or before *without*, *while*, *when*, a stop — so *401 test cases* stays a count.
 */
export function httpWords(text: string, word: (code: string) => string): string {
  const say = (code: string) => word(code.startsWith('5') ? '5xx' : code);
  return String(text ?? '')
    .replace(
      /\b(answers?|returns?|responds?\s+with|refuses\s+with|fails\s+with|with)\s+(?:an?\s+)?([45]\d\d)\b/gi,
      (_m, v: string, code: string) => `${v} ${say(code)}`,
    )
    .replace(
      /(?<![\d.,])(?<!\bof\s)(?:\b(?:an?|the)\s+)?\b([45]\d\d)\b(?=\s*(?:$|[,.;:)!?]|\s(?:without|while|when|if|unless|for|on|otherwise|else|and|or|from)\b|\s[—–-]\s))/g,
      (_m, code: string) => say(code),
    );
}
const HTTP_KNOWN = new Set(['400', '401', '403', '404', '409', '413', '415', '422', '429', '5xx']);

/**
 * A refusal message with a hole the code fills when it runs (*Vendor account is …, not ACTIVE*), as the business
 * register reads it: the hole says *(a value)* and a status constant reads as a word (outsider round, F6 · S2). The
 * viewer's `filledMessage()` is the same rule.
 */
export function holeWords(text: string): string {
  const s = String(text ?? '');
  if (!/…/.test(s)) return s;
  const v = t('plain.aValue');
  return s
    .replace(/\(\s*…\s*\)/g, v)
    .replace(/…/g, v)
    .replace(/\b[A-Z]{4,}(?:_[A-Z]+)*\b/g, (w) => (/^ADR/.test(w) ? w : w.replace(/_/g, ' ').toLowerCase()));
}

export function codeFree(text: string): string {
  text = holeWords(text);
  const words = (x: string) =>
    String(x)
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/[_-]+/g, ' ')
      .toLowerCase()
      .trim();
  const file = (p: string) =>
    words(
      (String(p).split('/').filter(Boolean).pop() ?? '').replace(/\.[\w.]+$/, '').replace(/\.(spec|test|stories)$/, ''),
    );
  return (
    httpWords(String(text ?? ''), (c) => (HTTP_KNOWN.has(c) ? t(`http.word.${c}`) : t('http.word.400')))
      .replace(/\s*\((?:[^()]*\b(?:[A-Z]{2,6}[- ]?#?\d[\w.]*|PBI)\b[^()]*)\)/g, '')
      // an aside in brackets that quotes code goes whole: the sentence reads without it
      .replace(/\s*\([^()]*`[^`]*`[^()]*\)/g, '')
      .replace(/`([^`]*)`/g, (_m, x: string) => (/[/.]/.test(x) ? file(x) : words(x)))
      .replace(/\b(?:GET|POST|PUT|PATCH|DELETE)\s+(\/[\w/:{}.[\]-]*)/g, (_m, p: string) =>
        words(
          p
            .split('/')
            .filter((x) => x && !/^(api|v\d+)$/i.test(x) && !/^[:{[]/.test(x))
            .join(' '),
        ),
      )
      .replace(/(?:[\w.-]+\/)+[\w.-]+/g, (m) => file(m))
      .replace(/\b[\w-]+\.(?:tsx?|jsx?|mjs|cjs|json|ya?ml|md)\b/g, (m) => file(m))
      // a path on its own (/track, /me/verify) reads as its last name
      .replace(
        /(^|[\s(])\/[\w.:{}[\]/-]+/g,
        (_m, pre: string, _o: number, _w: string) =>
          `${pre}${words(
            _m
              .trim()
              .split('/')
              .filter((x) => x && !/^[:{[]/.test(x))
              .pop() ?? '',
          )}`,
      )
      // a method left alone, with no path after it, says nothing a reader can use
      .replace(/\b(?:GET|POST|PUT|PATCH|DELETE)\b\s*/g, '')
      .replace(/\b[a-z]+[A-Z][A-Za-z0-9]*\b/g, (m) => words(m))
      .replace(/\b[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+\b/g, (m) => words(m))
      .replace(/\b[A-Za-z0-9]+_[A-Za-z0-9_]+\b/g, (m) => words(m))
      .replace(/\b([a-z]+):([a-z]+)\b/g, '$1 $2')
      // a document's own id left in the sentence (OPS-04a, CON-02) is how the docs file it, not words
      .replace(/\b(?!ADR-)[A-Z]{2,5}-\d+(?:\.\d+)?[a-z]?\b/g, '')
      .replace(/[→←]/g, '')
      .replace(/\s+([,.;:)])/g, '$1')
      .replace(/\(\s*\)/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
  );
}

/** A label without its closing stop, for a list or a quote inside a sentence. */
export function bare(s: string): string {
  return String(s || '')
    .trim()
    .replace(/[.;:,]+$/, '')
    .trim();
}

/** A node's name in words: its business label, else its name humanized. */
export function wordsOf(n: GraphNode | undefined, fallback = ''): string {
  if (!n) return fallback;
  const label = n.facets?.business?.label;
  if (label) return label;
  if (n.kind === 'external') return n.name;
  if (n.kind === 'flow' || n.kind === 'page') return n.design?.name ?? n.name;
  return humanizeName((n.name.split(': ')[0] ?? n.name).split('.').pop() ?? n.name);
}
/** A record's configured label, else the table's name in singular words (`invoices` → `invoice`). */
export function recordWord(record: GraphNode | string): string {
  if (typeof record !== 'string' && record.facets?.business?.label) return record.facets.business.label;
  const w = humanizeName(typeof record === 'string' ? record : record.name).toLowerCase();
  const parts = w.split(' ');
  const last = parts.pop() ?? '';
  const one = /ies$/.test(last) ? last.replace(/ies$/, 'y') : /(ss|us)$/.test(last) ? last : last.replace(/s$/, '');
  return [...parts, one].join(' ');
}
/** Keep the configured record noun when the label already supplies it. */
function recordPhrase(record: string, store?: string, business = false): string {
  const named = /\brecords?$/i.test(record.trim());
  const key = store ? (named ? 'tour.namedInStore' : 'tour.inStore') : named ? 'tour.namedRecord' : 'tour.record';
  return fill(key, { record, ...(store ? { store } : {}) }, business ? 'hud' : 'professional');
}
/** `path:line` of a node, else ''. */
export function locOf(n: GraphNode | undefined, line?: number): string {
  if (!n?.loc) return '';
  return `${n.loc.path}:${line ?? n.loc.line}`;
}
/** The words of a count in each lens: `4 test cases` / `4 tests`. */
export function countWords(c: Counted, business = false): string {
  const key = business ? (c.bizUnit ?? c.unit) : c.unit;
  return fillWords(t(countKey(key, c.n)), { n: String(c.n), m: String(c.of ?? '') });
}
/** ` · 1 skipped · 2 failed` — the run parts of a verdict that are not zero. */
export function runsWords(v: TestVerdict): string {
  return (['failed', 'skipped', 'flaky'] as const)
    .filter((k) => v[k] > 0)
    .map((k) => ` · ${fillWords(t(countKey(`count.part.${k}`, v[k])), { n: String(v[k]) })}`)
    .join('');
}
/** The vars every verdict sentence takes: the word, the count, the scope words, the run parts. */
export function verdictVars(v: TestVerdict, business = false): Record<string, string> {
  return {
    word: verdictText(v, 'professional', business),
    count: countWords(v.runs, business),
    scope: t(scopeWord(v.runs)),
    runs: runsWords(v),
  };
}

// ── the clause builder ──────────────────────────────────────────────────────────────────────────────────

function clause(
  role: TourClause['role'],
  key: string,
  vars: Record<string, string>,
  cites: (string | undefined)[],
  extra: Partial<
    Pick<
      TourClause,
      'evidence' | 'counted' | 'countedPlaces' | 'countedActions' | 'refers' | 'warn' | 'tier' | 'technicalOnly'
    >
  > & {
    bizKey?: string;
    bizVars?: Record<string, string>;
    literalBizVars?: string[];
  } = {},
): TourClause {
  const ids = [...new Set(cites.filter((x): x is string => !!x))];
  const { bizKey, bizVars, literalBizVars = [], ...rest } = extra;
  const source = bizVars ?? vars;
  const bv = bizWords(source);
  // These values are already record words or declared identities, not code identifiers.
  for (const key of ['record', ...literalBizVars]) if (source[key] != null) bv[key] = source[key]!;
  return {
    role,
    key,
    vars,
    ...(bizKey ? { bizKey } : {}),
    bizVars: bv,
    text: fill(key, vars),
    biz: fill(bizKey ?? key, bv),
    cites: ids,
    ...rest,
  };
}

/** One bounded, catalog-backed warning shared by the tour, the WALK and MCP journey output. */
export function journeyCutWarning(index: GraphIndex, j: Journey, screenId?: string): TourClause | undefined {
  const lostOn = new Set((j.declaredNotReached ?? []).map((a) => a.screenId));
  // Keep every cut in the journey data; print only a visit limit or a depth cut hiding a declared action.
  const scopes = journeyCutScreens(index, j).filter(
    (s) =>
      (!screenId || s.screen.id === screenId) &&
      (s.afterCap || s.cuts.some((c) => c.reason === 'steps') || lostOn.has(s.screen.id)),
  );
  if (!scopes.length) return undefined;
  const entry = index.byId.get(j.entryId);
  const nameOf = (n: GraphNode | undefined, fallback: string): string =>
    n?.facets?.business?.label || n?.design?.name || n?.name || fallback;
  // Graph names are authored input too: bound both the number and length of names in this one-line warning.
  const brief = (name: string, business = false): string => {
    const text = (business ? codeFree(name) : name)
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[.\s]+$/, '');
    return text.length > 80 ? fill('tour.walk.shortName', { name: text.slice(0, 80) }) : text;
  };
  const places = scopes.flatMap((s) => s.cuts.map((cut) => ({ scope: s, cut })));
  const uniquePlaces = [
    ...new Map(places.map((p) => [`${p.scope.screen.id}|${p.cut.nodeId}|${p.cut.reason}`, p])).values(),
  ].sort((a, b) => Number(b.cut.reason === 'steps') - Number(a.cut.reason === 'steps'));
  const screenIds = new Set(scopes.map((s) => s.screen.id));
  const actions = [
    ...new Map(
      (j.declaredNotReached ?? []).filter((a) => screenIds.has(a.screenId)).map((a) => [`${a.screenId}|${a.op}`, a]),
    ).values(),
  ];
  const replanned = j.cutPoints.some((c) => c.screenId) || !!j.declaredNotReached?.some((a) => a.reason);
  const limit = 3;
  const placesOmitted = Math.max(0, uniquePlaces.length - limit);
  const actionsOmitted = Math.max(0, actions.length - limit);
  const omitted = Math.max(0, uniquePlaces.length - limit) + Math.max(0, actions.length - limit);
  const remainder = counted(
    omitted,
    'count.unit.walkWarningOmitted',
    screenId ? 'journey.scopeHere' : 'journey.scopeAll',
    'journeyCutWarning → distinct places and declared actions beyond the displayed names',
    { bizUnit: 'count.unit.walkWarningOmitted' },
  );
  const at = (business: boolean): string => {
    const prefix = business ? 'tour.biz.walk' : 'tour.walk';
    const shown = uniquePlaces.slice(0, limit).map(({ scope, cut }) =>
      fill('tour.walk.onScreen', {
        screen: brief(nameOf(scope.screen, scope.screen.id), business),
        detail: fill('tour.walk.at', {
          name: brief(nameOf(index.byId.get(cut.nodeId), cut.nodeId), business),
          reason: t(`${prefix}.reason.${cut.reason}`),
        }),
      }),
    );
    // This declared screen lay after the global cap, so there is no cut child on it to name.
    const only = uniquePlaces.length === 1 ? uniquePlaces[0] : undefined;
    const beforeScreen =
      only?.cut.reason === 'steps' && only.cut.nodeId === only.scope.screen.id && !only.scope.steps.length;
    if (!shown.length || beforeScreen)
      return fill('tour.walk.before', {
        name: brief(nameOf(scopes[0]!.screen, scopes[0]!.screen.id), business),
        reason: t(`${prefix}.reason.steps`),
      });
    return fill('tour.walk.where', { places: shown.join('; ') });
  };
  const actionWords = (business: boolean): string =>
    actions
      .slice(0, limit)
      .map((a) =>
        fill('tour.walk.onScreen', {
          screen: brief(nameOf(index.byId.get(a.screenId), a.screenId), business),
          detail: a.reason
            ? fill('tour.walk.actionReason', {
                name: brief(a.label, business),
                reason: t(`tour.walk.actionReason.${a.reason}`, business ? 'hud' : 'professional'),
              })
            : brief(a.label, business),
        }),
      )
      .join('; ');
  const vars = (business: boolean) => ({
    journey: brief(nameOf(entry, j.entryId), business),
    at:
      at(business) +
      (replanned && placesOmitted
        ? countWords(
            counted(
              placesOmitted,
              'count.unit.walkPlacesOmitted',
              screenId ? 'journey.scopeHere' : 'journey.scopeAll',
              'journeyCutWarning → cut places beyond the displayed places',
            ),
            business,
          )
        : ''),
    actions: actionWords(business),
    count:
      replanned && actions.length
        ? actionsOmitted
          ? countWords(
              counted(
                actionsOmitted,
                'count.unit.walkActionsOmitted',
                screenId ? 'journey.scopeHere' : 'journey.scopeAll',
                'journeyCutWarning → declared actions beyond the displayed actions',
              ),
              business,
            )
          : ''
        : replanned
          ? ''
          : omitted
            ? countWords(remainder, business)
            : '',
  });
  const suffix = actions.length ? (replanned && !uniquePlaces.length ? 'actionsOnly' : 'notReached') : 'cut';
  return clause(
    'warning',
    `tour.walk.${suffix}`,
    vars(false),
    [
      j.entryId,
      ...uniquePlaces.slice(0, limit).map((p) => p.scope.screen.id),
      ...actions.slice(0, limit).map((a) => a.screenId),
      ...(!uniquePlaces.length ? [scopes[0]!.screen.id] : []),
    ],
    {
      warn: true,
      bizKey: `tour.biz.walk.${suffix}`,
      bizVars: vars(true),
      counted: remainder,
      ...(replanned && placesOmitted
        ? {
            countedPlaces: counted(
              placesOmitted,
              'count.unit.walkPlacesOmitted',
              screenId ? 'journey.scopeHere' : 'journey.scopeAll',
              'journeyCutWarning → cut places beyond the displayed places',
              {
                bizUnit: 'count.unit.walkPlacesOmitted',
                breakdown: [{ key: 'count.unit.walkPlacesOmitted', n: placesOmitted }],
              },
            ),
          }
        : {}),
      ...(replanned && actionsOmitted
        ? {
            countedActions: counted(
              actionsOmitted,
              'count.unit.walkActionsOmitted',
              screenId ? 'journey.scopeHere' : 'journey.scopeAll',
              'journeyCutWarning → declared actions beyond the displayed actions',
              {
                bizUnit: 'count.unit.walkActionsOmitted',
                breakdown: [{ key: 'count.unit.walkActionsOmitted', n: actionsOmitted }],
              },
            ),
          }
        : {}),
    },
  );
}

/** A list of statuses (`A or B`) in the persona's words. */
export function fromWords(
  index: GraphIndex,
  table: GraphNode | undefined,
  from: string | undefined,
  persona?: LifecyclePersona,
): string {
  return String(from ?? '')
    .split(' or ')
    .filter(Boolean)
    .map((x) => statusWord(index, table, x.trim(), persona))
    .join(' or ');
}

/** The status a persona calls it (`open` → `Sent`), from the record's lifecycle views; the constant humanized otherwise. */
export function statusWord(
  index: GraphIndex,
  table: GraphNode | undefined,
  status: string,
  persona?: LifecyclePersona,
): string {
  if (!table?.lifecycle) return humanizeName(status);
  const v = lifecycleViews(index, table, persona ? { personas: [persona] } : {})[0];
  return v?.rows.find((r) => r.status === status)?.word ?? humanizeName(status);
}

// ── the walk ────────────────────────────────────────────────────────────────────────────────────────────

type Leg = { row: JourneyRow; step?: number; branch?: { of: string; ofName: string; when: string } };

/** The storyline (or the one journey) a target names: a storyline id or name, else a flow node id, name or design id. */
function resolveTarget(
  index: GraphIndex,
  tree: JourneyTree,
  target: string,
): { kind: 'storyline'; st: JourneyStoryline } | { kind: 'flow'; flow: GraphNode; row?: JourneyRow } | undefined {
  const q = target.trim().toLowerCase();
  const st =
    tree.storylines.find((s) => s.id.toLowerCase() === q) ?? tree.storylines.find((s) => s.name.toLowerCase() === q);
  if (st) return { kind: 'storyline', st };
  const rows = tree.personas.flatMap((p) => p.groups.flatMap((g) => g.journeys));
  const direct = index.byId.get(target);
  const flow =
    direct?.kind === 'flow'
      ? direct
      : [...index.byId.values()].find(
          (n) =>
            n.kind === 'flow' &&
            (n.name.toLowerCase() === q ||
              n.design?.id?.toLowerCase() === q ||
              n.id.split('::').pop()?.toLowerCase() === q),
        );
  if (!flow) return undefined;
  return { kind: 'flow', flow, row: rows.find((r) => r.nodeId === flow.id) };
}

function personaFor(row: JourneyRow | undefined, want?: string): LifecyclePersona | undefined {
  if (!row) return undefined;
  const ids = row.personaIds ?? [];
  const names = row.personaNames ?? [];
  if (want) {
    const k = want.trim().toLowerCase();
    const i = ids.findIndex((id, x) => id.toLowerCase() === k || (names[x] ?? '').toLowerCase() === k);
    if (i >= 0) return { id: ids[i]!, name: names[i] ?? ids[i]! };
  }
  return ids.length ? { id: ids[0]!, name: names[0] ?? ids[0]! } : undefined;
}

/**
 * The walk over a storyline (by id or name) or one journey (a flow node id, name or design id): its stops in
 * order, each clause citing what it was read from. `persona` picks whose words a status is printed in (and whose
 * name a stop says) where a journey is for several; undefined when nothing matches the target.
 */
type MovePlace = { label: string; hops?: number; off?: { flag: string; value: boolean } };
const MOVE_PLACES = new WeakMap<GraphIndex, Map<string, MovePlace | null>>();
/** Match the status answer's action-move reach, then its live writer-within-action fallback. */
function movePlace(index: GraphIndex, table: string, to: string, by: string): MovePlace | null {
  const cache = MOVE_PLACES.get(index) ?? new Map<string, MovePlace | null>();
  MOVE_PLACES.set(index, cache);
  const key = JSON.stringify([table, to, by]);
  if (cache.has(key)) return cache.get(key)!;
  const live: MovePlace[] = [],
    fallback: MovePlace[] = [],
    off: MovePlace[] = [];
  for (const flow of index.byId.values()) {
    if (flow.kind !== 'flow') continue;
    const w = flowSummary(index, flow.id);
    for (const sg of w?.sum.segments ?? []) {
      if (!sg.screen) continue;
      for (const mo of rankOrder(sg)) {
        const mv = mo.preconditions?.moves.find((m) => m.table === table && m.to === to && m.by === by);
        const so = mo.preconditions?.switchedOff?.find((m) => m.table === table && m.to === to && m.by === by);
        if (mv) live.push({ label: mo.label, hops: mv.hops });
        else if (so) off.push({ label: mo.label, off: { flag: so.flag, value: so.value } });
        else if (w!.j.steps.some((s) => s.nodeId === by && !s.switchedOff && s.order >= mo.from && s.order <= mo.to))
          fallback.push({ label: mo.label });
      }
    }
  }
  live.sort((a, b) => (a.hops ?? 0) - (b.hops ?? 0));
  const place = live[0] ?? fallback[0] ?? off[0] ?? null;
  cache.set(key, place);
  return place;
}

export function tourOf(
  index: GraphIndex,
  target: string,
  opts: { metas?: Record<string, JourneysMeta>; persona?: string; repo?: string } = {},
): Tour | undefined {
  const tree = journeyTree(index, opts.metas, opts.repo ? new Set([opts.repo]) : null);
  const hit = resolveTarget(index, tree, target);
  if (!hit) return undefined;
  const legs: Leg[] = [];
  let head: Tour['target'];
  if (hit.kind === 'storyline') {
    const st = hit.st;
    head = {
      kind: 'storyline',
      id: st.id,
      name: st.name,
      repo: st.repo,
      ...(st.description ? { description: st.description } : {}),
    };
    st.journeys.forEach((row, i) => legs.push({ row, step: i + 1 }));
    // the branches walk after the main path: they leave it only when their condition holds
    for (const b of st.branches ?? [])
      legs.push({ row: b, branch: { of: b.branchOf, ofName: b.branchOfName, when: b.when } });
  } else {
    const f = hit.flow;
    head = {
      kind: 'flow',
      id: f.id,
      name: f.design?.name ?? f.name,
      repo: f.id.split('::')[0]!,
      ...((hit.row?.description ?? f.docs) ? { description: (hit.row?.description ?? f.docs)! } : {}),
    };
    legs.push({
      row:
        hit.row ??
        ({ nodeId: f.id, name: f.design?.name ?? f.name, personaIds: [], personaNames: [] } as unknown as JourneyRow),
    });
  }

  const stops: TourStop[] = [];
  const notes: string[] = [];
  const cutWarnings: TourClause[] = [];
  const firstScreens = new Map<string, TourStop>();
  const seenMove = new Set<string>();
  const seenOff = new Set<string>();
  /** a record's last writer stop: the screen that wrote it, for a later stop that reads it */
  const wroteAt = new Map<string, { stop: number; screen: string; name: string }>();
  let firstPersona: LifecyclePersona | undefined;
  // where each move is credited (lane moves, 2026-10-13): of every place a leg's action makes it, the one whose action
  // calls the writer most directly — fewest calls under the action's call — then the first in storyline order. Never
  // simply the first place the walk met. The places a constant switches off are kept to be named beside it.
  const bestMove = new Map<string, { leg: number; seg: number; mo: number; hops: number }>();
  const offMoves = new Map<
    string,
    { label: string; screen: string; action?: string; flag: string; value: boolean; at: string }[]
  >();
  legs.forEach((leg, li) => {
    const w = flowSummary(index, leg.row.nodeId);
    for (const sg of w?.sum.segments ?? []) {
      if (!sg.screen) continue;
      for (const mo of sg.moments) {
        for (const mv of mo.preconditions?.moves ?? []) {
          const k = lifecycleMoveKey(mv.table, mv);
          const had = bestMove.get(k);
          if (!had || (mv.hops ?? 0) < had.hops)
            bestMove.set(k, { leg: li, seg: sg.index, mo: mo.index, hops: mv.hops ?? 0 });
        }
        for (const so of mo.preconditions?.switchedOff ?? []) {
          const k = lifecycleMoveKey(so.table, so);
          const list = offMoves.get(k) ?? [];
          if (!list.some((x) => x.label === mo.label && x.flag === so.flag))
            list.push({
              label: mo.label,
              screen: sg.screen.name,
              ...(mo.preconditions?.action ? { action: mo.preconditions.action } : {}),
              flag: so.flag,
              value: so.value,
              at: so.at,
            });
          offMoves.set(k, list);
        }
      }
    }
  });

  for (const [legIndex, leg] of legs.entries()) {
    const walked = flowSummary(index, leg.row.nodeId);
    if (!walked) {
      notes.push(`${leg.row.name} could not be walked`);
      continue;
    }
    const { sum } = walked;
    const cutWarning = journeyCutWarning(index, walked.j);
    if (cutWarning) {
      notes.push(cutWarning.text);
      cutWarnings.push(cutWarning);
    }
    const legPersona = personaFor(leg.row, opts.persona);
    firstPersona ??= legPersona;
    const flowNode = index.byId.get(leg.row.nodeId);
    const jName = leg.row.name ?? flowNode?.name ?? leg.row.nodeId;
    const screenOrder = new Map(sum.user.map((sc, i) => [sc.id, i + 1]));
    // Follow the flow's screen order, even when a wrapper renders a later screen early.
    // Segment indexes still address the original walk on the Map.
    const screens = sum.segments
      .filter((sg) => sg.screen)
      .sort((a, b) => (screenOrder.get(a.screen!.id) ?? Infinity) - (screenOrder.get(b.screen!.id) ?? Infinity));
    const screenCount = sum.user.length;
    const seenOnLeg = new Set<string>();
    const screenStops = new Map<string, TourStop>();
    const cov = sum.coverage;
    const journeyRef = {
      id: leg.row.nodeId,
      name: jName,
      ...(leg.step ? { step: leg.step } : {}),
      ...(leg.branch ? { branch: leg.branch } : {}),
    };

    screens.forEach((sg, si) => {
      const sc = sg.screen!;
      // who uses this screen: its own row, a persona's routes, the sign-in guard its code meets — else the journey's
      // persona (the one the reader picked, where it is for several)
      const sp = personaOfScreen(index, opts.metas, sc.id, leg.row.nodeId);
      const own = sp && sp.personaFrom !== 'journey';
      const persona: LifecyclePersona | undefined = own ? { id: sp.persona, name: sp.personaName } : legPersona;
      const whoRefs = own ? [sc.id, ...(sp.personaFrom === 'guard' ? sp.evidence : [])] : [leg.row.nodeId];
      const key = sc.designId ?? sc.id;
      const ordinal = screenOrder.get(sc.id) ?? si + 1;
      const screenRef = { id: sc.id, name: sc.name, ordinal, of: screenCount };
      if (!seenOnLeg.has(key)) {
        const cl: TourClause[] = [];
        // a stop for work done outside the code is not a move: the screen is still read after the move before it
        const before = [...stops].reverse().find((x) => x.kind !== 'offPlatform');
        // a screen right after a hand-off is read in its place: after the move
        if (before?.kind === 'handoff' && before.move) {
          const act = before.action;
          cl.push(
            clause(
              'refer',
              'tour.ref.after',
              {
                action: bare(act?.label ?? ''),
                record: recordWord(index.byId.get(before.move.table) ?? before.move.record),
                status: before.move.status,
                stop: String(before.n),
              },
              [act?.nodeId, before.move.by, before.move.table],
              {
                refers: before.n,
                bizVars: {
                  action: bare(act?.label ?? ''),
                  record: recordWord(index.byId.get(before.move.table) ?? before.move.record),
                  status: before.move.word,
                  stop: String(before.n),
                },
              },
            ),
          );
        }
        cl.push(
          sc.business
            ? clause('words', 'tour.screen.words', { words: sc.business }, [sc.id])
            : clause('words', 'tour.screen.noWords', { screen: sc.name }, [sc.id]),
        );
        if (persona) cl.push(clause('who', 'tour.screen.who', { persona: persona.name }, whoRefs));
        // the actions it starts, in the order the screen prints them
        const acts = rankOrder(sg);
        const labels: string[] = [];
        const actIds: string[] = [];
        for (const mo of acts) {
          if (labels.includes(bare(mo.label))) continue;
          labels.push(bare(mo.label));
          const call =
            mo.callStep != null
              ? walked.j.steps.find((s) => s.order === mo.callStep)?.nodeId
              : walked.j.steps.find((s) => s.order === mo.actionStep)?.nodeId;
          if (call) actIds.push(call);
        }
        if (labels.length && actIds.length)
          cl.push(clause('actions', 'tour.screen.actions', { list: labels.join('; ') }, actIds));
        else cl.push(clause('actions', 'tour.screen.noActions', {}, [sc.id]));
        // what it reads and writes, through which store
        const reads = new Map<string, string>();
        const writes = new Map<string, string>();
        const third = new Map<string, string>();
        const unmatched = new Set<string>();
        const businessReads = new Map<string, string>(),
          businessWrites = new Map<string, string>();
        const supportWrites = new Set<string>();
        for (const m of sg.markers) {
          const n = index.byId.get(m.nodeId);
          if (n?.kind === 'unknown') {
            if (unmatchedRequestKind(m)) unmatched.add(m.nodeId);
            continue;
          }
          if (m.kind !== 'record' && m.kind !== 'external') continue;
          const nm = m.kind === 'record' ? recordWord(n ?? m.name) : wordsOf(n, m.name);
          const item = m.kind === 'record' ? recordPhrase(nm, m.store?.name) : nm;
          if (m.kind === 'external' && !m.store) {
            third.set(m.nodeId, item);
            continue;
          }
          const bizItem = m.kind === 'record' ? recordPhrase(nm, undefined, true) : nm;
          const support = !!m.supporting;
          if (m.op === 'writes') {
            writes.set(m.nodeId, item);
            if (support) supportWrites.add(m.nodeId);
            else businessWrites.set(m.nodeId, bizItem);
          } else if (m.op === 'reads') {
            reads.set(m.nodeId, item);
            if (!support) businessReads.set(m.nodeId, bizItem);
          }
        }
        for (const id of businessWrites.keys()) {
          supportWrites.delete(id);
          businessReads.delete(id);
        }
        for (const id of writes.keys()) if (businessWrites.has(id) || !businessReads.has(id)) reads.delete(id);
        // a record an earlier screen wrote: say so, with the stop
        for (const id of [...reads.keys(), ...writes.keys()]) {
          if (!businessReads.has(id) && !businessWrites.has(id)) continue;
          const w = wroteAt.get(id);
          if (w && w.screen !== sc.id) {
            const rec = recordWord(index.byId.get(id) ?? id);
            cl.push(
              clause('refer', 'tour.ref.reads', { record: rec, screen: w.name, stop: String(w.stop) }, [id, w.screen], {
                refers: w.stop,
              }),
            );
            break;
          }
        }
        const readCount = recordOperationCounts(
          sg.markers.filter((m) => m.op !== 'reads' || reads.has(m.nodeId)),
          'reads',
        );
        const writeCount = recordOperationCounts(sg.markers, 'writes');
        const readSupporting = new Set([...reads.keys()].filter((id) => !businessReads.has(id)));
        if (reads.size)
          cl.push(
            clause(
              'data',
              'tour.screen.reads',
              { list: [...reads.values()].join(', ') },
              businessReads.size ? [...businessReads.keys()] : [sc.id],
              {
                bizKey: readSupporting.size
                  ? businessReads.size
                    ? 'tour.screen.mixedReads'
                    : 'tour.screen.countSupportReads'
                  : 'tour.screen.reads',
                bizVars: {
                  list: [...businessReads.values()].join(', '),
                  ...recordOperationBusinessVars(readCount.counted, !businessReads.size),
                },
                counted: readCount.counted,
                literalBizVars: ['list'],
              },
            ),
          );
        if (writes.size) {
          const c = writeCount.counted;
          cl.push(
            clause(
              'data',
              'tour.screen.writes',
              { list: [...writes.values()].join(', ') },
              businessWrites.size ? [...businessWrites.keys()] : [sc.id],
              {
                bizKey: supportWrites.size
                  ? businessWrites.size
                    ? 'tour.screen.mixedWrites'
                    : 'tour.screen.supportWrites'
                  : 'tour.screen.writes',
                bizVars: {
                  list: [...businessWrites.values()].join(', '),
                  ...(supportWrites.size ? recordOperationBusinessVars(c, !businessWrites.size) : {}),
                },
                ...(c ? { counted: c } : {}),
                literalBizVars: ['list'],
              },
            ),
          );
        }
        if (third.size)
          cl.push(
            clause('data', 'tour.screen.calls', { list: [...third.values()].join(', ') }, [...third.keys()], {
              literalBizVars: ['list'],
            }),
          );
        if (unmatched.size) {
          const c = unmatchedRequestCount(
            sg.markers,
            'journey.scopeHere',
            `${SRC} → segments[${sg.index}].markers (unknown HTTP targets, distinct node ids)`,
          );
          cl.push(
            clause(
              'data',
              'tour.screen.unmatchedRequests',
              { count: countWords(c), parts: breakdownText(c) },
              [...unmatched],
              {
                counted: c,
                technicalOnly: true,
              },
            ),
          );
          if (sg.markers.some((m) => unmatchedRequestKind(m) === 'host'))
            cl.push(clause('data', 'tour.screen.unreadHost', {}, [sc.id]));
        }

        // the checks that matter to the business on its actions; the technical ones counted
        const requirements = foldPreconditions(
          acts.flatMap((mo) =>
            (mo.preconditions?.preconditions ?? [])
              .filter((p) => !p.planned)
              .flatMap((p) => preconditionPlaces(p, mo.preconditions!.action)),
          ),
          'journey.scopeHere',
          index,
        );
        const needs = requirements.filter((p) => p.tier !== 'technical');
        const tech = requirements.filter((p) => p.tier === 'technical');
        if (needs.length)
          cl.push(
            clause(
              'needs',
              'tour.screen.needs',
              {
                list: needs
                  .map((p) => gateListText({ ...p, words: bare(p.words), reachedPlaces: undefined }))
                  .join('; '),
              },
              needs.flatMap((p) => p.places?.map((x) => x.id) ?? [p.id]),
              {
                bizVars: {
                  list: needs
                    .map((p) => gateListText({ ...p, words: bare(p.words), reachedPlaces: undefined }, true))
                    .join('; '),
                },
              },
            ),
          );
        if (tech.length) {
          const c = counted(
            tech.length,
            'count.unit.gatesTechnical',
            'journey.scopeHere',
            `${SRC} → segments[${sg.index}].moments[].preconditions (tier technical, each once)`,
            { bizUnit: 'count.unit.gatesTechnical' },
          );
          cl.push(
            clause(
              'technical',
              'tour.screen.technical',
              { count: countWords(c) },
              tech.flatMap((p) => p.places?.map((x) => x.id) ?? [p.id]),
              { counted: c },
            ),
          );
        }
        // the one verdict, with its scope
        const sv = cov?.segments[sg.index];
        if (segmentNotBuilt(sg) || sv?.notBuilt)
          cl.push(clause('verdict', 'tour.screen.notBuilt', { screen: sc.name }, [sc.id]));
        else if (sv && (sv.verdict.runs.n || sv.counted?.runReports.n)) {
          cl.push(
            clause(
              'verdict',
              'tour.verdict',
              verdictVars(sv.verdict),
              [
                sc.id,
                ...sv.tests
                  .filter((x) => !x.runLevel)
                  .slice(0, 12)
                  .map((x) => x.id),
              ],
              {
                evidence: sv.verdict,
                counted: sv.verdict.runs,
                bizKey: 'tour.biz.verdict',
                bizVars: verdictVars(sv.verdict, true),
              },
            ),
          );
        } else cl.push(clause('verdict', 'tour.noTests', { what: sc.name }, [sc.id]));
        const earlier = firstScreens.get(key);
        // Compare the facts, not just the screen id: another journey can reach different work,
        // use another persona, or have a different verdict on this same screen.
        const fingerprint = (c: TourClause) => JSON.stringify({ ...c, cites: [...c.cites].sort() });
        const shown = new Set(earlier?.clauses.map(fingerprint));
        const clauses = earlier
          ? [
              clause('refer', 'tour.screen.ref', { stop: String(earlier.n) }, [sc.id], { refers: earlier.n }),
              ...cl.filter((c) => !shown.has(fingerprint(c))),
            ]
          : cl;
        const sub = fill(earlier ? 'tour.screen.shown' : 'tour.screen.sub', {
          journey: jName,
          n: String(ordinal),
          m: String(screenCount),
          ...(earlier ? { stop: String(earlier.n) } : {}),
        });
        const stop = makeStop(
          stops.length + 1,
          'screen',
          { text: fill('tour.screen.title', { screen: sc.name }), biz: fill('tour.screen.title', { screen: sc.name }) },
          { text: sub, biz: sub },
          journeyRef,
          screenRef,
          persona,
          clauses,
          { flowId: leg.row.nodeId, screen: sg.index + 1 },
        );
        if (earlier) stop.shownAt = earlier.n;
        else firstScreens.set(key, stop);
        stops.push(stop);
        screenStops.set(key, stop);
        for (const id of businessWrites.keys()) wroteAt.set(id, { stop: stop.n, screen: sc.id, name: sc.name });
      }
      seenOnLeg.add(key);

      // the hand-offs this screen's actions make, each record's moves in the order its lifecycle declares them
      const lifeAt = (table: string, to: string) => index.byId.get(table)?.lifecycle?.statuses.indexOf(to) ?? 0;
      const grouped = new Map<
        string,
        { mo: JourneyMoment; mv: ActionMove; outcomes: { to: string; when?: string }[] }
      >();
      for (const mo of rankOrder(sg))
        for (const mv of mo.preconditions?.moves ?? []) {
          const key = lifecycleMoveKey(mv.table, mv);
          const group = grouped.get(key) ?? { mo, mv, outcomes: [] };
          if (!group.outcomes.some((o) => o.to === mv.to && o.when === mv.when))
            group.outcomes.push({ to: mv.to, ...(mv.when ? { when: mv.when } : {}) });
          grouped.set(key, group);
        }
      const made = [...grouped.values()].sort((x, y) =>
        x.mv.table === y.mv.table ? lifeAt(x.mv.table, x.mv.to) - lifeAt(y.mv.table, y.mv.to) : 0,
      );
      for (const { mo, mv, outcomes } of made) {
        {
          const mk = lifecycleMoveKey(mv.table, mv);
          if (seenMove.has(mk)) continue;
          const best = bestMove.get(mk);
          if (best && (best.leg !== legIndex || best.seg !== sg.index || best.mo !== mo.index)) continue;
          seenMove.add(mk);
          const table = index.byId.get(mv.table);
          const writer = index.byId.get(mv.by);
          const rec = recordWord(table ?? mv.record);
          const status = outcomes.map((o) => o.to).join(' or ');
          const word = outcomes.map((o) => statusWord(index, table, o.to, persona)).join(' or ');
          const actNode = mo.preconditions?.action || undefined;
          const tr = table?.lifecycle?.transitions.find(
            (x) => x.to === mv.to && x.by === mv.by && x.from === mv.from && x.writeSite === mv.writeSite,
          );
          const at = locOf(writer, tr?.line);
          const writerName = writer?.name.split(': ')[0] ?? mv.by.split('::').pop() ?? mv.by;
          const writerWords =
            writer?.facets?.business?.description ?? writer?.facets?.business?.label ?? humanizeName(writerName);
          const cl: TourClause[] = [];
          const who = persona?.name ?? jName;
          cl.push(
            clause(
              'move',
              'tour.handoff.who',
              {
                persona: who,
                record: rec,
                status,
                action: bare(mo.label),
                screen: sc.name,
                writer: writerName,
                at,
              },
              [actNode, mv.by, mv.table],
              {
                bizKey: 'tour.move.whoBusiness',
                bizVars: {
                  persona: who,
                  record: rec,
                  status: word,
                  action: bare(mo.label),
                  screen: sc.name,
                  writer: writerWords,
                },
              },
            ),
          );
          const from =
            mv.from ??
            mv.fromAny?.join(' or ') ??
            mo.preconditions?.preconditions
              .flatMap((p) => preconditionPlaces(p))
              .find(
                (p) =>
                  p.relation === 'own' &&
                  p.requires?.length &&
                  index.byId.get(p.id)?.precondition?.table === mv.table &&
                  p.field?.replace(/_/g, '').toLowerCase() === table?.lifecycle?.field.replace(/_/g, '').toLowerCase(),
              )
              ?.requires?.join(' or ');
          // the same move held by another action under a constant that switches it off: named here, never credited
          for (const o of (offMoves.get(mk) ?? []).slice(0, 2)) {
            cl.push(
              clause(
                'refer',
                'switch.tour.off',
                {
                  action: bare(o.label),
                  screen: o.screen,
                  writer: writerName,
                  flag: o.flag,
                  value: String(o.value),
                  at: o.at,
                },
                [o.action, mv.by],
                { bizKey: 'switch.biz.tour.off', bizVars: { action: bare(o.label), screen: o.screen } },
              ),
            );
          }
          if (mv.creates) cl.push(clause('check', 'tour.handoff.creates', { record: rec }, [mv.table, mv.by]));
          else if (mv.checked && !from)
            cl.push(clause('check', 'tour.move.checkedCurrent', { record: rec }, [mv.by, mv.table]));
          else if (mv.checked)
            cl.push(
              clause('check', 'tour.handoff.checked', { record: rec, from: from ?? '' }, [mv.by], {
                bizKey: 'tour.biz.handoff.checked',
                bizVars: { record: rec, from: fromWords(index, table, from, persona) },
              }),
            );
          else if (mv.unread?.includes('prior'))
            cl.push(clause('check', 'tour.move.priorNotRead', { record: rec }, [mv.by, mv.table]));
          else
            cl.push(
              clause('check', 'tour.handoff.unchecked', { record: rec, writer: writerName }, [mv.by], {
                warn: true,
                bizKey: 'tour.biz.handoff.unchecked',
                bizVars: { record: rec },
              }),
            );
          if (mv.unread?.includes('operation'))
            cl.push(clause('check', 'tour.move.operationNotRead', { record: rec }, [mv.by, mv.table]));
          if (outcomes.length > 1)
            for (const outcome of outcomes)
              cl.push(
                clause(
                  'move',
                  'tour.move.outcome',
                  { status: outcome.to, when: outcome.when ?? '' },
                  [mv.by, mv.table],
                  {
                    bizVars: { status: statusWord(index, table, outcome.to, persona), when: outcome.when ?? '' },
                  },
                ),
              );
          // what must be true first: the checks that matter to the business and the policies, each with its verdict
          const tech: string[] = [];
          for (const p of mo.preconditions?.preconditions ?? []) {
            if (p.planned) continue;
            if (p.tier === 'technical') {
              tech.push(p.id);
              continue;
            }
            const ids = [...new Set(p.places?.map((x) => x.id) ?? [p.id])];
            const verdict = p.verdict ?? (ids.length === 1 ? gateCard(index, p.id)?.verdict : undefined);
            cl.push(
              clause('need', 'tour.need', { words: gateListText({ ...p, words: bare(p.words) }) }, ids, {
                tier: p.tier,
                bizVars: { words: gateListText({ ...p, words: bare(p.words) }, true) },
                ...(p.placesCounted && p.placesCounted.n > 1 ? { counted: p.placesCounted } : {}),
                ...(verdict ? { evidence: verdict } : {}),
              }),
            );
          }
          for (const d of sum.segments[sg.index]?.decisions ?? []) {
            if (d.class !== 'business' || d.stepOrder < mo.from || d.stepOrder > mo.to) continue;
            cl.push(clause('decision', 'tour.decision', { label: d.label }, [d.nodeId]));
          }
          if (tech.length) {
            const c = counted(
              tech.length,
              'count.unit.gatesTechnical',
              'count.scope.action',
              `${SRC} → segments[${sg.index}].moments[${mo.index}].preconditions (tier technical)`,
              { bizUnit: 'count.unit.gatesTechnical' },
            );
            cl.push(clause('technical', 'tour.handoff.technical', { count: countWords(c) }, tech, { counted: c }));
          }
          // the tests of the code that writes the new status
          const proof = stepCoverage(index, mv.by);
          if (proof?.verdict && proof.verdict.runs.n) {
            cl.push(
              clause(
                'verdict',
                'tour.handoff.proof',
                verdictVars(proof.verdict),
                [
                  mv.by,
                  ...proof.tests
                    .filter((x) => !x.runLevel)
                    .slice(0, 12)
                    .map((x) => x.id),
                ],
                {
                  evidence: proof.verdict,
                  counted: proof.verdict.runs,
                  bizKey: 'tour.biz.handoff.proof',
                  bizVars: verdictVars(proof.verdict, true),
                },
              ),
            );
          } else
            cl.push(
              clause('verdict', 'tour.noTests', { what: writerName }, [mv.by], {
                bizVars: { what: fill('tour.biz.theMove', {}) },
              }),
            );
          const actOrd = actionOrdinal(sg, mo);
          const stop = makeStop(
            stops.length + 1,
            'handoff',
            {
              text: fill('tour.handoff.title', { record: rec, status }),
              biz: fill('tour.handoff.title', { record: rec, status: word }),
            },
            {
              text: fill('tour.handoff.sub', { journey: jName, screen: sc.name }),
              biz: fill('tour.handoff.sub', { journey: jName, screen: sc.name }),
            },
            journeyRef,
            screenRef,
            persona,
            cl,
            { flowId: leg.row.nodeId, screen: sg.index + 1, ...(actNode ? { node: actNode } : {}) },
          );
          stop.action = { nodeId: actNode ?? mv.by, label: bare(mo.label), ordinal: actOrd };
          stop.move = {
            record: table?.name ?? mv.record,
            table: mv.table,
            status,
            word,
            ...(from ? { from } : {}),
            by: mv.by,
            checked: mv.checked,
            ...(mv.creates ? { creates: true as const } : {}),
            ...(outcomes.length > 1 ? { outcomes } : {}),
          };
          stops.push(stop);
        }
      }
      // what the design says somebody does on this screen outside the code: a stop of its own, never a gate or a
      // verdict — the walk says who does it and that no test can reach it (the 2026-10-13 outsider round, F8)
      for (const st of sum.segments[sg.index]?.offPlatform ?? []) {
        if (seenOff.has(`${st.screen}|${st.id}`)) continue;
        seenOff.add(`${st.screen}|${st.id}`);
        const who = st.party?.name ?? st.who ?? t(`offPlatform.by.${st.by}`);
        const ocl: TourClause[] = [
          clause(
            'who',
            st.where ? 'tour.off.whoWhere' : 'tour.off.who',
            { who, where: st.where ?? '', screen: sc.name },
            [sc.id, st.party?.id],
            st.party ? { literalBizVars: ['who'] } : {},
          ),
          ...(st.party
            ? [
                clause(
                  'who',
                  st.party.role ? 'tour.off.partyRole' : 'tour.off.party',
                  { party: st.party.name, role: bare(st.party.role ?? '') },
                  [st.party.id],
                  { literalBizVars: ['party'] },
                ),
              ]
            : []),
          clause('verdict', 'tour.off.noTest', {}, [sc.id]),
        ];
        const off = makeStop(
          stops.length + 1,
          'offPlatform',
          { text: st.name, biz: st.name },
          { text: fill('tour.off.sub', { screen: sc.name }), biz: fill('tour.off.sub', { screen: sc.name }) },
          journeyRef,
          screenRef,
          persona,
          ocl,
          { flowId: leg.row.nodeId, screen: sg.index + 1 },
        );
        off.offPlatform = st;
        stops.push(off);
      }
    });
    // A later journey may reuse every screen. Its warning still belongs in a visible stop, not only in notes.
    for (const affected of journeyCutScreens(index, walked.j)) {
      const screen = affected.screen;
      const key = screen.design?.id ?? screen.id;
      const warning = journeyCutWarning(index, walked.j, screen.id);
      if (!warning) continue;
      const existing = screenStops.get(key);
      if (existing) {
        if (!existing.clauses.some((c) => c.role === 'warning' && c.text === warning.text))
          existing.clauses.push(warning);
        for (const id of warning.cites) if (!existing.referenced.includes(id)) existing.referenced.push(id);
      } else {
        // A global cap can stop before this screen is entered. Show only the limitation, without claiming its actions ran.
        const name = screen.design?.name ?? screen.facets?.business?.label ?? screen.name;
        const declaredOrdinal = screenOrder.get(screen.id);
        const ordinal = declaredOrdinal ?? affected.ordinal;
        const of = declaredOrdinal === undefined ? affected.of : screenCount;
        const sub = fill('tour.screen.sub', {
          journey: jName,
          n: String(ordinal),
          m: String(of),
        });
        const stop = makeStop(
          stops.length + 1,
          'screen',
          { text: name, biz: name },
          { text: sub, biz: sub },
          journeyRef,
          { id: screen.id, name, ordinal, of },
          legPersona,
          [warning],
          { flowId: leg.row.nodeId, screen: affected.ordinal },
        );
        stops.push(stop);
        screenStops.set(key, stop);
      }
    }
  }
  // A lifecycle writer reached by the walk must never disappear just because its call
  // sits beyond an action's attachment range. Keep one plain note per unattached write.
  const walks = legs.flatMap((leg) => {
    const w = flowSummary(index, leg.row.nodeId);
    return w ? [w] : [];
  });
  const reachedWriters = new Set(walks.flatMap((w) => w.j.steps.map((s) => s.nodeId)));
  const touched = new Set(
    walks.flatMap((w) =>
      w.sum.segments.flatMap((sg) => sg.markers.filter((m) => m.kind === 'record').map((m) => m.nodeId)),
    ),
  );
  const unattached = new Map<string, { table: GraphNode; by: string; statuses: string[] }>();
  for (const table of index.byId.values())
    for (const move of table.lifecycle?.transitions ?? []) {
      if (!touched.has(table.id)) continue;
      if (!reachedWriters.has(move.by)) continue;
      const key = lifecycleMoveKey(table.id, move);
      if (seenMove.has(key)) continue;
      const row = unattached.get(key) ?? { table, by: move.by, statuses: [] };
      if (!row.statuses.includes(move.to)) row.statuses.push(move.to);
      unattached.set(key, row);
    }
  for (const [key, row] of unattached) {
    const switched = offMoves.get(key)?.[0];
    const place = switched
      ? { label: switched.label, off: { flag: switched.flag, value: switched.value } }
      : movePlace(index, row.table.id, row.statuses[0]!, row.by);
    notes.push(
      fill(place ? (place.off ? 'tour.move.offWalk' : 'tour.move.otherWalk') : 'tour.move.unattached', {
        writer: index.byId.get(row.by)?.name.split(': ')[0] ?? row.by,
        record: recordWord(row.table),
        status: row.statuses.join(' or '),
        action: place?.label ?? '',
        flag: place?.off?.flag ?? '',
        value: String(place?.off?.value ?? ''),
      }),
    );
  }
  stops.forEach((s, i) => {
    s.prev = i ? i : null;
    s.next = i < stops.length - 1 ? i + 2 : null;
  });

  const nodes: Record<string, TourNodeRef> = {};
  for (const s of stops) for (const id of s.referenced) nodes[id] ??= nodeRef(index, id);
  const screensN = stops.filter((s) => s.kind === 'screen' && s.shownAt === undefined).length;
  const refsN = stops.filter((s) => s.shownAt !== undefined).length;
  const offN = stops.filter((s) => s.kind === 'offPlatform').length;
  const scope = head.kind === 'storyline' ? ('count.scope.storyline' as const) : ('journey.scopeAll' as const);
  return {
    target: head,
    ...(opts.persona && firstPersona ? { persona: { id: firstPersona.id, name: firstPersona.name } } : {}),
    stops,
    nodes,
    counted: {
      stops: counted(
        stops.length,
        'count.unit.tourStops',
        scope,
        refsN
          ? `${SRC} → stops (journey screen positions, earlier screens referenced, then moves and off-platform work)`
          : `${SRC} → stops (screens each once, then a stop per move)`,
        {
          bizUnit: 'count.unit.tourStops',
          breakdown: [
            { key: 'count.part.tourScreens', n: screensN },
            ...(refsN ? [{ key: 'count.part.tourScreenRefs', n: refsN }] : []),
            { key: 'count.part.tourHandoffs', n: stops.length - screensN - refsN - offN },
            ...(offN ? [{ key: 'count.part.tourOffPlatform', n: offN }] : []),
          ],
        },
      ),
    },
    derived: true,
    notes,
    ...(cutWarnings.length ? { cutWarnings } : {}),
  };
}

function makeStop(
  n: number,
  kind: TourStop['kind'],
  title: TourStop['title'],
  sub: TourStop['sub'],
  journeyRef: TourStop['journey'],
  screen: TourStop['screen'],
  persona: LifecyclePersona | undefined,
  clauses: TourClause[],
  place: TourStop['place'],
): TourStop {
  const referenced: string[] = [];
  for (const c of clauses) for (const id of c.cites) if (!referenced.includes(id)) referenced.push(id);
  return {
    n,
    kind,
    title,
    sub,
    journey: journeyRef,
    screen,
    ...(persona ? { persona: { id: persona.id, name: persona.name } } : {}),
    clauses,
    referenced,
    prev: null,
    next: null,
    place,
  };
}

/** A precondition's evidence in words: the verdict's word, or *no test is known to reach it* when nothing does. */
export function needWord(v: TestVerdict, business = false): string {
  return v.word.cls === 'none' && !v.runs.n ? t('tour.noneKnown') : verdictText(v, 'professional', business);
}

/** A route's name in words when nobody wrote one: the verb, then the path's meaningful parts (never api, a version or a parameter). */
export function routeWords(name: string): string {
  const m = /^(GET|POST|PATCH|PUT|DELETE)\s+(.*)$/.exec(String(name || ''));
  if (!m) return humanizeName(name);
  const verb = (
    { GET: 'View', POST: 'Submit', PATCH: 'Update', PUT: 'Replace', DELETE: 'Remove' } as Record<string, string>
  )[m[1]!]!;
  const parts = m[2]!.split('/').filter((p) => p && !/^(api|v\d+)$/i.test(p) && !/^[:{[]/.test(p));
  return `${verb} ${humanizeName(parts.join(' ')).toLowerCase()}`.trim();
}

/** What a cited node is, for a chip and its tip. */
export function nodeRef(index: GraphIndex, id: string): TourNodeRef {
  const n = index.byId.get(id);
  if (!n) return { kind: 'function', name: id.split('::').pop() ?? id, words: id.split('::').pop() ?? id };
  const loc = locOf(n);
  const literal = n.kind === 'table' ? n.facets?.business?.label : n.kind === 'external' ? wordsOf(n) : undefined;
  const words =
    literal ??
    codeFree(
      n.kind === 'table'
        ? humanizeName(n.name)
        : n.kind === 'test'
          ? n.name
          : n.kind === 'route'
            ? bare(n.facets?.business?.label ?? n.contract?.summary ?? routeWords(n.name))
            : n.kind === 'guard' || n.kind === 'rule'
              ? bare(
                  (n.precondition ? gateListWords(index, n) : undefined) ??
                    (gateNameParts(n.name).ident ? gateNameParts(n.name).phrase : '') ??
                    '',
                ) || wordsOf(n, n.name)
              : wordsOf(n, n.name),
    );
  return { kind: n.kind, name: n.name, words, ...(loc ? { loc } : {}) };
}

/**
 * The walk as text, for the CLI and MCP: a heading per stop, one line per clause with its citations in
 * backticks (so an agent can follow each, and a budget cut can name what it left out).
 */
export function tourLines(tour: Tour, opts: { business?: boolean; cites?: boolean } = {}): string[] {
  const biz = !!opts.business;
  const out: string[] = [];
  const n = tour.counted.stops;
  out.push(
    `# ${tour.target.name} — ${t('tour.title').toLowerCase()} · ${countWords(n, biz)} (${(n.breakdown ?? []).map((p) => fillWords(t(countKey(p.key, p.n)), { n: String(p.n) })).join(' · ')})`,
  );
  if (tour.target.description) out.push(tour.target.description);
  out.push(t('tour.derived'));
  for (const s of tour.stops) {
    out.push('');
    out.push(
      `## ${fillWords(t('tour.stopOf'), { n: String(s.n), m: String(tour.stops.length) })} · ${t(`tour.kind.${s.kind}`)} · ${biz ? s.title.biz : s.title.text}`,
    );
    out.push(biz ? s.sub.biz : s.sub.text);
    if (s.journey.branch)
      out.push(fillWords(t('tour.branch'), { name: s.journey.branch.ofName, when: s.journey.branch.when }));
    for (const c of s.clauses) {
      if (biz && c.technicalOnly) continue;
      const mark = c.warn ? '⚠ ' : c.role === 'need' || c.role === 'decision' ? '  · ' : '';
      const cite = opts.cites === false || biz ? '' : `  [${c.cites.map((id) => `\`${id}\``).join(', ')}]`;
      const ev = c.role === 'need' && c.evidence ? ` — ${needWord(c.evidence, biz)}` : '';
      out.push(`- ${mark}${biz ? c.biz : c.text}${ev}${cite}`);
    }
  }
  // Cut notes are metadata for callers; each affected screen already prints its own warning above.
  const notes = tour.notes.filter((x) => !tour.cutWarnings?.some((c) => c.text === x));
  if (notes.length) {
    out.push('');
    for (const x of notes) out.push(`note: ${biz ? codeFree(x) : x}`);
  }
  return out;
}
