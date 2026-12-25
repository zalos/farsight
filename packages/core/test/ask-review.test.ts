import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ask, askLines, buildIndex, journey, type GraphNode } from '../dist/index.js';
import { approvalReviewFixture, externalReviewFixture } from './fixtures/ask-review.ts';
import { configureResolutionFixture, askResolutionFixture } from './fixtures/ask-resolution.ts';

for (const word of ['constructor', 'toString', '__proto__']) {
  test(`review 1: authored ${word} words never read an object prototype as a verb`, () => {
    const f = configureResolutionFixture();
    f.nodes.find((n) => n.id === f.settings)!.docs = `${word} chooses required fields.`;
    assert.doesNotThrow(() => ask(buildIndex(f.nodes, f.edges), 'Can the required fields be configured?'));
    const index = buildIndex(
      [
        {
          id: 'record',
          kind: 'table',
          name: 'requests',
          tags: [],
          lifecycle: {
            field: 'state',
            statuses: [word, 'approved'],
            transitions: [],
            provenance: [],
          },
        },
      ],
      [],
    );
    for (const question of [
      `Who ${word} a request?`,
      `Where does a request get ${word}?`,
      `What is required to ${word} a request?`,
    ])
      assert.doesNotThrow(() => ask(index, question));
  });
}

test('review 2: a built prefixed route beats a planned approval component', () => {
  const f = approvalReviewFixture();
  const a = ask(buildIndex(f.nodes, f.edges), 'Who may approve an invoice?');
  assert.equal(a.resolved[0]?.id, f.invoice);
  assert.ok(a.lead.some((c) => c.key === 'ask.who.head' && c.vars.roles === 'reviewer'));
});

test('review 2: readable roles prefer an otherwise equal built action without filtering unguarded actions', () => {
  const f = approvalReviewFixture();
  const rival = f.add('route', 'POST /other/invoices/:id/approve');
  const nodes = f.nodes.filter((n) => n.id !== f.planned);
  const a = ask(
    buildIndex([...nodes.filter((n) => n.id === rival), ...nodes.filter((n) => n.id !== rival)], f.edges),
    'Who may approve an invoice?',
  );
  assert.equal(a.resolved[0]?.id, f.invoice);
  const only = ask(
    buildIndex(
      nodes.filter((n) => n.id === rival),
      [],
    ),
    'Who may approve an invoice?',
  );
  assert.equal(only.resolved[0]?.id, rival);
  assert.ok(only.lead.some((c) => c.key === 'ask.who.none'));
});

for (const question of ['Who can approve an invoice and send it to Parcel Relay?', 'Who may approve an invoice?']) {
  test(`review 3: the object must be in the action's path or label: ${question}`, () => {
    const f = approvalReviewFixture();
    const nodes = f.nodes.filter((n) => n.id !== f.planned);
    const a = ask(buildIndex(nodes, f.edges), question);
    assert.equal(a.resolved[0]?.id, f.invoice);
    assert.ok(a.lead.some((c) => c.key === 'ask.who.head' && c.vars.roles === 'reviewer'));
  });
}

test('review 3: the vendor-account question still selects the vendor-account action', () => {
  const f = approvalReviewFixture();
  const a = ask(buildIndex(f.nodes, f.edges), 'Who may approve a new vendor account?');
  assert.equal(a.resolved[0]?.id, f.vendor);
});

test('review 3: an object mentioned only in a description cannot supply a who-may answer', () => {
  const f = approvalReviewFixture();
  const a = ask(
    buildIndex(
      f.nodes.filter((n) => n.id === f.description),
      [],
    ),
    'Who may approve an invoice?',
  );
  assert.deepEqual(a.resolved, []);
  assert.ok(!a.lead.some((c) => c.key === 'ask.who.head' || c.key === 'ask.who.none'));
});

test('review 3b: correction actions with no matching send-back verb offer both readings without a confident role answer', () => {
  const nodes: GraphNode[] = [
    {
      id: 'answer',
      kind: 'route',
      name: 'POST /invoices/:id/correction/answer',
      tags: [],
      facets: { business: { label: 'Answer a correction request with the requested document' } },
    },
    {
      id: 'request',
      kind: 'route',
      name: 'POST /invoices/:id/request-correction',
      tags: [],
      facets: { business: { label: 'Ask the contractor for a specific correction' } },
    },
  ];
  const a = ask(buildIndex(nodes, []), 'Who may send an invoice back for correction?');
  assert.deepEqual(new Set(a.resolved.map((r) => r.id)), new Set(['answer', 'request']));
  assert.ok(a.lead.some((c) => c.key === 'ask.who.ambiguous'));
  assert.ok(!a.lead.some((c) => c.key === 'ask.who.head' || c.key === 'ask.who.none'));
});

test('review 4: configure needs every focus word and evidence of setting something up', () => {
  const f = configureResolutionFixture();
  f.nodes.push({
    id: 'ordinary',
    kind: 'page',
    name: 'Invoice overview',
    tags: [],
    design: { origin: 'manifest', status: 'both' },
    docs: 'Shows invoices and their required fields.',
  });
  f.nodes.push({
    id: 'partial',
    kind: 'page',
    name: 'Fields',
    tags: [],
    design: { origin: 'manifest', status: 'both' },
    docs: 'Choose optional fields.',
  });
  const index = buildIndex(f.nodes, f.edges);
  const a = ask(index, 'Can the required fields be configured?');
  const ids = a.sections.flatMap((s) => s.rows).flatMap((c) => c.cites);
  assert.ok(!ids.includes('ordinary') && !ids.includes('partial'));
  assert.equal(ids.filter((id) => id === f.settings).length, 1);
  const ordinary = ask(
    buildIndex(
      f.nodes.filter((n) => n.id === 'ordinary'),
      [],
    ),
    'Can invoices be configured?',
  );
  assert.ok(ordinary.lead.some((c) => c.key === 'ask.configure.none'));
});

test('review 5: a third action reaches an external through a helper after the repeat budget', () => {
  const f = externalReviewFixture();
  const index = buildIndex(f.nodes, f.edges);
  assert.ok(journey(index, 'flow').cutPoints.some((c) => c.reason === 'repeat'));
  const a = ask(index, 'Which steps reach Parcel Relay?');
  assert.equal(a.sections.flatMap((s) => s.rows).length, 3);
});

test('review 5: a visit-limit cut makes an external action list explicitly incomplete', () => {
  const f = externalReviewFixture();
  for (let n = 0; n < 1200; n++) {
    f.nodes.push({ id: `wide${n}`, kind: 'function', name: `wide${n}`, tags: [] });
    f.edges.push({ id: `wide${n}`, kind: 'calls', from: 'route0', to: `wide${n}`, meta: { line: n - 2000 } });
  }
  const a = ask(buildIndex(f.nodes, f.edges), 'Which steps reach Parcel Relay?');
  assert.ok(a.lead.some((c) => c.key === 'ask.reaches.cut'));
});

test('review 6: a settings page under messages remains a settings page', () => {
  const f = configureResolutionFixture();
  const screen = f.nodes.find((n) => n.id === f.settings)!;
  screen.loc = { repo: 'app', path: 'app/messages/settings/page.tsx', line: 1 };
  const a = ask(buildIndex([screen], []), 'Can the required fields be configured?');
  assert.equal(a.sections.flatMap((s) => s.rows).length, 1);
});

test('review 7: distinct switch names remain on their one target, including an already listed screen', () => {
  const f = configureResolutionFixture();
  f.nodes.push({ id: 'caller', kind: 'function', name: 'configure', tags: [] });
  for (const flag of ['RequiredFields', 'RequiredLabels', 'RequiredHelp'])
    f.edges.push({
      id: flag,
      kind: 'calls',
      from: 'caller',
      to: f.settings,
      meta: { whenFlag: flag, whenValue: true },
    });
  const a = ask(buildIndex(f.nodes, f.edges), 'Can the required fields be configured?');
  const rows = a.sections.flatMap((s) => s.rows).filter((c) => c.cites.includes(f.settings));
  assert.equal(rows.length, 1);
  for (const flag of ['RequiredFields', 'RequiredLabels', 'RequiredHelp']) assert.ok(rows[0]!.text.includes(flag));
});

test('review 8: where does a record get approved keeps its status reading', () => {
  const f = askResolutionFixture();
  f.nodes.find((n) => n.id === f.table)!.lifecycle!.statuses.push('approved');
  assert.equal(ask(buildIndex(f.nodes, f.edges), 'Where does an order get approved?').shape, 'set');
});

test('review 9: HTTP methods, placeholders and prefixes do not create a node reading for the same verb and object', () => {
  const f = approvalReviewFixture();
  const a = ask(
    buildIndex(
      f.nodes.filter((n) => n.id !== f.planned),
      f.edges,
    ),
    'Who may approve an invoice?',
  );
  assert.ok(!a.lead.some((c) => c.key === 'ask.resolved'));
});

test('review 10: a designed-only screen reaching a built operation is excluded from built external actions', () => {
  const f = externalReviewFixture();
  f.nodes.find((n) => n.id === 'route0')!.contract = {
    status: 'both',
    apiId: 'api',
    spec: { path: 'openapi.yaml', operationId: 'deliver' },
  };
  f.nodes.find((n) => n.id === 'screen0')!.design = {
    origin: 'manifest',
    status: 'design-only',
    operations: ['deliver'],
  };
  f.edges = f.edges.filter((e) => e.id !== 'action0');
  const a = ask(buildIndex(f.nodes, f.edges), 'Which steps reach Parcel Relay?');
  assert.ok(!a.sections.flatMap((s) => s.rows).some((c) => c.cites.includes('screen0')));
});

test('review 12: an unsupported customer-view question offers no word-salad guard or proof suggestions', () => {
  const f = askResolutionFixture();
  const a = ask(buildIndex(f.nodes, f.edges), 'What does a contractor see when an order is refused?');
  assert.equal(a.shape, 'unknown');
  assert.ok((a.suggest ?? []).every((s) => !/contractor|\bsee\b/.test(s)));
  assert.match(askLines(a).join('\n'), /not one of the shapes/);
});
