import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS } from '@farsight/core';

const browser = globalThis as any;
browser.window = browser;
browser.document = { body: { className: 'lens-business' } };
const { S } = await import('../public/app/store.js');
const { streetModel } = await import('../public/app/lib/map-model.js');
const { crumbHtml } = await import('../public/app/surfaces/map-stops.js');
S.STRINGS = STRINGS;

test('the Map crumb uses the header’s screen position rather than repeated segment positions', () => {
  const user = [
    { id: 'shop::page::orders', name: 'Orders' },
    { id: 'shop::page::review', name: 'Review' },
  ];
  const segments = [user[0], user[1], user[0]].map((screen, index) => ({
    index,
    screen,
    moments: [],
    markers: [],
    gates: [],
  }));
  const model = streetModel({ summary: { user, segments } }, null);
  const html = crumbHtml({
    lvl: 'pr',
    d: { name: 'Approve orders' },
    story: { name: 'Orders' },
    model,
    propIndex: 2,
    nameWords: (name: string) => name,
  });
  const text = html.replace(/<[^>]+>/g, '');
  assert.match(text, /Orders.*screen 1 of 2/);
  assert.doesNotMatch(text, /screen 3 of 3/);
  assert.equal(model.screens[2].segment.index, 2, 'the Map address still names the actual segment');
});

test('a legacy journey without the header screen list keeps its previous crumb fallback', () => {
  const screen = { id: 'shop::page::orders', name: 'Orders' };
  const model = streetModel({ summary: { segments: [{ index: 0, screen, moments: [], markers: [] }] } }, null);
  assert.equal(model.screens[0].position, undefined);
  const html = crumbHtml({
    lvl: 'pr',
    d: { name: 'Approve orders' },
    story: { name: 'Orders' },
    model,
    propIndex: 0,
    nameWords: (name: string) => name,
  });
  assert.match(html.replace(/<[^>]+>/g, ''), /screen 1 of 1/);
});
