import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildIndex,
  GraphStore,
  SnapshotDb,
  storylineDiff,
  storylineDiffDocument,
  storylineDiffLines,
  resolveCompareFrom,
  t,
  type CompareSide,
  type GraphNode,
  type GraphEdge,
} from '../dist/index.js';
import { compareFixture, gates } from './fixtures/storyline-compare.ts';

function edit(s: CompareSide, f: (nodes: GraphNode[], edges: GraphEdge[]) => void) {
  const nodes = [...s.index.byId.values()],
    edges = [...s.index.out.values()].flat();
  f(nodes, edges);
  return { ...s, index: buildIndex(nodes, edges) };
}
const contracts = (a: CompareSide, b: CompareSide) =>
  storylineDiff(a, b, 'drafts')!.deltas.filter((d) => d.kind === 'contract');
const publish = 'app::route::publishDraft';

test('a reached contract route wins over a code-only duplicate or another spec with the same operationId', () => {
  for (const status of ['code-only', 'spec-only'] as const) {
    const a = compareFixture('uncut', 1);
    const b = edit(compareFixture('uncut', 2), (nodes) =>
      nodes.push({
        ...structuredClone(nodes.find((n) => n.id === publish)!),
        id: 'app::other::publishDraft',
        contract: { status, spec: { path: 'other.yaml', operationId: 'publishDraft' } },
      }),
    );
    assert.deepEqual(contracts(a, b), []);
  }
});

test('whole-surface fallback uses the other side route id before a colliding operation key', () => {
  const a = compareFixture('uncut', 1);
  const b = edit(compareFixture('cap', 2), (nodes) =>
    nodes.push({
      ...structuredClone(nodes.find((n) => n.id === publish)!),
      id: 'app::other::publishDraft',
      contract: { status: 'code-only', spec: { path: 'other.yaml', operationId: 'publishDraft' } },
    }),
  );
  assert.deepEqual(contracts(a, b), []);
});

test('a real contract removal remains a removal when the later walk is cut', () => {
  const b = compareFixture('cap', 2);
  b.index.byId.get(publish)!.contract!.status = 'code-only';
  const diff = storylineDiff(compareFixture('uncut', 1), b, 'drafts')!;
  const d = diff.deltas.find((d) => d.kind === 'contract')!;
  assert.equal(d.change, 'removed');
  assert.equal(d.notCompared, undefined);
  const text = storylineDiffDocument(diff).changes.find((c) => c.delta?.kind === 'contract')!.delta!.text;
  assert.match(text, /taken off the contract.*walk.*cut/i);
  assert.doesNotMatch(text, /not compared/);
});

test('writer facts from the whole record retain a real removal beyond the cut', () => {
  function writer(s: CompareSide, keep: boolean) {
    return edit(s, (nodes, edges) => {
      const id = 'app::table::drafts';
      nodes.push({
        id,
        kind: 'table',
        name: 'drafts',
        tags: [],
        lifecycle: { field: 'status', transitions: keep ? [{ from: 'draft', to: 'published', by: publish }] : [] },
      });
      edges.push({ id: 'draft-write', kind: 'writes', from: publish, to: id });
    });
  }
  const diff = storylineDiff(
    writer(compareFixture('uncut', 1), true),
    writer(compareFixture('cap', 2), false),
    'drafts',
  )!;
  const d = diff.deltas.find((d) => d.kind === 'writer')!;
  assert.ok(d);
  assert.equal(d.notCompared, undefined);
  assert.match(
    storylineDiffDocument(diff).changes.find((c) => c.delta?.kind === 'writer')!.delta!.text,
    /lost a writer.*walk.*cut/i,
  );
});

for (const shape of ['gate', 'target', 'both', 'reworded'] as const)
  test(`unique moved gates pair when ${shape} moves, including several targets`, () => {
    function side(sync: number) {
      const s = gates(compareFixture('uncut', sync), [
        sync === 1 || shape === 'target' ? 'old/check.ts' : 'new/check.ts',
      ]);
      return edit(s, (nodes, edges) => {
        const gate = nodes.find((n) => n.kind === 'guard')!;
        if (sync === 2 && shape === 'reworded') gate.facets!.business!.label = 'Draft has approval';
        for (let i = 0; i < 5; i++) {
          const id = `app::${sync === 2 && (shape === 'target' || shape === 'both') ? 'new' : 'old'}/handlers.ts::handler${i}`;
          nodes.push({
            id,
            kind: 'function',
            name: `handler${i}`,
            tags: [],
            loc: { repo: 'app', path: id.split('::')[1]!, line: i + 1 },
          });
          edges.push({ id: `handler${i}`, kind: 'calls', from: publish, to: id });
          edges.push({ id: `check${i}`, kind: 'guards', from: gate.id, to: id });
        }
      });
    }
    const diff = storylineDiff(side(1), side(2), 'drafts')!;
    const ds = diff.deltas.filter((d) => d.kind === 'gate');
    const expected = shape === 'target' ? 10 : 12;
    assert.equal(ds.length, expected);
    assert.ok(
      ds.every((d) => d.correspondence),
      JSON.stringify(ds.map((d) => [d.subject.name, d.target?.name])),
    );
    assert.equal(storylineDiffLines(diff).filter((l) => / {2}moved/.test(l)).length, expected / 2);
    if (shape === 'reworded') assert.match(storylineDiffLines(diff).join('\n'), /moved and reworded/);
  });

test('one reaching flow confirms a gate removal despite a cut in another flow', () => {
  function extra(s: CompareSide) {
    return edit(s, (nodes, edges) => {
      nodes.push({
        id: 'app::flow::Publish directly',
        kind: 'flow',
        name: 'Publish directly',
        tags: [],
        design: { id: 'direct', status: 'both' },
      });
      edges.push({ id: 'direct-publish', kind: 'calls', from: 'app::flow::Publish directly', to: publish });
      edges.push({
        id: 'contains-direct',
        kind: 'contains',
        from: 'app::design::drafts',
        to: 'app::flow::Publish directly',
      });
      s.meta.journeys!.app!.storylines![0]!.journeys.push('Publish directly');
    });
  }
  const a = extra(gates(compareFixture('uncut', 1), ['checks/publish.ts']));
  const b = extra(compareFixture('cap', 2));
  const d = storylineDiff(a, b, 'drafts')!.deltas.find((d) => d.kind === 'gate')!;
  assert.equal(d.notCompared, undefined);
});

test('not-compared gate sentences are the same in the frozen document and viewer fields and do not fail a gate', () => {
  const diff = storylineDiff(
    gates(compareFixture('uncut', 1), ['checks/publish.ts']),
    gates(compareFixture('cap', 2), ['checks/publish.ts']),
    'drafts',
  )!;
  const d = diff.deltas.find((d) => d.kind === 'gate')!;
  const fill = (s: typeof d.sentence) =>
    Object.entries(s.args).reduce((text, [k, v]) => text.replaceAll(`{${k}}`, v), t(s.key, 'professional'));
  const doc = storylineDiffDocument(diff, { failOn: ['gate'] });
  assert.match(fill(d.sentence), /not compared/);
  assert.equal(fill(d.sentence), doc.changes[0]!.delta!.text);
  assert.equal(fill(d.biz), doc.changes[0]!.delta!.biz);
  assert.equal(doc.gate!.exit, 0);
});

test('a commit base selects an earlier sync, accepts a short sha and rejects ambiguous prefixes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'farsight-commit-base-'));
  const db = new SnapshotDb(join(dir, 'history.db'));
  try {
    const s = new GraphStore();
    db.write(s, { commit: 'abc1234' + 'a'.repeat(33) });
    db.write(s, { commit: 'abc1234' + 'a'.repeat(33) });
    const ctx = { head: 2, storyline: 'drafts' };
    assert.equal((resolveCompareFrom(db, 'commit:abc1234', ctx) as { sync: number }).sync, 1);
    db.write(s, { commit: 'abc1234' + 'b'.repeat(33) });
    assert.ok('error' in resolveCompareFrom(db, 'commit:abc1234', { ...ctx, head: 4 }));
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('date lookup reads only the snapshot row and names its UTC date basis', () => {
  const dir = mkdtempSync(join(tmpdir(), 'farsight-date-row-'));
  const db = new SnapshotDb(join(dir, 'history.db'));
  try {
    db.write(new GraphStore());
    db.read = () => {
      throw new Error('date resolution rebuilt the graph');
    };
    const ref = resolveCompareFrom(db, '2999-01-01', { head: 2, storyline: 'drafts' });
    assert.ok(!('error' in ref));
    const d = storylineDiff(compareFixture('uncut', 1), compareFixture('uncut', 2), 'drafts')!;
    d.from.fallback = ref.fallback;
    assert.match(storylineDiffLines(d).join('\n'), /UTC/);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a not-compared gate alone passes fail-on gate while a confirmed removal fails', () => {
  const a = gates(compareFixture('uncut', 1), ['checks/publish.ts']);
  const limited = storylineDiff(a, gates(compareFixture('cap', 2), ['checks/publish.ts']), 'drafts')!;
  assert.equal(storylineDiffDocument(limited, { failOn: ['gate'] }).gate!.exit, 0);
  const removed = storylineDiff(a, compareFixture('uncut', 2), 'drafts')!;
  assert.equal(storylineDiffDocument(removed, { failOn: ['gate'] }).gate!.exit, 1);
});

test('a whole-surface method/path fallback prefers a declared route over an unannotated duplicate', () => {
  const a = compareFixture('uncut', 1);
  delete a.index.byId.get(publish)!.contract!.spec!.operationId;
  const b = edit(compareFixture('cap', 2), (nodes, edges) => {
    const route = nodes.find((n) => n.id === publish)!;
    route.id = 'app::new::publishDraft';
    delete route.contract!.spec!.operationId;
    for (const e of edges) if (e.to === publish) e.to = route.id;
    nodes.unshift({ id: 'app::unannotated::publishDraft', kind: 'route', name: route.name, tags: [] });
  });
  assert.deepEqual(contracts(a, b), []);
});
