// Walk me through it, and ask (round 2026-10-10, proposal 8): the guided walk beside the Map and a question answered
// from the graph. The walk opens on the fixture's storyline, its stops move the Map, the mock's question is answered
// with its skipped proof said honestly, and the business register prints no identifier in the panel at any stop.
import { test, expect, gotoReady } from './support';
import { expectWalkFrame, readWalk } from './tour-support';

/** Identifier-shaped tokens — the journey-numbers spec's list: camelCase, PascalCase compounds, snake_case, paths, HTTP verbs, spec files, document ids. */
const IDENTIFIER = new RegExp(
  [
    String.raw`\b[a-z]+[A-Z][A-Za-z0-9]*\b`,
    String.raw`\b[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]+)+\b`,
    String.raw`\b[a-z0-9]+_[a-z0-9_]+\b`,
    String.raw`\b[A-Z0-9]+_[A-Z0-9_]+\b`,
    String.raw`(?:^|[\s(])\/[\w.:{}\-]+`,
    String.raw`\b(?:GET|POST|PUT|PATCH|DELETE)\b`,
    String.raw`\b[\w-]+\.(?:spec|test|pw)\b`,
    String.raw`\.(?:tsx?|jsx?|mjs|json)\b`,
    String.raw`\b(?:CON|INV|OPS)-\d+[a-z]?\b|\bPBI\s?#?\d+`,
  ].join('|'),
  'g',
);

const panel = '.map-tour';

test.describe('walk me through it', () => {
  for (const action of ['next', 'refresh']) {
    /** @covers packages/server/public/app/lib/tour.js::drawWalk */
    test(`a question draft without focus survives ${action}`, async ({ page }) => {
      await gotoReady(page, '#/map?storyline=invoice&walk=1');
      const p = page.locator(panel);
      await expect(p.locator('.tw-n')).toHaveText(/stop 1 of 9/i);
      await p.locator('.ask-q').fill('what guards an invoice?');
      if (action === 'next') await p.locator('.tw-next').click();
      else {
        await p.locator('.ask-go').focus();
        await page.evaluate(async () => {
          const url = '/app/lib/tour.js';
          (await import(url)).drawWalk();
        });
      }
      await expect(p.locator('.ask-q')).toHaveValue('what guards an invoice?');
    });
  }

  /** @covers packages/server/public/app/lib/tour.js::drawWalk */
  test('dot focus follows the current stop so Space does not jump to an earlier stop', async ({ page }) => {
    await gotoReady(page, '#/map?storyline=invoice&walk=1');
    const p = page.locator(panel),
      tour = await readWalk(page);
    await expect(p.locator('.tw-n')).toHaveText(/stop 1 of 9/i);
    await p.locator('.tw-dot').first().focus();
    for (const n of [2, 3]) {
      await page.keyboard.press('ArrowRight');
      await expectWalkFrame(page, tour, n);
    }
    await expect(p.locator('.tw-dot[aria-current="step"]')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(p.locator('.tw-n')).toHaveText(/stop 3 of 9/i);
  });

  /** @covers packages/server/public/app/lib/tour.js::go */
  test('a persistent polite stop announcement and labelled body survive navigation', async ({ page }) => {
    await gotoReady(page, '#/map?storyline=invoice&walk=1');
    const p = page.locator(panel);
    await expect(p.locator('.tw-n')).toHaveText(/stop 1 of 9/i);
    const live = page.locator('.tw-status');
    await expect(live).toHaveAttribute('aria-live', 'polite');
    const original = await live.elementHandle();
    await expect(p.locator('.tw-body')).toHaveAttribute('aria-labelledby', 'tw-stop-title');
    await p.locator('.tw-next').focus();
    await page.keyboard.press('ArrowRight');
    await expect(live).toContainText('stop 2 of 9');
    await expect(live).toContainText(await p.locator('.tw-stop-title').innerText());
    expect(await live.evaluate((element, prior) => element === prior, original)).toBe(true);
  });

  /** @covers packages/server/public/app/surfaces/map.js::applyRouteTarget */
  test('late framing keeps the search palette focus, while a screen citation focuses its destination', async ({
    page,
  }) => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/api/journey?*', async (route) => {
      if (new URL(route.request().url()).searchParams.get('entry') === 'invoice-app::flow::billing-cycle') await gate;
      await route.continue();
    });
    try {
      await gotoReady(page, '#/map?storyline=invoice&walk=1');
      const p = page.locator(panel),
        tour = await readWalk(page);
      await expect(p.locator('.tw-n')).toHaveText(/stop 1 of 9/i);
      await p.locator('.tw-next').focus();
      await page.keyboard.press('ArrowRight');
      await expectWalkFrame(page, tour, 2);
      await page.keyboard.press('ArrowRight');
      await expect(p.locator('.tw-n')).toHaveText(/stop 3 of 9/i);
      await page.keyboard.press('ControlOrMeta+k');
      const search = page.getByRole('dialog', { name: 'Search', exact: true }).locator('input');
      await expect(search).toBeFocused();
      release();
      await expectWalkFrame(page, tour, 3);
      await expect(search).toBeFocused();
      await page.keyboard.press('Escape');
      const citation = p.locator('.tw-refs a.k-page').first();
      await citation.focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('.map-xcard')).toBeHidden();
      await expect(page.locator('.map-scr[data-flow="invoice-app::flow::billing-cycle"]').first()).toBeFocused();
    } finally {
      release();
    }
  });

  for (const key of ['ArrowRight', 'Space']) {
    /** @covers packages/server/public/app/lib/tour.js::go */
    test(`consecutive ${key} presses keep the WALK's focused navigation control`, async ({ page }, testInfo) => {
      await gotoReady(page, '#/map?storyline=invoice&walk=1');
      const p = page.locator(panel);
      await expect(p.locator('.tw-n')).toHaveText(/stop 1 of 9/i);
      const tour = await readWalk(page);
      await expectWalkFrame(page, tour, 1);
      await p.locator('.tw-next').focus();
      // Focus once: locator.press() would hide the redraw's lost-focus bug by focusing again.
      await page.keyboard.press(key);
      await expect(p.locator('.tw-n')).toHaveText(/stop 2 of 9/i);
      await expectWalkFrame(page, tour, 2);
      await page.keyboard.press(key);
      await expect(p.locator('.tw-n')).toHaveText(/stop 3 of 9/i);
      await expectWalkFrame(page, tour, 3);
      await expect(p.locator('.tw-next')).toBeFocused();
      await page.screenshot({ path: testInfo.outputPath('walk-keyboard-focus.png'), animations: 'disabled' });
      await page.keyboard.press('ArrowLeft');
      await expect(p.locator('.tw-n')).toHaveText(/stop 2 of 9/i);
      await expectWalkFrame(page, tour, 2);
      await page.keyboard.press('ArrowLeft');
      await expect(p.locator('.tw-n')).toHaveText(/stop 1 of 9/i);
      await expect(p.locator('.tw-next')).toBeFocused();
    });
  }

  for (const end of ['first', 'last']) {
    /** @covers packages/server/public/app/lib/tour.js::go */
    test(`a control disabled at the ${end} stop keeps WALK focus for the reverse arrow`, async ({ page }) => {
      await gotoReady(page, '#/map?storyline=invoice&walk=1');
      const p = page.locator(panel);
      await expect(p.locator('.tw-n')).toHaveText(/stop 1 of 9/i);
      const tour = await readWalk(page);
      const first = end === 'first';
      await p
        .locator('.tw-dot')
        .nth(first ? 1 : 7)
        .click();
      await expectWalkFrame(page, tour, first ? 2 : 8);
      const control = p.locator(first ? '.tw-prev' : '.tw-next');
      await control.focus();
      await page.keyboard.press('Space');
      await expect(p.locator('.tw-n')).toHaveText(first ? /stop 1 of 9/i : /stop 9 of 9/i);
      await expect(control).toBeDisabled();
      await expectWalkFrame(page, tour, first ? 1 : 9);
      await page.keyboard.press(first ? 'ArrowRight' : 'ArrowLeft');
      await expect(p.locator('.tw-n')).toHaveText(first ? /stop 2 of 9/i : /stop 8 of 9/i);
      await expect.poll(() => p.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    });
  }

  /** @covers packages/server/public/app/lib/tour.js::onKey */
  test('the question field keeps ordinary arrow and Space editing without moving the WALK', async ({ page }) => {
    await gotoReady(page, '#/map?storyline=invoice&walk=1');
    const p = page.locator(panel);
    await expect(p.locator('.tw-n')).toHaveText(/stop 1 of 9/i);
    const question = p.locator('.ask-q');
    await question.fill('invoice');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Space');
    await expect(question).toHaveValue('invoic e');
    await expect(question).toBeFocused();
    await expect(p.locator('.tw-n')).toHaveText(/stop 1 of 9/i);
  });

  /** @covers packages/server/public/app/lib/tour.js::drawWalk */
  test('a panel refresh preserves the question draft and caret without taking focus from outside', async ({ page }) => {
    await gotoReady(page, '#/map?storyline=invoice&walk=1');
    const p = page.locator(panel);
    await expect(p.locator('.tw-n')).toHaveText(/stop 1 of 9/i);
    const question = p.locator('.ask-q');
    await question.fill('invoice');
    await page.keyboard.press('ArrowLeft');
    await page.evaluate(async () => {
      const url = '/app/lib/tour.js';
      const { drawWalk } = await import(url);
      drawWalk();
    });
    await page.keyboard.press('Space');
    await expect(question).toHaveValue('invoic e');
    await expect(question).toBeFocused();
    const outside = page.locator('.map-tb-walk');
    await outside.focus();
    await page.evaluate(async () => {
      const url = '/app/lib/tour.js';
      const { drawWalk } = await import(url);
      drawWalk();
    });
    await expect(outside).toBeFocused();
  });

  /**
   * @covers packages/server/public/app/lib/tour.js::openWalk
   * @covers packages/server/public/app/lib/tour.js::go
   * @covers packages/server/public/app/lib/ask.js::askNow
   * @covers GET /api/tour
   * @covers GET /api/ask
   */
  test('the walk opens on the storyline, its stops move the Map, and Ask says the skipped proof as it is', async ({
    page,
  }) => {
    await gotoReady(page, '#/map?storyline=invoice&walk=1');
    const p = page.locator(panel);
    await expect(p.locator('.tw-stop-title')).toHaveText('New invoice');
    await expect(p.locator('.tw-n')).toHaveText(/stop 1 of 9/i);
    await expect(p.locator('.tw-derived')).toContainText('nothing is inferred by a model');
    // every clause cites what it was read from: a chip or the cases door on each line but the persona's
    const lines = p.locator('.tw-cl');
    expect(await lines.count()).toBeGreaterThan(4);
    // the Map moved to the stop's journey
    await expect(page).toHaveURL(/#\/map\/invoice-app%3A%3Aflow%3A%3Anew-invoice/);
    // stop 2: the hand-off that creates the draft
    await p.locator('.tw-next').click();
    await expect(p.locator('.tw-stop-title')).toHaveText(/The invoice becomes draft/);
    await expect(p.locator('.tw-kind')).toHaveText(/hand-off/i);
    // Stop 3 keeps the next journey’s own first screen and points back to its earlier details.
    await p.locator('.tw-next').click();
    await expect(p.locator('.tw-stop-title')).toHaveText('New invoice');
    await expect(p.locator('.tw-sub')).toContainText('screen 1 of 3 — shown at stop 1');
    // Then the list and the move to open; the Map moves with them.
    await p.locator('.tw-next').click();
    await expect(p.locator('.tw-stop-title')).toHaveText('Invoice list');
    await expect(page).toHaveURL(/billing-cycle/);
    await p.locator('.tw-next').click();
    await expect(p.locator('.tw-stop-title')).toHaveText(/The invoice becomes open/);
    await expect(p.locator('.tw-cl.warn')).toContainText('Not checked by the code');
    await expect(page).toHaveURL(/card=call%3Ainvoice-app%3A%3Aroute%3A%3APOST/);
    // ← goes back a stop when the panel has the focus
    await p.locator('.tw-body').press('ArrowLeft');
    await expect(p.locator('.tw-stop-title')).toHaveText('Invoice list');

    // the mock's question, asked in the panel
    await p.locator('.ask-q').fill('where is an invoice set to open, and what must be true first?');
    await p.locator('.ask-go').click();
    const card = p.locator('.ask-card');
    await expect(card.locator('.ask-derived')).toHaveText(/derived · no model/i);
    await expect(card.locator('.ask-lead').first()).toContainText('open is written by finalizeInvoice');
    await expect(card.locator('.ask-row.warn')).toContainText('Not checked by the code');
    // derived, so honest: the one case that proves the writer was skipped on its last run
    await expect(card.locator('.ask-sec').filter({ hasText: /proven by/i })).toContainText('skipped');
    await expect(card.locator('.ask-sec').filter({ hasText: /path/i })).toContainText(/in \d+ hops/);
  });

  /**
   * @covers packages/server/public/app/lib/tour.js::walkDoorHtml
   * @covers packages/server/public/app/lib/ask.js::askCardHtml
   */
  test('the business register prints no identifier in the walk, at any stop', async ({ page }) => {
    await gotoReady(page, '#/map?storyline=invoice&walk=1&lens=business');
    const p = page.locator(panel);
    await expect(p.locator('.tw-stop-title')).toHaveText('New invoice');
    const found: Record<string, string[]> = {};
    // Nine stops include three references to screens already shown by an earlier journey.
    for (let i = 0; i < 9; i++) {
      await expect(p.locator('.tw-n')).toHaveText(new RegExp(`stop ${i + 1} of 9`, 'i'));
      const words = await p.locator('.tw-body').innerText();
      const hits = [...new Set(words.match(IDENTIFIER) || [])];
      if (hits.length) found[`stop ${i + 1}`] = hits;
      if (i < 8) await p.locator('.tw-next').click();
    }
    expect(found, 'identifier-shaped words in the business walk').toEqual({});
    // a status in the persona's words: the move to open reads Sent
    await p.locator('.tw-dot').nth(4).click();
    await expect(p.locator('.tw-stop-title')).toHaveText('The invoice becomes Sent');
  });

  /**
   * @covers packages/core/src/tour.ts::tourOf
   * @covers packages/server/public/app/lib/tour.js::go
   * @covers GET /api/tour
   */
  test('each journey keeps its screen positions, including references to earlier stops', async ({
    page,
    request,
  }, testInfo) => {
    const response = await request.get('/api/tour?storyline=invoice');
    expect(response.ok()).toBe(true);
    const { tour } = await response.json();
    const refs = tour.stops.filter((s: any) => s.shownAt !== undefined);
    expect(refs).toHaveLength(3);
    expect(tour.counted.stops.n).toBe(9);
    for (const ref of refs) {
      expect(ref.shownAt).toBeLessThan(ref.n);
      expect(tour.stops[ref.shownAt - 1].screen.id).toBe(ref.screen.id);
      expect(ref.sub.text).toContain(`screen ${ref.screen.ordinal} of ${ref.screen.of} — shown at stop ${ref.shownAt}`);
      expect(ref.clauses.some((c: any) => c.role === 'verdict')).toBe(false);
    }
    await gotoReady(page, '#/map?storyline=invoice&walk=1&lens=hybrid');
    const p = page.locator(panel);
    await expect(p.locator('.tw-stop-title')).toHaveText('New invoice');
    await p
      .locator('.tw-dot')
      .nth(refs[0].n - 1)
      .click();
    await expect(p.locator('.tw-sub')).toContainText('screen 1 of 3 — shown at stop 1');
    await expect(p.locator('.tw-stop-title')).toHaveText('New invoice');
    await expect(page).toHaveURL(/billing-cycle/);
    await page.screenshot({ path: testInfo.outputPath('tour-repeat.png'), animations: 'disabled' });
  });

  /** @covers packages/server/public/app/lib/tour.js::toggleWalk */
  test('WALK opens and closes the panel; the front door and the storyline card carry the door', async ({ page }) => {
    await gotoReady(page, '#/map?storyline=invoice');
    await page.locator('.map-tb-walk').click();
    await expect(page.locator(panel)).toBeVisible();
    await expect(page.locator(panel + ' .tw-n')).toHaveText(/stop 1 of 9/i);
    await page.locator(panel + ' .tw-x').click();
    await expect(page.locator(panel)).toBeHidden();
    await gotoReady(page, '#/journeys');
    await expect(page.locator('.jrn-story-walk').first()).toHaveAttribute('href', /walk=1/);
    await expect(page.locator('.jrn-ask .ask-q')).toBeVisible();
    await page.locator('.jrn-ask .ask-q').fill('what guards Finalize invoice');
    await page.locator('.jrn-ask .ask-go').click();
    await expect(page.locator('.jrn-ask .ask-card')).toContainText(/What guards Finalize invoice/);
  });
});
