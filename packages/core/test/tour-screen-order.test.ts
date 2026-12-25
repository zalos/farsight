import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDesignToFragment,
  journeysMetaOf,
  buildIndex,
  flowSummary,
  tourOf,
  tourLines,
  countedProblems,
} from '../dist/index.js';
import type { GraphFragment, DesignManifest } from '../dist/index.js';

function fixture(shared = true, nested = false, prelude = false) {
  const manifest: DesignManifest = {
    screens: ['START', 'REVIEW', 'DONE', 'OTHER'].map((id) => ({
      id,
      name: id.toLowerCase(),
      route: `/${id.toLowerCase()}`,
    })),
    flows: [
      { id: 'prepare', name: 'Prepare an order', screens: ['START', 'REVIEW'] },
      { id: 'finish', name: 'Finish an order', screens: [shared ? 'REVIEW' : 'OTHER', 'DONE'] },
    ],
    storylines: [{ id: 'orders', name: 'Orders', journeys: ['prepare', 'finish'] }],
  };
  const fragment: GraphFragment = {
    repo: 'shop',
    meta: { files: 1, sourceHash: 'fixture' },
    edges: [],
    nodes: manifest.screens.map((s, i) => ({
      id: `shop::page::${s.route}`,
      name: s.name!,
      kind: 'page',
      tags: [],
      loc: { repo: 'shop', path: 'pages.tsx', line: i + 1 },
    })),
  };
  applyDesignToFragment(fragment, manifest, { repo: 'shop', path: 'screens.json' });
  // A route wrapper can render another declared screen before that screen's own flow edge.
  if (nested)
    fragment.edges.push({ id: 'nested', kind: 'renders', from: 'shop::page::/start', to: 'shop::page::/review' });
  if (prelude) {
    fragment.nodes.push({
      id: 'shop::auth.ts::requireSession',
      name: 'requireSession: signed in',
      kind: 'guard',
      tags: ['auth'],
    });
    fragment.edges.push({
      id: 'entry-check',
      kind: 'guards',
      from: 'shop::auth.ts::requireSession',
      to: 'shop::flow::prepare',
    });
  }
  const index = buildIndex(fragment.nodes, fragment.edges);
  const metas = { shop: journeysMetaOf([{ manifest, path: 'screens.json' }]) };
  return { index, metas };
}

function repeatedFactsFixture(move = false) {
  const manifest: DesignManifest = {
    personas: [
      { id: 'reviewer', name: 'Reviewer' },
      { id: 'approver', name: 'Approver' },
    ],
    screens: ['P', 'Q', 'S', 'T'].map((id) => ({ id, name: `Screen ${id}`, route: `/${id.toLowerCase()}` })),
    flows: [
      { id: 'review', name: 'Review orders', persona: 'reviewer', screens: move ? ['S'] : ['P', 'Q', 'S'] },
      { id: 'approve', name: 'Approve orders', persona: 'approver', screens: ['S', 'T'] },
    ],
    storylines: [{ id: 'orders', name: 'Orders', journeys: ['review', 'approve'] }],
  };
  const fragment: GraphFragment = {
    repo: 'shop',
    meta: { files: 1, sourceHash: 'fixture' },
    edges: [],
    nodes: manifest.screens.map((s) => ({
      id: `shop::page::${s.route}`,
      name: s.name!,
      kind: 'page',
      tags: [],
      loc: { repo: 'shop', path: 'pages.tsx', line: 1 },
    })),
  };
  const save = 'shop::api.ts::POST /orders',
    table = 'shop::table::orders',
    guard = 'shop::checks.ts::ready';
  fragment.nodes.push(
    { id: save, name: 'POST /orders', kind: 'route', tags: [], loc: { repo: 'shop', path: 'api.ts', line: 1 } },
    {
      id: table,
      name: 'orders',
      kind: 'table',
      tags: [],
      ...(move
        ? {
            lifecycle: {
              field: 'status',
              statuses: ['DRAFT', 'READY'],
              transitions: [{ from: 'DRAFT', to: 'READY', by: save }],
              provenance: [{ kind: 'sql-check', path: 'schema.sql', line: 1 }],
            },
          }
        : {}),
    },
    {
      id: guard,
      name: 'ready: Order has a recipient',
      kind: 'guard',
      tags: [],
      gateTier: { tier: 'business', from: 'annotation' },
    },
    {
      id: 'shop::test::writes',
      name: 'saves an order',
      kind: 'test',
      tags: [],
      test: {
        level: 'unit',
        runner: 'node:test',
        file: 'orders.test.ts',
        suite: [],
        run: { id: 'run', at: '2026-12-01T00:00:00Z', status: 'passed', freshness: 'unchanged' },
      },
    },
  );
  for (const page of ['/p', '/q', '/s'])
    fragment.edges.push({ id: `http${page}`, kind: 'http', from: `shop::page::${page}`, to: save });
  fragment.edges.push(
    { id: 'save', kind: 'writes', from: save, to: table },
    { id: 'ready', kind: 'guards', from: guard, to: save },
    { id: 'read', kind: 'reads', from: 'shop::page::/t', to: table },
    { id: 'proof', kind: 'covers', from: 'shop::test::writes', to: table, meta: { evidence: 'observed' } },
  );
  applyDesignToFragment(fragment, manifest, { repo: 'shop', path: 'screens.json' });
  return {
    index: buildIndex(fragment.nodes, fragment.edges),
    metas: { shop: journeysMetaOf([{ manifest, path: 'screens.json' }]) },
  };
}

test('a reference keeps facts newly reached on its journey and becomes the record’s last writer stop', () => {
  const { index, metas } = repeatedFactsFixture();
  const firstWalk = flowSummary(index, 'shop::flow::review')!;
  assert.ok(
    firstWalk.j.cutPoints.some((c) => c.reason === 'repeat'),
    'the first journey exhausts the route repeat allowance',
  );
  const tour = tourOf(index, 'orders', { metas })!;
  const first = tour.stops.find((s) => s.screen.id === 'shop::page::/s')!;
  const reference = tour.stops.find((s) => s.shownAt === first.n)!;
  assert.ok(!first.clauses.some((c) => c.key === 'tour.screen.writes'));
  assert.ok(
    reference.clauses.some((c) => c.key === 'tour.screen.writes'),
    'this journey reaches the write',
  );
  assert.ok(
    [...first.clauses, ...reference.clauses].some((c) => c.role === 'needs'),
    'the requirements remain available at this stop or its reference',
  );
  assert.ok(!first.clauses.some((c) => c.evidence?.status));
  assert.equal(reference.clauses.find((c) => c.role === 'verdict')?.evidence?.status, 'passed');
  const reader = tour.stops.find((s) => s.screen.id === 'shop::page::/t')!;
  assert.equal(reader.clauses.find((c) => c.key === 'tour.ref.reads')?.refers, reference.n);
});

test('a reference keeps a different journey persona and omits only identical screen facts', () => {
  const { index, metas } = repeatedFactsFixture();
  const tour = tourOf(index, 'orders', { metas })!;
  const reference = tour.stops.find((s) => s.shownAt)!;
  assert.match(reference.clauses.find((c) => c.role === 'who')?.text ?? '', /Approver/);
  assert.ok(!reference.clauses.some((c) => c.role === 'words'), 'identical authored words stay at the earlier stop');
});

test('a reference after a hand-off retains the clause placing it after that move', () => {
  const { index, metas } = repeatedFactsFixture(true);
  const tour = tourOf(index, 'orders', { metas })!;
  const reference = tour.stops.find((s) => s.shownAt)!;
  const move = tour.stops.find((s) => s.kind === 'handoff')!;
  assert.ok(move);
  assert.equal(reference.clauses.find((c) => c.key === 'tour.ref.after')?.refers, move.n);
});

test('a nested last screen does not put tour ordinals before the flow’s own middle screen', () => {
  const { index } = repeatedFactsFixture();
  const nodes = [...index.byId.values()],
    edges = [...index.out.values()].flat();
  edges.push({ id: 'nested-last', kind: 'renders', from: 'shop::page::/p', to: 'shop::page::/s' });
  const nested = buildIndex(nodes, edges);
  const tour = tourOf(nested, 'shop::flow::review')!;
  assert.deepEqual(
    tour.stops.filter((s) => s.kind === 'screen').map((s) => s.screen.ordinal),
    [1, 2, 3],
  );
});

test('tour screen ordinals use the header’s screen list when the walk meets a screen twice', () => {
  const { index } = fixture(true, true);
  const flow = 'shop::flow::prepare';
  const sum = flowSummary(index, flow)!.sum;
  assert.equal(sum.counted!.built.of, 2);
  assert.ok(sum.segments.filter((s) => s.screen).length > 2, 'fixture includes a repeated view segment');
  const tour = tourOf(index, flow)!;
  const screens = tour.stops.filter((s) => s.kind === 'screen');
  assert.deepEqual(
    screens.map((s) => [s.screen.id, s.screen.ordinal, s.screen.of]),
    [
      ['shop::page::/start', 1, 2],
      ['shop::page::/review', 2, 2],
    ],
  );
  assert.doesNotMatch(tourLines(tour).join('\n'), /screen \d of 3/);
});

test('a later journey retains its shared screen and says which stop already showed it', () => {
  const { index, metas } = fixture();
  const tour = tourOf(index, 'orders', { metas })!;
  assert.equal(tour.stops.length, 4);
  const repeated = tour.stops[2]!;
  assert.equal(repeated.journey.id, 'shop::flow::finish');
  assert.deepEqual([repeated.screen.ordinal, repeated.screen.of], [1, 2]);
  assert.equal((repeated as any).shownAt, 2);
  assert.match(repeated.sub.text, /screen 1 of 2 — shown at stop 2/);
  assert.match(repeated.sub.biz, /screen 1 of 2 — shown at stop 2/);
  assert.ok(repeated.clauses.some((c) => c.refers === 2));
  assert.ok(!repeated.clauses.some((c) => c.role === 'verdict'), 'reference does not copy another journey’s proof');
  assert.deepEqual(countedProblems(tour.counted.stops), []);
});

test('uncut journeys with distinct screens have no shown-at line or reference count', () => {
  const { index, metas } = fixture(false);
  const tour = tourOf(index, 'orders', { metas })!;
  assert.equal(tour.stops.length, 4);
  assert.doesNotMatch(tourLines(tour).join('\n'), /shown at stop/);
  assert.ok(tour.stops.every((s) => (s as any).shownAt === undefined));
  assert.ok(!tour.counted.stops.breakdown!.some((p) => p.key === 'count.part.tourScreenRefs'));
  assert.deepEqual(countedProblems(tour.counted.stops), []);
});

test('an entry check before the first screen does not shift its printed ordinal or its Map address', () => {
  const { index } = fixture(true, false, true);
  const flow = 'shop::flow::prepare';
  const summary = flowSummary(index, flow)!.sum;
  assert.equal(summary.segments[0]!.screen, null, 'the root check creates a non-screen segment');
  const tour = tourOf(index, flow)!;
  assert.deepEqual(
    tour.stops.map((s) => [s.screen.ordinal, s.screen.of]),
    [
      [1, 2],
      [2, 2],
    ],
  );
  assert.deepEqual(
    tour.stops.map((s) => s.place.screen),
    [2, 3],
    'Map addresses retain the actual segment positions',
  );
});

test('business reference proof keeps its subject without a test count or heading', () => {
  const { index, metas } = repeatedFactsFixture();
  const tour = tourOf(index, 'orders', { metas })!;
  const reference = tour.stops.find((s) => s.shownAt && s.clauses.some((c) => c.role === 'verdict'))!;
  assert.ok(reference);
  const proof = reference.clauses.find((c) => c.role === 'verdict')!;
  assert.match(proof.biz, /^Evidence for this screen: verified by a run · passed\./);
  assert.doesNotMatch(proof.biz, /Tests:|\d+ (?:test|case|failed|skipped)/i);
  assert.ok(tourLines(tour, { business: true }).includes(`- ${proof.biz}`));
  assert.match(proof.text, /Tests:.*1 test case/);
});
