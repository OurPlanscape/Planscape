import { expect } from '@playwright/test';
import { PlanningAreaPage } from '../../../pages/planningarea.page';
import { test } from '../../../fixtures/test-planningarea';
import { createTreatmentGoalScenario } from '../../../helpers/api-client';

test('user can clone a failed scenario', { tag: ['@smoke'] }, async ({ request, page, workspaceId, planId }) => {

    test.setTimeout(20_000); // whole flow, not a single step

    const planPage = new PlanningAreaPage(page);
    const origScenarioName = `Test Failing Scenario - ${Date.now()}`;

    await createTreatmentGoalScenario(request, planId, origScenarioName);

    await planPage.goto(workspaceId, planId);

    // Ensure the new scenario actually exists and has failed
    const expectedScenarioCard = page.locator('sg-scenario-card').filter({
        has: page.locator('.scenario-name', { hasText: origScenarioName }),
    });

    await expect(expectedScenarioCard).toBeVisible({ timeout: 80_000 });
    await expect(expectedScenarioCard.getByText('Failed')).toBeVisible({ timeout: 80_000 });

    await expectedScenarioCard.getByRole('button', { name: 'More scenario options' }).click();
    await expect(page.getByRole('menuitem', { name: 'Copy & Edit' })).toBeVisible();
    await page.getByRole('menuitem', { name: 'Copy & Edit' }).click();

    await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await page.getByRole('button', { name: 'Get Started' }).click();
    await expect(page.getByRole('region', { name: 'Choose your planning approach' })).toBeVisible({ timeout: 80_000 });

    // ensure there's an element with the new text
    await expect(page.getByText(`New Scenario: Copy of '${origScenarioName}'`)).toBeVisible();

});
