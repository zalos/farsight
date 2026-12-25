import { statSync } from 'node:fs';
import { isAbsolute, resolve, sep } from 'node:path';
import { figmaFileKey, type AbsenceWord, type GraphNode, type GraphIndex, type JourneySummary } from '@farsight/core';

/** A fresh cached render is usable without making a provider request or exposing its credential. */
function cachedFigmaRender(ws: string, node: GraphNode): { path: string; stamp: string } | null {
  const key = figmaFileKey(node.design?.url);
  const id = node.design?.nodeId;
  if (!key || !id) return null;
  const dir = resolve(ws, '.farsight', 'cache', 'design', key);
  const path = resolve(dir, `${id}.png`);
  if (!path.startsWith(dir + sep)) return null;
  try {
    const stat = statSync(path);
    const fresh = node.design?.lastModified
      ? stat.mtimeMs >= Date.parse(node.design.lastModified)
      : Date.now() - stat.mtimeMs < 864e5;
    return stat.isFile() && fresh ? { path, stamp: `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}` } : null;
  } catch {
    return null;
  }
}

export function freshFigmaRender(ws: string, node: GraphNode): string | null {
  return cachedFigmaRender(ws, node)?.path ?? null;
}

type Availability = { hasImage: boolean; imageAbsent?: AbsenceWord };
type ImageFact = Availability & { stamp: string };
type ImageSource = { index: GraphIndex; roots: Record<string, string> };
const imageNodes = new WeakMap<GraphIndex, GraphNode[]>();

function nodesWithImages(index: GraphIndex): GraphNode[] {
  let nodes = imageNodes.get(index);
  if (!nodes) {
    nodes = [...index.byId.values()].filter((node) => node.design && node.kind !== 'flow' && node.kind !== 'design');
    imageNodes.set(index, nodes);
  }
  return nodes;
}

/** Local facts only. Configured, uncached Figma frames still need their image request to discover remote bytes. */
function availability(node: GraphNode, roots: Record<string, string>, ws: string): ImageFact {
  const image = node.design?.image;
  let hasImage = false;
  let stamp = 'absent';
  if (image?.kind === 'file') {
    const root = roots[node.loc?.repo ?? node.id.split('::')[0]!];
    if (root && image.path && !isAbsolute(image.path) && !image.path.split(/[\\/]/).includes('..')) {
      const path = resolve(root, image.path);
      if (path === resolve(root) || path.startsWith(resolve(root) + sep)) {
        try {
          const stat = statSync(path);
          hasImage = stat.isFile();
          stamp = `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}:${hasImage}`;
        } catch {
          /* not indexed here */
        }
      }
    }
  } else if (image?.kind === 'figma') {
    const cached = cachedFigmaRender(ws, node);
    const configured = !!(process.env.FIGMA_TOKEN && figmaFileKey(node.design?.url) && node.design?.nodeId);
    hasImage = !!cached || configured;
    stamp = cached ? `${cached.stamp}:${configured}` : `remote:${configured}`;
  }
  return { hasImage, imageAbsent: hasImage ? undefined : 'notIndexed', stamp };
}

/** A response-local view. Neither graph nodes nor cached core summaries are changed. */
export function imageView(index: GraphIndex, roots: Record<string, string>, ws: string, live?: ImageSource) {
  const states = new Map<string, ImageFact>();
  const fact = (node: GraphNode) => {
    let state = states.get(node.id);
    if (!state) {
      state = availability(node, roots, ws);
      if (live) {
        const current = live.index.byId.get(node.id);
        const now = current ? availability(current, live.roots, ws) : undefined;
        state = {
          hasImage: state.hasImage && !!now?.hasImage,
          imageAbsent: state.hasImage && now?.hasImage ? undefined : 'notIndexed',
          stamp: `${state.stamp}:${now?.stamp ?? 'missing-live-node'}`,
        };
      }
      states.set(node.id, state);
    }
    return state;
  };
  const view = <T extends { id?: string; nodeId?: string }>(row: T): T & Partial<Availability> => {
    const node = index.byId.get(row.nodeId ?? row.id ?? '');
    if (!node?.design || node.kind === 'flow' || node.kind === 'design') return row;
    const { hasImage, imageAbsent } = fact(node);
    return { ...row, hasImage, imageAbsent };
  };
  return Object.assign(view, {
    // Only the design nodes are statted. Never scan all graph nodes for each request.
    signature: () => JSON.stringify(nodesWithImages(index).map((node) => [node.id, fact(node).stamp])),
  });
}

type ImageGraph = ImageSource & {
  mtimeMs: number;
  data?: { nodes: GraphNode[]; [key: string]: unknown };
  nodes?: GraphNode[];
  edgesById: Map<string, unknown>;
  meta: object;
  sync?: number;
  metaKept?: boolean;
};

/** One served body per graph object (mtime/sync), invalidated by local image stat facts. */
export function imageGraphBody() {
  const bodies = new WeakMap<GraphIndex, { mtimeMs: number; signature: string; body: string }>();
  return (graph: ImageGraph, ws: string, live?: ImageSource): string => {
    const view = imageView(graph.index, graph.roots, ws, live);
    const signature = view.signature();
    const hit = bodies.get(graph.index);
    if (hit && hit.mtimeMs === graph.mtimeMs && hit.signature === signature) return hit.body;
    // A historical graph already holds nodes/edges: do not stringify it, parse it, then stringify it again.
    const data = graph.data ?? {
      nodes: graph.nodes ?? [],
      edges: [...graph.edgesById.values()],
      roots: graph.roots,
      meta: { ...graph.meta, asOf: { sync: graph.sync, metaKept: graph.metaKept } },
    };
    const body = JSON.stringify({ ...data, nodes: data.nodes.map((node) => view(node)) });
    bodies.set(graph.index, { mtimeMs: graph.mtimeMs, signature, body });
    return body;
  };
}

export function imageSummary(summary: JourneySummary, view: ReturnType<typeof imageView>): JourneySummary {
  return {
    ...summary,
    user: summary.user.map((screen) => view(screen)),
    segments: summary.segments.map((segment) =>
      segment.screen ? { ...segment, screen: view(segment.screen) } : segment,
    ),
  };
}
