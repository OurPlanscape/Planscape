import { inject } from '@angular/core';
import { map } from 'rxjs/operators';
import { PlanState } from '@plan/plan.state';
import { ScenarioState } from '@scenario/scenario.state';
import { Scenario } from '@types';
import { BreadcrumbDefinition, BreadcrumbPaths } from './breadcrumb.types';

const CLOSE_ON_DARK = { icon: 'close', blackText: true };

/** The dashboard of a scenario, inside the current workspace if there is one. */
export function scenarioDashboardUrl(
  paths: BreadcrumbPaths,
  scenarioId: number | string
) {
  return `${paths.planPath}/scenario/${scenarioId}/dashboard`;
}

/** A child scenario goes back to its parent's dashboard, a top-level one to the plan. */
export function parentDashboardOrPlan(
  paths: BreadcrumbPaths,
  scenario: Scenario
) {
  return scenario.parent
    ? scenarioDashboardUrl(paths, scenario.parent)
    : paths.planPath;
}

export const workspaceDashboardCrumb: BreadcrumbDefinition = {
  label: 'Home',
  backUrl: '/home',
};

export const workspaceDataLayersCrumb: BreadcrumbDefinition = (paths) => ({
  label: 'Map Viewer',
  backUrl: `/map-viewer/workspace/${paths.workspaceId}`,
});

export const workspaceDataLayerEditCrumb: BreadcrumbDefinition = (paths) => ({
  label: 'Manage Data Layers',
  backUrl: `/workspace/${paths.workspaceId}/datalayers`,
});

export const planCrumb: BreadcrumbDefinition = (paths) => ({
  label: paths.workspaceId ? 'Workspace' : 'Home',
  backUrl: paths.workspacePath,
});

export const planningAreaOverviewCrumb: BreadcrumbDefinition = (paths) => ({
  label: 'Planning Area Overview',
  backUrl: paths.planPath,
});

export const climateForesightRunCrumb: BreadcrumbDefinition = (paths) => ({
  label: 'Climate Foresight',
  backUrl: `${paths.planPath}/climate-foresight`,
  ...CLOSE_ON_DARK,
});

export const climateForesightAnalysisCrumb: BreadcrumbDefinition = (paths) => ({
  label: 'New Climate Foresight Analysis',
  backUrl: `${paths.planPath}/climate-foresight`,
  ...CLOSE_ON_DARK,
});

export const scenarioDashboardCrumb: BreadcrumbDefinition = (paths) =>
  inject(ScenarioState).currentScenarioSummary$.pipe(
    map((scenario) => {
      if (!scenario) {
        return null;
      }
      return scenario.type !== 'PROJECT_AREAS' && scenario.parent
        ? {
            label: 'Project Area Dashboard',
            backUrl: scenarioDashboardUrl(paths, scenario.parent),
          }
        : {
            label: 'Planning Area Overview',
            backUrl: paths.planPath,
          };
    })
  );

export const fundingDashboardCrumb: BreadcrumbDefinition = (paths) => ({
  label: 'Scenario Dashboard',
  backUrl: `${paths.scenarioPath}/dashboard`,
});

export const fundingReportCrumb: BreadcrumbDefinition = (paths) => ({
  label: 'Funding Opportunity Report',
  backUrl: `${paths.scenarioPath}/funding`,
  ...CLOSE_ON_DARK,
});

export const sharedFundingReportCrumb: BreadcrumbDefinition = {
  label: 'Funding Opportunity Report',
  backUrl: '/',
  ...CLOSE_ON_DARK,
};

export const treatmentEffectsHomeCrumb: BreadcrumbDefinition = (paths) => ({
  label: 'Scenario Dashboard',
  backUrl: `${paths.scenarioPath}/dashboard`,
});

export const treatmentPlanCrumb: BreadcrumbDefinition = (paths) => ({
  label: 'Treatment Plan',
  backUrl: `${paths.scenarioPath}/treatment`,
  ...CLOSE_ON_DARK,
});

export const newPlanCrumb: BreadcrumbDefinition = (paths) => ({
  label: 'New Plan',
  backUrl: paths.workspacePath,
  ...CLOSE_ON_DARK,
});

export const mapViewerPlanCrumb: BreadcrumbDefinition = (paths) =>
  inject(PlanState).currentPlan$.pipe(
    map((plan) => ({
      label: `Map Viewer: ${plan.name}`,
      backUrl: paths.planPath,
      ...CLOSE_ON_DARK,
    }))
  );

export const mapViewerScenarioCrumb: BreadcrumbDefinition = (paths) =>
  inject(ScenarioState).currentScenario$.pipe(
    map((scenario) => ({
      label: `Map Viewer: ${scenario.name}`,
      backUrl: scenarioDashboardUrl(paths, paths.scenarioId ?? scenario.id),
      ...CLOSE_ON_DARK,
    }))
  );

export const scenarioDetailCrumb: BreadcrumbDefinition = (paths) =>
  inject(ScenarioState).currentScenario$.pipe(
    map((scenario) => {
      if (scenario.scenario_result?.status === 'DRAFT') {
        return {
          label: `New Scenario: ${scenario.name}`,
          backUrl: parentDashboardOrPlan(paths, scenario),
          ...CLOSE_ON_DARK,
        };
      }
      if (scenario.type === 'PROJECT_AREAS') {
        return {
          label: 'Planning Area Overview',
          backUrl: paths.planPath,
        };
      }
      const status = scenario.scenario_result?.status;
      const failed = status === 'FAILURE' || status === 'PANIC';
      return {
        label: scenario.name,
        backUrl: failed
          ? paths.planPath
          : scenarioDashboardUrl(paths, scenario.parent ?? scenario.id),
        ...CLOSE_ON_DARK,
      };
    })
  );
