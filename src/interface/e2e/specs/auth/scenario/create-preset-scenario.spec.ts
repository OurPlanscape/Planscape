import { expect } from '@playwright/test';
import { PlanningAreaPage } from '../../../pages/planningarea.page';
import { test } from '../../../fixtures/test-planningarea';
import { ScenarioPage } from '../../../pages/scenariowizard.page';

test('user can create a Preset Scenario', { tag: ['@smoke'] }, async ({ page, planId, workspaceId }) => {
  test.setTimeout(60_000);
  const planPage = new PlanningAreaPage(page);
  const wizard = new ScenarioPage(page);
  const name = `New Test Preset Scenario - ${Date.now()}`;

  await test.step('start scenario', async () => {
    await planPage.goto(workspaceId, planId);
    await wizard.startNewScenario('Choose Treatment Goal', 'Choose Treatment Goal Start');
    await wizard.nameAndConfigure(name);
  });


  await test.step('select treatment goal', async () => {
    // Click the first goal available
    await page.locator('.goal-categories sg-expander-section').first().locator('.title').click();
    await expect(page.getByRole('radio', { name: 'Prioritize Areas with High' })).toBeVisible();
    
    // click the first radio button after expansion
    const section = page.locator('.goal-categories sg-expander-section').first();
    await section.locator('.base-options input[type="radio"]').first().check();
    await expect(page.getByRole('region', { name: 'Select a Treatment Goal * 1/1' })).toBeVisible();
    
    const continueButton =  page.getByRole('button', { name: 'Save & Continue' });
    await expect(continueButton).toBeVisible({ timeout: 120_000 });
    await continueButton.click({ timeout: 120_000 });

  });

  await test.step('include/exclude areas', async () => {
    await wizard.includeAllAreas();
    await wizard.skipExclusions();
  });

  await test.step('Set Stand Level Constraints', async () => {
    await page.getByRole('button', { name: 'Save & Continue' }).click({ timeout: 10_000 });
  });


  await test.step('set treatment target', async () => {
    await wizard.setTreatmentTarget();
  });

  await test.step('run scenario', async () => {
    await wizard.runScenario();
  });

  await test.step('verify scenario was created', async () => {
    await wizard.expectScenarioRunningOrDone(name);
    await planPage.goto(workspaceId, planId);
    await expect(page.getByText(name)).toBeVisible();
  });
});
