import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, STRINGS, type GraphNode } from '@farsight/core';
import { imageView } from '../dist/design-images.js';

const node: GraphNode = {
  id: 'shop::page::review',
  kind: 'page',
  name: 'Review orders',
  tags: [],
  design: {
    status: 'design-only',
    id: 'REVIEW',
    image: { kind: 'figma' },
    url: 'https://www.figma.com/design/EXAMPLEDESIGN0000/Example',
    nodeId: '2-3',
  },
};

test('a configured Figma frame remains requestable without fetching it at payload time', () => {
  const previous = process.env.FIGMA_TOKEN;
  const originalFetch = globalThis.fetch;
  let fetched = false;
  globalThis.fetch = async () => {
    fetched = true;
    throw new Error('payload must not fetch an image');
  };
  process.env.FIGMA_TOKEN = 'fixture-token';
  try {
    const missing = { ...node, id: 'shop::page::missing', design: { ...node.design!, nodeId: undefined } };
    const view = imageView(buildIndex([node, missing], []), {}, 'missing-fixture-workspace');
    assert.equal(view(node).hasImage, true, 'the image request may discover a configured remote render');
    assert.equal(view(missing).hasImage, false, 'missing remote coordinates are known locally');
    assert.equal((node as any).hasImage, undefined, 'the graph declaration is unchanged');
    assert.equal(fetched, false);
  } finally {
    globalThis.fetch = originalFetch;
    if (previous === undefined) delete process.env.FIGMA_TOKEN;
    else process.env.FIGMA_TOKEN = previous;
  }
});

const browser = globalThis as any;
browser.window = browser;
browser.document = { body: { className: 'lens-business' } };
const { S } = await import('../public/app/store.js');
const { designThumbHtml } = await import('../public/app/lib/graph-render.js');
const { heroKind } = await import('../public/app/lib/map-property-model.js');
const { screenThumbHtml } = await import('../public/app/lib/journeys-tree.js');
S.STRINGS = STRINGS;

test('all thumbnail printers honor the served absence even when a Figma reference was declared', () => {
  const absent = { ...node, hasImage: false, imageAbsent: 'notIndexed' };
  const html = designThumbHtml(absent, 'sheet');
  assert.doesNotMatch(html, /<img|\/api\/design\/image/);
  assert.match(html, /not indexed/i);
  assert.equal(heroKind(absent), 'none');
  assert.doesNotMatch(screenThumbHtml({ nodeId: node.id, hasImage: false, imageAbsent: 'notIndexed' }, 'unit'), /<img/);
  assert.match(designThumbHtml({ ...node, hasImage: true }, 'sheet'), /<img src="\/api\/design\/image/);
});
