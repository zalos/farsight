import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcile, driftMarkdown, countedProblems, gateTierOf, buildIndex, graphToSpec, t } from '../dist/index.js';
import { apiReviewFixture } from './fixtures/api-review.ts';

function report(f: ReturnType<typeof apiReviewFixture>, opts = {}) {
  return reconcile(f.doc, buildIndex(f.nodes, f.edges), f.source, { repo: 'app', ...opts });
}
const driftKinds = (r: ReturnType<typeof report>) =>
  r.matched.flatMap((m) => m.contract.drift?.map((d) => d.kind) ?? []);

for (const name of ['requireAdminOrProblem', 'requireSessionOrReturnTo: signed-in user, else redirect target'])
  test(`a class-derived technical tier with identity/authorisation words stays drift: ${name}`, () => {
    const f = apiReviewFixture();
    const g = f.nodes.find((n) => n.kind === 'guard')!;
    delete g.gateTier;
    g.name = name;
    assert.equal(gateTierOf(g).tierFrom, 'class');
    assert.equal(gateTierOf(g).tier, 'technical');
    assert.ok(driftKinds(report(f)).includes('security-missing-in-spec'));
    assert.equal(report(f).notes?.length ?? 0, 0);
  });

test('an unambiguous class or a declared technical override can be advisory; named missing controls still drift', () => {
  const f = apiReviewFixture();
  const g = f.nodes.find((n) => n.kind === 'guard')!;
  delete g.gateTier;
  g.name = 'requireSameOrigin';
  assert.equal(report(f).counts.drift, 0);
  g.name = 'requireAdminOrProblem';
  assert.equal(report(f, { gateTiers: { requireAdminOrProblem: 'technical' } }).counts.drift, 0);
  g.gateTier = { tier: 'policy', from: 'annotation' };
  assert.ok(
    driftKinds(report(f, { gateTiers: { requireAdminOrProblem: 'technical' } })).includes('security-missing-in-spec'),
  );
  f.doc.paths!['/orders']!.post!['x-guards'] = ['requireOwner'];
  assert.ok(driftKinds(report(f)).includes('security-missing-in-code'));
});

test('an external-response schema one call below creates no new undeclared-body drift or inferred request body', () => {
  const f = apiReviewFixture('technical', 1);
  delete f.doc.paths!['/orders']!.post!.requestBody;
  f.nodes.find((n) => n.id === 'app::handler')!.snippet = 'function createOrder(req) { return readOrder1(); }';
  f.nodes.find((n) => n.id === 'app::helper1')!.snippet =
    'async function readOrder1() { const reply = await fetch("https://example.com/rate"); return OrderBody.parse(await reply.json()); }';
  assert.ok(!driftKinds(report(f)).includes('body-undeclared'));
  assert.equal(
    graphToSpec(buildIndex(f.nodes, f.edges), { repo: 'app' }).paths!['/orders']!.post!.requestBody,
    undefined,
  );
});

test('a helper validating an unrelated value cannot erase required-body drift and adds a per-operation note', () => {
  const f = apiReviewFixture('technical', 1);
  f.nodes.find((n) => n.id === 'app::handler')!.snippet =
    'function createOrder(req) { save(req.body); return readOrder1(); }';
  f.nodes.find((n) => n.id === 'app::helper1')!.snippet =
    'function readOrder1() { return OrderBody.parse(cachedRate); }';
  const r = report(f);
  assert.ok(driftKinds(r).includes('body-unvalidated'));
  const n = r.notes?.find((n) => n.kind === 'validation-unbound');
  assert.ok(n);
  assert.equal(n.routeId, f.nodes[0]!.id);
  assert.equal(n.op, 'POST /orders');
  assert.match(n.message, /not tied to the request/);
});

test('an unknown helper input stays unread; proven request/body aliases validate; unrelated aliases do not', () => {
  for (const source of [undefined, 'function createOrder(req) { return readOrder1(other); }']) {
    const f = apiReviewFixture('technical', 1);
    f.nodes[1]!.snippet = source;
    assert.ok(driftKinds(report(f)).includes('body-unvalidated'));
  }
  const f = apiReviewFixture('technical', 1);
  f.nodes[1]!.snippet =
    'async function createOrder(request) { const body = await request.json(); return readOrder1(body); }';
  assert.ok(!driftKinds(report(f)).includes('body-unvalidated'));
  f.nodes[1]!.snippet = 'function createOrder(req) { const body = cachedRate; return readOrder1(body); }';
  assert.ok(driftKinds(report(f)).includes('body-unvalidated'));
});

test('a deprecated tag on the actual handler satisfies the declaration advice', () => {
  const f = apiReviewFixture();
  f.doc.paths!['/orders']!.post!.deprecated = true;
  f.nodes[1]!.tags.push('deprecated');
  assert.ok(!driftKinds(report(f)).includes('deprecated-in-spec-only'));
});

for (const inline of [false, true])
  test(`${inline ? 'inline' : 'named'} handler reads one call below, never two`, () => {
    for (const depth of [1, 2]) {
      const f = apiReviewFixture('technical', depth);
      if (inline) {
        f.nodes[0]!.snippet = f.nodes[1]!.snippet;
        f.nodes = f.nodes.filter((n) => n.id !== 'app::handler');
        f.edges = f.edges.filter((e) => e.id !== 'handler');
        for (const e of f.edges) if (e.from === 'app::handler') e.from = f.nodes[0]!.id;
      }
      assert.equal(driftKinds(report(f)).includes('body-unvalidated'), depth === 2);
    }
  });

test('advisory guard notes fold by node with a Counted partition and no operation list in words', () => {
  const f = apiReviewFixture();
  for (let i = 1; i < 43; i++) {
    const id = `app::route::POST /orders/${i}`;
    f.nodes.push({ ...f.nodes[0]!, id, name: `POST /orders/${i}` });
    f.edges.push({ id: `guard${i}`, kind: 'guards', from: 'app::guard', to: id });
    f.doc.paths![`/orders/${i}`] = { post: { responses: {} } };
  }
  const r = report(f);
  assert.equal(r.notes!.length, 1);
  const note = r.notes![0]!;
  assert.equal(note.kind, 'technical-guard-summary');
  assert.equal(note.guard.id, 'app::guard');
  assert.equal(note.operations.length, 43);
  assert.equal(note.operationsCounted.n, 43);
  assert.deepEqual(countedProblems(note.operationsCounted), []);
  assert.equal(
    note.operationsCounted.breakdown.reduce((n, p) => n + p.n, 0),
    43,
  );
  const md = driftMarkdown(r);
  assert.match(md, /^- requireRequestLimit: on 43 operations/m);
  assert.doesNotMatch(md, /POST \/orders\/\d/);
});

test('equal guard names in different files retain separate advisory notes; config checks are not advisory guards', () => {
  const f = apiReviewFixture();
  f.nodes.push({ ...f.nodes[2]!, id: 'app::other::guard', loc: { repo: 'app', path: 'other.ts', line: 1 } });
  f.edges.push({ id: 'other-guard', kind: 'guards', from: 'app::other::guard', to: f.nodes[0]!.id });
  assert.equal(report(f).notes!.length, 2);
  f.nodes[2]!.tags.push('config-check');
  f.nodes[3]!.tags = ['config-check'];
  assert.equal(report(f).notes?.length ?? 0, 0);
});

test('security and request-body drift labels say none indexed in both registers', () => {
  for (const register of ['hud', 'professional'] as const) {
    assert.match(t('apis.drift.security-missing-in-code', register), /none indexed/);
    assert.match(t('apis.drift.body-unvalidated', register), /none indexed/);
    assert.doesNotMatch(t('apis.drift.security-missing-in-code', register), /not enforced/);
    assert.doesNotMatch(t('apis.drift.body-unvalidated', register), /not validated/);
  }
});

test('comments, strings, unknown aliases, mutation and truncated helpers cannot prove request validation', () => {
  const callers = [
    'function POST(req) { return readOrder1(req.headers); }',
    'function POST(req) { readOrder1(body); const body = req.body; }',
    'function POST(req) { const body = req.body; body = cached; return readOrder1(body); }',
    'function POST(req) { /* readOrder1(req.body) */ return readOrder1(cached); }',
    'function POST(req) { const message = "readOrder1(req.body)"; return readOrder1(cached); }',
    'function POST(req) { readOrder1(cached); return readOrder1(req.body); }',
  ];
  for (const snippet of callers) {
    const f = apiReviewFixture('technical', 1);
    f.nodes[1]!.snippet = snippet;
    assert.ok(driftKinds(report(f)).includes('body-unvalidated'), snippet);
  }
  for (const snippet of [
    'function readOrder1(input) { { const input = cached; return OrderBody.parse(input); } }',
    'function readOrder1(input) { const message = "OrderBody.parse(input)"; return OrderBody.parse(cached); }',
    'function readOrder1(input) { const pattern = /OrderBody.parse(input)/; return OrderBody.parse(cached); }',
    'function readOrder1(input) { return OrderBody.parse(input);',
  ]) {
    const f = apiReviewFixture('technical', 1);
    f.nodes.find((n) => n.id === 'app::helper1')!.snippet = snippet;
    assert.ok(driftKinds(report(f)).includes('body-unvalidated'), snippet);
  }
});

test('an inline helper in the same file and line is not promoted to the handler body', () => {
  const f = apiReviewFixture('technical', 2);
  f.nodes[0]!.snippet = f.nodes[1]!.snippet;
  f.nodes = f.nodes.filter((n) => n.id !== 'app::handler');
  f.edges = f.edges.filter((e) => e.id !== 'handler');
  for (const e of f.edges) if (e.from === 'app::handler') e.from = f.nodes[0]!.id;
  f.nodes.find((n) => n.id === 'app::helper1')!.loc = { ...f.nodes[0]!.loc! };
  assert.ok(driftKinds(report(f)).includes('body-unvalidated'));
});

test('a heuristic helper target cannot prove request validation', () => {
  const f = apiReviewFixture('technical', 1);
  f.edges.find((e) => e.from === 'app::handler')!.resolution = {
    status: 'heuristic',
    technique: 'method-name',
    confidence: 'LOW',
  };
  const r = report(f);
  assert.ok(driftKinds(r).includes('body-unvalidated'));
  assert.ok(r.notes?.some((n) => n.kind === 'validation-unbound'));
});

test('a later untyped parameter named req is not evidence of the handler request', () => {
  const f = apiReviewFixture('technical', 1);
  f.nodes[1]!.snippet = 'function POST(context, req) { return readOrder1(req.body); }';
  assert.ok(driftKinds(report(f)).includes('body-unvalidated'));
});

for (const [name, conflict] of [
  ['assertRateLimit: public-path rate limit', false],
  ['assertTrackRateLimit: public-path rate limit', false],
  ['readMultipart: upload size, number of parts, media type, empty file and signature', false],
  ['safeOpsReturnTo: returnTo is a root-relative console path', false],
  ['requireSessionOrReturnTo: signed-in user, else redirect target', true],
] as const)
  test(`class-derived technical advice applies the same identity/authorisation conflict rule: ${name}`, () => {
    const f = apiReviewFixture();
    const guard = f.nodes.find((n) => n.kind === 'guard')!;
    delete guard.gateTier;
    guard.name = name;
    assert.equal(gateTierOf(guard).tierFrom, 'class');
    assert.equal(gateTierOf(guard).tier, 'technical');
    const r = report(f);
    assert.equal(driftKinds(r).includes('security-missing-in-spec'), conflict);
    assert.equal(r.notes?.some((n) => n.kind === 'technical-guard-summary') ?? false, !conflict);
  });

test('the existing advisory notes heading is stable and its Counted stays on a separate line', () => {
  const r = report(apiReviewFixture());
  assert.match(driftMarkdown(r), /^1 advisory note\n## notes — not drift, never fails --strict\n- /m);
});

for (const name of [
  'assertRateLimit: public-path rate limit',
  'assertTrackRateLimit: public-path rate limit',
  'safeOpsReturnTo: returnTo is a root-relative console path',
])
  test(`an explicit technical requirement ignores auth tags and adjacent sign-in prose: ${name}`, () => {
    for (const decorated of [false, true]) {
      const f = apiReviewFixture();
      const guard = f.nodes.find((n) => n.kind === 'guard')!;
      delete guard.gateTier;
      guard.name = name;
      if (decorated) {
        guard.tags = ['auth', 'orders'];
        guard.docs = 'Describes the sign-in flow for an operator.';
        guard.facets = {
          business: {
            label: 'Check the session landing',
            description: 'Keeps an operator sign-in landing on a console page.',
          },
        };
      }
      const r = report(f);
      assert.equal(r.counts.drift, 0);
      assert.ok(r.notes?.some((n) => n.kind === 'technical-guard-summary'));
    }
  });

test('identity words in a fallback requirement still conflict, but a file signature does not', () => {
  for (const label of ['sign-in', 'signed-in', 'session', 'role', 'permission', 'authentication']) {
    const f = apiReviewFixture();
    const guard = f.nodes.find((n) => n.kind === 'guard')!;
    delete guard.gateTier;
    guard.name = 'assertRateLimit';
    guard.facets = { business: { label } };
    assert.ok(driftKinds(report(f)).includes('security-missing-in-spec'), label);
  }
  const f = apiReviewFixture();
  const guard = f.nodes.find((n) => n.kind === 'guard')!;
  delete guard.gateTier;
  guard.name = 'readMultipart: upload size, media type and file signature';
  assert.equal(report(f).counts.drift, 0);
});
