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
