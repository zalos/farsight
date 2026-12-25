import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from './support';
import { CLI, FIXTURE_REPO, makeWorkspace, ingest } from '../fixture/workspace.mjs';

let server: ChildProcess | null = null;
let base = '';
let cleanup: (() => void) | null = null;

async function freePort(): Promise<number> {
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const address = socket.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise<void>((resolve) => socket.close(() => resolve()));
  return port;
}

test.describe('supporting writes in lanes', () => {
  test.describe.configure({ mode: 'serial' });
  test.beforeAll(async () => {
    const workspace = makeWorkspace('lanes-supporting');
    cleanup = workspace.cleanup;
    const source = join(workspace.dir, FIXTURE_REPO, 'src/server/invoiceService.ts');
    writeFileSync(
      source,
      readFileSync(source, 'utf8').replace(
        '  const subtotal = draft.lines.reduce',
        '  await recordBookkeeping();\n  const subtotal = draft.lines.reduce',
      ) +
        `\n/** @group Bookkeeping */\nasync function recordBookkeeping() {\n  await db.sign_in_sessions.insert({ visits: 1 });\n  await db.audit_events.insert({ event: 'draft opened' });\n}\n`,
    );
    const configPath = join(workspace.dir, FIXTURE_REPO, 'farsight.config.json');
    const config = JSON.parse(readFileSync(configPath, 'utf8'));
    config.journeys.storylines = [
      {
        id: 'invoice',
        lanes: [
          {
            id: 'order-records',
            store: 'Invoice DB',
            name: 'Orders and customer payment history',
            surface: 'Operations records workspace',
          },
        ],
      },
    ];
    writeFileSync(configPath, JSON.stringify(config));
    ingest(workspace.dir, workspace.graph);
    const port = await freePort();
    server = spawn(process.execPath, [CLI, 'serve', workspace.graph, '--port', String(port)], {
      cwd: workspace.dir,
      stdio: 'ignore',
      env: { ...process.env, FIGMA_TOKEN: '' },
    });
    base = `http://127.0.0.1:${port}/`;
    await expect
      .poll(async () => {
        try {
          return (await fetch(base + 'api/version')).ok;
        } catch {
          return false;
        }
      })
      .toBe(true);
  });
  test.afterAll(async () => {
    if (server && server.exitCode === null && server.signalCode === null) {
      const stopped = once(server, 'exit');
      server.kill('SIGTERM');
      await stopped;
    }
    cleanup?.();
  });

  for (const lens of ['business', 'hybrid']) {
    /**
     * @covers packages/server/public/app/lib/map-lanes-model.js::laneLayout
     * @covers packages/server/public/app/surfaces/map-lanes.js::lanesHtml
     */
    test(`${lens} lane heading partitions real supporting markers and fits its number details`, async ({
      page,
    }, testInfo) => {
      await page.goto(base + `#/map?storyline=invoice&layout=lanes&lens=${lens}`);
      await expect(page.locator('#stats')).not.toHaveText('loading…');
      await expect(page.locator('.map-lanes .ln-stage:not(.off)')).toHaveCount(5);
      await expect(page.locator('.map-lanes .ln-foot .rd')).toHaveCount(0);
      const marked = await page.evaluate(async () => {
        const answer = await (await fetch('/api/journey?entry=invoice-app::flow::new-invoice&steps=0')).json();
        return answer.summary.segments
          .flatMap((s: any) => s.markers)
          .filter((m: any) => m.kind === 'record' && m.op === 'writes' && m.supporting)
          .map((m: any) => m.name)
          .sort();
      });
      expect(marked).toEqual(['audit_events', 'sign_in_sessions']);
      const head = page.locator('.map-lanes .ln-lane.store .ln-head').first();
      const numbers = head.locator('.ln-n');
      await expect(head.locator('.nm .w')).toHaveText('Orders and customer payment history');
      await expect(head.locator('.surf')).toHaveText('Operations records workspace');
      await expect(head.locator('.more')).toBeVisible();
      await expect(numbers).toHaveText(
        lens === 'business' ? ['3 writes', '2 sign-in or bookkeeping writes'] : ['5 writes'],
      );
      const counts = await numbers.evaluateAll((elements) =>
        elements.map((element) => JSON.parse(element.getAttribute('data-tip-args')!)),
      );
      expect(counts.reduce((sum, count) => sum + count.count, 0)).toBe(5);
      for (const count of counts) {
        expect(count.scope).toBe('count.scope.storyline');
        expect(count.source.api).toBe('/api/journey');
        expect(count.breakdown.rows.reduce((sum: number, row: [string, number]) => sum + row[1], 0)).toBe(count.count);
      }
      for (const width of [1440, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expect
          .poll(() =>
            head.evaluate((element) => {
              const box = element.closest('.ln-headbox')!;
              return box.scrollWidth <= box.clientWidth + 1 && box.scrollHeight <= box.clientHeight + 1;
            }),
          )
          .toBe(true);
      }
      const supportingParts = lens === 'business' ? counts[1].breakdown.rows : null;
      if (supportingParts) {
        expect(supportingParts.map((row: [string, number]) => row[1])).toEqual([0, 1, 1]);
        expect(supportingParts[0][0]).toContain('moves');
        expect(supportingParts[1][0]).toContain('other');
        expect(supportingParts[2][0]).toContain('records not drawn');
      }
      await numbers.last().focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('#fs-tip')).toContainText('sign-in or bookkeeping');
      await page.keyboard.press('Escape');
      await page.mouse.move(0, 0);
      await page.screenshot({ path: testInfo.outputPath('lanes-supporting-writes.png'), animations: 'disabled' });
      await testInfo.attach('printed-counts', {
        body: JSON.stringify({ lens, words: await numbers.allTextContents(), counts }),
        contentType: 'application/json',
      });
    });
  }
});
