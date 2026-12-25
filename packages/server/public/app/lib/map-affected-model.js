// lib/map-affected-model.js — the Map's Affected mode, as pure functions
// (docs/proposals/map-pass-2026-10-03.md §4). No DOM, no catalog, no fetch: the
// link grammar of a seed, how several seeds' answers are laid over one board
// (each kept apart — never summed), the words key for a distance, and one
// answer read per distance for the Affected tab. surfaces/map-affected.js owns
// the state and the requests; packages/server/test/map-affected-model.test.ts
// holds these.

/** The distance the mode asks first — the code map's IMPACT default. */
export const AFF_HOPS = 2;
/** As far as the impact fold answers. */
export const AFF_MAX_HOPS = 5;
/** A change touching more parts than this asks about the first ones and names the rest as not asked. */
export const AFF_MAX_SEEDS = 8;

const TYPES = ['package', 'work', 'commit'];

/**
 * Read a seed from the link: `<nodeId>` · `package:<nodeId>` · `work:<KEY or item id>` · `commit:<sha>`.
 * A node id holds `::`, so a bare id is never read as one of the typed forms.
 * @param {string} spec
 * @returns {{ type: 'node'|'package'|'work'|'commit', id: string, spec: string } | null}
 */
export function parseSeedSpec(spec) {
  const s = String(spec == null ? '' : spec).trim();
  if (!s) return null;
  const at = s.indexOf(':');
  const head = at > 0 ? s.slice(0, at) : '';
  if (TYPES.includes(head) && s.charAt(at + 1) !== ':') {
    const id = s.slice(at + 1).trim();
    if (!id) return null;
    if (head === 'commit' && !/^[0-9a-f]{4,40}$/i.test(id)) return null;
    return { type: head, id, spec: s };
  }
  return { type: 'node', id: s, spec: s };
}

/** The seed's link form. */
export function seedSpec(type, id) {
  return type === 'node' ? String(id) : type + ':' + id;
}

/** Clamp a distance from a link to 1..AFF_MAX_HOPS, else the default. */
export function hopsOf(v) {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= AFF_MAX_HOPS ? n : AFF_HOPS;
}

/** Which parts of a change to ask about first: screens and calls before the code behind them, then by name. */
const KIND_RANK = {
  page: 0,
  route: 1,
  component: 2,
  function: 3,
  guard: 4,
  rule: 5,
  table: 6,
  queue: 7,
  external: 8,
  package: 9,
  module: 10,
};
export function pickSeeds(nodes, max = AFF_MAX_SEEDS) {
  const uniq = [];
  const seen = new Set();
  for (const n of nodes || [])
    if (n && n.id && !seen.has(n.id)) {
      seen.add(n.id);
      uniq.push(n);
    }
  uniq.sort(
    (a, b) => (KIND_RANK[a.kind] ?? 20) - (KIND_RANK[b.kind] ?? 20) || String(a.name).localeCompare(String(b.name)),
  );
  return { seeds: uniq.slice(0, max), more: Math.max(0, uniq.length - max) };
}

/**
 * Lay several seeds' reach over one board. Each place keeps every seed that
 * reaches it with its own distance (`by`), and its `hop` is the nearest of
 * them — what the badge says. Nothing is counted across seeds.
 * @param {{ seed: string, reach: any }[]} entries
 */
export function combineReaches(entries) {
  const journeys = new Map();
  const screens = new Map();
  const nodes = new Map();
  const put = (map, key, seed, hop) => {
    const cur = map.get(key);
    if (!cur) {
      map.set(key, { hop, by: [{ seed, hop }] });
      return;
    }
    cur.by.push({ seed, hop });
    if (hop < cur.hop) cur.hop = hop;
  };
  for (const { seed, reach } of entries || []) {
    if (!reach) continue;
    for (const j of reach.journeys || []) put(journeys, j.flowId, seed, j.hop);
    for (const s of reach.screens || []) put(screens, s.flowId + '|' + s.screenId, seed, s.hop);
    for (const c of (reach.calls || []).concat(reach.data || [])) put(nodes, c.nodeId, seed, c.hop);
  }
  return { journeys, screens, nodes, seeds: new Set((entries || []).map((e) => e.seed)) };
}

/**
 * The catalog key for how a place is reached. Hop 0 is not a distance — the
 * place's own path meets the thing picked — and the business words count no links.
 */
export function reachKey(hop, business) {
  if (hop == null) return 'map.affected.not';
  if (hop <= 0) return 'map.affected.self';
  if (!business) return 'map.affected.at';
  return hop === 1 ? 'map.affected.bizAt1' : hop === 2 ? 'map.affected.bizAt2' : 'map.affected.bizFar';
}

/**
 * One answer read one distance at a time, for the Affected tab: the journeys,
 * screens and calls first met at each distance (0 = their path meets the seed
 * itself), and the tests first met there — each test once, at its nearest
 * distance, the same union the reach's tests count partitions.
 * @param {any} report an `/api/impact` answer asked with `tests=1&reach=1`
 * @returns {{ hop: number, journeys: any[], screens: any[], calls: any[], tests: any[] }[]}
 */
export function hopGroups(report) {
  const reach = (report && report.reach) || {};
  const budget = (report && report.hops && report.hops.length) || 0;
  const groups = [];
  for (let h = 0; h <= budget; h++) groups.push({ hop: h, journeys: [], screens: [], calls: [], tests: [] });
  const at = (h) => groups[Math.max(0, Math.min(budget, h))];
  for (const j of reach.journeys || []) at(j.hop).journeys.push(j);
  for (const s of reach.screens || []) at(s.hop).screens.push(s);
  for (const c of reach.calls || []) at(c.hop).calls.push(c);
  const seen = new Set();
  for (const hp of (report && report.hops) || []) {
    for (const n of hp.nodes || []) {
      for (const x of n.tests || []) {
        if (seen.has(x.id)) continue;
        seen.add(x.id);
        at(hp.hop).tests.push(x);
      }
    }
  }
  return groups.filter((g) => g.journeys.length || g.screens.length || g.calls.length || g.tests.length);
}

/** The catalog key of a test's evidence word — the three classes, said as the Tests page says them. */
export function testEvidenceKey(x) {
  if (!x) return 'journey.evidence.declared';
  if (x.word && x.word.key) return x.word.key;
  if (x.evidence === 'declared') return 'journey.evidence.declared';
  if (x.evidence === 'static') return 'journey.evidence.reached';
  if (x.runLevel) return x.stale ? 'tests.evidence.runSeenStale' : 'tests.evidence.runSeen';
  if (x.observedVia === 'declaration') return 'tests.evidence.declaredPassed';
  return x.stale ? 'journey.evidence.stale' : 'journey.evidence.observed';
}

/**
 * A screen several journeys share is one screen: the rows of a distance grouped by the page they show, each with
 * the journeys it is on (in the order met) — the Affected tab and the list name it once (round 2).
 * @param {{ flowId: string, screenId: string, name: string, hop: number }[]} screens
 */
export function groupScreens(screens) {
  const out = [];
  const at = new Map();
  for (const s of screens || []) {
    let g = at.get(s.screenId);
    if (!g) {
      g = { screenId: s.screenId, name: s.name, hop: s.hop, flows: [] };
      at.set(s.screenId, g);
      out.push(g);
    }
    if (!g.flows.includes(s.flowId)) g.flows.push(s.flowId);
    if (s.hop < g.hop) g.hop = s.hop;
  }
  return out;
}

/** The furthest distance any answer still found something at — past it, a longer reach adds nothing. */
export function furthestHop(entries) {
  let far = 0;
  for (const e of entries || []) {
    const hops = (e && e.report && e.report.hops) || [];
    for (const h of hops) if ((h.nodes || []).length && h.hop > far) far = h.hop;
  }
  return far;
}

/**
 * The tests of the rows, each once across seeds and distances (its nearest distance kept), nearest first, then by
 * spec file and line — the list a person runs.
 */
export function affectedTests(rows) {
  const at = new Map();
  for (const r of rows || []) {
    if (r.kind !== 'test') continue;
    const had = at.get(r.id);
    if (!had || r.distance < had.distance) at.set(r.id, r);
  }
  return [...at.values()].sort(
    (a, b) =>
      a.distance - b.distance ||
      String(a.spec).localeCompare(String(b.spec)) ||
      (Number(a.line) || 0) - (Number(b.line) || 0) ||
      String(a.name).localeCompare(String(b.name)),
  );
}

/**
 * The rows the list panel shows and the CSV / JSON copy carries — the same rows in both: per seed and distance,
 * the journeys (with their owner), the screens (once, with their journeys), the owners of those journeys, and the
 * tests first met there. `owner(flowId)` and `journeyName(flowId)` are the board's.
 * @returns {{ seed: string, distance: number, kind: 'journey'|'screen'|'owner'|'test', id: string, name: string, journeys: string, owner: string, evidence: string }[]}
 */
export function affectedRows(
  entries,
  { owner = () => '', journeyName = (id) => id, seedName = (id) => id, evidence = () => '' } = {},
) {
  const rows = [];
  for (const e of entries || []) {
    const seed = seedName(e.seed);
    for (const g of hopGroups(e.report)) {
      const owners = new Set();
      for (const j of g.journeys) {
        const o = owner(j.flowId) || '';
        if (o) owners.add(o);
        rows.push({
          seed,
          distance: g.hop,
          kind: 'journey',
          id: j.flowId,
          name: journeyName(j.flowId, j.name),
          journeys: '',
          owner: o,
          evidence: '',
        });
      }
      for (const s of groupScreens(g.screens)) {
        const os = [...new Set(s.flows.map((f) => owner(f)).filter(Boolean))];
        rows.push({
          seed,
          distance: g.hop,
          kind: 'screen',
          id: s.screenId,
          name: s.name,
          journeys: s.flows.map((f) => journeyName(f)).join('; '),
          owner: os.join('; '),
          evidence: '',
        });
      }
      for (const o of owners)
        rows.push({ seed, distance: g.hop, kind: 'owner', id: o, name: o, journeys: '', owner: o, evidence: '' });
      // a test carries where it is written (spec file and line) and its own last run (status and when), so the list
      // is the one to run — a coverage run reached as a whole has no line of its own (round-3 swarm, LIST THESE)
      for (const x of g.tests) {
        rows.push({
          seed,
          distance: g.hop,
          kind: 'test',
          id: x.id,
          name: x.name,
          journeys: '',
          owner: '',
          evidence: evidence(x),
          level: x.level || '',
          spec: (x.loc && x.loc.path) || '',
          line: x.loc && x.loc.line != null ? x.loc.line : '',
          lastRun: x.runLevel ? '' : x.status || '',
          at: x.at || '',
        });
      }
    }
  }
  return rows;
}

// additive (farsight-affected v0, not frozen): the test columns ride after the first eight
const CSV_COLS = [
  'seed',
  'distance',
  'kind',
  'id',
  'name',
  'journeys',
  'owner',
  'evidence',
  'level',
  'spec',
  'line',
  'lastRun',
  'at',
];
/** The rows as CSV (RFC 4180 quoting), one header line. */
export function affectedCsv(rows) {
  const q = (v) => {
    const s = String(v == null ? '' : v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [CSV_COLS.join(','), ...(rows || []).map((r) => CSV_COLS.map((c) => q(r[c])).join(','))].join('\n') + '\n';
}
/** The rows as JSON under a header that says what they are — `farsight-affected v0`, not a frozen contract. */
export function affectedJson(rows, meta = {}) {
  return (
    JSON.stringify({ format: 'farsight-affected', version: 0, frozen: false, ...meta, rows: rows || [] }, null, 2) +
    '\n'
  );
}
