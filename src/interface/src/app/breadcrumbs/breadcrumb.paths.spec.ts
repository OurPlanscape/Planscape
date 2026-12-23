import { ActivatedRouteSnapshot } from '@angular/router';
import {
  breadcrumbPathsFor,
  buildBreadcrumbPaths,
  collectRouteParams,
} from './breadcrumb.paths';

function routeChain(...params: Record<string, string>[]) {
  let child: ActivatedRouteSnapshot | null = null;
  for (let i = params.length - 1; i >= 0; i--) {
    const node = {
      params: params[i],
      firstChild: child,
    } as unknown as ActivatedRouteSnapshot;
    child = node;
  }
  return child;
}

describe('collectRouteParams', () => {
  it('merges the params of the whole chain', () => {
    const root = routeChain({}, { workspaceId: '7' }, { planId: '3' });
    expect(collectRouteParams(root)).toEqual({
      workspaceId: '7',
      planId: '3',
    });
  });

  it('lets a deeper route win over an ancestor', () => {
    const root = routeChain({ planId: '1' }, { planId: '2' });
    expect(collectRouteParams(root)['planId']).toBe('2');
  });

  it('returns nothing without a route', () => {
    expect(collectRouteParams(null)).toEqual({});
  });
});

describe('buildBreadcrumbPaths', () => {
  it('keeps the workspace prefix on the plan path', () => {
    const paths = buildBreadcrumbPaths({ workspaceId: '7', planId: '3' });
    expect(paths.planPath).toBe('/workspace/7/plan/3');
    expect(paths.mapViewerPath).toBe('/workspace/7/map-viewer/3');
    expect(paths.workspacePath).toBe('/workspace/7');
  });

  it('falls back to the bare path outside a workspace', () => {
    const paths = buildBreadcrumbPaths({ planId: '3' });
    expect(paths.planPath).toBe('/plan/3');
    expect(paths.mapViewerPath).toBe('/map-viewer/3');
  });

  it('sends the back button home when there is no workspace', () => {
    expect(buildBreadcrumbPaths({}).workspacePath).toBe('/home');
  });

  it('builds the scenario path from the plan path', () => {
    const paths = buildBreadcrumbPaths({
      workspaceId: '7',
      planId: '3',
      scenarioId: '9',
    });
    expect(paths.scenarioPath).toBe('/workspace/7/plan/3/scenario/9');
  });

  it('exposes the ids the pages need', () => {
    const paths = buildBreadcrumbPaths({
      planId: '3',
      scenarioId: '9',
      treatmentId: '4',
      runId: '11',
      dataLayerId: '22',
    });
    expect(paths.scenarioId).toBe('9');
    expect(paths.treatmentId).toBe('4');
    expect(paths.runId).toBe('11');
    expect(paths.dataLayerId).toBe('22');
  });
});

describe('breadcrumbPathsFor', () => {
  it('reads the params straight off the route chain', () => {
    const root = routeChain({}, { workspaceId: '7' }, { planId: '3' });
    expect(breadcrumbPathsFor(root).planPath).toBe('/workspace/7/plan/3');
  });
});
