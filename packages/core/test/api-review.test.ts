import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcile, driftMarkdown, countedProblems, buildIndex } from '../dist/index.js';
import { apiReviewFixture } from './fixtures/api-review.ts';

test('an unnamed technical guard is a counted advisory note, never policy drift', () => {
  const f = apiReviewFixture();
  const r = reconcile(f.doc, f.index, f.source, { repo: 'app' });
  assert.equal(r.counts.drift, 0);
  assert.equal(r.policy.counts.notes, 0);
  assert.equal(r.notes?.[0]?.kind, 'technical-guard-summary');
  assert.match(r.notes![0]!.message, /requireRequestLimit/);
  assert.equal(r.policy.metrics.advisoryNotes.n, 1);
  assert.deepEqual(countedProblems(r.policy.metrics.advisoryNotes), []);
  assert.match(driftMarkdown(r), /^1 advisory note\n## notes — not drift, never fails --strict$/m);
});

for (const tier of ['business', 'policy'] as const)
  test(`an unnamed ${tier} guard still counts as drift`, () => {
    const f = apiReviewFixture(tier);
    const r = reconcile(f.doc, f.index, f.source, { repo: 'app' });
    assert.ok(r.matched[0]?.contract.drift?.some((d) => d.kind === 'security-missing-in-spec'));
    assert.equal(r.policy.counts.notes, 1);
  });

for (const tier of ['technical', 'business', 'policy'] as const)
  test(`a spec-named guard absent from the code remains drift at ${tier} tier`, () => {
    const f = apiReviewFixture(tier);
    f.doc.paths!['/orders']!.post = { 'x-guards': ['requireApproval'] };
    const r = reconcile(f.doc, f.index, f.source, { repo: 'app' });
    const missing = r.matched[0]?.contract.drift?.find((d) => d.kind === 'security-missing-in-code');
    assert.ok(missing);
    assert.match(missing.message, /none indexed/);
    assert.match(missing.message, /@guard|guards/);
    assert.doesNotMatch(missing.message, /no .*enforced/);
  });

test('unmatched gateTiers keys are warned once without becoming drift; matching keys stay silent', () => {
  const f = apiReviewFixture();
  const r = reconcile(f.doc, f.index, f.source, {
    repo: 'app',
    gateTiers: { requireRequestLimit: 'technical', unknownCheck: 'policy' },
  });
  const warnings = r.notes?.filter((n) => n.kind === 'gate-tier-unmatched') ?? [];
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!.message, /unknownCheck.*none indexed/);
  assert.equal(r.counts.drift, 0);
});

for (const depth of [0, 1])
  test(`body validation is read at handler depth ${depth}`, () => {
    const f = apiReviewFixture('technical', depth);
    const r = reconcile(f.doc, f.index, f.source, { repo: 'app' });
    assert.ok(!r.matched[0]?.contract.drift?.some((d) => d.kind === 'body-unvalidated'));
  });

test('validation two calls below the handler remains unread and explains the indexing boundary', () => {
  const f = apiReviewFixture('technical', 2);
  const r = reconcile(f.doc, f.index, f.source, { repo: 'app' });
  const missing = r.matched[0]?.contract.drift?.find((d) => d.kind === 'body-unvalidated');
  assert.ok(missing);
  assert.match(missing.message, /none indexed/);
  assert.match(missing.message, /one call|one hop/);
  assert.match(missing.message, /declare/i);
});

test('a validation helper on an inactive, setup, deferred or import link is not evidence', () => {
  for (const kind of ['inactive', 'setup', 'deferred', 'imports'] as const) {
    const f = apiReviewFixture('technical', 1);
    const call = f.edges.find((e) => e.from === 'app::handler')!;
    if (kind === 'imports') call.kind = 'imports';
    else call.meta = kind === 'setup' ? { origin: 'setup' } : { [kind]: true };
    const r = reconcile(f.doc, buildIndex(f.nodes, f.edges), f.source, { repo: 'app' });
    assert.ok(
      r.matched[0]?.contract.drift?.some((d) => d.kind === 'body-unvalidated'),
      kind,
    );
  }
});

test('an unindexed deprecated tag says none indexed and how to declare it', () => {
  const f = apiReviewFixture();
  f.doc.paths!['/orders']!.post = { deprecated: true };
  const r = reconcile(f.doc, f.index, f.source, { repo: 'app' });
  const d = r.matched[0]?.contract.drift?.find((d) => d.kind === 'deprecated-in-spec-only');
  assert.ok(d);
  assert.match(d.message, /none indexed/);
  assert.match(d.message, /@deprecated/);
  f.nodes[0]!.tags.push('deprecated');
  assert.ok(
    !reconcile(f.doc, buildIndex(f.nodes, f.edges), f.source, { repo: 'app' }).matched[0]?.contract.drift?.some(
      (d) => d.kind === 'deprecated-in-spec-only',
    ),
  );
});

test('a helper validating process settings is not request-body validation', () => {
  const f = apiReviewFixture('technical', 1);
  f.nodes.find((n) => n.id === 'app::schema')!.tags.push('env-schema');
  const r = reconcile(f.doc, buildIndex(f.nodes, f.edges), f.source, { repo: 'app' });
  assert.ok(r.matched[0]?.contract.drift?.some((d) => d.kind === 'body-unvalidated'));
});
