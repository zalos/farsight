import { buildIndex, type GraphNode, type GraphEdge } from '../../dist/index.js';

export function gateListFixture(count = 6, context = true) {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const add = (kind: GraphNode['kind'], name: string, path: string, extra: Partial<GraphNode> = {}) => {
    const id = `app::${path}::${name}`;
    nodes.push({ id, kind, name, tags: [], loc: { repo: 'app', path, line: 1 }, ...extra });
    return id;
  };
  const link = (kind: GraphEdge['kind'], from: string, to: string, line = 1, meta = {}) =>
    edges.push({ id: `${kind}:${from}:${to}`, kind, from, to, meta: { line, ...meta } });
  const flow = add('flow', 'Send orders', 'flow', { design: { id: 'send-orders', status: 'both' } });
  const screen = add('page', 'Order desk', 'screen', { design: { id: 'desk', status: 'both' } });
  const client = add('function', 'sendOrder', 'client.ts', { facets: { business: { label: 'Send an order' } } });
  const route = add('route', 'POST /orders/:id/send', 'route');
  const handler = add('function', 'sendOrder', 'handler.ts');
  const helper = add('function', 'checkOrder', 'service.ts');
  const table = add('table', 'orders', 'schema.ts', { lifecycle: { field: 'status', statuses: ['draft', 'sent'], transitions: [{ to: 'sent', by: handler, from: 'draft' }], provenance: [] } });
  link('renders', flow, screen);
  link('calls', screen, client, 10);
  link('http', client, route);
  link('calls', route, handler);
  link('calls', handler, helper);
  link('writes', handler, table, 2);
  const guards: string[] = [];
  for (let i = 0; i < count; i++) {
    const path = `checks/check${i}.ts`;
    const guard = add('rule', 'requireReady', path, { precondition: {
      record: 'orders', table, field: 'status', requires: ['draft'], kind: 'state', else: 'throw', via: 'guard-clause',
      path, line: 1, class: 'record-state', tier: 'business', words: 'Order is ready', wordsFrom: 'business', action: handler, relation: 'own',
    } });
    guards.push(guard);
    link('validates', guard, helper);
  }
  let unrelated: string | undefined;
  if (context) {
    const container = add('function', 'getServices', 'container.ts');
    const shared = add('function', 'makeAccounts', 'accounts.ts');
    unrelated = add('guard', 'requireActive: Account is active', 'checks/account.ts');
    link('calls', screen, container, 1);
    link('calls', container, shared);
    link('guards', unrelated, shared);
  }
  return { nodes, edges, index: buildIndex(nodes, edges), flow, screen, route, handler, helper, guards, unrelated };
}
