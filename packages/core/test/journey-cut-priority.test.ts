import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeyCutWarning } from '../dist/index.js';
import { cutFixture } from './fixtures/journey-cut.ts';

function manyDepthCutsThenVisitLimit(capOnFirstScreen: boolean) {
  const f = cutFixture('render');
  f.nodes.find((n) => n.id === f.screen)!.design!.operations = [];
  const nested = 'app::component::DraftSettings';
  for (let n = 0; n < 23; n++) {
    const id = `app::component::Decoration${n}`;
    f.nodes.push({ id, kind: 'component', name: `Decoration${n}`, tags: [] });
    f.edges.push({ id: `decoration${n}`, kind: 'renders', from: nested, to: id });
  }
  const later = 'app::page::Review drafts';
  f.nodes.push({ id: later, kind: 'page', name: 'Review drafts', tags: [] });
  f.edges.push({ id: 'review-screen', kind: 'renders', from: f.flow, to: later, meta: { line: 2 } });
  for (let n = 0; n < 1200; n++) {
    const id = `app::function::work${n}`;
    f.nodes.push({ id, kind: 'function', name: `work${n}`, tags: [] });
    f.edges.push({ id: `work${n}`, kind: 'calls', from: capOnFirstScreen ? nested : later, to: id });
  }
  return { ...f, nested, later };
}

test('the visit-limit reason stays visible after many render-depth cuts on the same screen', (t) => {
  const f = manyDepthCutsThenVisitLimit(true);
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.equal(j.truncated, true);
  assert.deepEqual(j.declaredNotReached, []);
  assert.equal(j.cutPoints.filter((c) => c.reason === 'render-depth').length, 24);
  const cap = j.cutPoints.find((c) => c.reason === 'steps')!;
  assert.equal(j.steps.find((s) => s.order === cap.parentStep)!.nodeId, f.nested);
  const warning = journeyCutWarning(index, j, f.screen)!;
  t.diagnostic(warning.text);
  t.diagnostic(warning.biz);
  assert.match(warning.text, /visit limit/);
  assert.match(warning.biz, /walk limit/);
});

test('a depth-only screen stays silent when a later screen reaches the visit limit', () => {
  const f = manyDepthCutsThenVisitLimit(false);
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.equal(j.truncated, true);
  assert.deepEqual(j.declaredNotReached, []);
  assert.equal(j.cutPoints.filter((c) => c.reason === 'render-depth').length, 24);
  assert.equal(journeyCutWarning(index, j, f.screen), undefined);
  assert.match(journeyCutWarning(index, j, f.later)!.text, /visit limit/);
});
