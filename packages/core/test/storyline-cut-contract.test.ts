import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildIndex,
  GraphStore,
  SnapshotDb,
  storylineDiff,
  storylineDiffDocument,
  storylineDiffLines,
  compareSideOf,
  resolveCompareFrom,
} from '../dist/index.js';
import { compareFixture, gates } from './fixtures/storyline-compare.ts';
import { validate } from './validate.ts';

const schema = JSON.parse(
  readFileSync(new URL('../../../schemas/farsight-diff-v1.schema.json', import.meta.url), 'utf8'),
);

test('a contract beyond one walk cut is read from the whole API and not reported removed', () => {
  const diff = storylineDiff(compareFixture('uncut', 1), compareFixture('cap', 2), 'drafts')!;
  assert.ok(diff);
  assert.deepEqual(
    diff.deltas.filter((d) => d.kind === 'contract'),
    [],
  );
  assert.equal(diff.to.walk?.cut, true);
  assert.ok(diff.to.walk?.operationsNotReached.some((o) => o.id.endsWith('publishDraft')));
  assert.match(storylineDiffLines(diff).join('\n'), /not compared.*publishDraft|publishDraft.*not compared/);
  assert.deepEqual(validate(storylineDiffDocument(diff), schema), []);
});

test('a real contract change beyond a cut keeps its fact and names the walk limit', () => {
  const b = compareFixture('cap', 2);
  b.index.byId.get('app::route::publishDraft')!.contract!.status = 'spec-only';
  const diff = storylineDiff(compareFixture('uncut', 1), b, 'drafts')!;
  const delta = diff.deltas.find((d) => d.kind === 'contract')!;
  assert.equal(delta.change, 'changed');
  assert.equal(delta.notCompared, undefined);
  assert.equal(delta.called, undefined);
  assert.equal(
    storylineDiffDocument(diff).changes.find((c) => c.kind === 'storyline_contract')?.delta?.notCompared,
    undefined,
  );
  assert.match(storylineDiffDocument(diff).changes[0]!.delta!.text, /declared and no longer served.*walk.*cut/i);
  assert.deepEqual(validate(storylineDiffDocument(diff), schema), []);
});

test('a real contract removal inside both walks still reports without a cut mark', () => {
  const b = compareFixture('uncut', 2);
  b.index.byId.get('app::route::publishDraft')!.contract!.status = 'code-only';
  const diff = storylineDiff(compareFixture('uncut', 1), b, 'drafts')!;
  assert.equal(diff.deltas.find((d) => d.kind === 'contract')?.change, 'removed');
  assert.ok(diff.deltas.every((d) => !d.notCompared));
  assert.ok(!diff.to.walk?.cut);
});

test('walk and correspondence fields are optional; existing required properties and enums stay frozen', () => {
  assert.deepEqual(schema.$defs.compareEnd.required, ['sync']);
  for (const key of ['walk', 'fallback']) assert.ok(schema.$defs.compareEnd.properties[key]);
  for (const key of ['notCompared', 'walkLimited', 'correspondence']) {
    assert.ok(schema.$defs.delta.properties[key]);
    assert.ok(!schema.$defs.delta.required.includes(key));
  }
  assert.deepEqual(schema.$defs.delta.properties.change.enum, ['added', 'removed', 'changed']);
});

test('one uniquely matching moved gate is one line, with the JSON removed and added pair retained', () => {
  const a = gates(compareFixture('uncut', 1), ['old/check.ts']);
  const b = gates(compareFixture('uncut', 2), ['new/check.ts']);
  const diff = storylineDiff(a, b, 'drafts')!;
  const pair = diff.deltas.filter((d) => d.kind === 'gate');
  assert.deepEqual(pair.map((d) => d.change).sort(), ['added', 'removed']);
  assert.ok(pair.every((d) => d.correspondence?.node === pair.find((p) => p !== d)?.subject.id));
  for (const biz of [false, true]) {
    const lines = storylineDiffLines(diff, { biz }).filter((l) => /moved/.test(l));
    assert.equal(lines.length, 1);
  }
  const doc = storylineDiffDocument(diff);
  assert.equal(doc.changes.filter((c) => c.delta?.correspondence).length, 2);
  assert.deepEqual(validate(doc, schema), []);
});

test('ambiguous moved gates have no correspondence', () => {
  const diff = storylineDiff(
    gates(compareFixture('uncut', 1), ['old/one.ts', 'old/two.ts']),
    gates(compareFixture('uncut', 2), ['new/one.ts', 'new/two.ts']),
    'drafts',
  )!;
  assert.equal(diff.deltas.filter((d) => d.kind === 'gate').length, 4);
  assert.ok(diff.deltas.every((d) => !d.correspondence));
});

test('a changed gate target has no moved correspondence', () => {
  const diff = storylineDiff(
    gates(compareFixture('uncut', 1), ['old/check.ts']),
    gates(compareFixture('uncut', 2), ['new/check.ts'], 'saveDraft'),
    'drafts',
  )!;
  assert.ok(diff.deltas.every((d) => !d.correspondence));
});

test('a gate past a cut is not described as a confirmed removal', () => {
  const a = gates(compareFixture('uncut', 1), ['checks/publish.ts']);
  const b = gates(compareFixture('cap', 2), ['checks/publish.ts']);
  const diff = storylineDiff(a, b, 'drafts')!;
  const gate = diff.deltas.find((d) => d.kind === 'gate')!;
  assert.equal(gate.notCompared, true);
  assert.match(storylineDiffLines(diff).join('\n'), /not compared/);
  assert.doesNotMatch(storylineDiffLines(diff).join('\n'), /lost a gate|no longer guards/);
});

test('an unrelated depth cut cannot mark an action removed from the flow as not compared', () => {
  const a = gates(compareFixture('uncut', 1), ['checks/publish.ts']);
  const b = compareFixture('uncut', 2);
  const nodes = [...b.index.byId.values()];
  const edges = [...b.index.out.values()]
    .flat()
    .filter((e) => e.kind !== 'http' || e.to !== 'app::route::publishDraft');
  let parent = 'app::route::saveDraft';
  for (let i = 0; i < 24; i++) {
    const id = `app::function::nested${i}`;
    nodes.push({ id, kind: 'function', name: `nested${i}`, tags: [] });
    edges.push({ id, kind: 'calls', from: parent, to: id });
    parent = id;
  }
  b.index = buildIndex(nodes, edges);
  const diff = storylineDiff(a, b, 'drafts')!;
  assert.equal(diff.to.walk?.cut, true);
  assert.deepEqual(diff.to.walk?.operationsNotReached, []);
  assert.ok(diff.deltas.every((d) => !d.notCompared));
});

test('a date fallback names its chosen sync; an exact date is silent and a stored commit resolves', () => {
  const dir = mkdtempSync(join(tmpdir(), 'farsight-compare-date-'));
  const db = new SnapshotDb(join(dir, 'history.db'));
  try {
    const side = compareFixture('uncut', 1);
    const store = new GraphStore();
    store.addFragment({
      repo: 'app',
      nodes: [...side.index.byId.values()],
      edges: [...side.index.out.values()].flat(),
    });
    store.meta.journeys = side.meta.journeys;
    const one = db.write(store, { commit: 'a'.repeat(40) });
    const ctx = { head: 2, storyline: 'drafts' };
    const fallback = resolveCompareFrom(db, '2999-01-01', ctx);
    assert.ok(!('error' in fallback));
    assert.equal(fallback.fallback?.sync, one.sync);
    const exact = resolveCompareFrom(db, one.at.slice(0, 10), ctx);
    assert.ok(!('error' in exact));
    assert.equal(exact.fallback, undefined);
    const a = compareSideOf(db, one.sync, fallback);
    const diff = storylineDiff(a, { ...side, end: { sync: 2 } }, 'drafts')!;
    assert.match(storylineDiffLines(diff).join('\n'), /2999-01-01.*sync 1/);
    const quiet = storylineDiff(compareSideOf(db, one.sync, exact), side, 'drafts')!;
    assert.doesNotMatch(storylineDiffLines(quiet).join('\n'), /fell back|No snapshot/);
    assert.deepEqual(resolveCompareFrom(db, `commit:${'a'.repeat(40)}`, ctx), {
      sync: one.sync,
      how: 'commit',
      label: 'a'.repeat(40),
    });
    assert.deepEqual(validate(storylineDiffDocument(diff), schema), []);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
