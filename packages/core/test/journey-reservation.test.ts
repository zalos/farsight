import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeySummary, screensFor } from '../dist/index.js';
import { planJourney } from '../dist/journey-plan.js';
import {
  reservationFixture,
  generatedReservationFixture,
  plainReservationWalk,
  screenGates,
} from './fixtures/journey-reservation.ts';

for (const unlisted of [false, true])
  test(`P1: all 120 short declared paths precede heavy continuations${unlisted ? ' with an unlisted create' : ''}`, () => {
    const f = reservationFixture(unlisted),
      index = buildIndex(f.nodes, f.edges),
      j = journey(index, f.flow);
    assert.equal(j.steps.length, 1200);
    assert.equal(f.routes.filter((id) => j.steps.some((s) => s.nodeId === id)).length, 120);
    assert.deepEqual(j.declaredNotReached, []);
  });

test('P2: phase two retains plain-walk gates, including a late three-deep create continuation', () => {
  const f = reservationFixture(true),
    index = buildIndex(f.nodes, f.edges),
    plain = plainReservationWalk(f);
  const plan = planJourney(index, index.byId.get(f.flow)!, {}, () => true, plain)!;
  const gates = new Map<string, Set<string>>();
  const pending = [plan.root];
  while (pending.length) {
    const at = pending.pop()!,
      own = gates.get(at.screenId!) ?? new Set<string>();
    for (const e of index.in.get(at.nodeId) ?? []) if (e.kind === 'guards') own.add(e.from);
    gates.set(at.screenId!, own);
    pending.push(...at.children.values());
  }
  const before = screenGates(plain);
  assert.ok([...before.values()].some((gs) => [...gs].some((id) => id.includes('requireLate'))));
  for (const [screen, wanted] of before)
    for (const g of wanted) assert.ok(gates.get(screen)?.has(g), `${screen} lost ${g}`);
  const after = screenGates(journey(index, f.flow));
  for (const [screen, wanted] of before)
    for (const g of wanted) assert.ok(after.get(screen)?.has(g), `${screen} lost ${g}`);
});

test('P1: phase two never starts while a found declared path is unreserved', () => {
  const f = reservationFixture(),
    index = buildIndex(f.nodes, f.edges);
  const plan = planJourney(index, index.byId.get(f.flow)!, { maxSteps: 100 }, () => true)!;
  const reserved = new Set<string>(),
    stack = [plan.root];
  while (stack.length) {
    const at = stack.pop()!;
    reserved.add(at.nodeId);
    stack.push(...at.children.values());
  }
  const unreserved = plan.failures!.filter((f) => f.reason === 'steps' && !reserved.has(f.routeId!));
  assert.ok(unreserved.length);
  assert.equal(plan.work?.continuation, 0);
  assert.equal(plan.work?.optional, 0);
});

for (const [name, fixture] of [
  ['new twelve-screen fixture', () => reservationFixture(true)],
  ['generated benchmark graph', generatedReservationFixture],
] as const)
  test(`P2: every screen's walk and printed summary retain its plain-walk gate set on the ${name}`, () => {
    const f = fixture(),
      index = buildIndex(f.nodes, f.edges),
      plain = plainReservationWalk(f),
      selected = journey(index, f.flow);
    const before = screenGates(plain),
      after = screenGates(selected);
    assert.equal(selected.steps.length, 1200);
    assert.equal(f.routes.filter((id) => selected.steps.some((s) => s.nodeId === id)).length, f.routes.length);
    for (const screen of f.screens) {
      const wanted = before.get(screen) ?? new Set();
      for (const gate of wanted) assert.ok(after.get(screen)?.has(gate), `${screen} lost ${gate}`);
    }
    const oldSummary = journeySummary(index, plain, screensFor(index, f.flow)),
      newSummary = journeySummary(index, selected, screensFor(index, f.flow));
    for (const sg of oldSummary.segments) {
      const next = newSummary.segments.find((s) => s.screen?.id === sg.screen?.id);
      for (const gate of sg.gates)
        assert.ok(
          next?.gates.some((g) => g.id === gate.id),
          `${sg.screen?.id} summary lost ${gate.id}`,
        );
    }
  });
