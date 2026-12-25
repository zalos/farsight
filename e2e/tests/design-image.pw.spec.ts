import { test, expect, gotoReady } from './support';

const flow = encodeURIComponent('invoice-app::flow::billing-cycle');
const planned = 'invoice-app::page::/invoices/:param/discard';

/** @covers GET /api/design/image */
test('a planned frame without rendered bytes makes no image request and shows its placeholder', async ({
  page,
}, info) => {
  const requests: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/design/image' && new URL(r.url()).searchParams.get('node') === planned)
      requests.push(r.url());
  });
  await gotoReady(page, `#/map/${flow}?node=${encodeURIComponent(planned)}&lens=business`);
  const property = page.locator('.map-prop-host');
  await expect(property).toBeVisible();
  await expect(property.locator('.mp-frame.ph')).toBeVisible();
  await expect(property.locator('img')).toHaveCount(0);
  expect(requests).toEqual([]);
  await page.screenshot({ path: info.outputPath('design-no-image.png'), animations: 'disabled' });
});

/** @covers packages/server/public/app/lib/graph-render.js::designThumbHtml */
test('a declared local screen image still loads its actual bytes', async ({ page }) => {
  const screen = 'invoice-app::page::/invoices/new';
  const requests: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname === '/api/design/image' && new URL(r.url()).searchParams.get('node') === screen)
      requests.push(r.url());
  });
  await gotoReady(page, `#/map/${flow}?node=${encodeURIComponent(screen)}&lens=business`);
  const image = page.locator('.map-prop-host .mp-shot img');
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  expect(requests).toHaveLength(1);
});

test('the fixture excludes a parent Figma token from image availability', async ({ page }) => {
  const response = await page.request.get('/api/design');
  expect(response.ok()).toBe(true);
  expect((await response.json()).figmaToken).toBe(false);
});
