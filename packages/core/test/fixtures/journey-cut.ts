import type { GraphNode, GraphEdge } from '../../dist/index.js';

/** General graph shapes shared by the core and MCP cut-reporting regressions. */
export function cutFixture(kind: 'cap' | 'render' | 'wrapper' | 'uncut' | 'repeat') {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const add = (kind: GraphNode['kind'], name: string, extra: Partial<GraphNode> = {}) => {
    const id = `app::${kind}::${name}`;
    nodes.push({ id, kind, name, tags: [], ...extra });
    return id;
  };
  const link = (kind: GraphEdge['kind'], from: string, to: string, line = 1) => {
    edges.push({ id: `${kind}|${from}|${to}`, kind, from, to, meta: { line } });
  };
  const flow = add('flow', 'Manage drafts', { design: { id: 'drafts', status: 'both' } });
  const screen = add('page', 'Draft settings', {
    design: { id: 'settings', status: 'both', operations: ['saveDraft', 'publishDraft'] },
  });
  link('renders', flow, screen);
  const route = (op: string, summary: string) => add('route', op, {
    loc: { repo: 'app', path: 'server/routes.ts', line: 1 },
    contract: { status: 'both', apiId: 'app::api::drafts', summary, spec: { path: 'openapi.yaml', operationId: op } },
  });
  const save = route('saveDraft', 'Save draft');
  const publish = route('publishDraft', 'Publish draft');
  let parent = screen;
  if (kind === 'wrapper' || kind === 'render') {
    for (const name of ['DraftRoutePage', 'DraftPage', 'DraftSettings', ...(kind === 'render' ? ['PublishPanel', 'PublishButton'] : [])]) {
      const child = add('component', name);
      link('renders', parent, child);
      parent = child;
    }
  }
  if (kind === 'render') {
    // A real cut-warning control: these actions also exceed execution depth, so W2's
    // render-only exception cannot reserve them. Optional expansion still stops at the panel.
    for (let i = 0; i < 21; i++) {
      const child = add('function', `nestedAction${i}`);
      link('calls', parent, child); parent = child;
    }
  }
  link('http', parent, save);
  if (kind === 'cap') {
    // A wide early branch exhausts the unchanged default cap before a later screen.
    for (let n = 0; n < 1200; n++) link('calls', save, add('function', `work${n}`), n + 1);
    const later = add('page', 'Publish settings', {
      design: { id: 'publish', status: 'both', operations: ['publishDraft'] },
    });
    link('renders', flow, later, 2);
    link('http', later, publish);
    nodes.find((n) => n.id === screen)!.design!.operations = ['saveDraft'];
  } else link('http', parent, publish, 2);
  if (kind === 'repeat') {
    const shared = add('function', 'shared');
    for (let n = 0; n < 3; n++) edges.push({ id: `repeatCall${n}`, kind: 'calls', from: save, to: shared, meta: { line: n } });
  }
  return { nodes, edges, flow, screen, save, publish };
}

/** The same real cuts with all declared actions reached, plus a punctuation control. */
export function cutWarningFixture(kind: 'render-clear' | 'depth-clear' | 'cap-clear' | 'punctuation') {
  const f = cutFixture(kind === 'cap-clear' ? 'cap' : kind === 'depth-clear' ? 'uncut' : 'render');
  if (kind === 'render-clear') {
    for (const [n, to] of [f.save, f.publish].entries()) {
      f.edges.push({ id: `direct-action${n}`, kind: 'http', from: f.screen, to, meta: { line: n + 2 } });
    }
  } else if (kind === 'depth-clear') {
    let from = f.save;
    for (let n = 0; n < 21; n++) {
      const id = `app::function::nested${n}`;
      f.nodes.push({ id, kind: 'function', name: `nested${n}`, tags: [] });
      f.edges.push({ id: `nested${n}`, kind: 'calls', from, to: id });
      from = id;
    }
  } else if (kind === 'cap-clear') {
    for (const node of f.nodes) if (node.design) node.design.operations = [];
  } else {
    f.nodes.find((n) => n.id === f.flow)!.name = 'Manage drafts.';
    f.nodes.find((n) => n.id === f.screen)!.name = 'Draft settings.';
    f.nodes.find((n) => n.id === f.publish)!.contract!.summary = 'Permit signed-in access.';
  }
  return f;
}
