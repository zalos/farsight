import type { GraphEdge, GraphNode } from './graph.js';
import type { GraphIndex, Journey, JourneyOptions, JourneyStep, PlannedStep } from './query.js';
import { isDeclaredOnly, plannedStepsOf, switchedOffOf, repoOf } from './query.js';

const FOLLOW = new Set(['calls', 'http', 'renders', 'publishes', 'reads', 'writes']);
const SCREEN_GRANT = 4000;
const DISCOVERY_CEILING = 40000;
const OPTIONAL_CEILING = 40000;
const CONTINUATION_CEILING = 40000;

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
  reserved?: true;
  folded?: true;
}
export interface JourneyPlan {
  root: WalkSelection;
  inspections: number;
  validation?: true;
  /** Internal phase boundary: no continuation or optional rows before every found action fits. */
  phaseOneComplete?: true;
  failures?: NonNullable<Journey['declaredNotReached']>;
  work?: { discovery: number; continuation: number; optional: number };
}
const ROUTES = new WeakMap<GraphIndex, Map<string, GraphNode[]>>();
const WORK = new WeakMap<Journey, { discovery: number; continuation: number; optional: number }>();
/** Measurement only; no planning state or extra field travels in the graph/Journey payload. */
export const journeyDiscoveryInspections = (j: Journey): number => WORK.get(j)?.discovery ?? 0;
export const journeyPlanningInspections = (j: Journey) => WORK.get(j);
export const recordJourneyDiscovery = (j: Journey, plan: JourneyPlan): void => {
  WORK.set(j, plan.work ?? { discovery: plan.inspections, continuation: 0, optional: 0 });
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
  *children(pos: WalkPosition, declaredPath = false): Generator<WalkChild | undefined> {
    const node = this.index.byId.get(pos.nodeId);
    if (!node || node.kind === 'table') return;
    let actual = 0;
    for (const edge of this.edges(node)) {
      const child = this.child(pos, edge, declaredPath);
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
  private child(pos: WalkPosition, edge: GraphEdge, declaredPath = false): WalkChild | undefined {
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
    const renderCut =
      !declaredPath &&
      edge.kind === 'renders' &&
      pos.depth - pos.renderOffset - Number(pageElement) >= this.renderDepth;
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
  /** Replay one already emitted plain-walk edge without scanning its parent's whole adjacency again. */
  fromStep(pos: WalkPosition, step: JourneyStep): WalkChild | undefined {
    const edges = step.via === 'consumes' ? this.index.out.get(step.nodeId) : this.index.in.get(step.nodeId);
    const edge = edges?.find((e) => e.id === step.edgeId);
    return edge ? this.child(pos, edge, true) : undefined;
  }
  /** Recheck just the proposed edges during path replay; omitted siblings are not a candidate path. */
  *replay(pos: WalkSelection): Generator<WalkChild | undefined> {
    for (const selected of pos.children.values()) {
      if (selected.child?.edge) yield this.child(pos, selected.child.edge, !!selected.reserved);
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

/** Called when the plain walk hits its cap or leaves a declared action behind a render-depth cut. */
export function planJourney(
  index: GraphIndex,
  entry: GraphNode,
  opts: JourneyOptions,
  replay: (root: WalkSelection, target: string) => boolean,
  baseline?: Journey,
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
  const failures: NonNullable<Journey['declaredNotReached']> = [];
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
    const queue = [{ pos: screen, iter: traversal.children(screen, true) }];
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
          n.reserved = true;
          at.children.set(p.key, n);
          at = n;
        }
        if (replay(candidate, c.nodeId)) found.set(c.nodeId, child);
      }
      queue.push({ pos: child, iter: traversal.children(child, true) });
    }
    const exhausted = head < queue.length && spent >= grant;
    for (const route of targets)
      failures.push({
        screenId: screen.nodeId,
        op: route.contract!.spec!.operationId!,
        routeId: route.id,
        label: route.contract?.summary?.trim() || route.contract!.spec!.operationId!,
        reason: found.has(route.id) ? 'steps' : exhausted ? 'discovery' : 'no-path',
      });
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
      if (p)
        at.omitted.set(p.key, {
          screenId: target.screenId!,
          ...(target.actionId ? { actionId: target.actionId } : {}),
        });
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
      next.reserved = true;
      at = next;
    }
    at.actionId = target.actionId;
    return at;
  };
  // Phase one is journey-wide: one declared action per screen per turn, in manifest order.
  const positions = discoveries.map(() => 0);
  let more = true;
  while (more) {
    more = false;
    for (const [i, d] of discoveries.entries()) {
      const path = d.paths[positions[i]!];
      if (!path) continue;
      positions[i] = positions[i]! + 1;
      more = true;
      path.actionId = path.nodeId;
      const action = mergePath(path);
      if (action) actions.push(action);
    }
  }
  // Do not spend any continuation/optional allowance when phase one alone cannot fit.
  // In particular, a later fallback must not replace a complete reservation with the old DFS prefix.
  if (actions.length !== discoveries.reduce((n, d) => n + d.paths.length, 0))
    return { root, inspections, failures, work: { discovery: inspections, continuation: 0, optional: 0 } };
  const actionRoots = new Set(actions);
  let continuation = 0;
  const statusWriters = new Set<string>();
  for (const node of index.byId.values())
    for (const move of node.lifecycle?.transitions ?? []) statusWriters.add(move.by);
  const important = (nodeId: string): boolean => {
    const node = index.byId.get(nodeId);
    return (
      !!node &&
      (['table', 'external', 'queue'].includes(node.kind) ||
        !!node.external ||
        !!node.precondition ||
        statusWriters.has(nodeId) ||
        (index.in.get(nodeId) ?? []).some((e) => e.kind === 'guards' || e.kind === 'validates'))
    );
  };
  // Phase two starts with the plain walk's proven critical paths, including actions not in the
  // manifest. Re-discovering only below declared routes can miss those paths and trigger a whole-
  // walk fallback which discards phase one's later actions. There are at most cap baseline rows.
  const required = new Map<string, WalkSelection>();
  const ancestors: WalkSelection[] = [selection(root)];
  for (const step of baseline?.steps ?? []) {
    if (step.depth === 0) continue;
    ancestors.length = step.depth;
    const parent = ancestors[step.depth - 1];
    if (!parent) continue;
    const c = traversal.fromStep(parent, step);
    if (!c || c.cut || c.flag || c.planned || step.cycle) continue;
    const pos = selection(c, c.key, parent, c);
    if (entry.kind === 'flow' && step.depth === 1) pos.screenId = step.nodeId;
    if (index.byId.get(step.nodeId)?.kind === 'route') pos.actionId = step.nodeId;
    ancestors[step.depth] = pos;
    if (!pos.screenId) continue;
    const node = index.byId.get(step.nodeId);
    const facts = step.gates.filter((g) => !g.config && !g.planned).map((g) => 'gate|' + g.id);
    if (
      node?.precondition ||
      node?.external ||
      ['table', 'external', 'queue'].includes(node?.kind ?? '') ||
      statusWriters.has(step.nodeId)
    )
      facts.push('node|' + step.nodeId);
    for (const fact of facts) {
      const key = pos.screenId + '|' + fact,
        prior = required.get(key);
      if (!prior || pos.depth < prior.depth) required.set(key, pos);
    }
  }
  const requiredByAction = new Map<string, WalkSelection[]>();
  for (const pos of required.values()) {
    const key = pos.screenId + '|' + (pos.actionId ?? '');
    const paths = requiredByAction.get(key) ?? [];
    paths.push(pos);
    requiredByAction.set(key, paths);
  }
  const retainedPaths = [...requiredByAction.values()],
    retainedPositions = retainedPaths.map(() => 0);
  more = true;
  while (more && size < cap) {
    more = false;
    for (const [i, paths] of retainedPaths.entries()) {
      const path = paths[retainedPositions[i]!];
      if (!path) continue;
      retainedPositions[i] = retainedPositions[i]! + 1;
      more = true;
      mergePath(path);
    }
  }
  // Discover the paths that make the server continuation meaningful before selecting any helper/UI tail.
  // Each action has its own predecessor tree; a shared helper is inspected once at its best depth there.
  const values = actions.map(() => [] as WalkSelection[]);
  const handlers = actions.map(() => [] as WalkSelection[]);
  const searches = actions.map((action) => ({
    action,
    best: new Map<string, number>([[action.nodeId, action.depth]]),
    queue: [{ pos: action, iter: traversal.children(action) }],
    head: 0,
    handlerSeen: false,
  }));
  let searching = true;
  while (searching && continuation < CONTINUATION_CEILING) {
    searching = false;
    for (const [i, search] of searches.entries()) {
      let next: IteratorResult<WalkChild | undefined> | undefined;
      let frame: (typeof search.queue)[number] | undefined;
      while (search.head < search.queue.length) {
        frame = search.queue[search.head++]!;
        next = frame.iter.next();
        if (!next.done) break;
      }
      if (!frame || !next || next.done) continue;
      if (continuation >= CONTINUATION_CEILING) break;
      searching = true;
      continuation++;
      search.queue.push(frame);
      const c = next.value;
      if (!c || c.cut || c.flag || c.planned || hasAncestor(frame.pos, c.nodeId)) continue;
      const child = selection(c, c.key, frame.pos, c);
      if (important(c.nodeId)) values[i]!.push(child);
      if (frame.pos === search.action && c.via === 'calls' && !search.handlerSeen) {
        handlers[i]!.push(child);
        search.handlerSeen = true;
      }
      const earlier = search.best.get(c.nodeId);
      if (earlier != null && earlier <= c.depth) continue;
      search.best.set(c.nodeId, c.depth);
      search.queue.push({ pos: child, iter: traversal.children(child) });
    }
  }
  const baselineNodes = new Map<string, Set<string>>();
  let baselineScreen = entry.id;
  for (const step of baseline?.steps ?? []) {
    if (entry.kind === 'flow' && step.depth === 1) baselineScreen = step.nodeId;
    if (step.setup || step.deferred || step.switchedOff) continue;
    const nodes = baselineNodes.get(baselineScreen) ?? new Set<string>();
    nodes.add(step.nodeId);
    baselineNodes.set(baselineScreen, nodes);
  }
  const retained = values.map((paths) => paths.filter((p) => baselineNodes.get(p.screenId!)?.has(p.nodeId)));
  const additional = values.map((paths) => paths.filter((p) => !baselineNodes.get(p.screenId!)?.has(p.nodeId)));
  for (const tier of [retained, additional, handlers]) {
    const positions = tier.map(() => 0);
    more = true;
    while (more && size < cap) {
      more = false;
      for (const [i, paths] of tier.entries()) {
        const path = paths[positions[i]!];
        if (!path) continue;
        positions[i] = positions[i]! + 1;
        more = true;
        const selected = mergePath(path);
        if (selected) selected.actionId = actions[i]!.nodeId;
      }
    }
  }
  // Canonical expansion positions are global, but a shallower/render-shallower occurrence
  // may expose new work. Reserved paths are always replayed, regardless of this optional fold.
  const expanded = new Map<string, WalkPosition[]>();
  const dominates = (a: WalkPosition, b: WalkPosition) =>
    a.depth <= b.depth && a.depth - a.renderOffset <= b.depth - b.renderOffset;
  const claim = (pos: WalkPosition): boolean => {
    const prior = expanded.get(pos.nodeId) ?? [];
    if (prior.some((p) => dominates(p, pos))) return false;
    expanded.set(pos.nodeId, [...prior.filter((p) => !dominates(pos, p)), pos]);
    return true;
  };
  const selectedNodes = new Set<string>();
  const setupRoots = new Set<string>();
  const selectedStack = [root];
  while (selectedStack.length) {
    const pos = selectedStack.pop()!;
    selectedNodes.add(pos.nodeId);
    if (pos.child?.flag === 'setup') setupRoots.add(pos.nodeId);
    selectedStack.push(...pos.children.values());
  }
  let optional = 0;
  const duplicates: { parent: WalkSelection; child: WalkChild }[] = [];
  const claimed = new WeakSet<WalkSelection>();
  const traversed = new WeakSet<WalkSelection>();
  function* remaining(start: WalkSelection): Generator<WalkSelection> {
    const own = claim(start);
    if (own) claimed.add(start);
    traversed.add(start);
    const stack = [{ pos: start, iter: traversal.children(start), reservedOnly: !own }];
    while (stack.length && optional < OPTIONAL_CEILING) {
      const frame = stack.at(-1)!,
        n = frame.iter.next();
      if (n.done) {
        stack.pop();
        continue;
      }
      optional++;
      const c = n.value;
      if (!c || c.cut) continue;
      if (c.flag === 'setup' && setupRoots.has(c.nodeId)) continue;
      let child = frame.pos.children.get(c.key);
      if (!child && frame.reservedOnly) continue;
      if (!child) {
        const earlier = expanded.get(c.nodeId) ?? [];
        if (selectedNodes.has(c.nodeId) && earlier.some((p) => dominates(p, c)) && !c.flag) {
          duplicates.push({ parent: frame.pos, child: c });
          continue;
        }
        child = selection(c, c.key, frame.pos, c);
        frame.pos.children.set(c.key, child);
        selectedNodes.add(c.nodeId);
        if (c.flag === 'setup') setupRoots.add(c.nodeId);
        if (!terminal(child) && claim(child)) claimed.add(child);
        yield child;
      }
      if (!terminal(child) && !actionRoots.has(child) && !traversed.has(child)) {
        const own = claimed.has(child) || claim(child);
        if (own || child.reserved) {
          traversed.add(child);
          stack.push({ pos: child, iter: traversal.children(child), reservedOnly: !own });
        } else child.folded = true;
      }
    }
  }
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
  // A duplicate occurrence is useful context only after distinct reachable code has had its turn.
  for (const { parent, child } of duplicates) {
    if (size >= cap) break;
    if (parent.children.has(child.key)) continue;
    const pos = selection(child, child.key, parent, child);
    pos.folded = true;
    parent.children.set(child.key, pos);
    size++;
  }
  return {
    root,
    inspections,
    failures,
    phaseOneComplete: true,
    work: { discovery: inspections, continuation, optional },
  };
}
