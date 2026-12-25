import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as core from '../dist/index.js';
import type { GraphNode, GraphEdge } from '../dist/index.js';
import { validate } from './validate.ts';

const node = (name: string): GraphNode => ({ id: `orders::${name}`, name, kind: 'function', tags: [] });
const nodes = ['save', 'registry', 'caller', 'wrapper', 'handler', 'unused'].map(node);
const edge = (from: string, to: string, kind: GraphEdge['kind']): GraphEdge => ({
  id: `${kind}:${from}:${to}`,
  from: `orders::${from}`,
  to: `orders::${to}`,
  kind,
  resolution: { status: 'resolved', technique: 'same-file', confidence: 'HIGH' },
});
const edges = [
  edge('registry', 'save', 'references'),
  edge('caller', 'save', 'calls'),
  edge('wrapper', 'registry', 'calls'),
  edge('registry', 'handler', 'references'),
];
const index = core.buildIndex(nodes, edges);
const schema = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../schemas/${name}-v1.schema.json`, import.meta.url), 'utf8'));

test('impact lists references separately, without following them or counting them as callers', () => {
  const report = core.impactOf(index, 'orders::save', { hops: 3 });
  assert.deepEqual(
    report.hops.flatMap((h) => h.nodes.map((n) => n.name)),
    ['caller'],
  );
  assert.deepEqual(
    report.references?.map((r) => r.name),
    ['registry'],
  );
  assert.deepEqual(
    core
      .impact(index, 'orders::save')
      .nodes.map((n) => n.name)
      .sort(),
    ['caller', 'save'],
  );
  assert.deepEqual(
    core.trace(index, ['orders::handler']).nodes.map((n) => n.name),
    ['handler'],
  );
  assert.deepEqual(
    core.journey(index, 'orders::registry').steps.map((s) => s.nodeId),
    ['orders::registry'],
  );
});

test('a referenced function with no direct call says so through the shared core wording', () => {
  assert.equal(typeof core.functionUseLine, 'function');
  assert.equal(core.functionUseLine(index, 'orders::handler'), 'referenced, no direct caller');
  assert.equal(core.functionUseLine(index, 'orders::unused'), 'no caller');
  assert.equal(core.functionUseLine(index, 'orders::save'), 'has a direct caller');
});

test('a graph with references keeps every frozen v1 impact and diff document valid', () => {
  const report = core.impactOf(index, 'orders::save', { hops: 3 });
  const identity = {
    sync: 1,
    source_commit: 'fixture',
    source_digest: {},
    farsight: 'fixture',
    generated_at: '2026-12-25T00:00:00.000Z',
  };
  const doc = core.impactTestsV1(index, [{ report, from: 'node' }], identity);
  assert.deepEqual(validate(doc, schema('farsight-impact-tests')), []);
  assert.ok(!JSON.stringify(doc).includes('references'));
  const base = { repo: 'orders', nodes, edges, meta: { files: 1 } };
  const head = {
    ...base,
    edges: edges.map((e) =>
      e.kind === 'references' ? { ...e, resolution: { ...e.resolution!, confidence: 'LOW' as const } } : e,
    ),
  };
  const before = new core.GraphStore();
  const after = new core.GraphStore();
  before.addFragment(base);
  after.addFragment(head);
  const diff = core.diffGraphs(before, after);
  assert.deepEqual(diff.changes, []);
  assert.deepEqual(validate(diff, schema('farsight-diff')), []);
});

test('the frozen matrix and affected contracts also accept graphs containing references', () => {
  const identity = { source_digest: {}, farsight: 'fixture', generated_at: '2026-12-25T00:00:00.000Z' };
  const matrix = core.testsMatrixV1(index, core.testsSurface(index, null), identity);
  assert.deepEqual(validate(matrix, schema('farsight-tests-matrix')), []);
  const affected = core.affectedRange(index, {
    repo: 'orders',
    range: { kind: 'commits', from: 'before', to: 'after' },
    commits: [],
    files: [],
    identity,
  });
  assert.deepEqual(validate(affected, schema('farsight-affected')), []);
  assert.ok(!JSON.stringify(matrix).includes('"references"'));
  assert.ok(!JSON.stringify(affected).includes('"references"'));
});

test('review 2: an execution entry prevents the no-caller claim, even without a calls edge', () => {
  for (const kind of ['renders', 'http', 'consumes'] as const) {
    const i = core.buildIndex(nodes, [edge('registry', 'handler', kind)]);
    assert.doesNotMatch(core.functionUseLine(i, 'orders::handler')!, /no (direct )?caller/);
  }
});
test('review 9: reference evidence names the use site, not the writer declaration', () => {
  const source = { ...node('registry'), loc: { repo: 'orders', path: 'registry.ts', line: 1 } };
  const report = core.impactOf(
    core.buildIndex([source, node('handler')], [{ ...edge('registry', 'handler', 'references'), meta: { line: 4 } }]),
    'orders::handler',
  );
  assert.equal(report.references?.[0]?.via.loc?.line, 4);
});
test('review 11: added and removed references stay outside diff v1; a real seed stays outside reference-only reach', () => {
  const source = { ...node('handler'), loc: { repo: 'orders', path: 'handler.ts', line: 1 } };
  const ns = [source, node('registry'), node('wrapper')];
  const refs = [edge('registry', 'handler', 'references')];
  for (const [before, after] of [
    [[], refs],
    [refs, []],
  ]) {
    const a = new core.GraphStore(),
      b = new core.GraphStore();
    a.addFragment({ repo: 'orders', nodes: ns, edges: before, meta: { files: 1 } });
    b.addFragment({ repo: 'orders', nodes: ns, edges: after, meta: { files: 1 } });
    const diff = core.diffGraphs(a, b);
    assert.deepEqual(diff.changes, []);
    assert.deepEqual(validate(diff, schema('farsight-diff')), []);
    assert.ok(!JSON.stringify(diff).includes('"references"'));
  }
  const affected = core.affectedRange(core.buildIndex(ns, [...refs, edge('wrapper', 'registry', 'calls')]), {
    repo: 'orders',
    range: { kind: 'commits', from: 'before', to: 'after' },
    commits: [],
    files: [{ path: 'handler.ts', ranges: [[1, 1]] }],
    identity: { source_digest: {}, farsight: 'fixture', generated_at: '2026-12-25T00:00:00.000Z' },
  });
  assert.ok(JSON.stringify(affected).includes('orders::handler'));
  assert.ok(!JSON.stringify(affected).includes('orders::registry'));
  assert.ok(!JSON.stringify(affected).includes('"references"'));
  assert.deepEqual(validate(affected, schema('farsight-affected')), []);
});
