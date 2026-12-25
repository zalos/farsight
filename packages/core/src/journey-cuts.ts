import type { GraphNode } from './graph.js';
import type { GraphIndex, Journey, JourneyCutPoint, JourneyStep } from './query.js';

/** The part of one screen's walk that a real limit could hide. Re-visits hide no new work. */
export interface JourneyCutScreen {
  screen: GraphNode;
  steps: JourneyStep[];
  cuts: JourneyCutPoint[];
  afterCap: boolean;
  ordinal: number;
  of: number;
}

const SCREENS = new WeakMap<Journey, { index: GraphIndex; screens: JourneyCutScreen[] }>();

/** Attribute local cuts to their parent screen; a global cap can also hide every later screen. */
export function journeyCutScreens(index: GraphIndex, j: Journey): JourneyCutScreen[] {
  const cached = SCREENS.get(j);
  if (cached?.index === index) return cached.screens;
  const entry = index.byId.get(j.entryId);
  const cuts = j.cutPoints.filter((c) => c.reason !== 'repeat');
  if (!entry || (!cuts.length && !j.declaredNotReached?.some((a) => a.reason))) return [];
  const roots =
    entry.kind === 'flow'
      ? (index.out.get(entry.id) ?? [])
          .filter((e) => e.kind === 'renders')
          .sort(
            (a, b) =>
              (typeof a.meta?.line === 'number' ? a.meta.line : Infinity) -
              (typeof b.meta?.line === 'number' ? b.meta.line : Infinity),
          )
          .flatMap((e) => index.byId.get(e.to) ?? [])
      : [entry];
  const screens = [...new Map(roots.map((n) => [n.id, n])).values()].map((screen, i, all): JourneyCutScreen => ({
    screen,
    steps: [],
    cuts: [],
    afterCap: false,
    ordinal: i + 1,
    of: all.length,
  }));
  const byId = new Map(screens.map((s) => [s.screen.id, s]));
  const owner = new Map<number, JourneyCutScreen>();
  const path: (JourneyCutScreen | undefined)[] = [];
  for (const step of j.steps) {
    path.length = step.depth;
    const screen = step.depth === 1 || step.nodeId === entry.id ? byId.get(step.nodeId) : undefined;
    const at = screen ?? path[step.depth - 1];
    path[step.depth] = at;
    if (at) {
      at.steps.push(step);
      owner.set(step.order, at);
    }
  }
  let fallback: JourneyCutScreen | undefined;
  for (const cut of cuts) {
    let at = (cut.screenId ? byId.get(cut.screenId) : undefined) ?? owner.get(cut.parentStep) ?? byId.get(cut.nodeId);
    if (cut.reason === 'steps' && !cut.screenId) {
      // A cap between screens can hide the next unvisited screens, never earlier drift.
      // Keep a flow-level cut on the flow itself when it has no parent screen.
      const boundary = at ?? screens.find((s) => !s.steps.length);
      if (boundary) for (const screen of screens.slice(screens.indexOf(boundary))) screen.afterCap = true;
    }
    if (!at) {
      fallback ??= { screen: entry, steps: j.steps, cuts: [], afterCap: false, ordinal: 1, of: 1 };
      at = fallback;
    }
    at.cuts.push(cut);
  }
  const failed = new Set(j.declaredNotReached?.filter((a) => a.reason).map((a) => a.screenId));
  const affected = screens.filter((s) => s.cuts.length || s.afterCap || failed.has(s.screen.id));
  if (fallback) affected.push(fallback);
  SCREENS.set(j, { index, screens: affected });
  return affected;
}

const OPERATIONS = new WeakMap<GraphIndex, Map<string, GraphNode[]>>();
function operationRoutes(index: GraphIndex): Map<string, GraphNode[]> {
  let routes = OPERATIONS.get(index);
  if (!routes) {
    routes = new Map();
    for (const n of index.byId.values()) {
      const op = n.contract?.spec?.operationId;
      if (n.kind !== 'route' || !op) continue;
      const matches = routes.get(op) ?? [];
      matches.push(n);
      routes.set(op, matches);
    }
    OPERATIONS.set(index, routes);
  }
  return routes;
}
const repoOf = (n: GraphNode): string => n.loc?.repo ?? n.id.split('::')[0]!;

/** Keep the absence tied to a limited running walk, apart from switched-off or unbuilt work. */
export function availableNotReachedActions(
  index: GraphIndex,
  j: Journey,
  actions: NonNullable<Journey['declaredNotReached']>,
): NonNullable<Journey['declaredNotReached']> {
  const off = new Map<string, Set<string>>();
  const flow = index.byId.get(j.entryId)?.kind === 'flow';
  let screenId = j.entryId;
  for (const step of j.steps) {
    if (flow && step.depth === 1) screenId = step.nodeId;
    const op = index.byId.get(step.nodeId)?.contract?.spec?.operationId;
    if (!step.switchedOff || !op) continue;
    const operations = off.get(screenId) ?? new Set<string>();
    operations.add(op);
    off.set(screenId, operations);
  }
  return actions.filter((action) => {
    const route = action.routeId ? index.byId.get(action.routeId) : undefined;
    return (
      index.byId.get(action.screenId)?.design?.status !== 'design-only' &&
      route?.contract?.status !== 'spec-only' &&
      route?.contract?.status !== 'declared' &&
      !off.get(action.screenId)?.has(action.op)
    );
  });
}

/** Only resolved declarations on affected screens, compared by operation ID within that screen's walk. */
export function declaredActionsNotReached(index: GraphIndex, j: Journey): Journey['declaredNotReached'] {
  const screens = journeyCutScreens(index, j);
  if (!screens.length) return undefined;
  const routes = operationRoutes(index);
  const actions = screens.flatMap(({ screen, steps }) => {
    const reached = new Set(
      steps
        .filter((s) => !s.setup && !s.deferred && !s.switchedOff)
        .map((s) => index.byId.get(s.nodeId)?.contract?.spec?.operationId),
    );
    return [...new Set(screen.design?.operations ?? [])].flatMap((op) => {
      if (reached.has(op)) return [];
      const matches = routes.get(op) ?? [];
      const local = matches.filter((n) => repoOf(n) === repoOf(screen));
      const candidates = local.length ? local : matches;
      // No route, or several indistinguishable routes, is unresolved rather than hidden by this cut.
      if (candidates.length !== 1) return [];
      const route = candidates[0]!;
      return [{ screenId: screen.id, op, routeId: route.id, label: route.contract?.summary?.trim() || op }];
    });
  });
  return availableNotReachedActions(index, j, actions);
}
