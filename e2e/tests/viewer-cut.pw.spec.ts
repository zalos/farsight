import type { Page } from '@playwright/test';
import { buildIndex, journey, journeySummary, screensFor, setFreshnessMeta } from '../../packages/core/dist/index.js';
import { journeyCutPayload } from '../../packages/server/dist/journey-payload.js';
import { test, expect, gotoReady } from './support';

const flow = 'invoice-app::flow::billing-cycle';
const screenId = 'invoice-app::page::/invoices/new';

/** The example's ordinary screen gains a general depth-cut path, with or without a declared late action. */
async function cutScreen(
  page: Page,
  declared: boolean,
  options: { maxSteps?: number; unavailable?: 'switched-off' | 'not-built' } = {},
) {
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
    const archive = {
      ...create,
      id,
      name: 'POST /invoices/archive',
      contract: {
        ...create.contract,
        summary: 'Archive an invoice',
        spec: { ...create.contract.spec, operationId: 'archiveInvoice' },
      },
    };
    if (options.unavailable === 'not-built') {
      delete archive.loc;
      archive.contract.status = 'spec-only';
    }
    graph.nodes.push(archive);
    graph.edges.push({
      id: 'archive-route',
      kind: 'http',
      from: options.unavailable === 'switched-off' ? screenId : from,
      to: id,
      ...(options.unavailable === 'switched-off'
        ? { meta: { inactive: true, whenFlag: 'ARCHIVE_INVOICE', whenValue: false, whenAt: 'flags.ts:1' } }
        : {}),
    });
  }
  const index = buildIndex(graph.nodes, graph.edges);
  setFreshnessMeta(index, graph.meta);
  const walked = journey(index, flow, options);
  expect(walked.cutPoints.some((c) => c.reason === (options.maxSteps ? 'steps' : 'depth'))).toBe(true);
  const lost = walked.declaredNotReached?.filter((r) => r.screenId === screenId) ?? [];
  if (!options.maxSteps)
    expect(lost.map((r) => r.op)).toEqual(declared && !options.unavailable ? ['archiveInvoice'] : []);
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
  return data;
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
    await expect(card.locator('.map-walk-cut')).toContainText(
      lens === 'business' ? '1 action it offers was not read' : '1 declared action not reached',
    );
    await expect(card.locator('.map-walk-cut .wc-title')).toHaveText(
      lens === 'business' ? 'shown in part' : 'walk cut',
    );
    await expect(card).toHaveAccessibleName(new RegExp(lens === 'business' ? 'shown in part' : 'walk cut'));
    await expect(card.locator('.map-walk-cut')).not.toHaveAttribute('tabindex', '0');
    await expect(card.locator('.map-walk-cut [tabindex="0"], .map-walk-cut button')).toHaveCount(0);
    expect(
      await card
        .locator('.map-walk-cut > span')
        .evaluateAll((parts) => parts.every((part) => part.scrollWidth <= part.clientWidth)),
    ).toBe(true);
    await card.locator('.map-walk-cut').hover();
    await expect(page.locator('#fs-tip')).toContainText('Archive an invoice');
    await page.keyboard.press('Escape');
    await page.screenshot({ path: info.outputPath('cut-screen-card.png'), animations: 'disabled' });
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.mp')).toHaveAttribute('data-screen', screenId);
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
    await expect(warning.locator('li')).toHaveText(
      'Archive an invoice · ' + (lens === 'business' ? 'offered here, not reached' : 'declared, not reached'),
    );
    await page.screenshot({ path: info.outputPath('cut-action-drill.png'), animations: 'disabled' });
  });

for (const lens of ['hybrid', 'business'])
  test(`an unread action has the same evidence on the street, explore card, property and legend in ${lens}`, async ({
    page,
  }) => {
    await cutScreen(page, true);
    await page.evaluate(
      (hash) => {
        location.hash = hash;
      },
      '#/map/' + encodeURIComponent(flow) + '?plumb=1&lens=' + lens,
    );
    const call = page.locator('.map-pl[data-flow="' + flow + '"]').filter({ hasText: 'Archive an invoice' });
    const words = lens === 'business' ? 'offered here, not reached' : 'declared, not reached';
    await expect(call.locator('.map-ev')).toHaveText(words);
    await call.locator('.nm').click();
    await expect(page.locator('.map-xcard .map-ev')).toHaveText(words);
    await page.keyboard.press('Escape');
    await page.locator('.map-tools [data-act="legend"]').click();
    await expect(page.locator('.map-legend')).toContainText(words);
    await page.locator('.map-tools [data-act="legend"]').click();
    await page.evaluate(
      (hash) => {
        location.hash = hash;
      },
      '#/map/' + encodeURIComponent(flow) + '?node=' + encodeURIComponent(screenId) + '&lens=' + lens,
    );
    await expect(page.locator('.mp')).toBeVisible();
    await page.locator('#mp-tab-apis').click();
    const row = page.locator('.mp-row').filter({ hasText: 'Archive an invoice' });
    await expect(row.locator('.mp-evc')).toHaveText(words);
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

for (const unavailable of ['switched-off', 'not-built'] as const)
  test(`a ${unavailable} action does not produce a not-reached card or drill warning`, async ({ page }) => {
    await cutScreen(page, true, { unavailable });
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

test('a screen omitted by the visit limit is still named in the journey head', async ({ page }) => {
  const data = await cutScreen(page, true, { maxSteps: 2 });
  const missing = data.summary.walkCuts?.find(
    (row: any) => !data.summary.segments.some((s: any) => s.screen?.id === row.screenId),
  );
  expect(missing).toBeTruthy();
  const name = data.screens.find((n: any) => n.id === missing.screenId)!.design.name;
  await page.evaluate(
    (hash) => {
      location.hash = hash;
    },
    '#/map/' + encodeURIComponent(flow) + '?layout=screens&lens=business',
  );
  await expect(page.locator('.map-jhead .map-walk-cut-head')).toContainText(name);
  await expect(page.locator('.map-jhead .map-walk-cut-head')).toContainText(/walk.*(?:limit|stopped)/);
});
