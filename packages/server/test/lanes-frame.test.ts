import { test } from 'node:test';
import assert from 'node:assert/strict';
const { laneFrameGeometry, laneFrameCandidates, laneFrameScale, laneFirstBounds, LANE_FLOOR_S } =
  await import('../public/app/lib/map-lanes-model.js');

function model(firstOps = 18) {
  return {
    columns: 36,
    lanes: [
      { id: 'billing', kind: 'persona', rowCount: 1 },
      { id: 'ops', kind: 'persona', rowCount: 1 },
      { id: 'db', kind: 'store', rowCount: 1 },
    ],
    stages: Array.from({ length: 36 }, (_, col) => ({
      key: `screen${col}`,
      col,
      row: 0,
      lane: col < firstOps ? 'billing' : 'ops',
    })),
    pills: [],
  };
}

for (const [w, h] of [
  [1440, 700],
  [1280, 600],
])
  test(`the model chooses the largest first-screen fit with whole columns at ${w}`, () => {
    const m = model();
    const opts = { w, h, hintH: 24 };
    const G = laneFrameGeometry(m, opts);
    const scale = laneFrameScale(m, G, opts)!;
    const candidates = laneFrameCandidates(m, opts);
    assert.equal(scale, Math.max(...candidates.map((candidate: any) => candidate.scale)));
    assert.ok(G.size.w * scale <= w - 48);
    assert.ok(laneFirstBounds(m, G).h * scale <= h - 48 - 24);
    assert.ok(scale <= LANE_FLOOR_S);
    assert.equal(JSON.stringify(m), JSON.stringify(model()), 'framing leaves declared order intact');
  });

test('frame scale is absent for a hidden board and remains positive for tiny measured boards', () => {
  const m = model();
  const G = laneFrameGeometry(m, { w: 1280, h: 600 });
  assert.equal(laneFrameScale(m, G, { w: 0, h: 600 }), null);
  assert.equal(laneFrameScale(m, G, { w: 1280, h: 0 }), null);
  assert.ok(laneFrameScale(m, G, { w: 1, h: 1 })! > 0);
});

test('the readable wrap changes with the local frame and ignores stacked offsets', () => {
  const m = model(6);
  const wide = laneFrameGeometry(m, { w: 1600, h: 700, hintH: 24 });
  const narrow = laneFrameGeometry(m, { w: 1280, h: 600, hintH: 24 });
  assert.ok(narrow.per < wide.per);
  assert.equal(wide.per, 5);
  assert.equal(narrow.per, 4);
  const stacked = laneFrameGeometry(m, { w: 1280, h: 600, hintH: 24, y: 10000 });
  assert.deepEqual(stacked, narrow, 'a later storyline uses its own local frame');
});
