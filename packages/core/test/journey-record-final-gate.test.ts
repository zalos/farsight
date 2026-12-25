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
