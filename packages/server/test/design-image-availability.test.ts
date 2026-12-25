import { test, mock } from 'node:test';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildIndex, STRINGS, type GraphNode } from '@farsight/core';
import { imageView, freshFigmaRender } from '../dist/design-images.js';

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

test('cached instance identifiers remain usable and cannot escape their file-key directory', () => {
  const ws = mkdtempSync(join(tmpdir(), 'farsight-image-cache-'));
  try {
    const dir = join(ws, '.farsight', 'cache', 'design', 'EXAMPLEDESIGN0000');
    mkdirSync(dir, { recursive: true });
    const instance = 'I2-3;4-5';
    const file = join(dir, `${instance}.png`);
    writeFileSync(file, 'fixture');
    assert.equal(freshFigmaRender(ws, { ...node, design: { ...node.design!, nodeId: instance } }), file);
    writeFileSync(join(dir, '..', 'outside.png'), 'fixture');
    assert.equal(freshFigmaRender(ws, { ...node, design: { ...node.design!, nodeId: '../outside' } }), null);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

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

test('file availability rejects traversal and absolute paths before statting them', () => {
  const ws = mkdtempSync(join(tmpdir(), 'farsight-image-path-'));
  const root = join(ws, 'shop');
  mkdirSync(root);
  const valid = join(root, 'screen.png');
  writeFileSync(valid, 'image fixture');
  const paths: string[] = [];
  const stat = fs.statSync;
  const spy = mock.method(fs, 'statSync', (path: string, ...args: any[]) => {
    paths.push(String(path));
    return (stat as any)(path, ...args);
  });
  syncBuiltinESMExports();
  try {
    for (const path of ['../outside.png', valid, join(ws, 'outside.png')]) {
      const screen = { ...node, design: { ...node.design!, image: { kind: 'file' as const, path } } };
      assert.equal(imageView(buildIndex([screen], []), { shop: root }, ws)(screen).hasImage, false);
    }
    assert.deepEqual(paths, [], 'invalid references never reach stat, including an absolute path inside the source');
    const screen = { ...node, design: { ...node.design!, image: { kind: 'file' as const, path: 'screen.png' } } };
    assert.equal(imageView(buildIndex([screen], []), { shop: root }, ws)(screen).hasImage, true);
    assert.deepEqual(paths, [valid]);
  } finally {
    spy.mock.restore();
    syncBuiltinESMExports();
    rmSync(ws, { recursive: true, force: true });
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
