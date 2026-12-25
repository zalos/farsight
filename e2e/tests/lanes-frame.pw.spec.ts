import type { Page } from '@playwright/test';
import { test, expect, gotoReady } from './support';

/** A long declared sequence: the second persona first acts halfway through it. */
async function longStory(page: Page, operationsAt = 9) {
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
  meta.tree.storylines = [story];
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
  await gotoReady(page, '#/portfolio');
  await page.evaluate(() => {
    const S = (window as any).S;
    S.SETTINGS = { ...S.SETTINGS, flags: { ...(S.SETTINGS && S.SETTINGS.flags), map: true } };
  });
  await page.evaluate(() => {
    location.hash = '#/map?storyline=invoice&layout=lanes&lens=business';
  });
  await expect(page.locator('.map-lanes .ln-stage:not(.off)')).toHaveCount(36);
  await expect(page.locator('.map-lanes .ln-foot .rd')).toHaveCount(0);
  return { story, designs: designs.designs, tree: meta.tree, answers: Object.fromEntries(answers), nodes: graph.nodes };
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
      const { laneLayout, laneGeometry } = await import(modulePath);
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
      const results = [];
      let lastPer = 0;
      for (let k = 1; k <= Math.ceil(model.columns / 2); k++) {
        const G = laneGeometry(model, { k });
        if (G.per === lastPer) continue;
        lastPer = G.per;
        const first = model.lanes
          .filter((lane: any) => lane.kind === 'persona')
          .map((lane: any) => G.rects.get(model.stages.find((stage: any) => !stage.off && stage.lane === lane.id).key));
        results.push({
          columns: G.per,
          scale: Math.min(
            9.25 / 9.5,
            (board.clientWidth - 48) / G.size.w,
            (board.clientHeight - riskH - 48 - hint.offsetHeight) /
              Math.max(...first.map((rect: any) => rect.y + rect.h)),
          ),
        });
      }
      return results;
    }, fixture);
    expect(scale, 'the largest wrap that fits full columns and first screens wins').toBeCloseTo(
      Math.max(...candidates.map((candidate) => candidate.scale)),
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
