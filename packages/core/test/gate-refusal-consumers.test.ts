import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIndex,
  readiness,
  storylineDiff,
  storylineDiffDocument,
  deltaText,
  type JourneyTree,
} from '../dist/index.js';
import { gateListFixture } from './fixtures/gate-list.ts';
import { compareFixture, gates } from './fixtures/storyline-compare.ts';
const message = 'Only an approved draft can be published';

test('readiness quotes refusal words from the same gate-card fold', () => {
  const f = gateListFixture(1, false),
    node = f.nodes.find((n) => n.id === f.guards[0])!;
  Object.assign(node.precondition!, { words: message, wordsFrom: 'message' });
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
  assert.equal(readiness(buildIndex(f.nodes, f.edges), tree, 'orders')!.rules[0]!.words, `Refused with: "${message}"`);
});

test('storyline diff quotes a refusal at print time and keeps its raw argument', () => {
  const a = compareFixture('uncut', 1),
    b = gates(compareFixture('uncut', 2), ['checks/approved.ts']);
  const node = [...b.index.byId.values()].find((n) => n.id.includes('checks/approved.ts'))!;
  delete node.facets;
  node.precondition = {
    record: 'drafts',
    field: 'status',
    requires: ['APPROVED'],
    kind: 'state',
    else: 'throw',
    via: 'guard-clause',
    path: 'checks/approved.ts',
    line: 1,
    class: 'record-state',
    tier: 'business',
    words: message,
    wordsFrom: 'message',
    action: 'app::route::publishDraft',
    relation: 'own',
  };
  const diff = storylineDiff(a, b, 'drafts')!;
  const delta = diff.deltas.find((d) => d.kind === 'gate' && d.subject.id === node.id)!;
  assert.equal(delta.biz.args.words, message);
  assert.match(deltaText(delta, { biz: true }), /Refused with: "Only an approved draft can be published"/);
  assert.equal(delta.biz.args.words, message);
  assert.equal(storylineDiffDocument(diff).schema, 'farsight-diff v1');
});
