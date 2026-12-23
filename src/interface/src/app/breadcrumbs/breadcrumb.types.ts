import { Observable } from 'rxjs';

/** What the nav bar shows: a label and where its back button goes. */
export interface BreadCrumb {
  label: string;
  backUrl: string;
  icon?: string;
  blackText?: boolean;
}

/**
 * The URLs a page can link back to, built from its route params. Every `*Path`
 * already carries the `/workspace/:workspaceId` prefix when the page is inside
 * one, and omits it when it is not.
 */
export interface BreadcrumbPaths {
  params: Record<string, string>;
  workspaceId: string | null;
  planId: string | null;
  scenarioId: string | null;
  treatmentId: string | null;
  runId: string | null;
  dataLayerId: string | null;
  homePath: string;
  workspacePath: string;
  mapViewerPath: string;
  planPath: string;
  scenarioPath: string;
}

/**
 * What a route declares in `data.breadcrumb`: either a fixed breadcrumb, or a
 * function that builds one from the route's paths. The function runs in an
 * injection context, so it can `inject()` root state, and it may return an
 * observable to keep following it.
 */
export type BreadcrumbDefinition =
  | BreadCrumb
  | ((
      paths: BreadcrumbPaths
    ) => BreadCrumb | null | Observable<BreadCrumb | null>);
