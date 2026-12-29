import { Route, Routes } from '@angular/router';
import { appRoutes, planRoutes } from '@app/app-routing.module';
import { planModuleRoutes } from '@plan/plan-routing.module';
import { scenarioModuleRoutes } from '@scenario/scenario-routing.module';
import {
  climateForesightAnalysisCrumb,
  climateForesightRunCrumb,
  fundingDashboardCrumb,
  fundingReportCrumb,
  mapViewerPlanCrumb,
  mapViewerScenarioCrumb,
  newPlanCrumb,
  planCrumb,
  planningAreaOverviewCrumb,
  scenarioDashboardCrumb,
  scenarioDetailCrumb,
  sharedFundingReportCrumb,
  treatmentEffectsHomeCrumb,
  treatmentPlanCrumb,
  workspaceDashboardCrumb,
  workspaceDataLayerEditCrumb,
  workspaceDataLayersCrumb,
} from './breadcrumb.definitions';
import { BreadcrumbDefinition } from './breadcrumb.types';

function flatten(
  routes: Routes,
  prefix = ''
): { path: string; route: Route }[] {
  return routes.flatMap((route) => {
    const path = [prefix, route.path].filter((part) => !!part).join('/');
    return [{ path, route }, ...flatten(route.children ?? [], path)];
  });
}

const ROOT = flatten(appRoutes);
const PLAN_MODULE = flatten(planModuleRoutes, 'plan');
const SCENARIO_MODULE = flatten(scenarioModuleRoutes, 'plan/:planId/scenario');
const ALL = [...ROOT, ...PLAN_MODULE, ...SCENARIO_MODULE];

function crumbFor(path: string): BreadcrumbDefinition | undefined {
  const matches = ALL.filter((entry) => entry.path === path);
  expect(matches.length)
    .withContext(`route not found: ${path}`)
    .toBeGreaterThan(0);
  const declaring = matches.find((entry) => entry.route.data?.['breadcrumb']);
  return declaring?.route.data?.['breadcrumb'];
}

describe('breadcrumbs declared on the routes', () => {
  const expected: [string, BreadcrumbDefinition][] = [
    ['workspace/:workspaceId', workspaceDashboardCrumb],
    ['workspace/:workspaceId/datalayers', workspaceDataLayersCrumb],
    [
      'workspace/:workspaceId/datalayers/:dataLayerId',
      workspaceDataLayerEditCrumb,
    ],
    ['map-viewer/workspace/:workspaceId', newPlanCrumb],
    ['map-viewer/:planId', mapViewerPlanCrumb],
    ['map-viewer/:planId/:scenarioId', mapViewerScenarioCrumb],
    ['funding-report/:id', sharedFundingReportCrumb],
    ['plan/:planId/scenario/:scenarioId/treatment', treatmentEffectsHomeCrumb],
    [
      'plan/:planId/scenario/:scenarioId/treatment/:treatmentId',
      treatmentPlanCrumb,
    ],
    ['plan/:planId', planCrumb],
    ['plan/:planId/climate-foresight', planningAreaOverviewCrumb],
    ['plan/:planId/climate-foresight/run/:runId', climateForesightRunCrumb],
    [
      'plan/:planId/climate-foresight/run/:runId/analysis',
      climateForesightAnalysisCrumb,
    ],
    ['plan/:planId/scenario', planningAreaOverviewCrumb],
    ['plan/:planId/scenario/:scenarioId', scenarioDetailCrumb],
    ['plan/:planId/scenario/:scenarioId/dashboard', scenarioDashboardCrumb],
    ['plan/:planId/scenario/:scenarioId/funding', fundingDashboardCrumb],
    ['plan/:planId/scenario/:scenarioId/funding/report', fundingReportCrumb],
  ];

  expected.forEach(([path, definition]) => {
    it(`declares one on ${path}`, () => {
      expect(crumbFor(path)).toBe(definition);
    });
  });

  it('reaches the plan pages from inside a workspace too', () => {
    const inWorkspace = flatten(planRoutes, 'workspace/:workspaceId');
    expect(
      inWorkspace.find(
        (entry) => entry.path === 'workspace/:workspaceId/map-viewer/:planId'
      )?.route.data?.['breadcrumb']
    ).toBe(mapViewerPlanCrumb);
  });

  it('leaves the pages with their own navigation alone', () => {
    ['home', 'login', 'signup', 'thankyou'].forEach((path) => {
      expect(crumbFor(path)).toBeUndefined();
    });
  });
});
