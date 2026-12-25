import type { Page } from '@playwright/test';
import { buildIndex, journey, journeySummary, screensFor, setFreshnessMeta } from '../../packages/core/dist/index.js';
import { journeyCutPayload } from '../../packages/server/dist/journey-payload.js';
import { test, expect, gotoReady } from './support';

const flow = 'invoice-app::flow::billing-cycle';
const screenId = 'invoice-app::page::/invoices/new';

/** The example's ordinary screen gains a general depth-cut path, with or without a declared late action. */
async function cutScreen(page: Page, declared: boolean) {
  const [graph, original] = await Promise.all([
    page.request.get('/graph').then((r) => r.json()),
    page.request.get('/api/journey?entry=' + encodeURIComponent(flow)).then((r) => r.json()),
  ]);
  const screen = graph.nodes.find((n: any) => n.id === screenId);
  const create = graph.nodes.find((n: any) => n.kind === 'route' && n.name === 'POST /invoices');
  expect(create?.contract?.spec?.operationId).toBeTruthy();
  screen.design.operations = [create.contract.spec.operationId, ...(declared ? ['archiveInvoice'] : [])];
  let from = screenId;
  for (let i = 0; i < 24; i++) {
    const id = `invoice-app::function::archiveLayer${i}`;
    graph.nodes.push({
      id,
      kind: 'function',
      name: `archiveLayer${i}`,
      tags: [],
      loc: { repo: 'invoice-app', path: 'src/archive.ts', line: i + 1 },
    });
    graph.edges.push({ id: `archive-call-${i}`, kind: 'calls', from, to: id, meta: { line: 100 + i } });
    from = id;
  }
  if (declared) {
    const id = 'invoice-app::route::POST /invoices/archive';
    graph.nodes.push({
      ...create,
      id,
      name: 'POST /invoices/archive',
      contract: {
        ...create.contract,
        summary: 'Archive an invoice',
        spec: { ...create.contract.spec, operationId: 'archiveInvoice' },
      },
    });
    graph.edges.push({ id: 'archive-route', kind: 'http', from, to: id });
  }
  const index = buildIndex(graph.nodes, graph.edges);
  setFreshnessMeta(index, graph.meta);
  const walked = journey(index, flow);
  expect(walked.cutPoints.some((c) => c.reason === 'depth')).toBe(true);
  const lost = walked.declaredNotReached?.filter((r) => r.screenId === screenId) ?? [];
  expect(lost.map((r) => r.op)).toEqual(declared ? ['archiveInvoice'] : []);
  const summary = journeySummary(index, walked, screensFor(index, flow));
  const nodes = new Map<string, any>(graph.nodes.map((n: any) => [n.id, n]));
  const previous = new Map(original.steps.map((s: any) => [s.nodeId, s.node]));
  const data = {
    ...original,
    ...journeyCutPayload(walked, summary, true, index),
    steps: walked.steps.map((s) => ({ ...s, node: { ...nodes.get(s.nodeId), ...(previous.get(s.nodeId) as any) } })),
    screens: screensFor(index, flow).map((n) => nodes.get(n.id)),
    edges: walked.edges,
    truncated: walked.truncated,
    declaredNotReached: walked.declaredNotReached,
  };
  await page.route(/\/graph(?:\?|$)/, (route) => route.fulfill({ json: graph }));
  await page.route(/\/api\/journey\?/, (route) =>
    new URL(route.request().url()).searchParams.get('entry') === flow
      ? route.fulfill({ json: data })
      : route.continue(),
  );
  await gotoReady(page, '#/portfolio');
  await page.evaluate(() => {
    const S = (window as any).S;
    S.SETTINGS = { ...S.SETTINGS, flags: { ...S.SETTINGS.flags, map: true } };
  });
}

for (const lens of ['business', 'hybrid'])
  test(`a cut screen names its declared action not reached on the card and drill in ${lens}`, async ({
    page,
  }, info) => {
    await cutScreen(page, true);
    await page.evaluate(
      (hash) => {
        location.hash = hash;
      },
      '#/map/' + encodeURIComponent(flow) + '?layout=screens&lens=' + lens,
    );
    const card = page.locator('.map-scr[data-flow="' + flow + '"][data-node="' + screenId + '"]');
    await expect(card.locator('.map-walk-cut')).toContainText('1 declared action not reached');
    await expect(card.locator('.map-walk-cut .wc-title')).toHaveText('walk cut');
    expect(
      await card
        .locator('.map-walk-cut > span')
        .evaluateAll((parts) => parts.every((part) => part.scrollWidth <= part.clientWidth)),
    ).toBe(true);
    await card.locator('.map-walk-cut').hover();
    await expect(page.locator('#fs-tip')).toContainText('Archive an invoice');
    await page.keyboard.press('Escape');
    await page.screenshot({ path: info.outputPath('cut-screen-card.png'), animations: 'disabled' });
    await page.evaluate(
      (hash) => {
        location.hash = hash;
      },
      '#/map/' + encodeURIComponent(flow) + '?screen=1&action=1&lens=' + lens,
    );
    const warning = page.locator('#jrn-dcap .jrn-walk-cut');
    await expect(warning).toContainText(/walk.*(?:cut|stopped)/i);
    await expect(warning).toContainText('Archive an invoice');
    await expect(warning).toContainText('declared actions not reached');
    await warning.locator('summary').click();
    await expect(warning.locator('li')).toHaveText('Archive an invoice · declared, not reached');
    console.log(
      'VIEWER-CUT',
      JSON.stringify({
        lens,
        card: await card.locator('.map-walk-cut').innerText(),
        warning: await warning.innerText(),
      }),
    );
    await page.screenshot({ path: info.outputPath('cut-action-drill.png'), animations: 'disabled' });
  });

test('a depth cut with nothing declared lost adds no card or drill warning', async ({ page }) => {
  await cutScreen(page, false);
  await page.evaluate(
    (hash) => {
      location.hash = hash;
    },
    '#/map/' + encodeURIComponent(flow) + '?layout=screens&lens=business',
  );
  const card = page.locator('.map-scr[data-flow="' + flow + '"][data-node="' + screenId + '"]');
  await expect(card).toBeVisible();
  await expect(card.locator('.map-walk-cut')).toHaveCount(0);
  await page.evaluate(
    (hash) => {
      location.hash = hash;
    },
    '#/map/' + encodeURIComponent(flow) + '?screen=1&action=1&lens=business',
  );
  await expect(page.locator('#jrn-dcap')).toBeVisible();
  await expect(page.locator('.jrn-walk-cut')).toHaveCount(0);
});
