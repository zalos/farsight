import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeyCutWarning, STRINGS } from '@farsight/core';
import { cutFixture } from '../../core/test/fixtures/journey-cut.ts';
const browser = globalThis as any;
browser.window = browser;
browser.document = { body: { className: 'lens-hybrid' } };
const { S } = await import('../public/app/store.js');
const { clauseHtml } = await import('../public/app/lib/ask.js');
S.STRINGS = STRINGS;

function manyOmissions() {
  const f = cutFixture('render');
  const route = f.nodes.find((n) => n.id === f.publish)!;
  const screen = f.nodes.find((n) => n.id === f.screen)!;
  for (let i = 0; i < 5; i++) {
    const op = `publishExtra${i}`;
    const id = `app::route::${op}`;
    f.nodes.push({
      ...route,
      id,
      name: op,
      contract: {
        ...route.contract!,
        summary: `Publish item ${i}`,
        spec: { ...route.contract!.spec!, operationId: op },
      },
    });
    screen.design!.operations!.push(op);
    f.edges.push({ id: `extra-op-${i}`, kind: 'http', from: 'app::function::nestedAction20', to: id });
    const component = `app::component::HiddenPanel${i}`;
    f.nodes.push({ id: component, kind: 'component', name: `HiddenPanel${i}`, tags: [] });
    f.edges.push({ id: `extra-cut-${i}`, kind: 'renders', from: 'app::component::DraftSettings', to: component });
  }
  const index = buildIndex(f.nodes, f.edges);
  return journeyCutWarning(index, journey(index, f.flow), f.screen)!;
}

for (const lens of ['business', 'hybrid'])
  test(`omitted places and actions keep their own accurate number tips in ${lens}`, () => {
    const warning = manyOmissions();
    assert.match(warning.vars.at, /more places/);
    assert.match(warning.vars.count, /more actions/);
    assert.equal(warning.counted?.n, 7, 'the existing combined count stays available');
    assert.equal(warning.countedPlaces?.n, 3);
    assert.equal(warning.countedActions?.n, 4);
    for (const count of [warning.countedPlaces!, warning.countedActions!]) {
      assert.equal(count.scope, 'journey.scopeHere');
      assert.equal(
        count.breakdown!.reduce((n, part) => n + part.n, 0),
        count.n,
      );
    }
    browser.document.body.className = `lens-${lens}`;
    const html = clauseHtml(warning, { chips: false });
    const tips = [...html.matchAll(/data-tip-args="([^"]+)"[^>]*>([^<]+)/g)].map((match) => ({
      data: JSON.parse(match[1]!.replace(/&quot;/g, '"').replace(/&amp;/g, '&')),
      words: match[2]!,
    }));
    assert.equal(tips.length, 2, 'both remainder counts have their own tip');
    for (const tip of tips) assert.equal(tip.data.count, Number(/\d+/.exec(tip.words)![0]), tip.words);
    assert.equal(html.replace(/<[^>]+>/g, ''), lens === 'business' ? warning.biz : warning.text);
  });
