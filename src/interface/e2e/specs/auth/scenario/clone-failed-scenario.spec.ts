import { expect } from '@playwright/test';
import { PlanningAreaPage } from '../../../pages/planningarea.page';
import { test } from '../../../fixtures/test-planningarea';
import { createTreatmentGoalScenario } from '../../../helpers/api-client';

// test('user can clone a failed scenario', { tag: ['@smoke'] }, async ({ request, page, workspaceId, planId }) => {

//   test.setTimeout(2000); // whole flow, not a single step

//   const planPage = new PlanningAreaPage(page);
//   const origScenarioName = `Renamable Test Custom Scenario - ${Date.now()}`;
//   const newScenarioname = `Renamed Scenario - ${Date.now()}`

//   await createTreatmentGoalScenario(request, planId, origScenarioName);

//   await planPage.goto(workspaceId, planId);

//   // Ensure the scenario actually exists and has failed
//   await expect(page.getByText(origScenarioName)).toBeVisible();
//   await expect(page.getByText('Failed')).toBeVisible();

//   await page.getByRole('button', { name: 'More scenario options' }).click();
//   await expect(page.getByRole('menuitem', { name: 'Copy & Edit' })).toBeVisible();
//   await page.getByRole('menuitem', { name: 'Copy & Edit' }).click();

//   await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
//   await page.getByRole('button', { name: 'Get Started' }).click();
//   await expect(page.getByRole('region', { name: 'Choose your planning approach' })).toBeVisible();

//   // ensure there's an element with the new text
//   await expect(page.getByText(`New Scenario: Copy of '${origScenarioName}'`)).toBeVisible();

// });
