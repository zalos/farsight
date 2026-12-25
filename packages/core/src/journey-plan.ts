import type { GraphEdge, GraphNode } from './graph.js';
import type { GraphIndex, Journey, JourneyOptions, JourneyStep, PlannedStep } from './query.js';
import { isDeclaredOnly, plannedStepsOf, switchedOffOf, repoOf } from './query.js';

const FOLLOW = new Set(['calls', 'http', 'renders', 'publishes', 'reads', 'writes']);
const SCREEN_GRANT = 4000;
const DISCOVERY_CEILING = 40000;

export interface WalkPosition {
  nodeId: string;
  depth: number;
  renderOffset: number;
}
export interface WalkChild extends WalkPosition {
  key: string;
  edge?: GraphEdge;
  via: JourneyStep['via'];
  flag?: 'setup' | 'deferred' | 'switchedOff';
  cut?: 'depth' | 'render-depth';
  planned?: PlannedStep;
  leaf?: true;
}
export interface WalkSelection extends WalkPosition {
  key: string;
  child?: WalkChild;
  parent?: WalkSelection;
  children: Map<string, WalkSelection>;
  screenId?: string;
  actionId?: string;
  omitted: Map<string, { screenId: string; actionId?: string }>;
}
export interface JourneyPlan {
  root: WalkSelection;
  inspections: number;
  validation?: true;
}
const ROUTES = new WeakMap<GraphIndex, Map<string, GraphNode[]>>();
const WORK = new WeakMap<Journey, number>();
/** Measurement only; no planning state or extra field travels in the graph/Journey payload. */
export const journeyDiscoveryInspections = (j: Journey): number => WORK.get(j) ?? 0;
export const recordJourneyDiscovery = (j: Journey, inspections: number): void => {
  WORK.set(j, inspections);
};

/** Path-sensitive eligibility shared by forward discovery and its replay through the real step builder. */
export class JourneyTraversal {
  private ordered = new Map<string, GraphEdge[]>();
  private readonly view: boolean;
  private readonly tooling: boolean;
  readonly maxDepth: number;
  private readonly renderDepth: number;
  constructor(
    private index: GraphIndex,
    entry: GraphNode,
    opts: JourneyOptions,
  ) {
    this.view = ['flow', 'page', 'component'].includes(entry.kind);
    this.tooling = entry.tags.includes('tooling');
    this.maxDepth = opts.maxDepth ?? 20;
    this.renderDepth = opts.renderDepth ?? (entry.kind === 'flow' ? 3 : 2);
  }
  private edges(node: GraphNode): GraphEdge[] {
    let out = this.ordered.get(node.id);
    if (!out) {
      out =
        node.kind === 'queue'
          ? (this.index.in.get(node.id) ?? []).filter((e) => e.kind === 'consumes')
          : (this.index.out.get(node.id) ?? [])
              .filter((e) => FOLLOW.has(e.kind))
              .slice()
              .sort(
                (a, b) =>
                  (typeof a.meta?.line === 'number' ? a.meta.line : Infinity) -
                  (typeof b.meta?.line === 'number' ? b.meta.line : Infinity),
              );
      this.ordered.set(node.id, out);
    }
    return out;
  }
  *children(pos: WalkPosition): Generator<WalkChild | undefined> {
    const node = this.index.byId.get(pos.nodeId);
    if (!node || node.kind === 'table') return;
    let actual = 0;
    for (const edge of this.edges(node)) {
      const child = this.child(pos, edge);
      if (child && child.cut !== 'render-depth') actual++;
      yield child;
    }
    if (actual) return;
    if (isDeclaredOnly(node) && pos.depth + 1 <= this.maxDepth) {
      for (const [i, planned] of plannedStepsOf(node).entries())
        yield {
          key: `planned:${i}`,
          nodeId: node.id,
          depth: pos.depth + 1,
          renderOffset: pos.renderOffset,
          via: 'planned',
          planned,
          leaf: true,
        };
    }
    if (node.design?.status === 'design-only') {
      for (const op of node.design.operations ?? []) {
        const route = this.route(op, node);
        if (route)
          yield {
            key: `operation:${op}`,
            nodeId: route.id,
            depth: pos.depth + 1,
            renderOffset: pos.renderOffset,
            via: 'planned',
            planned: { kind: 'calls', label: op },
            ...(pos.depth + 1 > this.maxDepth ? { cut: 'depth' as const } : {}),
          };
      }
    }
  }
  private child(pos: WalkPosition, edge: GraphEdge): WalkChild | undefined {
    const node = this.index.byId.get(pos.nodeId)!;
    const childId = node.kind === 'queue' ? edge.from : edge.to;
    const child = this.index.byId.get(childId);
    if (!child || (!this.tooling && child.tags.includes('tooling'))) return;
    const pageElement = edge.kind === 'renders' && node.kind === 'page' && child.kind === 'component';
    if (edge.kind === 'renders' && !this.view) return;
    if (
      edge.kind === 'calls' &&
      edge.meta?.via === 'guard' &&
      child.kind === 'guard' &&
      !(this.index.out.get(childId) ?? []).some((e) => FOLLOW.has(e.kind))
    )
      return;
    const renderCut = edge.kind === 'renders' && pos.depth - pos.renderOffset - Number(pageElement) >= this.renderDepth;
    return {
      key: edge.id,
      edge,
      nodeId: childId,
      via: node.kind === 'queue' ? 'consumes' : (edge.kind as JourneyStep['via']),
      depth: pos.depth + 1,
      renderOffset: pos.renderOffset + Number(pageElement),
      ...(renderCut
        ? { cut: 'render-depth' as const }
        : pos.depth + 1 > this.maxDepth
          ? { cut: 'depth' as const }
          : {}),
      ...(edge.meta?.origin === 'setup'
        ? { flag: 'setup' as const }
        : edge.meta?.deferred
          ? { flag: 'deferred' as const }
          : switchedOffOf(edge)
            ? { flag: 'switchedOff' as const }
            : {}),
    };
  }
  /** Recheck just the proposed edges during path replay; omitted siblings are not a candidate path. */
  *replay(pos: WalkSelection): Generator<WalkChild | undefined> {
    for (const selected of pos.children.values()) {
      if (selected.child?.edge) yield this.child(pos, selected.child.edge);
    }
  }
  route(op: string, screen: GraphNode): GraphNode | undefined {
    let routes = ROUTES.get(this.index);
    if (!routes) {
      routes = new Map();
      for (const node of this.index.byId.values()) {
        const id = node.kind === 'route' ? node.contract?.spec?.operationId : undefined;
        if (!id) continue;
        const matches = routes.get(id) ?? [];
        matches.push(node);
        routes.set(id, matches);
      }
      ROUTES.set(this.index, routes);
    }
    const all = routes.get(op) ?? [];
    const local = all.filter((n) => repoOf(n) === repoOf(screen));
    const matches = local.length ? local : all;
    return matches.length === 1 ? matches[0] : undefined;
  }
}
const selection = (pos: WalkPosition, key = '', parent?: WalkSelection, child?: WalkChild): WalkSelection => ({
  ...pos,
  key,
  parent,
  child,
  children: new Map(),
  omitted: new Map(),
  ...(parent?.screenId ? { screenId: parent.screenId } : {}),
  ...(parent?.actionId ? { actionId: parent.actionId } : {}),
});
const terminal = (s: WalkSelection): boolean => !!s.child?.flag || !!s.child?.leaf || hasAncestor(s.parent, s.nodeId);
function hasAncestor(s: WalkSelection | undefined, nodeId: string): boolean {
  for (; s; s = s.parent) if (s.nodeId === nodeId) return true;
  return false;
}
function pathOf(s: WalkSelection): WalkSelection[] {
  const path: WalkSelection[] = [];
  for (let p: WalkSelection | undefined = s; p; p = p.parent) path.push(p);
  return path.reverse();
}

/** Only called after the unchanged walk actually hit its row cap. */
export function planJourney(
  index: GraphIndex,
  entry: GraphNode,
  opts: JourneyOptions,
  replay: (root: WalkSelection, target: string) => boolean,
): JourneyPlan | undefined {
  if (!['flow', 'page', 'component'].includes(entry.kind)) return undefined;
  const traversal = new JourneyTraversal(index, entry, opts);
  const cap = opts.maxSteps ?? 1200;
  if (cap < 1) return undefined;
  const root = selection({ nodeId: entry.id, depth: 0, renderOffset: 0 });
  const screens =
    entry.kind === 'flow'
      ? [...traversal.children(root)].flatMap((c) =>
          c && !c.cut && !c.flag && c.via === 'renders' ? [selection(c, c.key, root, c)] : [],
        )
      : [root];
  if (
    !screens.some((s) =>
      index.byId.get(s.nodeId)?.design?.operations?.some((op) => traversal.route(op, index.byId.get(s.nodeId)!)),
    )
  )
    return undefined;
  let inspections = 0;
  let carry = 0;
  const discoveries: { screen: WalkSelection; paths: WalkSelection[] }[] = [];
  for (const screen of screens) {
    screen.screenId = screen.nodeId;
    const node = index.byId.get(screen.nodeId)!;
    const targets = [...new Set(node.design?.operations ?? [])].flatMap((op) => traversal.route(op, node) ?? []);
    const wanted = new Set(targets.map((n) => n.id));
    const found = new Map<string, WalkSelection>();
    const grant = Math.min(SCREEN_GRANT + carry, DISCOVERY_CEILING - inspections);
    let spent = 0;
    // Each queue entry owns an iterator: one edge inspection per turn lets a broad node's
    // child make progress before that node has enumerated all of its siblings.
    const queue = [{ pos: screen, iter: traversal.children(screen) }];
    let head = 0;
    while (head < queue.length && spent < grant && found.size < wanted.size) {
      const state = queue[head++]!;
      const next = state.iter.next();
      if (next.done) continue;
      spent++;
      inspections++;
      queue.push(state);
      const c = next.value;
      if (!c || c.cut || c.flag || c.planned || hasAncestor(state.pos, c.nodeId)) continue;
      const child = selection(c, c.key, state.pos, c);
      if (wanted.has(c.nodeId) && !found.has(c.nodeId)) {
        const candidate = selection(root);
        let at = candidate;
        for (const p of pathOf(child).slice(1)) {
          const n = selection(p, p.key, at, p.child);
          at.children.set(p.key, n);
          at = n;
        }
        if (replay(candidate, c.nodeId)) found.set(c.nodeId, child);
      }
      queue.push({ pos: child, iter: traversal.children(child) });
    }
    carry = grant - spent;
    discoveries.push({ screen, paths: targets.flatMap((n) => found.get(n.id) ?? []) });
  }
  let size = 1;
  // Reserve screens first; no early action may buy the row that names a later screen.
  for (const screen of screens) {
    if (screen === root) continue;
    if (size < cap) {
      root.children.set(screen.key, screen);
      size++;
    } else root.omitted.set(screen.key, { screenId: screen.nodeId });
  }
  const actions: WalkSelection[] = [];
  const mergePath = (target: WalkSelection): WalkSelection | undefined => {
    const path = pathOf(target);
    let at = root;
    let missing = 0;
    for (const p of path.slice(1)) {
      const next = at.children.get(p.key);
      if (!next) {
        missing = path.length - path.indexOf(p);
        break;
      }
      at = next;
    }
    if (size + missing > cap) {
      const p = path[at.depth + 1];
      if (p) at.omitted.set(p.key, { screenId: target.screenId!, actionId: target.nodeId });
      return undefined;
    }
    at = root;
    for (const p of path.slice(1)) {
      let next = at.children.get(p.key);
      if (!next) {
        next = selection(p, p.key, at, p.child);
        at.children.set(p.key, next);
        size++;
      }
      next.screenId = target.screenId;
      at = next;
    }
    at.actionId = target.nodeId;
    return at;
  };
  // One declared action per screen per turn, in manifest order.
  const positions = discoveries.map(() => 0);
  let more = true;
  while (more) {
    more = false;
    for (const [i, d] of discoveries.entries()) {
      const path = d.paths[positions[i]!];
      if (!path) continue;
      positions[i] = positions[i]! + 1;
      more = true;
      const action = mergePath(path);
      if (action) actions.push(action);
    }
  }
  const actionRoots = new Set(actions);
  function* remaining(start: WalkSelection): Generator<WalkSelection> {
    const stack = [{ pos: start, iter: traversal.children(start) }];
    while (stack.length && inspections < DISCOVERY_CEILING) {
      const frame = stack.at(-1)!;
      const n = frame.iter.next();
      if (n.done) {
        stack.pop();
        continue;
      }
      inspections++;
      const c = n.value;
      if (!c || c.cut) continue;
      let child = frame.pos.children.get(c.key);
      if (!child) {
        child = selection(c, c.key, frame.pos, c);
        frame.pos.children.set(c.key, child);
        yield child;
      }
      if (!terminal(child) && !actionRoots.has(child)) stack.push({ pos: child, iter: traversal.children(child) });
    }
  }
  // Interleave actions across screens; each receives one optional row per turn. Screen
  // background work gets a turn too, without descending another action's reserved root.
  const cursors = [...actions, ...screens.filter((s) => s === root || root.children.has(s.key))].map(remaining);
  let active = cursors;
  while (size < cap && active.length) {
    const next: typeof cursors = [];
    for (const cursor of active) {
      if (size >= cap) break;
      if (!cursor.next().done) {
        size++;
        next.push(cursor);
      }
    }
    active = next;
  }
  return { root, inspections };
}
