import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createMcpServer } from '../dist/run.js';
import { cutFixture, cutWarningFixture } from '../../core/test/fixtures/journey-cut.ts';
import { fairFixture } from '../../core/test/fixtures/fair-walk.ts';

for (const kind of [
  'cap',
  'render',
  'uncut',
  'repeat',
  'render-clear',
  'depth-clear',
  'cap-clear',
  'punctuation',
  'switched-off',
  'not-built',
] as const) {
  const unavailable = kind === 'switched-off' || kind === 'not-built';
  const negative =
    unavailable || kind === 'uncut' || kind === 'repeat' || kind === 'render-clear' || kind === 'depth-clear';
  const behavior = negative
    ? `print no cut line for ${kind}`
    : kind === 'cap-clear'
      ? 'print a visit-limit warning with no declared action lost'
      : kind === 'punctuation'
        ? 'trim trailing full stops from warning names'
        : `name the ${kind} cut and the declared actions not reached`;
  test(`MCP journey, tour and the CLI ${behavior}`, async () => {
    const f = unavailable
      ? cutWarningFixture('render-clear')
      : kind === 'render-clear' || kind === 'depth-clear' || kind === 'cap-clear' || kind === 'punctuation'
        ? cutWarningFixture(kind)
        : cutFixture(kind);
    if (unavailable) {
      f.edges = f.edges.filter((edge) => edge.to !== f.publish);
      const route = f.nodes.find((node) => node.id === f.publish)!;
      if (kind === 'not-built') {
        delete route.loc;
        route.contract!.status = 'spec-only';
      } else
        f.edges.push({
          id: 'off-publish',
          kind: 'http',
          from: f.screen,
          to: f.publish,
          meta: { inactive: true, whenFlag: 'PUBLISH_DRAFT', whenValue: false, whenAt: 'flags.ts:1' },
        });
    }
    const dir = mkdtempSync(join(tmpdir(), 'farsight-cut-'));
    const graph = join(dir, 'graph.json');
    writeFileSync(graph, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
    const { server } = createMcpServer(graph, { tools: 'all' });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'journey-cut-test', version: '0' });
    try {
      await server.connect(serverSide);
      await client.connect(clientSide);
      const call = async (name: string, args: Record<string, unknown>) => {
        const r = await client.callTool({ name, arguments: { ...args, budget: 100_000 } });
        assert.ok(!r.isError);
        return (r.content as { text: string }[]).map((c) => c.text).join('\n');
      };
      const outputs = [
        await call('journey', { entry: f.flow }),
        await call('journey', { entry: f.flow, view: 'business' }),
        await call('tour', { target: f.flow }),
        await call('tour', { target: f.flow, business: true }),
        execFileSync(
          process.execPath,
          [fileURLToPath(new URL('../../cli/dist/cli.js', import.meta.url)), 'tour', f.flow, '--graph', graph],
          { encoding: 'utf8' },
        ),
      ];
      if (unavailable || kind === 'render-clear' || kind === 'depth-clear') {
        assert.match(outputs[0]!, kind === 'depth-clear' ? /cut point\(s\): depth/ : /cut point\(s\): render-depth/);
      }
      for (const out of outputs) {
        if (negative) assert.doesNotMatch(out, /walk.*(?:was cut|stopped)|declared actions not reached/i);
        else if (kind === 'cap-clear' || kind === 'cap') {
          assert.match(out, /The walk for.*(?:was cut|stopped).*limit/);
          assert.doesNotMatch(out, /declared actions not reached/);
        } else if (kind === 'punctuation') {
          const warnings = out.split('\n').filter((line) => line.includes('The walk for'));
          assert.ok(warnings.length);
          for (const line of warnings) {
            assert.doesNotMatch(line, /\.\./);
            assert.match(line, /Draft settings: Permit signed-in access \(no coded path found\)\./);
          }
        } else {
          assert.match(out, /walk.*(?:was cut|stopped).*limit.*declared actions not reached:.*publish draft/i);
          assert.match(out, /PublishPanel|publish panel/);
        }
      }
    } finally {
      await client.close();
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('MCP WALK and tour attach each missing action reason and remainder to its own list', async () => {
  const f = fairFixture(1250);
  for (let i = 0; i < 5; i++) {
    const op = `notCalled${i}`;
    f.route(op);
    f.nodes.find((n) => n.id === f.a)!.design!.operations!.push(op);
  }
  const dir = mkdtempSync(join(tmpdir(), 'farsight-action-reasons-')),
    graph = join(dir, 'graph.json');
  writeFileSync(graph, JSON.stringify({ nodes: f.nodes, edges: f.edges, meta: {} }));
  const { server } = createMcpServer(graph, { tools: 'all' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'action-reasons-test', version: '0' });
  try {
    await server.connect(serverSide);
    await client.connect(clientSide);
    for (const name of ['journey', 'tour']) {
      const response = await client.callTool({ name, arguments: { entry: f.flow, target: f.flow, budget: 100_000 } });
      assert.ok(!response.isError);
      const out = (response.content as { text: string }[]).map((c) => c.text).join('\n');
      assert.match(out, /notCalled0 \(no coded path found\)/);
      assert.match(out, /\+\d+ more places.*declared actions not reached:.*\+2 more actions/);
    }
  } finally {
    await client.close();
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
