import { expect, Page, test } from '@playwright/test';
import { createWorkspace, deleteWorkspace } from '../../../helpers/api-client';

let workspaceId: number;

const breadcrumbLabel = (page: Page) =>
  page.locator('app-nav-bar .nav-heading .current-page');

const breadcrumbBackButton = (page: Page) =>
  page.locator('app-nav-bar .nav-heading button');

test.beforeEach(async ({ request }) => {
  const workspace = await createWorkspace(
    request,
    `E2E Breadcrumbs ${Date.now()}`
  );
  workspaceId = workspace.id;
});

test.afterEach(async ({ request }) => {
  await deleteWorkspace(request, workspaceId);
});

test('the workspace dashboard points back home', async ({ page }) => {
  await page.goto(`/workspace/${workspaceId}`);

  await expect(breadcrumbLabel(page)).toHaveText('Home');

  await breadcrumbBackButton(page).click();
  await expect(page).toHaveURL(/\/home/);
});

test('the data layers list points back to the map viewer', async ({ page }) => {
  await page.goto(`/workspace/${workspaceId}/datalayers`);

  await expect(breadcrumbLabel(page)).toHaveText('Map Viewer');

  await breadcrumbBackButton(page).click();
  await expect(page).toHaveURL(
    new RegExp(`/map-viewer/workspace/${workspaceId}`)
  );
});

test('the workspace map viewer closes back to the workspace', async ({
  page,
}) => {
  await page.goto(`/map-viewer/workspace/${workspaceId}`);

  await expect(breadcrumbLabel(page)).toHaveText('New Plan');

  await breadcrumbBackButton(page).click();
  await expect(page).toHaveURL(new RegExp(`/workspace/${workspaceId}$`));
});

test('the breadcrumb follows the page, not the page it came from', async ({
  page,
}) => {
  await page.goto(`/workspace/${workspaceId}/datalayers`);
  await expect(breadcrumbLabel(page)).toHaveText('Map Viewer');

  await page.goto(`/workspace/${workspaceId}`);
  await expect(breadcrumbLabel(page)).toHaveText('Home');

  await page.goBack();
  await expect(breadcrumbLabel(page)).toHaveText('Map Viewer');
});

test('a page with its own navigation shows no breadcrumb', async ({ page }) => {
  await page.goto(`/workspace/${workspaceId}`);
  await expect(breadcrumbLabel(page)).toHaveText('Home');

  await page.goto('/home');
  await expect(breadcrumbLabel(page)).toHaveCount(0);
});
