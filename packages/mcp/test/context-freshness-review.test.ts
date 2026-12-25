import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stateOfPlay } from '@farsight/core';
import { contextBlock } from '../dist/context.js';
import { evidenceFixture } from '../../core/test/fixtures/evidence-freshness.ts';

test('the MCP context joins historical evidence to the run and current code, with an unchanged control', () => {
  for (const freshness of ['changed', 'unchanged'] as const) {
    const { index } = evidenceFixture(freshness);
    const lines = contextBlock({
      state: stateOfPlay(index),
      history: null,
      build: 'test build',
      since: { at: '2026-12-01T00:00:00Z', given: false },
      syncsSince: null,
      commitsSince: null,
      lessons: [],
      tools: 'none',
    });
    const line = lines.find((s) => s.startsWith('validated:'))!;
    if (freshness === 'changed')
      assert.match(line, /seen by a coverage run · stale — the tests ran on commit aaaaaaa.*code is at commit ccccccc/);
    else assert.doesNotMatch(line, /stale —|ran on commit/);
  }
});
