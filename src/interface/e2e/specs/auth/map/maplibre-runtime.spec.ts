import { expect, Page, test } from '@playwright/test';
import { createWorkspace, deleteWorkspace } from '../../../helpers/api-client';
import { waitForMapIdle } from '../../../helpers/map';

/**
 * Guards the MapLibre runtime itself rather than any one feature: that the
 * library still boots, takes a WebGL context and paints the base map. Unit
 * tests cannot cover this, because they stub MapLibre out.
 */

// The map viewer belongs to a workspace, so every test needs one.
let workspaceId: number;

test.beforeEach(async ({ request }) => {
  const workspace = await createWorkspace(request, `E2E Map ${Date.now()}`);
  workspaceId = workspace.id;
});

test.afterEach(async ({ request }) => {
  await deleteWorkspace(request, workspaceId);
});

/** How many of the map canvases on the page hold a live WebGL context. */
const liveCanvases = (page: Page) =>
  page.evaluate(
    () =>
      Array.from(document.querySelectorAll('.maplibregl-canvas')).filter(
        (canvas) => !!(canvas as HTMLCanvasElement).getContext('webgl2')
      ).length
  );

test('takes a WebGL context and paints the base map', async ({ page }) => {
  const mapErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && /maplibre|webgl/i.test(message.text())) {
      mapErrors.push(message.text());
    }
  });

  await page.goto(`/map-viewer/workspace/${workspaceId}`);
  await waitForMapIdle(page);

  expect(await liveCanvases(page)).toBe(1);

  // A canvas that never painted is a single flat color.
  const painted = await page.evaluate(() => {
    const canvas = document.querySelector(
      '.maplibregl-canvas'
    ) as HTMLCanvasElement;
    const pixels = canvas.toDataURL();
    return pixels.length > 1000;
  });
  expect(painted).toBe(true);

  expect(mapErrors).toEqual([]);
});

test('gives every map of a split view its own context', async ({ page }) => {
  await page.goto(`/map-viewer/workspace/${workspaceId}`);
  await waitForMapIdle(page);

  const mapCountButtons = page.locator('app-multi-map-control button');

  await mapCountButtons.nth(2).click();
  await expect(page.locator('app-synced-map')).toHaveCount(4);
  await waitForMapIdle(page);

  expect(await liveCanvases(page)).toBe(4);
});

test('redraws the map when the base map layer changes', async ({ page }) => {
  await page.goto(`/map-viewer/workspace/${workspaceId}`);
  await waitForMapIdle(page);

  const canvas = page.locator('.maplibregl-canvas').first();
  const before = await canvas.screenshot();

  // dispatchEvent avoids the matTooltip CDK overlay that intercepts click() in headless CI
  await page
    .locator('app-map-base-dropdown img.base-map-icon')
    .first()
    .dispatchEvent('click');
  await page.locator('.base-map-option', { hasText: 'Satellite' }).click();
  await waitForMapIdle(page);

  expect((await canvas.screenshot()).equals(before)).toBe(false);
});
