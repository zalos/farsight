import type { GraphNode, GraphEdge } from '../../dist/index.js';

export function fairFixture(width = 1250) {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const add = (kind: GraphNode['kind'], name: string, extra: Partial<GraphNode> = {}) => {
    const id = `app::${kind}::${name}`;
    nodes.push({ id, kind, name, tags: [], ...extra });
    return id;
  };
  let edgeId = 0;
  const link = (from: string, to: string, kind: GraphEdge['kind'] = 'calls', line = edges.length + 1, meta = {}) => {
    const edge: GraphEdge = { id: `edge${edgeId++}`, from, to, kind, meta: { line, ...meta } };
    edges.push(edge);
    return edge;
  };
  const flow = add('flow', 'Orders', { tags: ['entrypoint'] });
  const screen = (name: string, operations: string[]) => add('page', name, {
    design: { id: name, status: 'both', operations },
  });
  const route = (name: string) => add('route', name, {
    loc: { repo: 'app', path: 'routes.ts', line: 1 },
    contract: { status: 'both', apiId: 'app::api::orders', spec: { path: 'api.yaml', operationId: name } },
  });
  const a = screen('Review', ['reviewOrder']);
  const b = screen('Approve', ['approveOrder']);
  const review = route('reviewOrder');
  const approve = route('approveOrder');
  link(flow, a, 'renders', 1);
  link(flow, b, 'renders', 2);
  link(a, review, 'http');
  for (let i = 0; i < width; i++) link(review, add('function', `helper${i}`));
  link(b, approve, 'http');
  return { nodes, edges, add, link, flow, a, b, review, approve, screen, route };
}

/** An early occurrence cannot reach newWork at its depth; the later occurrence can. */
export function asymmetricFixture() {
  const f = fairFixture(0);
  const h = f.add('function', 'shared');
  const g = f.add('function', 'newWork');
  f.link(f.add('guard','requireShared'),h,'guards');
  let parent = f.review;
  for (let i = 0; i < 3; i++) { const n = f.add('function', `deep${i}`); f.link(parent, n); parent = n; }
  f.link(parent, h);
  f.link(f.approve, h);
  f.link(h, g);
  const extra = f.screen('Other', []);
  f.link(f.flow, extra, 'renders', 3);
  for (let i = 0; i < 1300; i++) f.link(extra, f.add('function', `wide${i}`));
  return { ...f, h, g };
}
