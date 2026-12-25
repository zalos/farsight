import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test, expect } from './support';
import { expectWalkFrame, readWalk } from './tour-support';
import { CLI, FIXTURE_REPO, makeWorkspace, ingest } from '../fixture/workspace.mjs';
let server: ChildProcess | null = null,
  base = '';
let cleanup: (() => void) | null = null;

test.beforeAll(async () => {
  const workspace = makeWorkspace('tour-long-focus');
  cleanup = workspace.cleanup;
  const manifest = join(workspace.dir, FIXTURE_REPO, 'docs/design/screens.json');
  const design = JSON.parse(readFileSync(manifest, 'utf8'));
  for (const screen of design.screens)
    screen.description = Array.from(
      { length: 50 },
      (_, i) => `The reader reviews the invoice detail for this step ${i + 1}.`,
    ).join(' ');
  writeFileSync(manifest, JSON.stringify(design));
  const service = join(workspace.dir, FIXTURE_REPO, 'src/server/invoiceService.ts');
  // These screens offer long authored words without a status-move stop between them.
  writeFileSync(
    service,
    readFileSync(service, 'utf8')
      .replaceAll("status: 'draft'", 'ready: true')
      .replaceAll("status: 'open'", 'sent: true'),
  );
  ingest(workspace.dir, workspace.graph);
  const socket = createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const address = socket.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise<void>((resolve) => socket.close(() => resolve()));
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
async function open(page: import('@playwright/test').Page) {
  await page.goto(base + '#/map/invoice-app%3A%3Aflow%3A%3Abilling-cycle?layout=screens&walk=1');
  await expect(page.locator('#stats')).not.toHaveText('loading…');
  await expect(page.locator('.map-tour .tw-n')).toHaveText(/stop 1 of /i);
}

/** @covers packages/server/public/app/lib/tour.js::onClick */
test('More and Less transfer keyboard focus to their visible counterpart', async ({ page }) => {
  await open(page);
  const p = page.locator('.map-tour');
  await p.locator('[data-tw="more"]').focus();
  await page.keyboard.press('Enter');
  await expect(p.locator('[data-tw="less"]')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(p.locator('[data-tw="more"]')).toBeFocused();
});

/** @covers packages/server/public/app/lib/tour.js::drawWalk */
test('a hidden replacement Less yields focus so consecutive arrows keep navigating', async ({ page }) => {
  await open(page);
  const p = page.locator('.map-tour'),
    tour = await readWalk(page, 'flow=invoice-app::flow::billing-cycle');
  expect(tour.stops[1].kind).toBe('screen');
  await p.locator('[data-tw="more"]').click();
  await p.locator('[data-tw="less"]').focus();
  await page.keyboard.press('ArrowRight');
  await expectWalkFrame(page, tour, 2);
  await expect(p.locator('[data-tw="less"]')).toBeHidden();
  await page.keyboard.press('ArrowRight');
  await expect(p.locator('.tw-n')).toHaveText(/stop 3 of /i);
});

/** @covers packages/server/public/app/surfaces/map.js::mapKey */
test('vertical arrows scroll the focused WALK body without panning the Map', async ({ page }) => {
  await open(page);
  const p = page.locator('.map-tour');
  await p.locator('[data-tw="more"]').click();
  const body = p.locator('.tw-body');
  await body.focus();
  const transform = await page.locator('.map-world').getAttribute('style');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => body.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await page.locator('.map-world').getAttribute('style')).toBe(transform);
});
