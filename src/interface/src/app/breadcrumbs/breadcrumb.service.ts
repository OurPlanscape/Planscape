import {
  EnvironmentInjector,
  inject,
  Injectable,
  runInInjectionContext,
} from '@angular/core';
import {
  ActivatedRouteSnapshot,
  NavigationEnd,
  NavigationStart,
  Router,
} from '@angular/router';
import {
  BehaviorSubject,
  combineLatest,
  defer,
  isObservable,
  Observable,
  of,
} from 'rxjs';
import {
  distinctUntilChanged,
  filter,
  map,
  shareReplay,
  startWith,
  switchMap,
} from 'rxjs/operators';
import { BreadCrumb, BreadcrumbDefinition } from './breadcrumb.types';

export { BreadCrumb } from './breadcrumb.types';
import { breadcrumbPathsFor } from './breadcrumb.paths';

export const BREADCRUMB_ROUTE_DATA = 'breadcrumb';

/**
 * The deepest route that declares a breadcrumb wins; an ancestor's is kept when
 * the leaf declares none. Reads `routeConfig.data` so nothing is inherited.
 */
export function findBreadcrumbDefinition(
  root: ActivatedRouteSnapshot | null
): { definition: BreadcrumbDefinition; route: ActivatedRouteSnapshot } | null {
  let found: {
    definition: BreadcrumbDefinition;
    route: ActivatedRouteSnapshot;
  } | null = null;

  for (let current = root; current; current = current.firstChild) {
    const definition = current.routeConfig?.data?.[BREADCRUMB_ROUTE_DATA] as
      | BreadcrumbDefinition
      | undefined;
    if (definition) {
      found = { definition, route: current };
    }
  }

  return found;
}

/** Compared by value, so moving between two pages that read the same does not re-emit. */
function sameBreadcrumb(a: BreadCrumb | null, b: BreadCrumb | null): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return (
    a.label === b.label &&
    a.backUrl === b.backUrl &&
    a.icon === b.icon &&
    !!a.blackText === !!b.blackText
  );
}

/**
 * Builds the breadcrumb from the `data.breadcrumb` of the active route, so each
 * page declares its own instead of whoever navigated to it setting one.
 *
 * A page whose breadcrumb depends on data only it holds can override it with
 * `setPageLabel` or `setPageBreadcrumb`. Both are dropped on the next
 * navigation, so no page ever inherits a stale one.
 */
@Injectable({
  providedIn: 'root',
})
export class BreadcrumbService {
  private router = inject(Router);
  private injector = inject(EnvironmentInjector);

  private pageBreadcrumb$ =
    new BehaviorSubject<Observable<BreadCrumb | null> | null>(null);

  private pageLabel$ = new BehaviorSubject<Observable<string | null> | null>(
    null
  );

  // `defer` so the router is only touched once something subscribes.
  private routeBreadcrumb$: Observable<BreadCrumb | null> = defer(() =>
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      startWith(null),
      map(() =>
        findBreadcrumbDefinition(this.router.routerState.snapshot.root)
      ),
      switchMap((found) => {
        if (!found) {
          return of(null);
        }
        const { definition, route } = found;
        if (typeof definition !== 'function') {
          return of(definition);
        }
        const resolved = runInInjectionContext(this.injector, () =>
          definition(breadcrumbPathsFor(route.root))
        );
        return isObservable(resolved) ? resolved : of(resolved);
      })
    )
  );

  readonly breadcrumb$: Observable<BreadCrumb | null> = combineLatest([
    this.routeBreadcrumb$,
    this.pageBreadcrumb$.pipe(switchMap((source) => source ?? of(null))),
    this.pageLabel$.pipe(switchMap((source) => source ?? of(null))),
  ]).pipe(
    map(([fromRoute, fromPage, label]) => {
      const base = fromPage ?? fromRoute;
      if (!base) {
        return null;
      }
      return label ? { ...base, label } : base;
    }),
    distinctUntilChanged(sameBreadcrumb),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  constructor() {
    this.router.events
      .pipe(filter((event) => event instanceof NavigationStart))
      .subscribe(() => {
        this.pageBreadcrumb$.next(null);
        this.pageLabel$.next(null);
      });
  }

  /** Replaces the route's breadcrumb entirely, until the next navigation. */
  setPageBreadcrumb(
    breadcrumb: BreadCrumb | Observable<BreadCrumb | null> | null
  ) {
    if (breadcrumb === null) {
      this.pageBreadcrumb$.next(null);
      return;
    }
    this.pageBreadcrumb$.next(
      isObservable(breadcrumb) ? breadcrumb : of(breadcrumb)
    );
  }

  /** Keeps the back button the route declared and replaces only its text. */
  setPageLabel(label: string | Observable<string | null> | null) {
    if (label === null) {
      this.pageLabel$.next(null);
      return;
    }
    this.pageLabel$.next(isObservable(label) ? label : of(label));
  }
}
