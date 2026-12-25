/** Record attribution is per execution occurrence; register consumers share this partition. */
import type { GraphIndex, Journey, JourneySegment, SegmentMarker } from './query.js';
import { recordIsTechnical } from './lifecycle.js';
import { counted, countKey, breakdownText, type Counted, type CountScope } from './counts.js';
import { t, type Register } from './strings.js';

export function recordOperationCounts(
  markers: Pick<SegmentMarker, 'kind' | 'nodeId' | 'op' | 'supporting'>[],
  op: 'reads' | 'writes',
  scope: CountScope = 'journey.scopeHere',
) {
  const all = new Set<string>(),
    domain = new Set<string>();
  for (const m of markers)
    if (m.kind === 'record' && m.op === op) {
      all.add(m.nodeId);
      if (!m.supporting) domain.add(m.nodeId);
    }
  const supporting = new Set([...all].filter((id) => !domain.has(id)));
  const suffix = op === 'writes' ? 'Writes' : 'Reads',
    unit = 'tour.count.record' + suffix;
  const total = counted(
    all.size,
    unit,
    scope,
    'core recordOperationCounts → distinct record markers, partitioned by occurrence attribution',
    {
      bizUnit: unit,
      breakdown: [
        { key: 'tour.part.domain' + suffix, n: domain.size },
        { key: 'tour.count.support' + suffix, n: supporting.size },
      ],
    },
  );
  return { all, domain, supporting, counted: total };
}
/** Preserve record facts beneath a folded repeat without spending another execution row. */
export function attributeJourneyRecords(index: GraphIndex, j: Journey, segments: JourneySegment[]): void {
  const parents = new Map<number, number>(),
    stack: number[] = [],
    self = new Map<number, boolean>(),
    technical = new Map<number, boolean>();
  for (const s of j.steps) {
    stack.length = s.depth;
    const parent = stack[s.depth - 1] ?? -1;
    parents.set(s.order, parent);
    stack[s.depth] = s.order;
    const node = index.byId.get(s.nodeId),
      screen = !!node && ['flow', 'page', 'component'].includes(node.kind);
    const edge = s.edgeId ? (index.in.get(s.nodeId) ?? []).find((e) => e.id === s.edgeId) : undefined;
    const own = !!node && !screen && recordIsTechnical(node, [{ node, via: edge?.meta?.via }]);
    self.set(s.order, own);
    technical.set(s.order, screen ? false : own || !!technical.get(parent));
  }
  const byStep = new Map(j.steps.map((s) => [s.order, s]));
  const templates = new Map<string, Map<string, { marker: SegmentMarker; internal: boolean }>>();
  for (const sg of segments)
    for (const m of sg.markers) {
      if (m.kind !== 'record') continue;
      if (technical.get(m.stepOrder)) m.supporting = true;
      else delete m.supporting;
      let internal = !!index.byId.get(m.nodeId) && recordIsTechnical(index.byId.get(m.nodeId)!);
      for (let at = parents.get(m.stepOrder) ?? -1; at >= 0; at = parents.get(at) ?? -1) {
        const st = byStep.get(at)!,
          node = index.byId.get(st.nodeId);
        if (!node || ['flow', 'page', 'component'].includes(node.kind)) break;
        const rows = templates.get(st.nodeId) ?? new Map();
        const key = m.nodeId + '|' + m.op + '|' + internal + '|' + !!m.supporting;
        if (!rows.has(key)) rows.set(key, { marker: m, internal });
        templates.set(st.nodeId, rows);
        internal ||= !!self.get(at);
      }
    }
  const folded = new Set((j.cutPoints ?? []).filter((c) => c.reason === 'repeat').map((c) => c.parentStep));
  for (const sg of segments) {
    const present = new Set(sg.markers.map((m) => m.stepOrder + '|' + m.nodeId + '|' + m.op));
    for (const st of j.steps.slice(sg.from, sg.to + 1)) {
      if (
        st.order < sg.from ||
        st.order > sg.to ||
        !folded.has(st.order) ||
        st.cycle ||
        st.setup ||
        st.deferred ||
        st.switchedOff
      )
        continue;
      const found = new Map<string, SegmentMarker>();
      for (const { marker, internal } of templates.get(st.nodeId)?.values() ?? []) {
        if (marker.stepOrder >= st.order) continue;
        const support = !!technical.get(st.order) || internal,
          key = marker.nodeId + '|' + marker.op,
          prior = found.get(key);
        // Recover a newly non-supporting occurrence; ordinary same-context folds stay unchanged.
        if (!marker.supporting || support || (prior && !prior.supporting)) continue;
        const copy = { ...marker, stepOrder: st.order, depth: st.depth + 1, repeat: true as const };
        if (support) copy.supporting = true;
        else delete copy.supporting;
        delete copy.under;
        delete copy.tier;
        delete copy.cut;
        found.set(key, copy);
      }
      for (const marker of found.values()) {
        const key = marker.stepOrder + '|' + marker.nodeId + '|' + marker.op;
        if (present.has(key)) continue;
        present.add(key);
        sg.markers.push(marker);
        sg.counts.markers++;
        sg.counts.records++;
        if (!sg.systems.includes(marker.system)) sg.systems.push(marker.system);
      }
    }
    sg.markers.sort((a, b) => a.stepOrder - b.stepOrder);
  }
}

export function recordOperationVars(count: Counted, reg: Register = 'professional') {
  return {
    count: t(countKey(reg === 'hud' ? (count.bizUnit ?? count.unit) : count.unit, count.n), reg).replace(
      /\{n\}/g,
      String(count.n),
    ),
    parts: breakdownText(count, reg),
    scope: t(count.scope, reg),
  };
}
export function recordOperationBusinessVars(count: Counted, only = false) {
  const supporting =
    count.breakdown?.find((p) => p.key === 'tour.count.supportWrites' || p.key === 'tour.count.supportReads')?.n ?? 0;
  return {
    count: only
      ? String(supporting)
      : t(countKey('tour.count.supportRecords', supporting), 'hud').replace('{n}', String(supporting)),
  };
}
export function recordOperationBusinessKey(op: 'reads' | 'writes', only: boolean): string {
  return op === 'writes'
    ? only
      ? 'tour.screen.supportWrites'
      : 'tour.screen.mixedWrites'
    : only
      ? 'tour.screen.countSupportReads'
      : 'tour.screen.mixedReads';
}
export function recordOperationWords(count: Counted, reg: Register = 'professional', list = '') {
  const vars = reg === 'hud' ? { ...recordOperationBusinessVars(count, !list), list } : recordOperationVars(count, reg);
  const key =
    reg === 'hud'
      ? recordOperationBusinessKey(count.unit.endsWith('Writes') ? 'writes' : 'reads', !list)
      : 'tour.recordAccessCount';
  return t(key, reg).replace(/\{(\w+)\}/g, (_, key: string) => vars[key as keyof typeof vars] ?? '');
}
