import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ingestRepo } from '../dist/index.js';
import { buildIndex, flowSummary, tourOf, tourLines } from '@farsight/core';

test('a fetch built from a base-URL constant reports its unread host rather than hiding it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'farsight-host-'));
  try {
    writeFileSync(join(dir, 'package.json'), '{"name":"orders"}');
    writeFileSync(
      join(dir, 'requests.ts'),
      [
        "const BASE = 'https://api.example.com';",
        'export function pay() { return fetch(`${BASE}/v1/pay`); }',
        "export function literal() { return fetch('https://api.example.com/v1/pay'); }",
      ].join('\n'),
    );
    const graph = await ingestRepo(dir, { repoName: 'orders', openapi: false, design: false, tests: false });
    const caller = graph.nodes.find((n) => n.kind === 'function' && n.name === 'pay')!;
    const edge = graph.edges.find((e) => e.kind === 'http' && e.from === caller.id)!;
    const target = graph.nodes.find((n) => n.id === edge.to)!;
    assert.equal(target.kind, 'unknown');
    assert.match(target.name, /:param\/v1\/pay/);
    const literal = graph.nodes.find((n) => n.kind === 'function' && n.name === 'literal')!;
    const literalEdge = graph.edges.find((e) => e.kind === 'http' && e.from === literal.id)!;
    assert.equal(graph.nodes.find((n) => n.id === literalEdge.to)!.kind, 'external');
    graph.nodes.push(
      { id: 'orders::flow', kind: 'flow', name: 'Pay orders', tags: [] },
      {
        id: 'orders::screen',
        kind: 'page',
        name: 'Order desk',
        tags: [],
        loc: caller.loc,
        design: { id: 'order-desk', status: 'both' },
      },
    );
    graph.edges.push(
      { id: 'flow-screen', kind: 'renders', from: 'orders::flow', to: 'orders::screen' },
      { id: 'screen-pay', kind: 'calls', from: 'orders::screen', to: caller.id },
    );
    const index = buildIndex(graph.nodes, graph.edges);
    const text = tourLines(tourOf(index, 'orders::flow')!, { business: true }).join('\n');
    assert.match(text, /destination host was not read/);
    assert.doesNotMatch(text, /It reaches|:param/);
    const sum = flowSummary(index, 'orders::flow')!.sum;
    assert.equal(sum.absentKinds!.external, 'notIndexed');
    assert.equal(sum.systems.filter((s) => s.kind === 'repo' && s.side === 'server').length, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
