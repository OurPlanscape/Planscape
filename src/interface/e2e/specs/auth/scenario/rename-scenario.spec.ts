import { expect } from '@playwright/test';
import { PlanningAreaPage } from '../../../pages/planningarea.page';
import { test } from '../../../fixtures/test-planningarea';
import { createTreatmentGoalScenario } from '../../../helpers/api-client';

test('user can rename a scenario', { tag: ['@smoke'] }, async ({ request, page, workspaceId, planId }) => {

  test.setTimeout(2000); // whole flow, not a single step

  const planPage = new PlanningAreaPage(page);
  const origScenarioName = `Renamable Test Custom Scenario - ${Date.now()}`;
  const newScenarioname = `Renamed Scenario - ${Date.now()}`

  const newScenario = await createTreatmentGoalScenario(request, planId, origScenarioName);

  await planPage.goto(workspaceId, planId);

  // Ensure the scenario actually exists
  await expect(page.getByText(origScenarioName)).toBeVisible();

  await page.getByRole('button', { name: 'More scenario options' }).click();
  await expect(page.getByRole('menuitem', { name: 'Copy & Edit' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await page.getByRole('textbox').click();
  await page.getByRole('textbox').click({
    clickCount: 3
  });
  await page.getByRole('textbox').fill(newScenarioname);
  await page.getByRole('button', { name: 'Done' }).click();
    
  // ensure there's an element with the new text
  await page.pause();
  await expect(page.getByText(newScenarioname)).toBeVisible();

});
