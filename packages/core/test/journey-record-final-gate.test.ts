import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeyLifecycles, type GraphNode } from '../dist/index.js';
import { recordFixture } from './fixtures/journey-record.ts';

const own = (f: ReturnType<typeof recordFixture>, entry = f.flow) => {
  const index = buildIndex(f.nodes, f.edges);
  return journeyLifecycles(index, journey(index, entry.id))
    .filter((r) => r.journeyRecord.own)
    .map((r) => r.nodeId);
};
test('shared hub actions own a record only for the journey that names that record', () => {
  const f = recordFixture();
  f.flow.name = 'Sign in';
  const flags: GraphNode = { id: 'orders::flow::flags', name: 'Manage flags', kind: 'flow', tags: [] };
  const retry: GraphNode = { id: 'orders::flow::retry', name: 'Retry a failed order', kind: 'flow', tags: [] };
  f.nodes.push(flags, retry);
  for (const flow of [f.flow, flags, retry]) {
    const page: GraphNode = { id: flow.id + '::own', kind: 'page', name: 'Own page', tags: [] };
    f.nodes.push(page);
    f.edges.push({ id: page.id, kind: 'renders', from: flow.id, to: page.id });
  }
  for (const flow of [flags, retry]) f.edges.push({ id: flow.id, kind: 'renders', from: flow.id, to: f.screen.id });
  assert.deepEqual(own(f), []);
  assert.deepEqual(own(f, flags), []);
  assert.deepEqual(own(f, retry), [f.orders.id]);
  const control = recordFixture({ generic: true });
  assert.deepEqual(own(control), [control.orders.id], 'an exclusive screen needs no naming guess');
});

test('technical record and writer marks require the journey to name the record', () => {
  for (const mark of ['record tag', 'writer tag', 'record group', 'writer group']) {
    const f = recordFixture({ generic: true });
    const node = mark.startsWith('record') ? f.orders : f.writer;
    if (mark.endsWith('tag')) node.tags.push('plumbing');
    else node.group = 'Technical';
    assert.deepEqual(own(f), [], mark);
    f.flow.name = 'Approve orders';
    assert.deepEqual(own(f), [f.orders.id], `${mark}: explicit record journey remains readable`);
  }
});

test('identity-guard-only writes are technical while a direct action write remains a domain write', () => {
  const f = recordFixture({ generic: true });
  f.writer.kind = 'guard';
  f.writer.name = 'requireSession';
  assert.deepEqual(own(f), []);
  f.flow.name = 'Approve orders';
  assert.deepEqual(own(f), [f.orders.id]);
  const control = recordFixture({ generic: true });
  control.writer.kind = 'guard';
  control.writer.name = 'approveOrder';
  assert.deepEqual(own(control), [control.orders.id]);
});

test('a journey consisting entirely of shared screens keeps its declared domain record', () => {
  const f = recordFixture({ generic: true });
  const other: GraphNode = { id: 'orders::flow::other', kind: 'flow', name: 'Other work', tags: [] };
  f.nodes.push(other);
  f.edges.push({ id: 'shared-only', kind: 'renders', from: other.id, to: f.screen.id });
  assert.deepEqual(own(f), [f.orders.id]);
});

test('the least-shared screens decide even when no screen is exclusive', () => {
  const f = recordFixture({ generic: true });
  const hub: GraphNode = {
    id: 'orders::page::hub',
    kind: 'page',
    name: 'Home',
    tags: [],
    design: { id: 'hub', status: 'both', operations: ['retryOutbox'] },
  };
  f.nodes.push(hub);
  f.edges = f.edges.filter((e) => !(e.from === f.screen.id && e.to === f.auxiliary.id));
  f.edges.push(
    { id: 'hub-root', kind: 'renders', from: f.flow.id, to: hub.id },
    { id: 'hub-retry', kind: 'http', from: hub.id, to: f.auxiliary.id },
  );
  for (let i = 0; i < 4; i++) {
    const flow: GraphNode = { id: `orders::flow::shared${i}`, kind: 'flow', name: 'Other work', tags: [] };
    f.nodes.push(flow);
    f.edges.push({ id: `hub${i}`, kind: 'renders', from: flow.id, to: hub.id });
    if (i < 2) f.edges.push({ id: `own${i}`, kind: 'renders', from: flow.id, to: f.screen.id });
  }
  assert.deepEqual(own(f), [f.orders.id]);
});

test('a record moved by fewer journeys decides the order before a common side-effect record', () => {
  const f = recordFixture({ generic: true });
  f.route.name = 'POST /work';
  f.route.contract!.spec!.operationId = 'doWork';
  f.screen.design!.operations = ['doWork'];
  f.orders.name = 'queue_rows';
  f.edges.find((e) => e.from === f.handler.id && e.to === f.writer.id)!.meta = { line: 10 };
  const domain: GraphNode = {
    id: 'orders::table::domain',
    kind: 'table',
    name: 'domain_rows',
    tags: [],
    lifecycle: { field: 'status', statuses: ['A', 'B'], transitions: [{ to: 'B', by: f.handler.id }], provenance: [] },
  };
  const domainWriter: GraphNode = {
    id: 'orders::function::domainWriter',
    kind: 'function',
    name: 'writeDomain',
    tags: [],
  };
  domain.lifecycle!.transitions[0]!.by = domainWriter.id;
  f.nodes.push(domain, domainWriter);
  f.edges.push(
    { id: 'domain-call', kind: 'calls', from: f.handler.id, to: domainWriter.id, meta: { line: 40 } },
    { id: 'domain', kind: 'writes', from: domainWriter.id, to: domain.id },
  );
  for (let i = 0; i < 3; i++) {
    const flow: GraphNode = { id: `orders::flow::work${i}`, kind: 'flow', name: 'Other work', tags: [] };
    const page: GraphNode = {
      id: `orders::page::work${i}`,
      kind: 'page',
      name: 'Other page',
      tags: [],
      design: { id: `work${i}`, status: 'both', operations: [`commonWrite${i}`] },
    };
    const route: GraphNode = {
      id: `orders::route::work${i}`,
      kind: 'route',
      name: `POST /work${i}`,
      tags: [],
      contract: { status: 'both', spec: { path: 'work.yaml', operationId: `commonWrite${i}` } },
    };
    f.nodes.push(flow, page, route);
    f.edges.push(
      { id: `render${i}`, kind: 'renders', from: flow.id, to: page.id },
      { id: `http${i}`, kind: 'http', from: page.id, to: route.id },
      { id: `call${i}`, kind: 'calls', from: route.id, to: f.writer.id },
    );
  }
  const index = buildIndex(f.nodes, f.edges);
  const selected = journeyLifecycles(index, journey(index, f.flow.id))
    .filter((r) => r.journeyRecord.own)
    .sort((a, b) => (a.journeyRecord.order ?? 0) - (b.journeyRecord.order ?? 0));
  assert.deepEqual(
    selected.map((r) => r.nodeId),
    [domain.id, f.orders.id],
  );
});

test('an action name cannot discard other records moved by the journey', () => {
  const f = recordFixture({ generic: true });
  f.orders.name = 'queue_rows';
  f.route.name = 'POST /queue-rows/retry';
  f.route.contract!.spec!.operationId = 'retryQueueRows';
  f.route.contract!.summary = 'Retry queue rows';
  f.screen.design!.operations = ['retryQueueRows'];
  const extra = ['payments', 'settlements', 'entries'].map((name) => ({
    id: `orders::table::${name}`,
    kind: 'table' as const,
    name,
    tags: [],
    lifecycle: { field: 'status', statuses: ['A', 'B'], transitions: [{ to: 'B', by: f.handler.id }], provenance: [] },
  }));
  f.nodes.push(...extra);
  for (const table of extra) f.edges.push({ id: table.id, kind: 'writes', from: f.handler.id, to: table.id });
  assert.deepEqual(new Set(own(f)), new Set([f.orders.id, ...extra.map((n) => n.id)]));
  f.flow.name = 'Review settlements';
  assert.deepEqual(own(f), [extra[1]!.id], 'the journey name still selects');
});
