import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, journey, journeySummary, screensFor, STRINGS } from '@farsight/core';
import { cutFixture, cutWarningFixture } from '../../core/test/fixtures/journey-cut.ts';
import { journeyCutPayload } from '../dist/journey-payload.js';

const browser = globalThis as any;
browser.window = browser;
browser.document = { body: { className: 'lens-hybrid' } };
const { S } = await import('../public/app/store.js');
const { walkCutDetailHtml, walkCutChipHtml, walkCutWords, journeyWalkCutHtml, walkCutCodeNoteHtml } =
  await import('../public/app/lib/walk-cut.js');
S.STRINGS = STRINGS;

for (const lens of ['business', 'hybrid', 'code'])
  test(`a cap losing no declaration has no card, head, accessible qualifier or action-caption warning in ${lens}`, () => {
    const f = cutWarningFixture('cap-clear');
    const index = buildIndex(f.nodes, f.edges);
    const j = journey(index, f.flow);
    const data = journeyCutPayload(j, journeySummary(index, j, screensFor(index, f.flow)), false, index) as any;
    const row = data.summary.walkCuts.find((r: any) => r.screenId === f.screen)!;
    assert.equal(row.declared.n, 0);
    browser.document.body.className = `lens-${lens}`;
    assert.equal(walkCutChipHtml(row), '');
    assert.equal(walkCutWords(row), '');
    assert.equal(journeyWalkCutHtml(data, { screens: [] }), '');
    assert.equal(walkCutDetailHtml(data, f.screen), '');
    const note = walkCutCodeNoteHtml(data, f.screen);
    if (lens === 'business') assert.equal(note, '');
    else {
      assert.match(note, /class="jrn-walk-note note"/);
      assert.match(note, /was cut.*visit limit/);
      assert.doesNotMatch(note, /sym-warning/);
    }
  });

for (const lens of ['hybrid', 'business'])
  test(`the full drill list names every action’s own reason beyond the warning’s preview in ${lens}`, () => {
    const f = cutFixture('render');
    const route = f.nodes.find((n) => n.id === f.publish)!;
    for (let i = 0; i < 2; i++) {
      const op = `extraAction${i}`;
      f.nodes.find((n) => n.id === f.screen)!.design!.operations!.push(op);
      f.nodes.push({
        ...route,
        id: `app::route::${op}`,
        name: op,
        contract: {
          ...route.contract!,
          summary: `${i === 0 ? 'Third' : 'Fourth'} action`,
          spec: { ...route.contract!.spec!, operationId: op },
        },
      });
    }
    const index = buildIndex(f.nodes, f.edges);
    const j = journey(index, f.flow);
    const reasons = ['no-path', 'steps', 'discovery', 'no-path'] as const;
    j.declaredNotReached!.forEach((action, i) => (action.reason = reasons[i]));
    const data = {
      ...journeyCutPayload(j, journeySummary(index, j, screensFor(index, f.flow)), false, index),
      declaredNotReached: j.declaredNotReached,
    };
    browser.document.body.className = `lens-${lens}`;
    const rows = [...walkCutDetailHtml(data, f.screen).matchAll(/<li>(.*?)<\/li>/g)].map((m) =>
      m[1]!.replace(/<[^>]+>/g, ''),
    );
    assert.equal(rows.length, 4);
    assert.match(rows[0]!, /Save draft.*no coded path found/);
    assert.match(rows[1]!, /Publish draft.*path found, did not fit the walk limit/);
    assert.match(rows[2]!, /Third action.*path not read: discovery budget exhausted/);
    assert.match(rows[3]!, /Fourth action.*no coded path found/);
  });
