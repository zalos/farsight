import type { Page } from '@playwright/test';
import { test, expect, gotoReady } from './support';

/** A long declared sequence: the second persona first acts halfway through it. */
async function longStory(page: Page, operationsAt = 9, storyCount = 1) {
  const [graph, meta, designs] = await Promise.all([
    page.request.get('/graph').then((r) => r.json()),
    page.request.get('/api/journeys').then((r) => r.json()),
    page.request.get('/api/design').then((r) => r.json()),
  ]);
  const story = meta.tree.storylines.find((s: any) => s.id === 'invoice');
  const template = story.journeys[0];
  const source = designs.designs.find((d: any) => d.repo === 'invoice-app');
  const flowTemplate = graph.nodes.find((n: any) => n.kind === 'flow');
  const pageTemplate = graph.nodes.find((n: any) => n.kind === 'page' && n.loc);
  const count = (n: number, unit: string) => ({ n, unit, scope: 'count.scope.storyline', source: 'layout fixture' });
  const rows: any[] = [],
    screens: any[] = [],
    answers = new Map<string, any>();
  const record = 'invoice-app::table::layout-records';
  graph.nodes.push({ id: record, kind: 'table', name: 'orders', tags: [], store: { name: 'Example DB', kind: 'sql' } });
  for (let i = 0; i < 18; i++) {
    const persona = i < operationsAt ? 'billing' : 'ops';
    const personaName = i < operationsAt ? 'Billing' : 'Operations';
    const id = `layout-${i}`,
      nodeId = `invoice-app::flow::${id}`;
    const ownScreens = [0, 1].map((k) => {
      const designId = `LAYOUT-${i * 2 + k}`;
      const screenId = `invoice-app::page::/layout/${i}/${k}`;
      const node = {
        ...pageTemplate,
        id: screenId,
        name: `/layout/${i}/${k}`,
        tags: [],
        loc: { repo: 'invoice-app', path: 'layout.tsx', line: i * 2 + k + 1 },
        design: { status: 'both', id: designId, designId: source.id, name: `Screen ${i * 2 + k + 1}` },
      };
      graph.nodes.push(node);
      graph.edges.push({ id: `layout-edge-${i}-${k}`, kind: 'renders', from: nodeId, to: screenId });
      screens.push({
        nodeId: screenId,
        designId,
        name: node.design.name,
        kind: 'page',
        status: 'both',
        hasImage: false,
        operations: [],
        drift: [],
        loc: node.loc,
      });
      return {
        id: screenId,
        kind: 'page',
        name: node.design.name,
        business: 'Prepare an order for review.',
        designId,
        designStatus: 'both',
        loc: node.loc,
        hasImage: false,
        persona,
        personaName,
        personaFrom: 'journey',
        components: [],
        links: [],
      };
    });
    const row = {
      ...template,
      id,
      nodeId,
      name: `Journey ${i + 1}`,
      description: 'Prepare and review an order.',
      screens: ownScreens.map((s) => s.designId),
      operations: [],
      docs: [],
      docLinks: [],
      status: 'both',
      built: 2,
      total: 2,
      persona,
      personaIds: [persona],
      personaNames: [personaName],
      order: i + 1,
      position: i,
      stepIndex: i,
      leadsTo: [],
      requires: [],
      drift: [],
      pinned: false,
    };
    rows.push(row);
    const flow = {
      ...flowTemplate,
      id: nodeId,
      name: row.name,
      tags: ['flow', 'entrypoint'],
      design: { ...flowTemplate.design, id, name: row.name, status: 'both', persona, position: i },
    };
    graph.nodes.push(flow);
    const segments = ownScreens.map((screen, k) => ({
      index: k,
      from: k,
      to: k,
      screen,
      moments: [],
      gates: [],
      decisions: [],
      markers: k
        ? [
            {
              kind: 'record',
              nodeId: record,
              name: 'orders',
              stepOrder: k,
              op: 'writes',
              store: { name: 'Example DB', kind: 'sql' },
            },
          ]
        : [],
    }));
    answers.set(nodeId, {
      entry: flow,
      screens: ownScreens.map((s) => graph.nodes.find((n: any) => n.id === s.id)),
      summary: {
        entry: { id: nodeId, kind: 'flow', name: row.name },
        user: ownScreens,
        segments,
        systems: [],
        counts: { screens: 2 },
        coverage: { segments: [] },
      },
      steps: [],
      edges: [],
      lifecycles: [],
      truncated: false,
      forkCount: 0,
      plannedCount: 0,
    });
  }
  Object.assign(story, {
    journeys: rows,
    branches: [],
    lanes: [],
    handoffs: [],
    counts: { journeys: count(18, 'count.unit.journeys'), built: { ...count(18, 'count.unit.journeysBuilt'), of: 18 } },
  });
  meta.tree.storylines = Array.from({ length: storyCount }, (_, i) => ({
    ...story,
    id: i ? `layout-story-${i + 1}` : story.id,
    name: i ? `Order review ${i + 1}` : story.name,
  }));
  meta.tree.personas = ['billing', 'ops'].map((id, i) => ({
    id,
    name: i ? 'Operations' : 'Billing',
    groups: [{ id: 'layout', name: 'Layout', journeys: rows.filter((r) => r.persona === id) }],
  }));
  source.screens = screens;
  source.flows = rows;
  source.counts = { screens: 36, designed: 36, built: 36, designOnly: 0, codeOnly: 0, drift: 0, flows: 18 };
  await page.route(/\/graph(?:\?|$)/, (route) => route.fulfill({ json: graph }));
  await page.route(/\/api\/journeys(?:\?|$)/, (route) => route.fulfill({ json: meta }));
  await page.route(/\/api\/design(?:\?|$)/, (route) => route.fulfill({ json: designs }));
  await page.route(/\/api\/journey\?/, (route) => {
    const answer = answers.get(new URL(route.request().url()).searchParams.get('entry') || '');
    return answer ? route.fulfill({ json: answer }) : route.continue();
  });
  await openFixture(page, storyCount);
  return { story, designs: designs.designs, tree: meta.tree, answers: Object.fromEntries(answers), nodes: graph.nodes };
}

async function openFixture(page: Page, storyCount = 1, fresh = false) {
  if (fresh) await page.reload();
  await gotoReady(page, '#/portfolio');
  await page.evaluate(() => {
    const S = (window as any).S;
    S.SETTINGS = { ...S.SETTINGS, flags: { ...(S.SETTINGS && S.SETTINGS.flags), map: true } };
  });
  await page.evaluate((all) => {
    location.hash = '#/map?layout=lanes&lens=business' + (all ? '' : '&storyline=invoice');
  }, storyCount > 1);
  await expect(page.locator('.map-lanes .ln-stage:not(.off)')).toHaveCount(36 * storyCount);
  await expect(page.locator('.map-lanes .ln-foot .rd')).toHaveCount(0);
}

for (const [width, height] of [
  [1440, 900],
  [1280, 800],
]) {
  test(`the first screen of each persona is inside the initial lanes frame at ${width}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const fixture = await longStory(page);
    const empty = await page
      .locator('.ln-lane.persona:has(.ln-empty)')
      .evaluateAll((rows) => rows.map((row) => (row as HTMLElement).offsetHeight));
    expect(empty.length).toBeGreaterThan(0);
    expect(Math.max(...empty), 'an empty lane is only tall enough for its note and heading').toBeLessThanOrEqual(80);
    const scale = Number((await page.locator('.map-zoomro').innerText()).replace('×', ''));
    const frameRight = (await page.locator('.map-board').boundingBox())!;
    const columns = await page.locator('.map-lanes .ln-stage').evaluateAll((cards) =>
      cards.map((card) => {
        const r = card.getBoundingClientRect();
        return { left: r.left, right: r.right };
      }),
    );
    for (const column of columns) {
      expect(column.left, 'every column starts within the frame').toBeGreaterThanOrEqual(frameRight.x);
      expect(column.right, 'every column ends within the frame').toBeLessThanOrEqual(frameRight.x + frameRight.width);
    }
    const candidates = await page.evaluate(async (f) => {
      const modulePath = '/app/lib/map-lanes-model.js';
      const { laneLayout, laneFrameCandidates } = await import(modulePath);
      const model = laneLayout(f.story, f.designs, f.tree, f.answers, {
        byId: new Map(f.nodes.map((node: any) => [node.id, node])),
      });
      const board = document.querySelector('.map-board')!;
      const hint = document.querySelector('.map-hint') as HTMLElement;
      const risk = document.querySelector('.map-risk') as HTMLElement;
      const riskH =
        risk && !risk.hidden
          ? Math.max(0, risk.getBoundingClientRect().bottom - board.getBoundingClientRect().top) + 8
          : 0;
      return laneFrameCandidates(model, {
        w: board.clientWidth,
        h: board.clientHeight - riskH,
        hintH: hint.offsetHeight,
      }).map(({ G, scale }: any) => ({ columns: G.per, scale }));
    }, fixture);
    expect(scale, 'the largest wrap that fits full columns and first screens wins').toBeCloseTo(
      Math.max(...candidates.map((candidate: { scale: number }) => candidate.scale)),
      2,
    );
    console.log('LANES-FRAME', JSON.stringify({ width, emptyMax: Math.max(...empty), scale, candidates }));
    const frame = (await page.locator('.map-board').boundingBox())!;
    await expect(page.locator('.map-hint')).toContainText('lanes overview · zoom in to read the screens');
    const hint = (await page.locator('.map-hint').boundingBox())!;
    for (const persona of ['billing', 'ops']) {
      const first = page.locator(`.map-lanes .ln-stage[data-lane="${persona}"]`).first();
      await expect(first).toBeVisible();
      await expect
        .poll(
          async () => {
            const r = (await first.boundingBox())!;
            return (
              r.x >= frame.x &&
              r.y >= frame.y &&
              r.x + r.width <= frame.x + frame.width &&
              r.y + r.height <= Math.min(frame.y + frame.height, hint.y)
            );
          },
          { message: `${persona}'s first screen fits without panning` },
        )
        .toBe(true);
    }
    const last = (await page.locator('.map-lanes .ln-stage[data-lane="ops"]').last().boundingBox())!;
    expect(last.y + last.height, 'later rows stay a pan away rather than forcing a whole-board shrink').toBeGreaterThan(
      frame.y + frame.height,
    );
    await expect(page.locator('.map-hint')).toContainText('lanes overview · zoom in to read the screens');
    await page.screenshot({ path: info.outputPath('lanes-first-frame.png'), animations: 'disabled' });
  });
}

test('the reading floor stays when wrapping already brings each first screen into view', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await longStory(page, 3);
  await expect(page.locator('.map-zoomro')).toHaveText('×0.97');
  const frame = (await page.locator('.map-board').boundingBox())!;
  for (const persona of ['billing', 'ops']) {
    const first = (await page.locator(`.map-lanes .ln-stage[data-lane="${persona}"]`).first().boundingBox())!;
    expect(first.x).toBeGreaterThanOrEqual(frame.x);
    expect(first.y).toBeGreaterThanOrEqual(frame.y);
    expect(first.x + first.width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(first.y + first.height).toBeLessThanOrEqual(frame.y + frame.height);
  }
});

for (const [width, height] of [
  [1440, 900],
  [1280, 800],
])
  test(`all storylines frame the first band and leave later bands a pan away at ${width}`, async ({
    page,
    pageErrors,
  }, info) => {
    await page.setViewportSize({ width, height });
    const rawErrors: string[] = [];
    page.on('pageerror', (error) => rawErrors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') rawErrors.push(`console: ${message.text()}`);
    });
    await longStory(page, 3, 3);
    console.log('LANES-ALL-ERRORS', JSON.stringify({ raw: rawErrors, checked: pageErrors }));
    expect(rawErrors, 'including console errors for image requests').toEqual([]);
    await expect(page.locator('.map-lanes')).toHaveCount(3);
    const scale = await page.locator('.map-zoomro').innerText();
    const widths = await page
      .locator('.map-lanes')
      .evaluateAll((bands) => bands.map((band) => (band as HTMLElement).offsetWidth));
    expect(new Set(widths).size, 'a later band chooses its wrap without the height of earlier bands').toBe(1);
    const frame = (await page.locator('.map-board').boundingBox())!;
    const band = page.locator('.map-lanes').first();
    for (const persona of ['billing', 'ops']) {
      const card = (await band.locator(`.ln-stage[data-lane="${persona}"]`).first().boundingBox())!;
      expect(card.y).toBeGreaterThanOrEqual(frame.y);
      expect(card.y + card.height).toBeLessThanOrEqual(frame.y + frame.height);
    }
    const last = (await page.locator('.map-lanes').last().boundingBox())!;
    expect(last.y, 'later storylines remain below the frame').toBeGreaterThan(frame.y + frame.height);
    await page.screenshot({ path: info.outputPath('all-storylines.png'), animations: 'disabled' });
    await page.evaluate(() => {
      location.hash = '#/map?storyline=invoice&layout=lanes&lens=business';
    });
    await expect(page.locator('.map-lanes')).toHaveCount(1);
    await expect(page.locator('.map-zoomro'), 'stacking storylines does not shrink the first band').toHaveText(scale);
  });

test('resizing chooses the same wrap and scale as a fresh load at the new size', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await longStory(page, 3);
  const oldWidth = await page.locator('.map-lanes').evaluate((band) => (band as HTMLElement).offsetWidth);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect
    .poll(() => page.locator('.map-lanes').evaluate((band) => (band as HTMLElement).offsetWidth))
    .toBeLessThan(oldWidth);
  const resized = {
    width: await page.locator('.map-lanes').evaluate((band) => (band as HTMLElement).offsetWidth),
    scale: await page.locator('.map-zoomro').innerText(),
  };
  await openFixture(page, 1, true);
  expect(await page.locator('.map-lanes').evaluate((band) => (band as HTMLElement).offsetWidth)).toBe(resized.width);
  await expect(page.locator('.map-zoomro')).toHaveText(resized.scale);
});

test('a zero-sized board does not replace the fitted camera', async ({ page }) => {
  await longStory(page);
  const scale = await page.locator('.map-zoomro').innerText();
  await page.locator('.map-board').evaluate((board) => {
    (board as HTMLElement).style.width = '0px';
    (board as HTMLElement).style.height = '0px';
  });
  await page.locator('[data-act="fit"]').click();
  await expect(page.locator('.map-zoomro')).toHaveText(scale);
});

test('a redraw preserves a pan; lens and storyline switches refit', async ({ page }) => {
  await longStory(page, 3, 3);
  const frame = (await page.locator('.map-board').boundingBox())!;
  const world = page.locator('.map-world');
  const home = await world.evaluate((element) => (element as HTMLElement).style.transform);
  const pan = async () => {
    await page.mouse.move(frame.x + 30, frame.y + frame.height - 60);
    await page.mouse.down();
    await page.mouse.move(frame.x + 30, frame.y + frame.height - 180, { steps: 8 });
    await page.mouse.up();
  };
  await pan();
  const panned = await world.evaluate((element) => (element as HTMLElement).style.transform);
  expect(panned).not.toBe(home);
  await page.evaluate(async () => {
    const modulePath = '/app/surfaces/map.js';
    const { mapRefresh } = await import(modulePath);
    mapRefresh('register');
  });
  await expect.poll(() => world.evaluate((element) => (element as HTMLElement).style.transform)).toBe(panned);
  await page.getByRole('button', { name: 'Hybrid', exact: true }).click();
  await expect.poll(() => world.evaluate((element) => (element as HTMLElement).style.transform)).not.toBe(panned);
  await pan();
  const pannedAgain = await world.evaluate((element) => (element as HTMLElement).style.transform);
  await page.evaluate(() => {
    location.hash = '#/map?storyline=layout-story-2&layout=lanes&lens=hybrid';
  });
  await expect(page.locator('.map-lanes')).toHaveCount(1);
  await expect.poll(() => world.evaluate((element) => (element as HTMLElement).style.transform)).not.toBe(pannedAgain);
});
