import { buildIndex, type GraphNode, type GraphEdge } from '../../dist/index.js';

export function requestFixture({ server = false, host = false, external = false, mixed = false } = {}) {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const add = (kind: GraphNode['kind'], name: string) => {
    const id = `app::${kind}::${name}`;
    nodes.push({ id, kind, name, tags: [], loc: { repo: 'app', path: 'app.ts', line: 1 } });
    return id;
  };
  const link = (kind: GraphEdge['kind'], from: string, to: string, line = 1) =>
    edges.push({ id: String(edges.length), kind, from, to, meta: { line } });
  const flow = add('flow', 'Send orders');
  const screen = add('page', 'Order desk');
  const client = add('function', 'sendOrder');
  link('renders', flow, screen);
  link('calls', screen, client);
  let caller = client;
  if (server) {
    const route = add('route', 'POST /orders');
    caller = add('function', 'handleOrder');
    link('http', client, route);
    link('calls', route, caller);
  }
  const unknown = add('unknown', host ? 'GET :param/v1/pay' : 'GET /api/items?:query');
  link('http', caller, unknown, 2);
  link('http', caller, unknown, 3); // two occurrences, one destination
  if (mixed) link('http', caller, add('unknown', host ? 'GET /api/items' : 'GET :param/v1/pay'), 4);
  if (external) link('http', caller, add('external', 'Acme ERP'), 5);
  return { nodes, edges, index: buildIndex(nodes, edges), flow, screen, caller, unknown };
}
