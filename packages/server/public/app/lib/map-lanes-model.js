// lib/map-lanes-model.js — the storyline as swimlanes (round 2026-10-10 §2), as pure functions (no DOM, no store).
//
// One storyline drawn as lanes of who acts: a lane per persona that owns a journey of the storyline (the tree's
// persona order) and one per store the storyline's calls write to; the storyline's screens in step order as columns;
// in a store lane the record's moves as pills, in the order its lifecycle declares them, each naming the code that
// makes it; arrows from a screen to the move it makes. Everything is read from answers the server already gives — the
// journey tree, `/api/design` and one `/api/journey` per journey — and the manifest's or the config's `lanes[]` and
// `handoffs[]` only name, order or add what the graph can find both ends of. Nothing is guessed: a *seen* arrow (a
// screen in another lane that reads the status) is drawn only from a hand-off the design names, because no walk says
// which status a screen branches on; a hand-off whose end the graph cannot find is a note, never an arrow.
//
// `laneLayout()` is the one entry; `laneGeometry()` places it (wrapping the columns into as many segments as bring the
// board nearest the stage's shape). surfaces/map-lanes.js draws it; tested in packages/server/test/map-lanes-model.test.ts.

/** The kinds of marker a store lane reads its writes from. */
const DATA_KINDS = new Set(['record', 'external']);
import { offPlatformStages, partyLanes, partyLaneCount, offPlatformCounted } from './parties-model.js';

const SRC =
  'laneLayout ← /api/journeys storyline + /api/journey per journey (segments · markers · lifecycles · coverage)'; // str:ok a Counted's source: where the number was read, for the tip's from line

function lookup(byId) {
  if (!byId) return () => null;
  if (typeof byId.get === 'function') return (id) => byId.get(id) || null;
  return (id) => byId[id] || null;
}
function answerOf(summaries, id) {
  if (!summaries) return null;
  const a = typeof summaries.get === 'function' ? summaries.get(id) : summaries[id];
  return a && a.summary ? a : a && a.data && a.data.summary ? a.data : null;
}
const keyOf = (s) =>
  String(s == null ? '' : s)
    .trim()
    .toLowerCase();
/** A write or a read, from a data marker's op (the walk's `op`, else its `via`); anything else says nothing. */
function markerMode(m) {
  const op = String(m.op || m.via || '');
  if (/write|publish|send|emit|enqueue/.test(op)) return 'write';
  if (/read|subscribe|listen|consume|receive/.test(op)) return 'read';
  return '';
}
/** The store a data marker lives in: the node's own, else the marker's, else none — never guessed from a name. */
function storeOf(m, node) {
  const s = (node && node.store) || m.store || null;
  if (!s || !s.name) return null;
  const out = { name: String(s.name), kind: s.kind || 'other' };
  if (s.engine) out.engine = s.engine;
  if (s.via) out.via = s.via;
  return out;
}
const storeKey = (s) => keyOf(s.name) + '|' + (s.kind || 'other');
/** The first sentence of a screen's words, the stage card's sub-line (the whole is its tip). */
export function firstSentence(text) {
  const s = String(text || '').trim();
  if (!s) return '';
  const m = /^(.+?[.!?:;])(\s|$)/.exec(s);
  return (m ? m[1] : s).replace(/[.:;]$/, '').trim();
}

/**
 * The swimlane model of one storyline.
 *
 * @param {object} storyline  a tree storyline (`/api/journeys` → `tree.storylines[k]`): `journeys` (steps, each a row
 *   with `nodeId`, `id`, `name`, `personaIds`, `screens`), `branches` (rows with `branchOf`, `when`), `counts`, and the
 *   names it declares, `lanes?` / `handoffs?`
 * @param {Array} designs     the `/api/design` sources — a screen's name and words before its journey is read
 * @param {object} tree       the journey tree — persona order, names and descriptions
 * @param {Map|object} summaries  flow node id → its `/api/journey` answer (or `{ data }`), for those read so far
 * @param {object} [config]   `{ lanes?, handoffs?, byId? }` — lists that replace the storyline's, and the graph's nodes
 * @returns the lanes, stages, pills, arrows, lifecycles, counts and notes (see the README of this module above)
 */
export function laneLayout(storyline, designs, tree, summaries, config = {}) {
  const get = lookup(config.byId);
  const notes = [];
  const story = storyline || { journeys: [], branches: [] };
  // one journey drawn as lanes (the journey stop's *lanes* layout): its counts are over the journey, never a storyline
  const single = story.kind === 'journey';
  const scopeAll = single ? 'journey.scopeAll' : 'count.scope.storyline';
  const steps = Array.isArray(story.journeys) ? story.journeys : [];
  const branches = Array.isArray(story.branches) ? story.branches : [];
  const laneDecls = Array.isArray(config.lanes) ? config.lanes : Array.isArray(story.lanes) ? story.lanes : [];
  const handoffs = Array.isArray(config.handoffs)
    ? config.handoffs
    : Array.isArray(story.handoffs)
      ? story.handoffs
      : [];
  const personaRows = ((tree && tree.personas) || []).filter((p) => p && !p.key);
  const personaOrder = personaRows.map((p) => p.id);

  // who uses a screen (core journeys.ts personaOfScreen): the journey answer's screen once it is read, else the tree
  // row's list — its own row, a persona's routes or the sign-in guard its code meets place it in that persona's lane;
  // a screen only its journey places stays in the journey's lane (a branch's lane rule included)
  const personaNames = new Map(personaRows.map((p) => [p.id, p.name]));
  function screenPersonaOf(row, sc, screen) {
    if (screen && screen.persona)
      return {
        persona: screen.persona,
        personaName: screen.personaName || '',
        personaFrom: screen.personaFrom || 'journey',
      };
    const list = (row && row.screenPersonas) || [];
    return (
      list.find((x) => x && (x.designId === sc.key || x.screen === sc.key)) || (sc.seg ? null : list[sc.index]) || null
    );
  }

  // the screens a design names, by design id — a stage's name and words before its journey is read
  const designScreens = new Map();
  for (const d of Array.isArray(designs) ? designs : []) {
    for (const s of (d && d.screens) || [])
      if (s && s.designId && !designScreens.has(s.designId)) designScreens.set(s.designId, s);
  }

  // ── the lanes of who acts: one per persona that owns a journey; a branch on its first persona other than its step's
  const laneOfJourney = new Map();
  const personaOf = (row, avoid) => {
    const ids = (
      row && row.personaIds && row.personaIds.length ? row.personaIds : row && row.persona ? [].concat(row.persona) : []
    ).filter(Boolean);
    return ids.find((p) => p !== avoid) || ids[0] || '';
  };
  for (const j of steps) laneOfJourney.set(j.nodeId, 'p:' + personaOf(j));
  for (const b of branches)
    laneOfJourney.set(b.nodeId, 'p:' + personaOf(b, String(laneOfJourney.get(b.branchOf) || '').slice(2)));

  // ── the stages: the steps' screens in step order (a screen met again is the same stage), then each branch's screens
  // on its lane, from the column after the step it leaves
  const stages = [];
  const stageByScreen = new Map();
  const journeyStages = new Map(); // flow node id → its screens' stage keys, in its order
  const screensOf = (row) => {
    const a = answerOf(summaries, row.nodeId);
    if (a) {
      return (a.summary.segments || [])
        .filter((s) => s && s.screen)
        .map((seg, i) => ({ seg, index: i, a, key: seg.screen.designId || seg.screen.id }));
    }
    return (row.screens || []).map((id, i) => ({ seg: null, index: i, a: null, key: id }));
  };
  let col = 0;
  steps.forEach((j, si) => {
    const list = [];
    for (const sc of screensOf(j)) {
      let st = stageByScreen.get(sc.key);
      if (!st) {
        st = newStage(sc, j, laneOfJourney.get(j.nodeId), col++, { step: si + 1 });
        stageByScreen.set(sc.key, st);
        stages.push(st);
      } else if (sc.seg) st.segs.push({ seg: sc.seg, a: sc.a });
      list.push(st.key);
    }
    journeyStages.set(j.nodeId, list);
  });
  const mainCols = col;
  for (const b of branches) {
    const parent = journeyStages.get(b.branchOf) || [];
    const at = parent.length ? Math.max(...parent.map((k) => stages.find((s) => s.key === k).col)) + 1 : 0;
    const list = [];
    screensOf(b).forEach((sc, i) => {
      const st = newStage(sc, b, laneOfJourney.get(b.nodeId), at + i, {
        branch: {
          of: b.branchOf,
          ofName: b.branchOfName || '',
          when: String(b.when || ''),
          rejoins: b.rejoins || null,
          rejoinsName: b.rejoinsName || '',
        },
      });
      st.key = 'b:' + b.nodeId + '#' + i;
      stages.push(st);
      list.push(st.key);
    });
    journeyStages.set(b.nodeId, list);
  }

  function newStage(sc, row, journeyLane, c, extra) {
    const seg = sc.seg;
    const screen = seg ? seg.screen : null;
    const sp = screenPersonaOf(row, sc, screen);
    const placed = sp && sp.personaFrom && sp.personaFrom !== 'journey';
    const lane = placed ? 'p:' + sp.persona : journeyLane;
    if (sp && sp.personaName && !personaNames.has(sp.persona)) personaNames.set(sp.persona, sp.personaName);
    const ds = designScreens.get(sc.key) || null;
    const node = screen ? get(screen.id) : ds && ds.nodeId ? get(ds.nodeId) : null;
    const words =
      (screen && screen.business) || (node && (node.bizDescription || node.docs)) || (ds && ds.description) || '';
    const planned = screen
      ? screen.designStatus === 'design-only' || !screen.loc
      : !!(ds && ds.status === 'design-only');
    return {
      key: 's:' + sc.key,
      lane,
      col: c,
      row: 0,
      flowId: row.nodeId,
      journeyId: row.id || '',
      journeyName: row.name || '',
      screenIndex: sc.index,
      screenId: screen ? screen.id : (ds && ds.nodeId) || sc.key,
      designId: sc.key,
      name: (screen && screen.name) || (ds && (ds.title || ds.name)) || sc.key,
      words,
      sub: firstSentence(words),
      state: planned ? 'planned' : 'built',
      read: !!seg,
      persona: lane.slice(2),
      personaFrom: placed ? sp.personaFrom : 'journey',
      segs: seg ? [{ seg, a: sc.a }] : [],
      ...extra,
    };
  }

  // work done outside the code (lib/parties.js): a card per declared step, in a party's lane or under its screen
  const offs = offPlatformStages(stages);
  stages.push(...offs);

  // the facts each stage's segments carry: its tests (the first segment's, the street's chip), its decisions, what it
  // writes and reads, and the code it runs
  for (const st of stages) {
    const first = st.segs[0];
    const cov = first ? ((first.a.summary.coverage || {}).segments || [])[first.seg.index] || null : null;
    st.tests = (cov && cov.counted && cov.counted.tests) || null;
    st.evidence = cov;
    const seen = new Set();
    st.decisions = [];
    st.runs = new Set();
    st.writes = new Map(); // record node id → { store, name, writer }
    st.reads = new Set(); // record node ids
    for (const { seg } of st.segs) {
      for (const d of seg.decisions || []) {
        if (d && d.class === 'business' && d.label && !seen.has(d.label)) {
          seen.add(d.label);
          st.decisions.push(d.label);
        }
      }
      const byOrder = new Map((seg.markers || []).map((m) => [m.stepOrder, m]));
      for (const m of seg.markers || []) {
        if (m.nodeId) st.runs.add(m.nodeId);
        if (!DATA_KINDS.has(m.kind)) continue;
        const node = get(m.nodeId);
        const store = storeOf(m, node);
        const mode = markerMode(m);
        if (mode === 'read') st.reads.add(m.nodeId);
        if (mode !== 'write' || !store) continue;
        const prior = st.writes.get(m.nodeId);
        if (prior) {
          if (!m.supporting) delete prior.supporting;
          continue;
        }
        const up = m.under != null ? byOrder.get(m.under) : null;
        st.writes.set(m.nodeId, {
          store,
          name: m.name || (node && node.name) || m.nodeId,
          kind: m.kind,
          ...(m.supporting ? { supporting: true } : {}),
          writer: up && up.nodeId ? { id: up.nodeId, name: up.name || up.nodeId } : null,
        });
      }
    }
  }

  // ── the store lanes: every store a stage writes to, in the order the columns first write to it
  const storeLanes = [];
  for (const st of [...stages].sort((a, b) => a.col - b.col)) {
    for (const w of st.writes.values()) {
      const have = storeLanes.find((s) => storeKey(s.store) === storeKey(w.store));
      if (!have) storeLanes.push({ store: w.store, firstCol: st.col });
      else if (!have.store.engine && w.store.engine) have.store = w.store;
    }
  }

  // the lifecycles the storyline's answers carry, one per record
  const lifeOf = new Map();
  for (const row of [...steps, ...branches]) {
    const a = answerOf(summaries, row.nodeId);
    for (const lc of (a && a.lifecycles) || [])
      if (lc && lc.lifecycle && !lifeOf.has(lc.nodeId)) lifeOf.set(lc.nodeId, lc);
  }

  /** the live moves a stage's actions make of one record into one status by one writer */
  function movesAt(st, recordId, to, by) {
    const out = [];
    for (const { seg } of st.segs)
      for (const mo of seg.moments || []) {
        for (const mv of (mo && mo.preconditions && mo.preconditions.moves) || [])
          if (mv.table === recordId && mv.to === to && mv.by === by) out.push({ mv, mo });
      }
    return out;
  }

  // ── the pills: in each store lane a row per record it writes — a record whose statuses the code declares gets one
  // pill per status the storyline moves it into, in the lifecycle's order; any other record one *written* pill
  const pills = [];
  const lanesStore = storeLanes.map((sl) => {
    const recs = new Map();
    for (const st of stages)
      for (const [rid, w] of st.writes)
        if (storeKey(w.store) === storeKey(sl.store)) {
          if (!recs.has(rid))
            recs.set(rid, {
              id: rid,
              name: w.name,
              kind: w.kind,
              writers: [],
              ...(w.supporting ? { supporting: true } : {}),
            });
          if (!w.supporting) delete recs.get(rid).supporting;
          recs.get(rid).writers.push({ stage: st, writer: w.writer });
        }
    const rows = [];
    for (const r of recs.values()) {
      const lc = lifeOf.get(r.id);
      if (lc) {
        const life = lc.lifecycle;
        const byTo = new Map();
        life.transitions.forEach((tr) => {
          // the stages whose actions make this move on a live path (lane moves, 2026-10-13: the actions' own moves, so a
          // call a constant switches off never places a pill), else the stages whose walk runs the writer
          const own = stages.filter((s) => movesAt(s, r.id, tr.to, tr.by).length);
          const makers = own.length ? own : stages.filter((s) => s.runs.has(tr.by));
          if (!makers.length) return;
          if (!byTo.has(tr.to)) byTo.set(tr.to, { to: tr.to, moves: [], stages: [] });
          const p = byTo.get(tr.to);
          p.moves.push({
            from: tr.from,
            by: tr.by,
            byName: (lc.writers && lc.writers[tr.by]) || String(tr.by).split('::').pop(),
            via: tr.via,
            line: tr.line,
            operation: tr.operation,
            unread: tr.unread,
            checked: tr.checked,
          });
          for (const s of makers) if (!p.stages.includes(s)) p.stages.push(s);
        });
        const order = (s) => {
          const i = life.statuses.indexOf(s);
          return i < 0 ? life.statuses.length : i;
        };
        const list = [...byTo.values()].sort((a, b) => order(a.to) - order(b.to));
        if (list.length)
          rows.push({
            record: r,
            lifecycle: lc,
            pills: list.map((p) => ({
              ...p,
              created: p.moves.every((x) =>
                x.operation
                  ? x.operation === 'create'
                  : !x.unread?.includes('operation') && p.to === life.statuses[0] && x.from == null,
              ),
            })),
          });
      }
      if (!lc || !rows.some((x) => x.record === r))
        rows.push({
          record: r,
          lifecycle: null,
          pills: [
            {
              to: null,
              moves: r.writers.filter((w) => w.writer).map((w) => ({ by: w.writer.id, byName: w.writer.name })),
              stages: [...new Set(r.writers.map((w) => w.stage))],
            },
          ],
        });
    }
    // the records whose moves the storyline makes first (the most moves first), then the others by where they are first written
    const firstCol = (row) => Math.min(...row.pills.flatMap((p) => p.stages.map((s) => s.col)));
    rows.sort(
      (a, b) =>
        Number(!!b.lifecycle) - Number(!!a.lifecycle) ||
        b.pills.length - a.pills.length ||
        firstCol(a) - firstCol(b) ||
        a.record.name.localeCompare(b.record.name),
    );
    // a lane draws its first `maxRows` records; the rest are folded into one line that names them (and still counted)
    const cap = config.maxRows > 0 ? config.maxRows : 2;
    const folded = rows.slice(cap).map((r) => ({
      id: r.record.id,
      name: r.record.name,
      writes: r.pills.length,
      ...(r.record.supporting ? { supporting: true } : {}),
    }));
    return { ...sl, rows: rows.slice(0, cap), folded };
  });

  // ── the lanes, in order: persona lanes in the tree's order, then store lanes; a lane the config names takes its id,
  // its word and its second line, and the lanes it names come first in its order
  // the persona lanes the stages sit in, and the lane of a journey with no screen to draw
  const staged = new Set(stages.map((st) => st.flowId));
  const usedPersonas = [
    ...new Set([
      ...stages.filter((st) => !st.off).map((st) => st.lane),
      ...[...laneOfJourney].filter(([id]) => !staged.has(id)).map(([, l]) => l),
    ]),
  ].map((x) => x.slice(2));
  const personaIndex = (p) => {
    const i = personaOrder.indexOf(p);
    return i < 0 ? personaOrder.length : i;
  };
  usedPersonas.sort((a, b) => personaIndex(a) - personaIndex(b));
  const lanes = [];
  for (const p of usedPersonas) {
    const row = personaRows.find((x) => x.id === p);
    lanes.push({
      id: p || 'nobody',
      ref: 'p:' + p,
      kind: 'persona',
      persona: p,
      name: row ? row.name : personaNames.get(p) || '',
      description: row && row.description ? row.description : '',
      surface: '',
      declared: null,
    });
  }
  for (const sl of lanesStore)
    lanes.push({
      id: 'store:' + sl.store.name,
      ref: 'st:' + storeKey(sl.store),
      kind: 'store',
      store: sl.store,
      name: sl.store.name,
      description: '',
      surface: '',
      declared: null,
      rows: sl.rows,
      folded: sl.folded,
    });
  laneDecls.forEach((d, i) => {
    const hit = lanes.find(
      (l) =>
        (d.persona && l.kind === 'persona' && keyOf(l.persona) === keyOf(d.persona)) ||
        (d.store && l.kind === 'store' && keyOf(l.store.name) === keyOf(d.store)),
    );
    if (!hit) {
      notes.push(
        d.persona
          ? { key: 'lanes.note.persona', vars: { id: d.id, persona: d.persona } }
          : { key: 'lanes.note.store', vars: { id: d.id, store: d.store } },
      );
      return;
    }
    hit.id = d.id;
    hit.declared = i;
    if (d.name) {
      hit.name = d.name;
      hit.declaredName = d.name;
    }
    if (d.surface) hit.surface = d.surface;
  });
  const rank = (l) => (l.declared == null ? 1e6 : l.declared);
  const pl = lanes
    .filter((l) => l.kind === 'persona')
    .map((l, i) => ({ l, i }))
    .sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i)
    .map((x) => x.l);
  // a party's lane sits between the people's and the stores'
  const parties = partyLanes(offs);
  const sl2 = lanes
    .filter((l) => l.kind === 'store')
    .map((l, i) => ({ l, i }))
    .sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i)
    .map((x) => x.l);
  const ordered = pl.concat(parties, sl2);
  const laneByRef = new Map(ordered.map((l) => [l.ref, l]));
  for (const st of stages) st.lane = laneByRef.get(st.lane) ? laneByRef.get(st.lane).id : st.lane;

  // rows inside a persona lane: a stage whose column is taken in its lane goes on a row below
  const taken = new Set();
  for (const st of stages) {
    let r = 0;
    while (taken.has(st.lane + '|' + st.col + '|' + r)) r++;
    st.row = r;
    taken.add(st.lane + '|' + st.col + '|' + r);
  }
  // pills: at the column of the first stage that makes the move, never left of the pill before it in the row
  let maxCol = Math.max(0, ...stages.map((s) => s.col));
  for (const l of sl2) {
    l.rows.forEach((row, ri) => {
      let prev = -1;
      row.pills.forEach((p, pi) => {
        const c = Math.max(Math.min(...p.stages.map((s) => s.col)), prev + 1);
        prev = c;
        maxCol = Math.max(maxCol, c);
        const label = row.lifecycle ? (p.created ? 'created' : 'move') : 'written';
        pills.push({
          key: 'r:' + l.id + '|' + row.record.id + '|' + (p.to == null ? '*' : p.to),
          lane: l.id,
          row: ri,
          col: c,
          record: { id: row.record.id, name: row.record.name },
          ...(row.record.supporting ? { supporting: true } : {}),
          status: p.to,
          kind: label,
          first: pi === 0,
          moves: p.moves,
          writers: [...new Set(p.moves.map((m) => m.byName))],
          stages: p.stages.map((s) => s.key),
          checked:
            p.moves.length && !p.moves.some((m) => m.unread?.includes('prior'))
              ? p.moves.every((m) => m.from != null || m.checked)
              : null,
        });
      });
    });
    l.rowCount = l.rows.length;
  }
  for (const l of pl.concat(parties))
    l.rowCount = Math.max(1, ...stages.filter((s) => s.lane === l.id).map((s) => s.row + 1));

  // ── what each move needs (lane G's `moments[k].preconditions`): read from the action that makes the move most directly
  // (fewest calls under its own call), first screen on a tie — never simply the first place the walk met (lane moves,
  // 2026-10-13) — the action's checks in tier order, and whether the code checks the status it moves from. The other
  // live actions fold into *also reached from n*; an action that holds the move under a constant that switches it off
  // is named apart, never as the mover
  const stageObj = new Map(stages.map((s) => [s.key, s]));
  for (const p of pills) {
    if (p.kind === 'written') continue;
    const ordered = [...p.stages]
      .map((k) => stageObj.get(k))
      .filter(Boolean)
      .sort((a, b) => a.col - b.col);
    const cands = [];
    for (const st of ordered) {
      for (const { seg } of st.segs) {
        for (const mo of seg.moments || []) {
          const pre = mo && mo.preconditions;
          const mv =
            pre &&
            (pre.moves || []).find((x) => (x.table === p.record.id || x.record === p.record.name) && x.to === p.status);
          if (mv) cands.push({ pre, mv, mo, st });
        }
      }
    }
    const offs = [];
    for (const st of stages) {
      for (const { seg } of st.segs) {
        for (const mo of seg.moments || []) {
          const so =
            mo &&
            mo.preconditions &&
            (mo.preconditions.switchedOff || []).find(
              (x) => (x.table === p.record.id || x.record === p.record.name) && x.to === p.status,
            );
          if (so && !offs.some((o) => o.label === mo.label))
            offs.push({ label: mo.label, screen: st.name, flag: so.flag, value: so.value, at: so.at });
        }
      }
    }
    if (offs.length) p.switchedOff = offs;
    const found = cands.slice().sort((a, b) => (a.mv.hops || 0) - (b.mv.hops || 0) || a.st.col - b.st.col)[0];
    if (!found) continue;
    p.action = found.mo.label;
    const labels = [...new Set(cands.map((c) => c.mo.label))].filter((x) => x !== found.mo.label);
    if (labels.length) p.also = labels;
    const list = found.pre.preconditions || [];
    const lc = lifeOf.get(p.record.id);
    const statuses = lc ? lc.lifecycle.statuses : [];
    const at = statuses.indexOf(p.status);
    // a move that does not check the status it leaves: the status before it in the lifecycle is the one it is meant to leave
    const unchecked = !found.mv.checked && !found.mv.creates && !found.mv.unread?.includes('prior');
    p.needs = {
      action: found.pre.action,
      counted: found.pre.counted || null,
      shown: list
        .filter((x) => x.tier !== 'technical')
        .map((x) => ({
          words: x.words,
          wordsFrom: x.wordsFrom,
          tier: x.tier,
          class: x.class,
          role: x.role || null,
          evidence: x.evidence || null,
          loc: x.loc || '',
          planned: !!x.planned,
        })),
      technical: list.filter((x) => x.tier === 'technical').length,
      // every one of the N, technical included, so the chip's tip can list what it counts (gap log S2)
      all: list.map((x) => ({
        words: x.words,
        tier: x.tier,
        role: x.role || null,
        evidence: x.evidence || null,
        loc: x.loc || '',
      })),
      notChecked: unchecked
        ? { record: p.record.name, status: at > 0 ? statuses[at - 1] : (found.mv.fromAny || [])[0] || null }
        : null,
    };
  }

  // ── the arrows
  const arrows = [];
  // one arrow per pill, from the first screen that makes the move (the pill's tip names every screen that does)
  const stageCol = new Map(stages.map((s) => [s.key, s.col]));
  for (const p of pills) {
    const first = [...p.stages].sort((a, b) => stageCol.get(a) - stageCol.get(b))[0];
    if (first) arrows.push({ kind: 'moves', from: first, to: p.key });
  }
  const stageByKey = new Map(stages.map((s) => [s.key, s]));
  // then: a stage to the next one in its lane, on the main path and inside each branch
  const mainOrder = stages.filter((s) => !s.branch && !s.off).sort((a, b) => a.col - b.col);
  for (let i = 1; i < mainOrder.length; i++) {
    if (mainOrder[i].lane === mainOrder[i - 1].lane)
      arrows.push({ kind: 'then', from: mainOrder[i - 1].key, to: mainOrder[i].key });
  }
  for (const b of branches) {
    const list = journeyStages.get(b.nodeId) || [];
    for (let i = 1; i < list.length; i++) arrows.push({ kind: 'then', from: list[i - 1], to: list[i] });
    const parent = journeyStages.get(b.branchOf) || [];
    const last = parent.map((k) => stageByKey.get(k)).sort((a, c) => c.col - a.col)[0];
    if (last && list.length) arrows.push({ kind: 'branch', from: last.key, to: list[0], label: String(b.when || '') });
  }
  // the hand-offs the design names, drawn only where the graph finds both ends
  const laneRef = (ref) =>
    ordered.find(
      (l) =>
        keyOf(l.id) === keyOf(ref) ||
        (l.kind === 'persona' && keyOf(l.persona) === keyOf(ref)) ||
        (l.kind === 'store' && keyOf(l.store.name) === keyOf(ref)),
    );
  const stageRef = (ref) => {
    const m = /^(.+)#(\d+)$/.exec(String(ref || ''));
    if (!m) return null;
    const row = [...steps, ...branches].find((j) => keyOf(j.id) === keyOf(m[1]));
    const list = row ? journeyStages.get(row.nodeId) || [] : [];
    return stageByKey.get(list[Number(m[2]) - 1]) || null;
  };
  for (const h of handoffs) {
    const say = (key, vars) =>
      notes.push({ key: 'lanes.note.handoff', vars: { from: h.from, to: h.to }, why: { key, vars: vars || {} } });
    if (h.kind === 'moves') {
      const st = stageRef(h.from),
        lane = laneRef(h.to);
      if (!st) {
        say('lanes.why.noScreen', { ref: h.from });
        continue;
      }
      if (!lane || lane.kind !== 'store') {
        say('lanes.why.noStoreLane', { ref: h.to });
        continue;
      }
      const p = pills.find((x) => x.lane === lane.id && x.status != null && keyOf(x.status) === keyOf(h.status));
      if (!p) {
        say('lanes.why.noMove', { store: lane.name, status: h.status });
        continue;
      }
      const have = arrows.find((a) => a.kind === 'moves' && a.from === st.key && a.to === p.key);
      if (have) {
        have.declared = true;
        if (h.when) have.label = h.when;
      } else arrows.push({ kind: 'moves', from: st.key, to: p.key, declared: true, label: h.when || '' });
    } else {
      const lane = laneRef(h.from),
        st = stageRef(h.to);
      if (!st) {
        say('lanes.why.noScreen', { ref: h.to });
        continue;
      }
      if (!lane || lane.kind !== 'store') {
        say('lanes.why.noStoreLane', { ref: h.from });
        continue;
      }
      if (!h.status) {
        say('lanes.why.noStatus');
        continue;
      }
      const p = pills.find((x) => x.lane === lane.id && x.status != null && keyOf(x.status) === keyOf(h.status));
      if (!p) {
        say('lanes.why.noMove', { store: lane.name, status: h.status });
        continue;
      }
      if (!st.reads.has(p.record.id)) {
        say('lanes.why.noRead', { screen: st.name, record: p.record.name });
        continue;
      }
      if (st.lane === lane.id) {
        say('lanes.why.sameLane');
        continue;
      }
      arrows.push({ kind: 'seen', from: p.key, to: st.key, declared: true, label: h.when || '', status: p.status });
    }
  }

  // ── the counts: lanes' own, and the footer's — every one with the scope it counts over
  for (const l of ordered) {
    if (l.kind === 'party') {
      l.count = partyLaneCount(l, stages, scopeAll);
      continue;
    }
    if (l.kind === 'persona') {
      const mine = stages.filter((s) => s.lane === l.id && !s.off);
      const branchN = mine.filter((s) => s.branch).length;
      l.count = {
        n: mine.length,
        unit: 'lanes.count.screens',
        bizUnit: 'lanes.count.screens',
        scope: 'lanes.scope.lane',
        source: SRC + ' → stages in this lane', // str:ok a Counted's source: where the number was read, for the tip's from line
        breakdown: [
          { key: 'lanes.part.mainPath', n: mine.length - branchN },
          { key: 'lanes.part.branch', n: branchN },
        ],
      };
    } else {
      const mine = pills.filter((p) => p.lane === l.id);
      const foldedN = (l.folded || []).reduce((n, r) => n + r.writes, 0);
      const supportingPills = mine.filter((p) => p.supporting);
      const supportingMoves = supportingPills.filter((p) => p.kind !== 'written').length;
      const foldedSupporting = (l.folded || []).filter((r) => r.supporting).reduce((n, r) => n + r.writes, 0);
      const supporting = supportingPills.length + foldedSupporting;
      const domain = mine.filter((p) => !p.supporting);
      const foldedDomain = (l.folded || []).filter((r) => !r.supporting).reduce((n, r) => n + r.writes, 0);
      const moves = domain.filter((p) => p.kind !== 'written').length;
      const domainParts = [
        { key: supporting ? 'lanes.part.domainMoves' : 'lanes.part.statusMoves', n: moves },
        { key: supporting ? 'lanes.part.domainRecords' : 'lanes.part.recordsWritten', n: domain.length - moves },
        ...(foldedDomain
          ? [{ key: supporting ? 'lanes.part.domainFolded' : 'lanes.part.folded', n: foldedDomain }]
          : []),
      ];
      l.count = {
        n: mine.length + foldedN,
        unit: 'lanes.count.writes',
        bizUnit: 'lanes.count.writes',
        scope: scopeAll,
        source: SRC + ' → write markers + lifecycles',
        breakdown: [
          ...domainParts.slice(0, 2),
          ...(supporting ? [{ key: 'lanes.count.supportingWrites', n: supporting }] : []),
          ...domainParts.slice(2),
        ],
      };
      if (supporting)
        l.writeCounts = {
          domain: {
            ...l.count,
            n: l.count.n - supporting,
            unit: 'lanes.count.domainWrites',
            bizUnit: 'lanes.count.domainWrites',
            source: SRC + ' → writes with a non-supporting occurrence in this store', // str:ok a Counted's provenance, hidden in the business register
            breakdown: domainParts,
          },
          supporting: {
            n: supporting,
            unit: 'lanes.count.supportingWrites',
            bizUnit: 'lanes.count.supportingWrites',
            scope: scopeAll,
            source: SRC + ' → writes only on supporting paths in this store', // str:ok a Counted's provenance, hidden in the business register
            breakdown: [
              { key: 'lanes.part.supportingMoves', n: supportingMoves },
              { key: 'lanes.part.supportingRecords', n: supportingPills.length - supportingMoves },
              ...(foldedSupporting ? [{ key: 'lanes.part.supportingFolded', n: foldedSupporting }] : []),
            ],
          },
        };
    }
  }
  const distinct = new Map();
  for (const s of stages) if (!s.off && !distinct.has(s.designId)) distinct.set(s.designId, s);
  const built = [...distinct.values()].filter((s) => s.state === 'built').length;
  const counts = {
    journeys: (!single && story.counts && story.counts.journeys) || {
      n: steps.length + branches.length,
      unit: 'map.band.journeys',
      scope: scopeAll,
      source: SRC,
    },
    screens: {
      n: distinct.size,
      unit: 'lanes.count.distinctScreens',
      bizUnit: 'lanes.count.distinctScreens',
      scope: scopeAll,
      source: SRC + ' → stages by screen', // str:ok a Counted's source: where the number was read, for the tip's from line
      breakdown: [
        { key: 'lanes.part.built', n: built },
        { key: 'lanes.part.notBuilt', n: distinct.size - built },
      ],
    },
    built: {
      n: built,
      of: distinct.size,
      unit: 'lanes.count.built',
      bizUnit: 'lanes.count.built',
      scope: scopeAll,
      source: SRC + ' → stages by screen · state',
    }, // str:ok a Counted's source: where the number was read, for the tip's from line
    branches: {
      n: branches.length,
      unit: 'lanes.count.branches',
      bizUnit: 'lanes.count.branches',
      scope: scopeAll,
      source: 'laneLayout ← /api/journeys storyline.branches',
    },
    ...(offs.length ? { offPlatform: offPlatformCounted(offs, scopeAll) } : {}),
  };
  const read = [...steps, ...branches].filter((j) => answerOf(summaries, j.nodeId)).length;

  return {
    storyline: { id: story.id || '', name: story.name || story.id || '', description: story.description || '' },
    single,
    ready: read === steps.length + branches.length,
    read,
    of: steps.length + branches.length,
    stepsOf: steps.length,
    firstFlow: steps.length ? steps[0].nodeId : '',
    lanes: ordered.map(({ rows, ref, declared, ...l }) => l),
    stages: stages.map(({ segs, runs, writes, reads, ...s }) => ({ ...s, reads: [...reads] })),
    needs: pills.some((p) => p.needs),
    pills,
    arrows,
    lifecycles: [...new Set(pills.filter((p) => p.kind !== 'written').map((p) => p.record.id))]
      .map((id) => lifeOf.get(id))
      .filter(Boolean),
    columns: Math.max(mainCols, maxCol + 1),
    counts,
    notes,
  };
}

/**
 * The lanes board's geometry in *board px*: the surface draws the board at LANE_K world units a board px. One since the
 * cleanup pass (lane S): at ×1.0 the lanes read at the stylesheet's own sizes, the street's density — at two, a small
 * storyline fitted at ×1.0 drew every word twice its size.
 */
export const LANE_K = 1;
/** 9.5 px type at this scale meets the lanes' 9.25 px reading threshold. */
export const LANE_FLOOR_S = 9.25 / (9.5 * LANE_K);
export const LANE_GEOM = Object.freeze({
  // the street's density (cleanup pass 2026-10-11, lane S — the owner's *"the lanes view is not a good use of space"*):
  // a card is a name on one line with its status, a sub-line, the test chip and the verdict, 12 px apart, four to six
  // across a 1440 window; a pill is the record and its move on one line, the code that moves it and what it needs
  // beneath (a pill that needs more lays the lanes out again with it, surfaces/map-lanes.js fitLaneText)
  head: 150,
  col: 248,
  cardW: 236,
  cardH: 96,
  rowGap: 10,
  pad: 8,
  pillH: 44,
  pillRow: 50,
  laneGap: 6,
  segGap: 28,
  top: 36,
  margin: 16,
  storeMinH: 66,
  storeSplitH: 100,
  emptyPersonaH: 80, // enough for the repeated heading and the note, regardless of other rows' screens
  // a card done outside the code is a name, who does it and two chips: shorter than a screen's, so a party's lane costs little height
  offH: 64,
});

/**
 * Where every lane, stage and pill sits. The columns wrap into `k` segments, each with the lanes again, `k` chosen to
 * bring the board's shape nearest the stage's (`opts.aspect`, width ÷ height, with `opts.extraH` world units under
 * the lanes for the lifecycle strip and the footer) so the fit is as large as it can be. Empty persona rows collapse
 * within the chosen grid; columns stay shared. Pure; placement is linear in its stages, pills and lane panels.
 */
export function laneGeometry(model, opts = {}) {
  const g = { ...LANE_GEOM, ...(opts.geom || {}) };
  const cols = Math.max(1, model.columns || 1);
  const laneH = model.lanes.map((l) =>
    l.kind === 'store'
      ? Math.max(
          g.storeMinH,
          opts.splitWrites && l.writeCounts ? g.storeSplitH : 0,
          g.headHeights?.[l.id] || 0,
          g.pad * 2 + Math.max(1, l.rowCount || 1) * g.pillRow - (g.pillRow - g.pillH),
        )
      : l.kind === 'party'
        ? g.pad * 2 + Math.max(1, l.rowCount || 1) * (g.offH + g.rowGap) - g.rowGap
        : g.pad * 2 + Math.max(1, l.rowCount || 1) * (g.cardH + g.rowGap) - g.rowGap,
  );
  const lanesH = laneH.reduce((total, value) => total + value, 0) + g.laneGap * Math.max(0, model.lanes.length - 1);
  const extraH = opts.extraH || 0;
  const aspect = opts.aspect > 0 ? opts.aspect : 1.6;
  let best = null;
  const maxK = Math.max(1, Math.ceil(cols / 2));
  for (let k = opts.k || 1; k <= (opts.k || maxK); k++) {
    const per = Math.ceil(cols / k);
    if (!opts.k && k > 1 && Math.ceil(cols / (k - 1)) === per) continue;
    const w = g.margin * 2 + g.head + per * g.col;
    const h = g.top + k * lanesH + (k - 1) * g.segGap + extraH + g.margin;
    // Preserve the existing wrap and shared columns; only the empty rows within that grid collapse.
    const fit = Math.min(aspect / w, 1 / h);
    if (!best || fit > best.fit * 1.0001) best = { k, per, w, h, fit };
  }
  const { k, per } = best;
  const presence = Array.from({ length: k }, () => new Set());
  for (const stage of model.stages) presence[Math.min(k - 1, Math.floor(stage.col / per))].add(stage.lane);
  const heightAt = (lane, li, segment) =>
    lane.kind === 'persona' && !presence[segment].has(lane.id) ? Math.min(laneH[li], g.emptyPersonaH) : laneH[li];
  const heights = presence.map(
    (_, segment) =>
      model.lanes.reduce((total, lane, li) => total + heightAt(lane, li, segment), 0) +
      g.laneGap * Math.max(0, model.lanes.length - 1),
  );
  const segments = [];
  let y = g.top;
  for (let i = 0; i < k; i++) {
    segments.push({
      index: i,
      x: g.margin,
      y,
      w: g.head + per * g.col,
      h: heights[i],
      from: i * per,
      to: Math.min(cols, (i + 1) * per) - 1,
    });
    y += heights[i] + g.segGap;
  }
  const laneRects = [];
  const bySegment = [];
  segments.forEach((sg) => {
    const rows = new Map();
    let y = sg.y;
    model.lanes.forEach((lane, li) => {
      const h = heightAt(lane, li, sg.index);
      const rect = { lane: lane.id, segment: sg.index, x: sg.x, y, w: sg.w, h };
      laneRects.push(rect);
      rows.set(lane.id, rect);
      y += h + g.laneGap;
    });
    bySegment.push(rows);
  });
  const at = (lane, c) => {
    const sg = segments[Math.min(k - 1, Math.floor(c / per))];
    const row = bySegment[sg.index].get(lane) || bySegment[sg.index].values().next().value;
    return { sg, x: sg.x + g.head + (c - sg.index * per) * g.col + (g.col - g.cardW) / 2, y: row.y + g.pad };
  };
  const rects = new Map();
  for (const s of model.stages) {
    const p = at(s.lane, s.col);
    const party = s.off && String(s.lane).startsWith('party:');
    rects.set(
      s.key,
      party
        ? { x: p.x, y: p.y + s.row * (g.offH + g.rowGap), w: g.cardW, h: g.offH, segment: p.sg.index }
        : { x: p.x, y: p.y + s.row * (g.cardH + g.rowGap), w: g.cardW, h: g.cardH, segment: p.sg.index },
    );
  }
  for (const p of model.pills) {
    const a = at(p.lane, p.col);
    rects.set(p.key, { x: a.x, y: a.y + p.row * g.pillRow, w: g.cardW, h: g.pillH, segment: a.sg.index });
  }
  const lanesBottom = segments[k - 1].y + segments[k - 1].h;
  return {
    k,
    per,
    segments,
    laneRects,
    rects,
    lanesBottom,
    size: { w: best.w, h: lanesBottom + extraH + g.margin },
    geom: g,
  };
}

/** The local extent of each persona's first screen. Stacked storyline offsets do not belong to this fold. */
export function laneFirstBounds(model, G) {
  let w = 1,
    h = 1;
  const firstByLane = new Map();
  for (const stage of model.stages) if (!stage.off && !firstByLane.has(stage.lane)) firstByLane.set(stage.lane, stage);
  for (const lane of model.lanes) {
    if (lane.kind !== 'persona') continue;
    const first = firstByLane.get(lane.id);
    const r = first && G.rects.get(first.key);
    if (!r) continue;
    w = Math.max(w, (r.x + r.w) * LANE_K);
    h = Math.max(h, (r.y + r.h) * LANE_K);
  }
  return { w, h };
}

/** A partial overview fits whole columns and first screens above the fixed hint; a hidden frame has no fit. */
export function laneFrameScale(model, G, { w, h, hintH = 24, pad = 24 }) {
  if (!(w > 0) || !(h > 0)) return null;
  return Math.min(
    LANE_FLOOR_S,
    Math.max(1, w - pad * 2) / (G.size.w * LANE_K),
    Math.max(1, h - pad * 2 - hintH) / laneFirstBounds(model, G).h,
  );
}

/** Every distinct column wrap, scored against the same local frame. */
export function laneFrameCandidates(model, opts) {
  const cols = Math.max(1, model.columns || 1);
  const out = [];
  for (let k = 1; k <= Math.max(1, Math.ceil(cols / 2)); k++) {
    if (k > 1 && Math.ceil(cols / (k - 1)) === Math.ceil(cols / k)) continue;
    const G = laneGeometry(model, { ...opts, k });
    out.push({ G, scale: laneFrameScale(model, G, opts) });
  }
  return out;
}

/** Prefer the readable wrap on ties, otherwise the largest fit of complete columns and first screens. */
export function laneFrameGeometry(model, opts) {
  const best = laneGeometry(model, opts);
  if (!(opts.w > 0) || !(opts.h > 0)) return best;
  const pad = opts.pad ?? 24;
  const availableW = Math.max(1, opts.w - pad * 2);
  const availableH = Math.max(1, opts.h - pad * 2);
  if (Math.min(availableW / (best.size.w * LANE_K), availableH / (best.size.h * LANE_K)) >= LANE_FLOOR_S) return best;
  const candidates = laneFrameCandidates(model, opts);
  let chosen = candidates.find(({ G }) => availableW / (G.size.w * LANE_K) >= LANE_FLOOR_S) || candidates.at(-1);
  for (const candidate of candidates) if (candidate.scale > chosen.scale * 1.0001) chosen = candidate;
  return chosen.G;
}
