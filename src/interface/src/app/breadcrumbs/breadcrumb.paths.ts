import { ActivatedRouteSnapshot } from '@angular/router';
import { BreadcrumbPaths } from './breadcrumb.types';

/**
 * Merges the params of every route in the chain. Angular splits them across the
 * tree (`workspaceId` on one route, `planId` on another) and each route only
 * sees its own. Pass the root: this walks down, so a deeper route wins.
 */
export function collectRouteParams(
  route: ActivatedRouteSnapshot | null
): Record<string, string> {
  const params: Record<string, string> = {};
  for (let current = route; current; current = current.firstChild) {
    Object.assign(params, current.params);
  }
  return params;
}

/**
 * Turns those params into the URLs the breadcrumbs point at. The plan, scenario
 * and map viewer pages are mounted both at the root and under
 * `/workspace/:workspaceId`, so the prefix is resolved once here instead of at
 * every call site.
 */
export function buildBreadcrumbPaths(
  params: Record<string, string>
): BreadcrumbPaths {
  const workspaceId = params['workspaceId'] ?? null;
  const scenarioId = params['scenarioId'] ?? null;
  const workspacePath = workspaceId ? `/workspace/${workspaceId}` : '/home';
  const planPath = `${workspaceId ? workspacePath : ''}/plan/${params['planId']}`;

  return {
    workspaceId,
    scenarioId,
    workspacePath,
    planPath,
    scenarioPath: `${planPath}/scenario/${scenarioId}`,
  };
}

/** Both steps at once: the route a page is on, as the URLs it can link back to. */
export function breadcrumbPathsFor(
  route: ActivatedRouteSnapshot | null
): BreadcrumbPaths {
  return buildBreadcrumbPaths(collectRouteParams(route));
}
