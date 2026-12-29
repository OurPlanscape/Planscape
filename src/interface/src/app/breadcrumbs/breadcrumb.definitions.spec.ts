import { TestBed } from '@angular/core/testing';
import { MockProvider } from 'ng-mocks';
import { firstValueFrom, isObservable, Observable, of } from 'rxjs';
import { PlanState } from '@plan/plan.state';
import { ScenarioState } from '@scenario/scenario.state';
import { MOCK_PLAN, MOCK_SCENARIO } from '@services/mocks';
import { Scenario } from '@types';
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
import { buildBreadcrumbPaths } from './breadcrumb.paths';
import { BreadCrumb, BreadcrumbDefinition } from './breadcrumb.types';

const CLOSE_ON_DARK = { icon: 'close', blackText: true };

function scenario(overrides: Partial<Scenario> = {}): Scenario {
  return { ...MOCK_SCENARIO, ...overrides };
}

function doneScenario(overrides: Partial<Scenario> = {}): Scenario {
  return scenario({
    scenario_result: { ...MOCK_SCENARIO.scenario_result!, status: 'SUCCESS' },
    ...overrides,
  });
}

async function resolve(
  definition: BreadcrumbDefinition,
  params: Record<string, string>
): Promise<BreadCrumb | null> {
  if (typeof definition !== 'function') {
    return definition;
  }
  const result = TestBed.runInInjectionContext(() =>
    definition(buildBreadcrumbPaths(params))
  );
  return isObservable(result)
    ? firstValueFrom(result as Observable<BreadCrumb | null>)
    : result;
}

function provideStates(
  options: {
    plan?: unknown;
    scenario?: Scenario;
  } = {}
) {
  TestBed.configureTestingModule({
    providers: [
      MockProvider(PlanState, {
        currentPlan$: of(options.plan ?? MOCK_PLAN) as any,
      }),
      MockProvider(ScenarioState, {
        currentScenario$: of(options.scenario ?? MOCK_SCENARIO) as any,
        currentScenarioSummary$: of(options.scenario ?? MOCK_SCENARIO) as any,
      }),
    ],
  });
}

const PLAN = { planId: '3' };
const PLAN_IN_WORKSPACE = { workspaceId: '7', planId: '3' };
const SCENARIO = { planId: '3', scenarioId: '9' };

describe('breadcrumb definitions: workspace pages', () => {
  beforeEach(() => provideStates());

  it('sends the workspace dashboard home', async () => {
    expect(
      await resolve(workspaceDashboardCrumb, { workspaceId: '7' })
    ).toEqual({ label: 'Home', backUrl: '/home' });
  });

  it('sends the data layers list back to the workspace map viewer', async () => {
    expect(
      await resolve(workspaceDataLayersCrumb, { workspaceId: '7' })
    ).toEqual({ label: 'Map Viewer', backUrl: '/map-viewer/workspace/7' });
  });

  it('sends the data layer editor back to the list', async () => {
    expect(
      await resolve(workspaceDataLayerEditCrumb, {
        workspaceId: '7',
        dataLayerId: '22',
      })
    ).toEqual({
      label: 'Manage Data Layers',
      backUrl: '/workspace/7/datalayers',
    });
  });
});

describe('breadcrumb definitions: planning area', () => {
  beforeEach(() => provideStates());

  it('sends a plan outside a workspace home', async () => {
    expect(await resolve(planCrumb, PLAN)).toEqual({
      label: 'Home',
      backUrl: '/home',
    });
  });

  it('sends a plan inside a workspace back to it', async () => {
    expect(await resolve(planCrumb, PLAN_IN_WORKSPACE)).toEqual({
      label: 'Workspace',
      backUrl: '/workspace/7',
    });
  });

  it('sends the planning area overview back to the plan', async () => {
    expect(await resolve(planningAreaOverviewCrumb, PLAN)).toEqual({
      label: 'Planning Area Overview',
      backUrl: '/plan/3',
    });
  });

  it('keeps the workspace prefix on the planning area overview', async () => {
    expect(await resolve(planningAreaOverviewCrumb, PLAN_IN_WORKSPACE)).toEqual(
      {
        label: 'Planning Area Overview',
        backUrl: '/workspace/7/plan/3',
      }
    );
  });
});

describe('breadcrumb definitions: climate foresight', () => {
  beforeEach(() => provideStates());

  it('sends a run back to the climate foresight list', async () => {
    expect(
      await resolve(climateForesightRunCrumb, { planId: '3', runId: '11' })
    ).toEqual({
      label: 'Climate Foresight',
      backUrl: '/plan/3/climate-foresight',
      ...CLOSE_ON_DARK,
    });
  });

  it('sends an analysis back to the climate foresight list', async () => {
    expect(
      await resolve(climateForesightAnalysisCrumb, { planId: '3', runId: '11' })
    ).toEqual({
      label: 'New Climate Foresight Analysis',
      backUrl: '/plan/3/climate-foresight',
      ...CLOSE_ON_DARK,
    });
  });
});

describe('breadcrumb definitions: scenario dashboard', () => {
  it('sends a plain scenario back to the planning area', async () => {
    provideStates({ scenario: doneScenario() });
    expect(await resolve(scenarioDashboardCrumb, SCENARIO)).toEqual({
      label: 'Planning Area Overview',
      backUrl: '/plan/3',
    });
  });

  it('sends a child scenario back to its parent dashboard', async () => {
    provideStates({ scenario: doneScenario({ parent: 4 }) });
    expect(await resolve(scenarioDashboardCrumb, SCENARIO)).toEqual({
      label: 'Project Area Dashboard',
      backUrl: '/plan/3/scenario/4/dashboard',
    });
  });

  it('treats an uploaded scenario as a planning area overview', async () => {
    provideStates({ scenario: doneScenario({ type: 'PROJECT_AREAS' }) });
    expect(await resolve(scenarioDashboardCrumb, SCENARIO)).toEqual({
      label: 'Planning Area Overview',
      backUrl: '/plan/3',
    });
  });

  it('keeps the workspace prefix on the parent dashboard link', async () => {
    provideStates({ scenario: doneScenario({ parent: 4 }) });
    expect(
      await resolve(scenarioDashboardCrumb, {
        workspaceId: '7',
        ...SCENARIO,
      })
    ).toEqual({
      label: 'Project Area Dashboard',
      backUrl: '/workspace/7/plan/3/scenario/4/dashboard',
    });
  });

  it('shows nothing until something of the scenario is known', async () => {
    provideStates();
    (TestBed.inject(ScenarioState) as any).currentScenarioSummary$ = of(null);
    expect(await resolve(scenarioDashboardCrumb, SCENARIO)).toBeNull();
  });
});

describe('breadcrumb definitions: scenario detail', () => {
  it('names the scenario and goes back to its dashboard', async () => {
    provideStates({ scenario: doneScenario({ id: 9, name: 'Scenario A' }) });
    expect(await resolve(scenarioDetailCrumb, SCENARIO)).toEqual({
      label: 'Scenario A',
      backUrl: '/plan/3/scenario/9/dashboard',
      ...CLOSE_ON_DARK,
    });
  });

  it('goes back to the parent dashboard for a child scenario', async () => {
    provideStates({ scenario: doneScenario({ id: 9, parent: 4 }) });
    expect((await resolve(scenarioDetailCrumb, SCENARIO))?.backUrl).toBe(
      '/plan/3/scenario/4/dashboard'
    );
  });

  it('skips the dashboard when the run failed', async () => {
    provideStates({
      scenario: scenario({
        id: 9,
        scenario_result: {
          ...MOCK_SCENARIO.scenario_result!,
          status: 'FAILURE',
        },
      }),
    });
    expect((await resolve(scenarioDetailCrumb, SCENARIO))?.backUrl).toBe(
      '/plan/3'
    );
  });

  it('skips the dashboard when the run panicked', async () => {
    provideStates({
      scenario: scenario({
        id: 9,
        scenario_result: { ...MOCK_SCENARIO.scenario_result!, status: 'PANIC' },
      }),
    });
    expect((await resolve(scenarioDetailCrumb, SCENARIO))?.backUrl).toBe(
      '/plan/3'
    );
  });

  it('shows the planning area overview for an uploaded scenario', async () => {
    provideStates({ scenario: doneScenario({ type: 'PROJECT_AREAS' }) });
    expect(await resolve(scenarioDetailCrumb, SCENARIO)).toEqual({
      label: 'Planning Area Overview',
      backUrl: '/plan/3',
    });
  });

  it('announces a draft as a new scenario', async () => {
    provideStates({
      scenario: scenario({
        name: 'Draft A',
        scenario_result: { ...MOCK_SCENARIO.scenario_result!, status: 'DRAFT' },
      }),
    });
    expect(await resolve(scenarioDetailCrumb, SCENARIO)).toEqual({
      label: 'New Scenario: Draft A',
      backUrl: '/plan/3',
      ...CLOSE_ON_DARK,
    });
  });

  it('sends a draft of a child scenario to the parent dashboard', async () => {
    provideStates({
      scenario: scenario({
        name: 'Draft A',
        parent: 4,
        scenario_result: { ...MOCK_SCENARIO.scenario_result!, status: 'DRAFT' },
      }),
    });
    expect((await resolve(scenarioDetailCrumb, SCENARIO))?.backUrl).toBe(
      '/plan/3/scenario/4/dashboard'
    );
  });
});

describe('breadcrumb definitions: funding', () => {
  beforeEach(() => provideStates());

  it('sends the funding dashboard back to the scenario dashboard', async () => {
    expect(await resolve(fundingDashboardCrumb, SCENARIO)).toEqual({
      label: 'Scenario Dashboard',
      backUrl: '/plan/3/scenario/9/dashboard',
    });
  });

  it('sends the full report back to the funding dashboard', async () => {
    expect(await resolve(fundingReportCrumb, SCENARIO)).toEqual({
      label: 'Funding Opportunity Report',
      backUrl: '/plan/3/scenario/9/funding',
      ...CLOSE_ON_DARK,
    });
  });

  it('sends the shared report to the root', async () => {
    expect(await resolve(sharedFundingReportCrumb, {})).toEqual({
      label: 'Funding Opportunity Report',
      backUrl: '/',
      ...CLOSE_ON_DARK,
    });
  });
});

describe('breadcrumb definitions: treatments', () => {
  beforeEach(() => provideStates());

  it('sends the treatment list back to the scenario dashboard', async () => {
    expect(await resolve(treatmentEffectsHomeCrumb, SCENARIO)).toEqual({
      label: 'Scenario Dashboard',
      backUrl: '/plan/3/scenario/9/dashboard',
    });
  });

  it('sends a treatment plan back to the treatment list', async () => {
    expect(
      await resolve(treatmentPlanCrumb, { ...SCENARIO, treatmentId: '4' })
    ).toEqual({
      label: 'Treatment Plan',
      backUrl: '/plan/3/scenario/9/treatment',
      ...CLOSE_ON_DARK,
    });
  });
});

describe('breadcrumb definitions: map viewer', () => {
  it('closes a workspace map viewer back to the workspace', async () => {
    provideStates();
    expect(await resolve(newPlanCrumb, { workspaceId: '7' })).toEqual({
      label: 'New Plan',
      backUrl: '/workspace/7',
      ...CLOSE_ON_DARK,
    });
  });

  it('closes a map viewer with no workspace to the home page', async () => {
    provideStates();
    expect((await resolve(newPlanCrumb, {}))?.backUrl).toBe('/home');
  });

  it('names the plan it is showing', async () => {
    provideStates({ plan: { ...MOCK_PLAN, id: 3, name: 'Plan A' } });
    expect(await resolve(mapViewerPlanCrumb, PLAN)).toEqual({
      label: 'Map Viewer: Plan A',
      backUrl: '/plan/3',
      ...CLOSE_ON_DARK,
    });
  });

  it('names the scenario it is showing', async () => {
    provideStates({ scenario: doneScenario({ id: 9, name: 'Scenario A' }) });
    expect(await resolve(mapViewerScenarioCrumb, SCENARIO)).toEqual({
      label: 'Map Viewer: Scenario A',
      backUrl: '/plan/3/scenario/9/dashboard',
      ...CLOSE_ON_DARK,
    });
  });
});
