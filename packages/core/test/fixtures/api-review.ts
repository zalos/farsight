import { buildIndex, type GraphNode, type GraphEdge, type GateTier, type OpenApiDoc } from '../../dist/index.js';

export function apiReviewFixture(tier: GateTier = 'technical', depth?: number) {
  const nodes: GraphNode[] = [
    { id: 'app::route::POST /orders', kind: 'route', name: 'POST /orders', tags: [], loc: { repo: 'app', path: 'routes.ts', line: 1 } },
    { id: 'app::handler', kind: 'function', name: 'createOrder', tags: [], loc: { repo: 'app', path: 'handler.ts', line: 1 } },
    { id: 'app::guard', kind: 'guard', name: 'requireRequestLimit', tags: [], gateTier: { tier, from: 'config' }, loc: { repo: 'app', path: 'guard.ts', line: 1 } },
  ];
  const edges: GraphEdge[] = [
    { id: 'handler', kind: 'calls', from: nodes[0]!.id, to: nodes[1]!.id },
    { id: 'guard', kind: 'guards', from: nodes[2]!.id, to: nodes[0]!.id },
  ];
  const doc: OpenApiDoc = {
    openapi: '3.1.0', components: { securitySchemes: { bearer: { type: 'http' } } },
    paths: { '/orders': { post: { responses: {} } } },
  };
  if (depth !== undefined) {
    doc.paths!['/orders']!.post = { requestBody: { required: true, content: { 'application/json': { schema: { type: 'object' } } } } };
    let parent = nodes[1]!.id;
    for (let i = 1; i <= depth; i++) {
      const id = `app::helper${i}`;
      nodes.push({ id, kind: 'function', name: `readOrder${i}`, tags: [], loc: { repo: 'app', path: 'reader.ts', line: i } });
      edges.push({ id, kind: 'calls', from: parent, to: id });
      parent = id;
    }
    nodes.push({ id: 'app::schema', kind: 'rule', name: 'OrderBody', tags: [], loc: { repo: 'app', path: 'schema.ts', line: 1 } });
    edges.push({ id: 'body', kind: 'validates', from: 'app::schema', to: parent });
  }
  return { nodes, edges, doc, source: { repo: 'app', path: 'api.json' }, index: buildIndex(nodes, edges) };
}
