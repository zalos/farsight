import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS } from '@farsight/core';
const browser = globalThis as any;
browser.window = browser;
const element = () => ({
  innerHTML: '',
  style: {},
  classList: { toggle() {} },
  setAttribute() {},
  removeAttribute() {},
});
const drawer = element(),
  chip = element();
browser.document = {
  body: { className: 'lens-hybrid' },
  getElementById: (id: string) => (id === 'jrn-cutlist' ? drawer : id === 'jrn-cuts' ? chip : null),
};
const { S } = await import('../public/app/store.js');
const { jrnCutChip, jrnToggleCuts } = await import('../public/app/lib/journey-draw.js');

test('4: the cut drawer renders only when opened', () => {
  S.STRINGS = STRINGS;
  S.register = 'professional';
  S.JOURNEY = { entry: { name: 'Orders' } };
  const data = {
    cutPoints: [{ reason: 'steps' }],
    summary: {
      segments: [
        {
          index: 0,
          screen: { name: 'Review' },
          moments: [],
          markers: [],
          cutPoints: [{ reason: 'steps', nodeId: 'x', name: 'not walked', parentStep: 0, moment: 0 }],
        },
      ],
    },
  };
  jrnCutChip(data, { cutPoints: 1, repeats: 0 });
  assert.equal(drawer.innerHTML, '');
  jrnToggleCuts(true);
  assert.match(drawer.innerHTML, /not walked/);
});

test('4: summary-only data fetches its bounded preview only on opening', async () => {
  const oldFetch = browser.fetch;
  let calls = 0;
  const summary = {
    segments: [
      {
        index: 0,
        screen: { name: 'Review' },
        moments: [],
        markers: [],
        cutPoints: [{ reason: 'steps', nodeId: 'x', name: 'preview place', parentStep: 0, moment: 0 }],
      },
    ],
  };
  browser.fetch = async () => {
    calls++;
    return { ok: true, json: async () => ({ summary }) };
  };
  try {
    jrnCutChip(
      { cutPreviewUrl: '/api/journey?entry=orders&steps=0&cuts=1', summary: { segments: [] } },
      { cutPoints: 1, repeats: 0 },
    );
    assert.equal(calls, 0);
    jrnToggleCuts(true);
    assert.equal(calls, 1);
    await new Promise((r) => setImmediate(r));
    assert.match(drawer.innerHTML, /preview place/);
  } finally {
    browser.fetch = oldFetch;
  }
});
