import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ask, askLines, buildIndex, type GraphEdge } from '../dist/index.js';
import { askResolutionFixture, configureResolutionFixture } from './fixtures/ask-resolution.ts';

test('who may send an order back prefers the whole route phrase over a partial journey action', () => {
  const f = askResolutionFixture();
  const a = ask(buildIndex(f.nodes, f.edges), 'Who may send an order back?');
  assert.equal(a.resolved[0]?.id, f.back);
  assert.match(askLines(a).join('\n'), /orders:reviewer/);
  assert.equal(a.lead.filter((c) => c.key === 'ask.resolved').length, 1);
  assert.match(a.lead[0]!.text, /read as:.*send-back/);
});

test('a partial node match prints its reading even in an already recognised question shape', () => {
  const f = askResolutionFixture();
  const a = ask(buildIndex(f.nodes, f.edges), 'What guards send?');
  assert.equal(a.lead.filter((c) => c.key === 'ask.resolved').length, 1);
  assert.match(a.lead[0]!.text, /read as:/);
});

test('a question whose words match its action prints no node reading', () => {
  const f = askResolutionFixture();
  const a = ask(buildIndex(f.nodes, f.edges), 'Who may send an order?');
  assert.ok(a.resolved.length);
  assert.ok(!a.lead.some((c) => c.key === 'ask.resolved'));
  assert.doesNotMatch(askLines(a).join('\n'), /read as/i);
});

test('an unsupported question about what a customer sees does not answer a lifecycle action', () => {
  const f = askResolutionFixture();
  const a = ask(buildIndex(f.nodes, f.edges), 'What does a customer see when an order is refused?');
  assert.equal(a.shape, 'unknown');
  assert.equal(a.lead[0]!.key, 'ask.unknown');
  assert.deepEqual(a.resolved, []);
});

for (const verb of ['reach', 'talk to']) {
  test(`which steps ${verb} an external lists the action that reaches it on existing graph edges`, () => {
    const f = askResolutionFixture();
    const a = ask(buildIndex(f.nodes, f.edges), `Which steps ${verb} Parcel Relay?`);
    assert.equal(a.shape, 'reaches');
    const text = askLines(a).join('\n');
    assert.match(text, /Order desk/);
    assert.match(text, /Send order/);
    assert.match(text, /Parcel Relay/);
    assert.ok(a.sections.flatMap((s) => s.rows).some((c) => c.cites.includes(f.external)));
  });
}

test('an external declared in the graph with no reaching action prints the scoped absence', () => {
  const f = askResolutionFixture();
  const a = ask(buildIndex(f.nodes, f.edges), 'Which steps reach Archive Relay?');
  assert.equal(a.shape, 'reaches');
  assert.equal(a.lead.at(-1)!.key, 'ask.reaches.none');
  assert.equal(a.sections.length, 0);
});

test('configure ranks the manifest screen first, omits catalogue keys and lists each node once', () => {
  const f = configureResolutionFixture();
  const a = ask(buildIndex(f.nodes, f.edges), 'Can the required fields be configured?');
  const rows = a.sections.flatMap((s) => s.rows);
  assert.equal(rows[0]?.cites[0], f.settings);
  assert.ok(rows.every((c) => !c.cites.some((id) => id.includes('requiredFields.add'))));
  assert.equal(rows.filter((c) => c.cites.includes('app::table::preferences')).length, 1);
  assert.equal(a.lead.at(-1)!.counted!.n, rows.length);
});

test('configure with only one true settings screen lists it once', () => {
  const f = configureResolutionFixture();
  const nodes = f.nodes.filter((n) => n.id === f.settings);
  const a = ask(buildIndex(nodes, []), 'Can the required fields be configured?');
  assert.equal(a.sections.flatMap((s) => s.rows).length, 1);
  assert.equal(a.lead.at(-1)!.counted!.n, 1);
});

test('several switches reaching one settings action list that node once and cannot reintroduce catalogue keys', () => {
  const f = configureResolutionFixture();
  const action = 'app::function::Change required fields';
  f.nodes.push({ id: action, kind: 'function', name: 'Change required fields', tags: [] });
  for (let n = 0; n < 3; n++) {
    f.edges.push({
      id: `switch${n}`,
      kind: 'calls',
      from: f.settings,
      to: action,
      meta: { when: { flag: `RequiredFields${n}`, value: true } } as unknown as GraphEdge['meta'],
    });
  }
  f.edges.push({
    id: 'catalogue-switch',
    kind: 'calls',
    from: f.settings,
    to: 'app::function::requiredFields.add',
    meta: { when: { flag: 'RequiredFieldsLabel', value: true } } as unknown as GraphEdge['meta'],
  });
  const flat = f.edges.map((e) => {
    const when = e.meta!.when as unknown as { flag: string; value: boolean };
    return { ...e, meta: { whenFlag: when.flag, whenValue: when.value } };
  });
  for (const edges of [f.edges, flat]) {
    const a = ask(buildIndex(f.nodes, edges), 'Can the required fields be configured?');
    const rows = a.sections.flatMap((s) => s.rows);
    assert.equal(rows.filter((r) => r.cites.includes(action)).length, 1);
    assert.ok(rows.every((r) => !r.cites.includes('app::function::requiredFields.add')));
    assert.equal(a.lead.at(-1)!.counted!.n, rows.length);
  }
});

test('external reach follows requests to external nodes and excludes deferred, switched-off and start-up work', () => {
  const f = askResolutionFixture();
  const toExternal = f.edges.find((e) => e.to === f.external)!;
  toExternal.kind = 'http';
  for (const meta of [
    undefined,
    { deferred: true },
    { inactive: true, whenFlag: 'Enabled', whenValue: false },
    { origin: 'setup' },
  ]) {
    const edges = f.edges.map((e) => (e === toExternal ? { ...e, meta } : e));
    const a = ask(buildIndex(f.nodes, edges), 'Which steps reach Parcel Relay?');
    assert.equal(a.lead.at(-1)!.key, meta ? 'ask.reaches.none' : 'ask.reaches.head');
  }
});
