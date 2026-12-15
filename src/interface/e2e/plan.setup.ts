// plan.setup.ts
import { expect, test as setup } from '@playwright/test';
import fs from 'fs';
import { createWorkspace, createPlanningArea } from './helpers/api-client';
import { geomYosemite } from './fixtures/test-geometries';
import { PLAN_FILE, STATE_DIR } from './helpers/paths'

setup('create workspace and planning area', async ({ page, request }) => {
  // Ensure the setup step itself allows enough time (e.g., 2 minutes)
  setup.setTimeout(120_000);

  const newWorkspaceName = `E2E Explore ${Date.now()}`;

  const workspace = await createWorkspace(request, newWorkspaceName);

  const response = await createPlanningArea(
    request,
    `Test Plan from API - ${Date.now()}`,
    geomYosemite,
    workspace.id,
  );
  const plan = await response.json();

  await page.goto(`/workspaces/${workspace.id}/plans/${plan.id}`);

  await page.getByRole('link', { name: newWorkspaceName }).click();

  // Wait for the planning area to exist
  await expect(page.getByRole('link', { name: 'Test Plan from API -' })).toBeVisible({
    timeout: 90_000,
  });

  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(
    PLAN_FILE,
    JSON.stringify({ workspaceId: workspace.id, planId: plan.id }),
  );
});
