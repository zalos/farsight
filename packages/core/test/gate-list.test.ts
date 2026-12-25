import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIndex,
  journey,
  journeySummary,
  screensFor,
  ask,
  askLines,
  tourOf,
  tourLines,
  countedProblems,
  applyRouteGuards,
  gateListText,
  foldPreconditions,
  type ActionPreconditionPlace,
  readiness,
  type JourneyTree,
} from '../dist/index.js';
import { gateListFixture } from './fixtures/gate-list.ts';
import { fairFixture } from './fixtures/fair-walk.ts';

test('an action groups identical gate words and keeps the six distinct places with a Counted', () => {
  const f = gateListFixture();
  const sum = journeySummary(f.index, journey(f.index, f.flow), screensFor(f.index, f.flow));
  const p = sum.segments[0]!.moments[0]!.preconditions!;
  assert.equal(p.preconditions.length, 1);
  assert.equal(p.preconditions[0]?.words, 'Order is ready');
  assert.equal(p.preconditions[0]?.placesCounted?.n, 6);
  assert.equal(p.preconditions[0]?.places?.length, 6);
  assert.equal(p.counted.n, 1);
  assert.deepEqual(countedProblems(p.counted), []);
  assert.deepEqual(countedProblems(p.preconditions[0]!.placesCounted!), []);
  assert.ok(!p.preconditions.some((g) => g.id === f.unrelated || g.places?.some((s) => s.id === f.unrelated)));
});

test('ask lists one check with its place count, and no check from the dependency-container context', () => {
  const f = gateListFixture();
  const answer = ask(f.index, 'What guards send an order?');
  const rows = answer.sections.find((s) => s.key === 'ask.sec.gates')!.rows;
  assert.equal(rows.length, 1);
  assert.match(askLines(answer).join('\n'), /6 places/);
  assert.match(askLines(answer, { business: true }).join('\n'), /6 places/);
  assert.doesNotMatch(askLines(answer).join('\n'), /Account is active/);
  assert.equal(answer.lead.find((c) => c.counted)?.counted?.n, 1);
});

test('tour hand-offs print a repeated check once with its places', () => {
  const f = gateListFixture();
  const tour = tourOf(f.index, f.flow)!;
  const handoff = tour.stops.find((s) => s.kind === 'handoff')!;
  assert.equal(handoff.clauses.filter((c) => c.role === 'need').length, 1);
  for (const business of [false, true]) {
    const text = tourLines(tour, { business }).join('\n');
    assert.match(text, /6 places/);
    assert.doesNotMatch(text, /Account is active/);
  }
});

test('same-named checks in different files keep two rows when their words differ', () => {
  const f = gateListFixture(2, false);
  f.nodes.find((n) => n.id === f.guards[1])!.precondition!.words = 'Order has a delivery address';
  const index = buildIndex(f.nodes, f.edges);
  const sum = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow));
  assert.equal(sum.segments[0]?.moments[0]?.preconditions?.preconditions.length, 2);
  assert.equal(sum.segments[0]?.counted?.gates.n, 1, 'canonical name count is unchanged');
  assert.equal(sum.counted?.gates.n, 1, 'canonical name count is unchanged');
});

test('a helper actually called by the action retains its gate', () => {
  const f = gateListFixture(1, false);
  const sum = journeySummary(f.index, journey(f.index, f.route), []);
  const p = sum.segments[0]?.moments[0]?.preconditions;
  assert.ok(p);
  assert.ok(p.preconditions.some((g) => g.id === f.guards[0]));
  assert.equal(p.counted.n, 1);
});

test('gates on a setup root or deferred work are outside the action path', () => {
  for (const flag of ['setup', 'deferred'] as const) {
    const f = gateListFixture(1, false);
    const edge = f.edges.find((e) => e.from === f.handler && e.to === f.helper)!;
    edge.meta = flag === 'setup' ? { origin: 'setup' } : { deferred: true };
    const index = buildIndex(f.nodes, f.edges);
    const sum = journeySummary(index, journey(index, f.route), []);
    assert.ok(
      sum.segments
        .flatMap((s) => s.moments)
        .every((m) => !m.preconditions?.preconditions.some((p) => p.id === f.guards[0])),
    );
  }
});

test('a case reaching a non-leading gate place remains in screen coverage', () => {
  const f = gateListFixture(6, false);
  f.nodes.push({
    id: 'app::test::last-place',
    kind: 'test',
    name: 'checks the last implementation',
    tags: [],
    loc: { repo: 'app', path: 'test/order.test.ts', line: 1 },
    test: { level: 'unit', runner: 'node', suite: [], file: 'test/order.test.ts' },
  });
  f.edges.push({
    id: 'covers-last',
    kind: 'covers',
    from: 'app::test::last-place',
    to: f.guards[5]!,
    meta: { evidence: 'declared' },
  });
  const index = buildIndex(f.nodes, f.edges);
  const sum = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow));
  assert.equal(sum.coverage?.segments[0]?.counts.tests.unit, 1);
});

test('a helper really called by the client action before its API call retains its check', () => {
  const f = gateListFixture(1, false);
  const client = f.nodes.find((n) => n.loc?.path === 'client.ts')!;
  f.nodes.push({
    id: 'app::client-check',
    kind: 'function',
    name: 'checkAddress',
    tags: [],
    loc: { repo: 'app', path: 'client-check.ts', line: 1 },
  });
  f.nodes.push({
    id: 'app::client-guard',
    kind: 'guard',
    name: 'requireAddress: A delivery address is provided',
    tags: [],
    loc: { repo: 'app', path: 'client-check.ts', line: 2 },
  });
  f.edges.push({ id: 'client-check', kind: 'calls', from: client.id, to: 'app::client-check', meta: { line: 0 } });
  f.edges.push({ id: 'client-guard', kind: 'guards', from: 'app::client-guard', to: 'app::client-check' });
  const index = buildIndex(f.nodes, f.edges);
  const sum = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow));
  assert.ok(sum.segments[0]?.moments[0]?.preconditions?.preconditions.some((p) => p.id === 'app::client-guard'));
});

test('the guard requirement wins over business descriptions and folds without changing its words', () => {
  const f = gateListFixture(2, false);
  for (const [i, id] of f.guards.entries()) {
    const n = f.nodes.find((n) => n.id === id)!;
    delete n.precondition;
    n.kind = 'guard';
    n.name = 'requireReady: Order is ready';
    n.facets = {
      business: { label: `Readiness implementation ${i}`, description: `Checks readiness differently ${i}.` },
    };
    f.edges.find((e) => e.from === id)!.kind = 'guards';
  }
  const index = buildIndex(f.nodes, f.edges);
  const p = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow)).segments[0]!.moments[0]!
    .preconditions!.preconditions;
  assert.equal(p.length, 1);
  assert.equal(p[0]!.words, 'Order is ready');
  assert.match(tourLines(tourOf(index, f.flow)!).join('\n'), /Order is ready \(2 places\)/);
});

test('what guards a record lists its writers and their checks; a handler retains route middleware', () => {
  const f = gateListFixture(1, false);
  f.nodes.push({
    id: 'app::auth',
    kind: 'guard',
    name: 'requireAuth: Signed-in access',
    tags: [],
    loc: { repo: 'app', path: 'auth.ts', line: 4 },
  });
  f.edges.push({ id: 'auth-route', kind: 'guards', from: 'app::auth', to: f.route });
  const index = buildIndex(f.nodes, f.edges);
  const table = askLines(ask(index, 'What guards orders?')).join('\n');
  assert.match(table, /sendOrder|Send.*order|POST.*orders/);
  assert.match(table, /Order is ready/);
  assert.match(table, /Signed-in access/);
  assert.doesNotMatch(table, /No check/);
  const handler = askLines(ask(index, `What guards ${f.handler}?`)).join('\n');
  assert.match(handler, /Signed-in access/);
});

test('segment words remain precondition words only and setup gates remain available to other consumers', () => {
  const f = gateListFixture(1, false);
  const n = f.nodes.find((n) => n.id === f.guards[0])!;
  delete n.precondition;
  n.kind = 'guard';
  n.name = 'requireReady: Order is ready';
  f.edges.find((e) => e.from === n.id)!.kind = 'guards';
  f.edges.find((e) => e.from === f.handler && e.to === f.helper)!.meta = { origin: 'setup' };
  const index = buildIndex(f.nodes, f.edges);
  const s = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow));
  assert.equal(s.segments[0]!.gates.length, 1);
  assert.equal(s.segments[0]!.gates[0]!.words, undefined);
  assert.equal(s.segments[0]!.gates[0]!.listWords, 'Order is ready');
  assert.equal(s.segments[0]!.moments[0]!.preconditions!.preconditions.length, 0);
});

test('equal words do not merge different records, fields, requirements, or tiers', () => {
  for (const change of ['record', 'field', 'requires', 'tier'] as const) {
    const f = gateListFixture(2, false);
    const p = f.nodes.find((n) => n.id === f.guards[1])!.precondition!;
    if (change === 'requires') p.requires = ['approved'];
    else if (change === 'tier') {
      p.tier = 'technical';
      f.nodes.find((n) => n.id === f.guards[1])!.gateTier = { tier: 'technical', from: 'config' };
    } else p[change] = 'another';
    const index = buildIndex(f.nodes, f.edges);
    const s = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow));
    assert.equal(s.segments[0]!.moments[0]!.preconditions!.preconditions.length, 2, change);
  }
});

test('a group keeps the core verdict and counts reached and unreached places', () => {
  const f = gateListFixture(6, false);
  let index = buildIndex(f.nodes, f.edges);
  let a = ask(index, 'What guards send an order?');
  const text = askLines(a).join('\n');
  assert.match(text, /no test is known to reach it/i);
  assert.match(text, /0 of 6 places reached/);
  f.nodes.push({
    id: 'app::case',
    kind: 'test',
    name: 'checks first gate',
    tags: [],
    loc: { repo: 'app', path: 'order.test.ts', line: 1 },
    test: { level: 'unit', runner: 'node', suite: [], file: 'order.test.ts' },
  });
  f.edges.push({
    id: 'case-covers',
    kind: 'covers',
    from: 'app::case',
    to: f.guards[0]!,
    meta: { evidence: 'static' },
  });
  index = buildIndex(f.nodes, f.edges);
  a = ask(index, 'What guards send an order?');
  assert.match(askLines(a).join('\n'), /1 of 6 places reached/);
  const p = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow)).segments[0]!.moments[0]!
    .preconditions!.preconditions[0]!;
  assert.deepEqual(countedProblems(p.reachedPlaces!), []);
  assert.equal(
    p.reachedPlaces!.breakdown!.reduce((n, p) => n + p.n, 0),
    1,
  );
});

test('role guards are excluded from also checked even when they are a non-leading place', () => {
  const f = gateListFixture(2, false);
  for (const id of f.guards) {
    const n = f.nodes.find((n) => n.id === id)!;
    delete n.precondition;
    n.kind = 'guard';
    n.name = id === f.guards[0] ? 'checkReadiness: Review access' : 'requireRole: Review access';
    n.gateTier = 'business';
    f.edges.find((e) => e.from === id)!.kind = 'guards';
  }
  f.edges.find((e) => e.from === f.guards[1])!.meta = { requires: 'reviewer' };
  const index = buildIndex(f.nodes, f.edges);
  const a = ask(index, 'Who may send an order?');
  const also = a.sections.find((s) => s.key === 'ask.sec.alsoChecked');
  assert.ok(!also?.rows.some((r) => r.cites.includes(f.guards[1]!)));
});

test('a sole object handler callback runs on the action path; an unrelated later callback does not', () => {
  const f = gateListFixture(1, false);
  f.nodes.find((n) => n.id === f.handler)!.snippet =
    'export const sendOrder = wrap({ handler: async () => checkOrder() });';
  f.edges.find((e) => e.from === f.handler && e.to === f.helper)!.meta = { deferred: true };
  const index = buildIndex(f.nodes, f.edges);
  const p = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow)).segments[0]!.moments[0]!
    .preconditions!.preconditions;
  assert.ok(p.some((p) => p.id === f.guards[0]));
});

test('an untagged service container called by the handler does not add the services checks', () => {
  const f = gateListFixture(1, true);
  const container = f.nodes.find((n) => n.name === 'getServices')!;
  f.edges.find((e) => e.from === f.screen && e.to === container.id)!.from = f.handler;
  const index = buildIndex(f.nodes, f.edges);
  const a = askLines(ask(index, 'What guards send an order?')).join('\n');
  assert.match(a, /Order is ready/);
  assert.doesNotMatch(a, /Account is active/);
});

test('readiness keeps every differently named source gate even when the printed words fold', () => {
  const f = gateListFixture(2, false);
  for (const [i, id] of f.guards.entries()) f.nodes.find((n) => n.id === id)!.name = `requireReady${i}`;
  f.nodes.push({
    id: 'app::first-case',
    kind: 'test',
    name: 'checks first gate',
    tags: [],
    loc: { repo: 'app', path: 'first.test.ts', line: 1 },
    test: { level: 'unit', runner: 'node', suite: [], file: 'first.test.ts' },
  });
  f.edges.push({
    id: 'first-case-covers',
    kind: 'covers',
    from: 'app::first-case',
    to: f.guards[0]!,
    meta: { evidence: 'static' },
  });
  const index = buildIndex(f.nodes, f.edges);
  const tree = {
    storylines: [
      {
        id: 'orders',
        name: 'Orders',
        repo: 'app',
        branches: [],
        journeys: [
          {
            nodeId: f.flow,
            id: 'send-orders',
            name: 'Send orders',
            repo: 'app',
            built: 1,
            total: 1,
            status: 'both',
            screens: [],
            docs: [],
            operations: [],
          },
        ],
      },
    ],
  } as unknown as JourneyTree;
  const r = readiness(index, tree, 'orders')!;
  assert.equal(r.rows[0]!.gates.n, 2);
  assert.equal(r.rows[0]!.gates.unreached.length, 1);
  assert.equal(r.rules.length, 2);
});

test('the sole handler body keeps checks in its directly called helper subtree', () => {
  const f = gateListFixture(1, false);
  f.nodes.find((n) => n.id === f.handler)!.snippet =
    'export const sendOrder = wrap({ handler: async () => checkOrder() });';
  f.edges.find((e) => e.from === f.handler && e.to === f.helper)!.meta = { deferred: true };
  f.nodes.push({
    id: 'app::deep-check',
    kind: 'function',
    name: 'checkDraft',
    tags: [],
    loc: { repo: 'app', path: 'draft.ts', line: 1 },
  });
  f.edges.push({ id: 'deep-call', kind: 'calls', from: f.helper, to: 'app::deep-check' });
  f.edges.find((e) => e.from === f.guards[0])!.to = 'app::deep-check';
  const index = buildIndex(f.nodes, f.edges);
  const text = askLines(ask(index, 'What guards send an order?')).join('\n');
  assert.match(text, /Order is ready/);
});

test('an unrun declaration keeps its declared word and does not credit a reached place', () => {
  const f = gateListFixture(2, false);
  f.nodes.push({
    id: 'app::declared-case',
    kind: 'test',
    name: 'declares the first gate',
    tags: [],
    loc: { repo: 'app', path: 'declared.test.ts', line: 1 },
    test: { level: 'unit', runner: 'node', suite: [], file: 'declared.test.ts' },
  });
  f.edges.push({
    id: 'declared-covers',
    kind: 'covers',
    from: 'app::declared-case',
    to: f.guards[0]!,
    meta: { evidence: 'declared' },
  });
  const index = buildIndex(f.nodes, f.edges);
  const p = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow)).segments[0]!.moments[0]!
    .preconditions!.preconditions[0]!;
  assert.equal(p.verdict!.word.cls, 'declared');
  assert.equal(p.reachedPlaces!.n, 0);
});

test('equal sets of required values retain their values when folded despite different order', () => {
  const f = gateListFixture(2, false);
  f.nodes.find((n) => n.id === f.guards[0])!.precondition!.requires = ['draft', 'approved'];
  f.nodes.find((n) => n.id === f.guards[1])!.precondition!.requires = ['approved', 'draft'];
  const index = buildIndex(f.nodes, f.edges);
  const p = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow)).segments[0]!.moments[0]!
    .preconditions!.preconditions;
  assert.equal(p.length, 1);
  assert.deepEqual(p[0]!.requires, ['draft', 'approved']);
});

test('two requirements at different places of one gate remain two Ask rows', () => {
  const f = gateListFixture(1, false);
  f.nodes.push({
    id: 'app::second-helper',
    kind: 'function',
    name: 'checkSecondOrder',
    tags: [],
    loc: { repo: 'app', path: 'second.ts', line: 1 },
  });
  f.edges.push({ id: 'second-call', kind: 'calls', from: f.handler, to: 'app::second-helper' });
  f.edges.push({
    id: 'second-guard',
    kind: 'validates',
    from: f.guards[0]!,
    to: 'app::second-helper',
    meta: { requires: 'approver' },
  });
  f.edges.find((e) => e.from === f.guards[0] && e.to === f.helper)!.meta = { requires: 'reviewer' };
  const index = buildIndex(f.nodes, f.edges);
  const a = ask(index, 'What guards send an order?');
  assert.equal(a.sections.find((s) => s.key === 'ask.sec.gates')!.rows.length, 2);
});

test('the screen requirement sentence prints places only while verdict rows keep reach evidence', () => {
  const f = gateListFixture(6, false);
  const tour = tourOf(f.index, f.flow)!;
  const sentence = tour.stops.find((s) => s.kind === 'screen')!.clauses.find((c) => c.role === 'needs')!;
  for (const text of [sentence.text, sentence.biz]) {
    assert.match(text, /Order is ready \(6 places\)/);
    assert.doesNotMatch(text, /places reached/);
  }
  const verdict = tour.stops.find((s) => s.kind === 'handoff')!.clauses.find((c) => c.role === 'need')!;
  assert.match(verdict.text, /0 of 6 places reached/);
  assert.ok(verdict.evidence);
});

for (const declared of [true, false])
  test(`${declared ? 'config-declared' : 'unlocated'} gates omit the empty at phrase in both registers`, () => {
    const f = gateListFixture(1, false);
    const gate = f.nodes.find((n) => n.id === f.guards[0])!;
    const oldId = gate.id;
    gate.id = 'app::guard::ready';
    gate.name = 'requireReady: Order is ready';
    gate.kind = 'guard';
    gate.tags = declared ? ['declared'] : [];
    delete gate.precondition;
    delete gate.loc;
    f.edges.find((e) => e.from === oldId)!.from = gate.id;
    f.edges.find((e) => e.from === gate.id)!.kind = 'guards';
    const a = ask(buildIndex(f.nodes, f.edges), 'What guards send an order?');
    const row = a.sections.find((s) => s.key === 'ask.sec.gates')!.rows[0]!;
    for (const text of [row.text, row.biz]) {
      assert.match(text, /Order is ready.*a gate/);
      assert.doesNotMatch(text, /\bat\s*$/);
    }
    gate.loc = { repo: 'app', path: 'checks/ready.ts', line: 7 };
    const located = ask(buildIndex(f.nodes, f.edges), 'What guards send an order?');
    assert.match(located.sections.find((s) => s.key === 'ask.sec.gates')!.rows[0]!.text, /at checks\/ready.ts:7/);
  });

test('per-occurrence mirrored handler gates and the requirement fold retain exactly one source place', () => {
  const f = fairFixture(0);
  const handler = f.add('function', 'handleOrder', { loc: { repo: 'app', path: 'handler.ts', line: 1 } });
  const guard = f.add('guard', 'requireReady: Order is ready', {
    loc: { repo: 'app', path: 'checks/ready.ts', line: 1 },
  });
  f.link(f.review, handler);
  f.link(f.approve, handler);
  f.link(guard, handler, 'guards');
  f.link(guard, f.approve, 'guards', 1, { via: 'handler', handler });
  for (let i = 0; i < 50; i++) f.link(f.review, f.add('function', `optional${i}`));
  for (const maxSteps of [6, 7]) {
    const index = buildIndex(f.nodes, f.edges);
    const walk = journey(index, f.flow, { maxSteps });
    const sum = journeySummary(index, walk, screensFor(index, f.flow));
    const approve = sum.segments.find((s) => s.screen?.id === f.b)!;
    assert.ok(approve);
    const requirements = approve.moments.flatMap((m) => m.preconditions?.preconditions ?? []);
    assert.equal(requirements.length, 1, `cap ${maxSteps}: one printed requirement`);
    assert.equal(requirements[0]!.words, 'Order is ready');
    assert.equal(requirements[0]!.placesCounted!.n, 1, `cap ${maxSteps}: mirror is not a second place`);
    assert.deepEqual(
      requirements[0]!.places!.map((p) => [p.id, p.target]),
      [[guard, maxSteps === 6 ? f.approve : handler]],
    );
    const route = walk.steps.find((s) => s.nodeId === f.approve)!;
    assert.equal(
      route.gates.some((g) => g.id === guard),
      maxSteps === 6,
      'keep the mirror only when this occurrence omitted its handler',
    );
  }
});

test('role lists stay visibly distinct and the component table guard keeps its authored phrase', () => {
  for (const equal of [false, true]) {
    const f = gateListFixture(0, false);
    const generic = 'The operator holds one of the roles this action accepts';
    const client = f.nodes.find((n) => n.loc?.path === 'client.ts')!;
    const component = 'app::component::order-actions';
    const other = 'app::component::other-actions';
    const role = 'app::guard::requireRole';
    const table = 'app::guard::allowRolesFor';
    f.nodes.push({
      id: component,
      kind: 'component',
      name: 'OrderActions',
      tags: [],
      loc: { repo: 'app', path: 'OrderActions.tsx', line: 1 },
    });
    f.nodes.push({
      id: other,
      kind: 'component',
      name: 'OtherActions',
      tags: [],
      loc: { repo: 'app', path: 'OtherActions.tsx', line: 1 },
    });
    f.nodes.push({
      id: role,
      kind: 'guard',
      name: `requireRole: ${generic}.`,
      tags: [],
      gateTier: { tier: 'policy', from: 'annotation' },
      facets: { business: { description: 'Only an operator holding the action role.' } },
    });
    f.nodes.push({
      id: table,
      kind: 'guard',
      name: 'allowRolesFor: order action roles',
      tags: ['auth'],
      facets: { business: { description: 'Checks the action role table.' } },
    });
    f.edges.find((e) => e.from === f.screen && e.to === client.id)!.from = component;
    f.edges.push({ id: 'own-component', kind: 'renders', from: f.screen, to: component });
    f.edges.push({ id: 'other-component', kind: 'renders', from: f.screen, to: other });
    f.edges.push({
      id: 'role-first',
      kind: 'guards',
      from: role,
      to: f.handler,
      meta: { requires: 'a, b, c', requiresFrom: 'LIST.check', requiresVia: 'LIST.check' },
    });
    f.edges.push({
      id: 'role-second',
      kind: 'guards',
      from: role,
      to: f.helper,
      meta: { requires: equal ? 'a, b, c' : 'a, b', requiresFrom: 'LIST.check', requiresVia: 'LIST.check' },
    });
    for (const target of [component, other])
      f.edges.push({
        id: `table-${target}`,
        kind: 'guards',
        from: table,
        to: target,
        meta: { requires: '', requiresUnread: true },
        resolution: { status: 'resolved', technique: 'annotation-scan', confidence: 'HIGH' },
      });
    const index = buildIndex(f.nodes, f.edges);
    const p = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow)).segments[0]!.moments[0]!
      .preconditions!.preconditions;
    const r = p.filter((p) => p.id === role);
    assert.equal(r.length, equal ? 1 : 2);
    assert.equal(p.find((p) => p.id === table)!.words, 'order action roles');
    assert.equal(p.find((p) => p.id === table)!.placesCounted!.n, 1, 'a sibling component is not this action path');
    if (equal) assert.equal(r[0]!.placesCounted!.n, 2);
    for (const business of [false, true]) {
      const labels = p.map((p) => gateListText({ ...p, placesCounted: undefined, reachedPlaces: undefined }, business));
      assert.equal(new Set(labels).size, p.length);
      assert.ok(labels.includes('order action roles'));
      if (!equal) {
        assert.ok(labels.some((s) => s.includes('(a, b, c)')));
        assert.ok(labels.some((s) => s.includes('(a, b)')));
      }
    }
  }
});

test('equal requirement words with different tiers have distinct visible list labels', () => {
  const f = gateListFixture(2, false);
  f.nodes.find((n) => n.id === f.guards[1])!.gateTier = { tier: 'policy', from: 'config' };
  const index = buildIndex(f.nodes, f.edges);
  const p = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow)).segments[0]!.moments[0]!
    .preconditions!.preconditions;
  for (const business of [false, true]) {
    const labels = p.map((p) => gateListText({ ...p, placesCounted: undefined, reachedPlaces: undefined }, business));
    assert.equal(new Set(labels).size, p.length);
  }
});

test('a generated requirement list has unique printed labels in both registers and retains all places', () => {
  const places: ActionPreconditionPlace[] = [];
  for (let i = 0; i < 60; i++)
    places.push({
      id: `app::guard::generated${i}`,
      target: `app::action::generated${i}`,
      words: 'The order is ready',
      wordsFrom: 'guard',
      class: 'authorisation',
      tier: ['business', 'policy', 'technical'][i % 3] as 'business' | 'policy' | 'technical',
      record: i % 2 ? 'orders' : 'accounts',
      field: i % 4 ? 'status' : 'active',
      requires: [i % 5 ? 'draft' : 'approved'],
      role: i % 2 ? 'app.approver' : 'app.reviewer',
    });
  const rows = foldPreconditions(places, 'count.scope.action');
  assert.equal(rows.flatMap((p) => p.places!).length, places.length);
  for (const business of [false, true]) {
    const labels = rows.map((p) =>
      gateListText({ ...p, placesCounted: undefined, reachedPlaces: undefined }, business),
    );
    assert.equal(new Set(labels).size, rows.length);
  }
});

test('the action keeps its own component gate without inheriting page container gates', () => {
  const f = gateListFixture(1, true);
  const client = f.nodes.find((n) => n.loc?.path === 'client.ts')!;
  const component = 'app::component::send-order';
  const guard = 'app::guard::component-access';
  f.nodes.push({
    id: component,
    kind: 'component',
    name: 'SendOrderAction',
    tags: [],
    loc: { repo: 'app', path: 'SendOrderAction.tsx', line: 1 },
  });
  f.nodes.push({
    id: guard,
    kind: 'guard',
    name: 'requireAccess: Order actions are allowed',
    tags: [],
    loc: { repo: 'app', path: 'component-access.ts', line: 1 },
  });
  f.edges.find((e) => e.from === f.screen && e.to === client.id)!.from = component;
  f.edges.push({ id: 'render-action', kind: 'renders', from: f.screen, to: component });
  f.edges.push({ id: 'guard-action-component', kind: 'guards', from: guard, to: component });
  const index = buildIndex(f.nodes, f.edges);
  const sum = journeySummary(index, journey(index, f.flow), screensFor(index, f.flow));
  assert.equal(sum.segments[0]!.moments[0]!.component?.id, component);
  const p = sum.segments[0]!.moments[0]!.preconditions!.preconditions;
  assert.ok(p.some((p) => p.id === guard));
  assert.ok(!p.some((p) => p.id === f.unrelated));
});

test('indistinguishable display details merge their places without claiming one roles or status values', () => {
  for (const values of [false, true]) {
    const rows: ActionPreconditionPlace[] = [0, 1].map((i) => ({
      id: `app::guard::alias${i}`,
      target: `app::action::alias${i}`,
      words: 'The order is ready',
      wordsFrom: 'guard',
      tier: 'business',
      class: 'authorisation',
      ...(values
        ? { record: 'orders', field: 'status', requires: [i ? 'draft' : 'DRAFT'] }
        : { role: i ? 'appApprover' : 'app_approver' }),
    }));
    const printed = foldPreconditions(rows, 'count.scope.action');
    assert.equal(printed.length, 1);
    assert.equal(printed[0]!.placesCounted!.n, 2);
    assert.equal(printed[0]!.role, undefined);
    if (values) {
      assert.equal(printed[0]!.requires, undefined);
      assert.equal(printed[0]!.record, undefined);
    }
    assert.deepEqual(countedProblems(printed[0]!.placesCounted!), []);
  }
});

test('config provenance stays on the gate row while screen lists print just the requirement', () => {
  const f = gateListFixture(1, false);
  applyRouteGuards(f.nodes, { guards: { 'Order may be sent': ['POST /orders/:id/send'] } }, f.edges);
  const index = buildIndex(f.nodes, f.edges);
  const tour = tourOf(index, f.flow)!;
  const sentence = tour.stops.find((s) => s.kind === 'screen')!.clauses.find((c) => c.role === 'needs')!;
  for (const text of [sentence.text, sentence.biz]) {
    assert.match(text, /Order may be sent/);
    assert.match(text, /Order is ready/);
    assert.doesNotMatch(text, /declared in|Gate declared/);
  }
  const a = ask(index, 'What guards send an order?');
  const rows = a.sections.find((s) => s.key === 'ask.sec.gates')!.rows;
  const declared = rows.find((r) => r.text.includes('Order may be sent'))!;
  assert.match(declared.text, /Order may be sent — a gate declared in farsight\.config\.json/);
  assert.match(declared.biz, /Order may be sent — a gate declared in project settings/);
  assert.ok(rows.some((r) => /at checks\/check0\.ts:1/.test(r.text)));
});
