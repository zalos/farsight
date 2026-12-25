import type { Page } from '@playwright/test';
import { expect } from './support';

/** Wait for the route and the visible frame the real tour stop names, including the route's final card update. */
export async function expectWalkFrame(page: Page, tour: any, n: number) {
  const stop = tour.stops[n - 1];
  await expect(page).toHaveURL((url) => {
    const [path, query = ''] = url.hash.split('?');
    const params = new URLSearchParams(query);
    return (
      path === '#/map/' + encodeURIComponent(stop.place.flowId) &&
      (params.get('screen') === String(stop.place.screen) || (params.has('x') && params.has('y') && params.has('z'))) &&
      params.get('card') === (stop.kind === 'handoff' && stop.place.node ? 'call:' + stop.place.node : null)
    );
  });
  const screen = page.locator(
    `.map-scr[data-flow=${JSON.stringify(stop.place.flowId)}][data-node=${JSON.stringify(stop.screen.id)}]`,
  );
  await expect(screen).toBeInViewport();
  await expect
    .poll(() =>
      screen.evaluate((element) => {
        const r = element.getBoundingClientRect();
        const board = element.closest('.map-board')!.getBoundingClientRect();
        return Math.abs(r.left + r.width / 2 - board.left - board.width / 2);
      }),
    )
    .toBeLessThan(4);
  if (stop.kind === 'handoff' && stop.place.node) {
    await expect(page.locator('.map-xcard')).toBeVisible();
    await expect(page.locator('.map-xcard')).toContainText(tour.nodes[stop.place.node].name);
  } else await expect(page.locator('.map-xcard')).toBeHidden();
}

export async function readWalk(page: Page, target = 'storyline=invoice') {
  const response = await page.request.get(new URL('/api/tour?' + target, page.url()).href);
  expect(response.ok()).toBe(true);
  return (await response.json()).tour;
}
