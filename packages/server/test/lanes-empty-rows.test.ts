import { test } from 'node:test';
import assert from 'node:assert/strict';
const { laneGeometry } = await import('../public/app/lib/map-lanes-model.js');

const model = {
  columns: 8,
  lanes: [
    { id: 'billing', kind: 'persona', rowCount: 1 },
    { id: 'ops', kind: 'persona', rowCount: 3 },
    { id: 'db', kind: 'store', rowCount: 1 },
  ],
  stages: [
    { key: 'draft', lane: 'billing', col: 0, row: 0 },
    { key: 'review', lane: 'ops', col: 6, row: 2 },
  ],
  pills: [{ key: 'written', lane: 'db', col: 6, row: 0 }],
};

test('empty persona rows collapse to at most 80 while occupied rows keep their complete height', () => {
  const before = JSON.stringify(model);
  const G = laneGeometry(model, { k: 2, extraH: 40 });
  const empty = G.laneRects.filter(
    (r: any) => (r.lane === 'ops' && r.segment === 0) || (r.lane === 'billing' && r.segment === 1),
  );
  assert.equal(empty.length, 2);
  for (const row of empty) assert.ok(row.h <= 80, `empty ${row.lane} row is ${row.h}, not an occupied lane's height`);
  const full = G.laneRects.find((r: any) => r.lane === 'ops' && r.segment === 1)!;
  assert.equal(full.h, G.geom.pad * 2 + 3 * (G.geom.cardH + G.geom.rowGap) - G.geom.rowGap);
  assert.equal(JSON.stringify(model), before, 'geometry does not change declared rows or columns');
});

test('collapsed rows preserve the shared columns and complete wrapped row grid', () => {
  const G = laneGeometry(model, { k: 2, extraH: 40 });
  assert.equal(G.rects.get('review').x, G.rects.get('written').x, 'same-column screen and write remain aligned');
  assert.equal(G.segments[1].y, G.segments[0].y + G.segments[0].h + G.geom.segGap);
  assert.equal(G.lanesBottom, G.segments[1].y + G.segments[1].h);
  for (const item of model.stages.concat(model.pills)) {
    const rect = G.rects.get(item.key);
    const row = G.laneRects.find((r: any) => r.lane === item.lane && r.segment === rect.segment)!;
    assert.ok(rect.y >= row.y && rect.y + rect.h <= row.y + row.h, item.key);
  }
});
