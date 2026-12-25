import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeyCutWarning, tourOf, tourLines } from '../dist/index.js';
import type { GraphNode, GraphEdge, JourneysMeta } from '../dist/index.js';
import { cutFixture } from './fixtures/journey-cut.ts';

function addRoute(nodes: GraphNode[], id: string, op: string, label = op) {
  const route: GraphNode = {
    id,
    kind: 'route',
    name: label,
    tags: [],
    loc: { repo: id.split('::')[0]!, path: 'routes.ts', line: 1 },
    contract: {
      status: 'both',
      apiId: 'app::api::drafts',
      summary: label,
      spec: { path: 'openapi.yaml', operationId: op },
    },
  };
  nodes.push(route);
  return route;
}
const link = (id: string, kind: GraphEdge['kind'], from: string, to: string, line = 1): GraphEdge => ({
  id,
  kind,
  from,
  to,
  meta: { line },
});

test('repeat-only walks are a negative control: no cut warning and no declared-not-reached claim', () => {
  const f = cutFixture('uncut');
  const shared = { id: 'app::function::shared', kind: 'function' as const, name: 'shared', tags: [] };
  f.nodes.push(shared);
  addRoute(f.nodes, 'app::route::drift', 'drift', 'Drift action');
  f.nodes.find((n) => n.id === f.screen)!.design!.operations!.push('drift');
  for (let n = 0; n < 3; n++) f.edges.push(link(`again${n}`, 'calls', f.save, shared.id, n));
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.ok(j.cutPoints.length && j.cutPoints.every((c) => c.reason === 'repeat'));
  assert.equal(j.declaredNotReached, undefined);
  assert.equal(journeyCutWarning(index, j), undefined);
  assert.deepEqual(tourOf(index, f.flow)!.notes, []);
});

test('a cut on screen A does not turn drift or an undeclared call on uncut screen B into a cut claim', () => {
  const f = cutFixture('render');
  const other: GraphNode = {
    id: 'app::page::Other',
    kind: 'page',
    name: 'Other screen',
    tags: [],
    design: { id: 'other', status: 'both', origin: 'manifest', operations: ['publishDraft'] },
  };
  f.nodes.push(other);
  f.edges.push(
    link('other-screen', 'renders', f.flow, other.id, 2),
    link('other-undeclared-call', 'http', other.id, f.save),
  );
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.ok(j.steps.some((s) => s.nodeId === f.save));
  assert.ok(j.declaredNotReached?.length);
  assert.ok(j.declaredNotReached!.every((a) => a.screenId === f.screen));
  const tour = tourOf(index, f.flow)!;
  assert.ok(tour.stops.find((s) => s.screen.id === f.screen)!.clauses.some((c) => c.role === 'warning'));
  assert.ok(tour.stops.find((s) => s.screen.id === other.id)!.clauses.every((c) => c.role !== 'warning'));
  assert.match(journeyCutWarning(index, j)!.text, /Draft settings.*Save draft/);
});

test('drift on a screen before the visit cap is not attributed to the later cap', () => {
  const f = cutFixture('cap');
  const first: GraphNode = {
    id: 'app::page::First',
    kind: 'page',
    name: 'First screen',
    tags: [],
    design: { id: 'first', status: 'both', origin: 'manifest', operations: ['publishDraft'] },
  };
  f.nodes.push(first);
  const unrelated = addRoute(f.nodes, 'app::route::unrelated', 'unrelated');
  f.edges.push(
    link('first-screen', 'renders', f.flow, first.id, 0),
    link('first-call', 'http', first.id, unrelated.id),
  );
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.equal(j.truncated, true);
  assert.ok(j.declaredNotReached!.every((a) => a.screenId !== first.id));
});

test('unresolved design operations are omitted rather than reported as not reached', () => {
  const f = cutFixture('render');
  for (const n of f.nodes) delete n.contract;
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.ok(j.cutPoints.some((c) => c.reason === 'render-depth'));
  assert.deepEqual(j.declaredNotReached, []);
  assert.equal(journeyCutWarning(index, j), undefined);
});

test('reached operation IDs win over a first matching route in another repository', () => {
  const f = cutFixture('render');
  const foreignSave = addRoute(f.nodes, 'other::route::save', 'saveDraft', 'Foreign save');
  const foreignPublish = addRoute(f.nodes, 'other::route::publish', 'publishDraft', 'Foreign publish');
  f.nodes.splice(f.nodes.indexOf(foreignSave), 1);
  f.nodes.splice(f.nodes.indexOf(foreignPublish), 1);
  f.nodes.unshift(foreignSave, foreignPublish);
  f.edges.push(link('direct-save', 'http', f.screen, f.save, 2));
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.deepEqual(j.declaredNotReached, [
    { screenId: f.screen, op: 'publishDraft', routeId: f.publish, label: 'Publish draft', reason: 'no-path' },
  ]);
});

test('a later screen reached by reservation does not inherit an earlier cut warning', () => {
  const f = cutFixture('cap');
  f.nodes.find((n) => n.name === 'Publish settings')!.design!.operations!.unshift('saveDraft');
  const index = buildIndex(f.nodes, f.edges);
  const warning = journeyCutWarning(index, journey(index, f.flow))!;
  assert.doesNotMatch(warning.text, /Publish settings/);
  assert.match(warning.text, /Draft settings: work/);
});

test('many cut names are bounded with a counted remainder and cannot push out the screen references', () => {
  const f = cutFixture('render');
  const cutIds = new Set(['app::component::PublishPanel']);
  for (let n = 0; n < 100; n++) {
    const id = `app::component::Panel${n}`;
    cutIds.add(id);
    f.nodes.push({ id, kind: 'component', name: `Panel${n}`, tags: [] });
    f.edges.push(link(`panel${n}`, 'renders', 'app::component::DraftSettings', id, n + 2));
  }
  const tour = tourOf(buildIndex(f.nodes, f.edges), f.flow)!;
  const stop = tour.stops.find((s) => s.screen.id === f.screen)!;
  const warning = stop.clauses.find((c) => c.role === 'warning')!;
  assert.ok(warning.text.length < 1500);
  assert.match(warning.text, /\+98 more/);
  assert.equal(warning.counted?.n, 98);
  assert.equal(warning.counted?.scope, 'journey.scopeHere');
  assert.equal(stop.clauses.at(-1), warning);
  assert.ok(stop.referenced.slice(0, 12).includes(f.screen));
  assert.ok(stop.referenced.every((id) => !cutIds.has(id)));
});

test('a later journey with only shared screens still has its own warning in a visible stop', () => {
  const f = cutFixture('render');
  const oldFlow = f.flow;
  f.flow = 'app::flow::drafts';
  f.nodes.find((n) => n.id === oldFlow)!.id = f.flow;
  for (const e of f.edges) if (e.from === oldFlow) e.from = f.flow;
  const second: GraphNode = {
    id: 'app::flow::later',
    kind: 'flow',
    name: 'Later drafts',
    tags: [],
    design: { id: 'later', status: 'both', origin: 'manifest' },
  };
  const design: GraphNode = { id: 'app::design::screens.json', kind: 'design', name: 'Draft screens', tags: [] };
  f.nodes.push(second, design);
  f.edges.push(link('second-screen', 'renders', second.id, f.screen));
  for (const id of [f.flow, second.id, f.screen]) f.edges.push(link(`contains-${id}`, 'contains', design.id, id));
  const meta: JourneysMeta = {
    personas: [],
    groups: [],
    flows: {},
    notes: [],
    storylines: [
      { id: 'draft-story', name: 'Draft story', declared: true, from: 'screens.json', journeys: ['drafts', 'later'] },
    ],
  };
  const tour = tourOf(buildIndex(f.nodes, f.edges), 'draft-story', { metas: { app: meta } })!;
  assert.ok(tour);
  assert.ok(tour.stops.some((s) => s.clauses.some((c) => c.role === 'warning' && c.text.includes('Later drafts'))));
  assert.equal(tour.stops.filter((s) => s.kind === 'screen').length, 2);
  const later = tour.stops.find((s) => s.journey.id === second.id)!;
  assert.equal(later.shownAt, 1);
  assert.ok(later.clauses.some((c) => c.role === 'warning' && c.text.includes('Later drafts')));
});

test('route-element render accounting can reach the visit cap without changing the cap', () => {
  const f = cutFixture('wrapper');
  for (let n = 0; n < 1194; n++) {
    const id = `app::function::work${n}`;
    f.nodes.push({ id, kind: 'function', name: `work${n}`, tags: [] });
    f.edges.push(link(`work${n}`, 'calls', f.save, id, n + 1));
  }
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.equal(j.steps.length, 1200);
  assert.equal(j.truncated, true);
  assert.ok(j.steps.some((s) => s.nodeId === f.publish));
  assert.ok(j.cutPoints.some((c) => c.reason === 'steps' && c.nodeId.includes('work')));
  assert.deepEqual(j.declaredNotReached, []);
});

test('render-depth cuts omit no target already on the path or walked later from another screen', () => {
  const f = cutFixture('render');
  f.edges = f.edges.filter((e) => !(e.from === 'app::component::PublishButton' && e.to.endsWith('nestedAction0')));
  f.edges.push(
    link('direct-save', 'http', 'app::component::PublishButton', f.save),
    link('direct-publish', 'http', 'app::component::PublishButton', f.publish),
  );
  const later: GraphNode = { id: 'app::page::Later', kind: 'page', name: 'Later', tags: [] };
  f.nodes.push(later);
  f.edges.push(
    link('back-render', 'renders', 'app::component::DraftSettings', 'app::component::DraftRoutePage', 2),
    link('later-screen', 'renders', f.flow, later.id, 2),
    link('later-panel', 'renders', later.id, 'app::component::PublishPanel'),
  );
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.ok(j.steps.some((s) => s.nodeId === f.publish));
  assert.deepEqual(j.cutPoints, []);
  assert.equal(j.declaredNotReached, undefined);
});

test('ambiguous unresolved operations are not assigned an arbitrary route', () => {
  const f = cutFixture('render');
  addRoute(f.nodes, 'app::route::duplicate', 'publishDraft', 'Another publish');
  const j = journey(buildIndex(f.nodes, f.edges), f.flow);
  assert.deepEqual(
    j.declaredNotReached?.map((a) => a.op),
    ['saveDraft'],
  );
});

test('a real cut warning excludes repeat places on another screen', () => {
  const f = cutFixture('render');
  const other: GraphNode = { id: 'app::page::Other', kind: 'page', name: 'Other screen', tags: [] };
  const shared: GraphNode = { id: 'app::function::again', kind: 'function', name: 'again', tags: [] };
  f.nodes.push(other, shared);
  f.edges.push(link('other-screen', 'renders', f.flow, other.id, 2));
  for (let n = 0; n < 3; n++) f.edges.push(link(`again${n}`, 'calls', other.id, shared.id, n));
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow);
  assert.ok(j.cutPoints.some((c) => c.reason === 'repeat'));
  assert.doesNotMatch(journeyCutWarning(index, j)!.text, /again|repeat limit/);
});

test('long names and many missing actions have a bounded warning with a counted remainder', () => {
  const f = cutFixture('render');
  for (const n of f.nodes) n.name += ' long'.repeat(1000);
  for (let n = 0; n < 20; n++) {
    const op = `operation${n}`;
    addRoute(f.nodes, `app::route::${op}`, op, 'Action'.repeat(1000));
    f.nodes.find((node) => node.id === f.screen)!.design!.operations!.push(op);
  }
  const index = buildIndex(f.nodes, f.edges);
  const c = journeyCutWarning(index, journey(index, f.flow))!;
  assert.ok(c.text.length < 1500, `warning length ${c.text.length}`);
  assert.ok(c.biz.length < 1500);
  assert.equal(c.counted?.n, 19);
  assert.match(c.text, /\+19 more/);
});

test('a reserved later screen has its actions and no inherited visit-limit warning', () => {
  const f = cutFixture('cap');
  const tour = tourOf(buildIndex(f.nodes, f.edges), f.flow)!;
  const stop = tour.stops.find((s) => s.screen.name === 'Publish settings');
  assert.ok(stop);
  assert.ok(tour.stops.filter((s) => s.kind === 'screen').every((s) => s.screen.of === 2));
  assert.ok(tour.stops.filter((s) => s.kind === 'screen').every((s) => /of 2$/.test(s.sub.text)));
  assert.ok(stop.clauses.some((c) => c.cites.includes(f.publish)));
  assert.ok(stop.clauses.every((c) => c.role !== 'warning'));
  assert.equal(tourLines(tour).filter((line) => /The walk for/.test(line)).length, 1);
});

test('a very small cap names the omitted actions on each reserved screen', () => {
  const f = cutFixture('uncut');
  const later: GraphNode = {
    id: 'app::page::Later',
    kind: 'page',
    name: 'Later screen',
    tags: [],
    design: { id: 'later', status: 'both', operations: ['saveDraft'] },
  };
  f.nodes.push(later);
  f.edges.push(link('later-screen', 'renders', f.flow, later.id, 2), link('later-save', 'http', later.id, f.save));
  const index = buildIndex(f.nodes, f.edges);
  const j = journey(index, f.flow, { maxSteps: 4 });
  assert.deepEqual(
    j.declaredNotReached?.map((a) => [a.screenId, a.op]),
    [
      [f.screen, 'publishDraft'],
      [later.id, 'saveDraft'],
    ],
  );
  assert.match(journeyCutWarning(index, j, f.screen)!.text, /Draft settings: Publish draft/);
  assert.match(journeyCutWarning(index, j, later.id)!.text, /Later screen: Save draft/);
});

test('a cap before many screens also bounds the warning citations to its displayed names', () => {
  const f = cutFixture('cap');
  for (let n = 0; n < 100; n++) {
    const id = `app::page::Later${n}`;
    f.nodes.push({
      id,
      kind: 'page',
      name: `Later ${n}`,
      tags: [],
      design: { id: `later${n}`, status: 'both', operations: ['publishDraft'] },
    });
    f.edges.push(link(`later-screen${n}`, 'renders', f.flow, id, n + 3));
  }
  const index = buildIndex(f.nodes, f.edges);
  const warning = journeyCutWarning(index, journey(index, f.flow))!;
  assert.ok(warning.text.length < 1500);
  assert.ok(warning.cites.length <= 5);
  assert.equal(warning.counted?.n, 102);
});
