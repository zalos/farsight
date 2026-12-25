import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ask,
  askLines,
  buildIndex,
  gateCard,
  gateListText,
  journey,
  journeySummary,
  nodeRef,
  screensFor,
  tourOf,
  tourLines,
} from '../dist/index.js';
import { gateListFixture } from './fixtures/gate-list.ts';

const message = 'The orderId matches no order';
function fixture(wordsFrom: 'message' | 'business' = 'message') {
  const f = gateListFixture(1, false);
  const node = f.nodes.find((n) => n.id === f.guards[0])!;
  Object.assign(node.precondition!, { kind: 'present', field: 'id', requires: [], words: `${message}.`, wordsFrom });
  return { ...f, index: buildIndex(f.nodes, f.edges), node };
}

test('refusal-derived requirement words name the refusal on the walk and gate card', () => {
  const f = fixture();
  const walk = journey(f.index, f.flow);
  const gate = walk.steps.flatMap((s) => s.gates).find((g) => g.id === f.node.id)!;
  assert.equal(gate.words, `Refused with: "${message}."`);
  const card = gateCard(f.index, f.node.id)!;
  assert.equal(card.gate.phrase, 'requireReady');
  assert.equal(card.gate.precondition?.words, `Refused with: "${message}."`);
  assert.equal(nodeRef(f.index, f.node.id).words, 'Refused with: "The order id matches no order."');
  assert.equal(f.node.precondition?.words, `${message}.`, 'the graph keeps the original refusal');
});

test('tour and ask never print a refusal message as a positive requirement', () => {
  const f = fixture();
  for (const business of [false, true]) {
    const tour = tourLines(tourOf(f.index, f.flow)!, { business }).join('\n');
    const answer = askLines(ask(f.index, 'What guards send an order?'), { business }).join('\n');
    for (const text of [tour, answer]) {
      assert.match(text, /Refused with: "The order(?:Id| id) matches no order\."/);
      assert.doesNotMatch(text, /Refused (?:when|with): Refused/);
    }
  }
});

test('authored requirements keep their words unchanged', () => {
  const f = fixture('business');
  const sum = journeySummary(f.index, journey(f.index, f.flow), screensFor(f.index, f.flow));
  const p = sum.segments[0]!.moments[0]!.preconditions!.preconditions[0]!;
  assert.equal(p.words, message);
  assert.equal(gateListText(p), message);
});

test('refusal formatting also covers old requirement rows and is idempotent', () => {
  for (const business of [false, true]) {
    assert.equal(gateListText({ words: message, wordsFrom: 'message' }, business), `Refused with: "${message}"`);
    assert.equal(
      gateListText({ words: `Refused with: "${message}."`, wordsFrom: 'message' }, business),
      `Refused with: "${message}."`,
    );
  }
});

test('requirement-phrased refusal messages are quoted without interpreting their polarity', () => {
  for (const words of [
    'Only approved orders can be sent',
    'Must approve the order first',
    'Cannot send an unapproved order',
  ]) {
    const f = fixture();
    f.node.precondition!.words = words;
    const index = buildIndex(f.nodes, f.edges);
    const j = journey(index, f.flow);
    const gate = j.steps.flatMap((s) => s.gates).find((g) => g.id === f.node.id)!;
    assert.equal(gate.words, `Refused with: "${words}"`);
    assert.doesNotMatch(gate.words!, /Refused when:/);
  }
});
