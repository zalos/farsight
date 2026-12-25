import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { ask, askLines, buildIndex, rolesFor } from '../dist/index.js';

const fixture = (async () => {
  const { createParser } = await import(new URL('../../code-parser/dist/index.js', import.meta.url).href);
  const { tsJsAdapter } = await import(new URL('../../code-parser/dist/tsjs.js', import.meta.url).href);
  const root = fileURLToPath(new URL('./fixtures/ask-role-checks/', import.meta.url));
  const { graph } = await createParser({ adapters: [tsJsAdapter] }).parseRepository({ root, sourceId: 'orders' });
  return buildIndex(graph.nodes, graph.edges);
})();

test('who-may prints the folded conditional role check after the unconditional list in both registers', async () => {
  const index = await fixture;
  const row = rolesFor(index, { action: 'reviewOrder' })[0]!;
  assert.deepEqual(row.roles, ['app.reviewer']);
  assert.deepEqual(row.checks?.[0]?.roles, ['app.approver']);
  assert.equal(row.checks?.[0]?.when, 'body.activate');
  const answer = ask(index, 'Who may review an order?');
  const head = answer.lead.findIndex((c) => c.key === 'ask.who.head');
  assert.equal(answer.lead[head]?.vars.roles, 'app.reviewer');
  const extra = answer.lead[head + 1];
  assert.ok(extra, 'the extra role check follows the main role list');
  assert.equal(extra.key, 'roles.caseWhen');
  assert.equal(extra.vars.roles, row.checks![0]!.roles.join(', '));
  assert.ok(extra.cites.includes(row.guard.id) && extra.cites.includes(row.action.id));
  assert.match(askLines(answer).join('\n'), /in one case also: app.approver \(when body.activate\)/);
  const business = askLines(answer, { business: true }).join('\n');
  assert.match(business, /in one case also: approver/);
  assert.ok(!business.includes('body.activate'));
});

test('who-may keeps an additional unconditional role check separate from its main list', async () => {
  const index = await fixture;
  const answer = ask(index, 'Who may archive an order?');
  assert.equal(answer.lead.find((c) => c.key === 'ask.who.head')?.vars.roles, 'app.reviewer');
  assert.match(askLines(answer).join('\n'), /and also: app.approver/);
  assert.match(askLines(answer, { business: true }).join('\n'), /and also: approver/);
});

test('who-may with a single role check adds no extra line', async () => {
  const index = await fixture;
  const answer = ask(index, 'Who may inspect an order?');
  assert.equal(rolesFor(index, { action: 'inspectOrder' })[0]?.checks, undefined);
  assert.deepEqual(
    answer.lead.map((c) => c.key),
    ['ask.who.head'],
  );
  assert.equal(answer.lead[0]?.vars.roles, 'app.reviewer');
  assert.equal(answer.sections.find((s) => s.key === 'ask.sec.roles')?.rows.length, 1);
  for (const business of [false, true]) assert.doesNotMatch(askLines(answer, { business }).join('\n'), /also:/);
});
