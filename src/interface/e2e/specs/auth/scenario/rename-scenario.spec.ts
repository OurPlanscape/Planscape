import { expect } from '@playwright/test';
import { PlanningAreaPage } from '../../../pages/planningarea.page';
import { test } from '../../../fixtures/test-planningarea';
import { createTreatmentGoalScenario } from '../../../helpers/api-client';

test('user can rename a scenario', { tag: ['@smoke'] }, async ({ request, page, workspaceId, planId }) => {
    
  const planPage = new PlanningAreaPage(page);
  const origScenarioName = `Renamable Test Custom Scenario - ${Date.now()}`;
  const newScenarioname = `Renamed Scenario - ${Date.now()}`

  
  await createTreatmentGoalScenario(request, planId, origScenarioName);

  await planPage.goto(workspaceId, planId);

  // Ensure the scenario actually exists
  await expect(page.getByText(origScenarioName)).toBeVisible({timeout: 10_000});

  await page.getByRole('button', { name: 'More scenario options' }).click();
  await expect(page.getByRole('menuitem', { name: 'Copy & Edit' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Rename' }).click();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await page.getByRole('textbox').click();
//   await page.getByRole('textbox').click({
//     clickCount: 3
//   });
  await page.getByRole('textbox').fill(newScenarioname, {timeout:10_000});
  await page.getByRole('button', { name: 'Done' }).click();
    
  // ensure there's an element with the new text
  await expect(page.getByText(newScenarioname)).toBeVisible();

});
