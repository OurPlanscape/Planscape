import { Component } from '@angular/core';
import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { BehaviorSubject, firstValueFrom, of } from 'rxjs';
import {
  BreadcrumbService,
  findBreadcrumbDefinition,
} from './breadcrumb.service';
import { BreadCrumb } from './breadcrumb.types';

@Component({ standalone: true, template: '' })
class BlankComponent {}

const PLAN_CRUMB: BreadCrumb = { label: 'Home', backUrl: '/home' };

const liveCrumb$ = new BehaviorSubject<BreadCrumb | null>({
  label: 'Map Viewer: Test Plan',
  backUrl: '/plan/3',
});

describe('BreadcrumbService', () => {
  let service: BreadcrumbService;
  let router: Router;
  let seen: (BreadCrumb | null)[];

  function setUp() {
    service = TestBed.inject(BreadcrumbService);
    router = TestBed.inject(Router);
    seen = [];
    service.breadcrumb$.subscribe((crumb) => seen.push(crumb));
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'home', component: BlankComponent },
          {
            path: 'plan/:planId',
            component: BlankComponent,
            data: { breadcrumb: PLAN_CRUMB },
          },
          {
            path: 'workspace/:workspaceId/plan/:planId',
            component: BlankComponent,
            data: {
              breadcrumb: (paths: { planPath: string }) => ({
                label: 'Workspace',
                backUrl: paths.planPath,
              }),
            },
          },
          {
            path: 'async/:planId',
            component: BlankComponent,
            data: {
              breadcrumb: () => of({ label: 'Async', backUrl: '/async-back' }),
            },
          },
          {
            path: 'live/:planId',
            component: BlankComponent,
            data: { breadcrumb: () => liveCrumb$ },
          },
          {
            path: 'page/:planId',
            component: BlankComponent,
            data: { breadcrumb: { label: 'Route', backUrl: '/route-back' } },
          },
        ]),
      ],
    });
  });

  it('stops following a page once the user navigates away from it', fakeAsync(() => {
    setUp();
    router.navigateByUrl('/live/3');
    tick();
    expect(seen.at(-1)?.label).toBe('Map Viewer: Test Plan');

    router.navigateByUrl('/plan/3');
    tick();
    expect(seen.at(-1)).toEqual(PLAN_CRUMB);

    liveCrumb$.next({ label: 'Map Viewer: Another Plan', backUrl: '/plan/9' });
    tick();
    expect(seen.at(-1)).toEqual(PLAN_CRUMB);
  }));

  it('emits nothing before any navigation', () => {
    setUp();
    expect(seen).toEqual([null]);
  });

  it('reads a static breadcrumb off the route', fakeAsync(() => {
    setUp();
    router.navigateByUrl('/plan/3');
    tick();
    expect(seen.at(-1)).toEqual(PLAN_CRUMB);
  }));

  it('hands the resolved paths to a breadcrumb function', fakeAsync(() => {
    setUp();
    router.navigateByUrl('/workspace/7/plan/3');
    tick();
    expect(seen.at(-1)).toEqual({
      label: 'Workspace',
      backUrl: '/workspace/7/plan/3',
    });
  }));

  it('waits for a breadcrumb that arrives as an observable', fakeAsync(() => {
    setUp();
    router.navigateByUrl('/async/3');
    tick();
    expect(seen.at(-1)).toEqual({ label: 'Async', backUrl: '/async-back' });
  }));

  it('clears the breadcrumb on a route that declares none', fakeAsync(() => {
    setUp();
    router.navigateByUrl('/plan/3');
    tick();
    router.navigateByUrl('/home');
    tick();
    expect(seen.at(-1)).toBeNull();
  }));

  it('does not re-emit an identical breadcrumb', fakeAsync(() => {
    setUp();
    router.navigateByUrl('/plan/3');
    tick();
    const before = seen.length;
    router.navigateByUrl('/plan/4');
    tick();
    expect(seen.length).toBe(before);
  }));

  it('lets a page override what the route declares', fakeAsync(() => {
    setUp();
    router.navigateByUrl('/page/3');
    tick();
    service.setPageBreadcrumb({ label: 'From page', backUrl: '/page-back' });
    tick();
    expect(seen.at(-1)).toEqual({ label: 'From page', backUrl: '/page-back' });
  }));

  it('follows a page breadcrumb that keeps changing', fakeAsync(() => {
    setUp();
    router.navigateByUrl('/page/3');
    tick();
    const source = new BehaviorSubject<BreadCrumb | null>({
      label: 'First',
      backUrl: '/a',
    });
    service.setPageBreadcrumb(source);
    tick();
    source.next({ label: 'Second', backUrl: '/b' });
    tick();
    expect(seen.at(-1)).toEqual({ label: 'Second', backUrl: '/b' });
  }));

  it('drops the page breadcrumb when the user navigates away', fakeAsync(() => {
    setUp();
    router.navigateByUrl('/page/3');
    tick();
    service.setPageBreadcrumb({ label: 'From page', backUrl: '/page-back' });
    tick();
    router.navigateByUrl('/plan/3');
    tick();
    expect(seen.at(-1)).toEqual(PLAN_CRUMB);
  }));

  it('falls back to the route while a page breadcrumb has no value yet', fakeAsync(() => {
    setUp();
    router.navigateByUrl('/page/3');
    tick();
    service.setPageBreadcrumb(new BehaviorSubject<BreadCrumb | null>(null));
    tick();
    expect(seen.at(-1)).toEqual({ label: 'Route', backUrl: '/route-back' });
  }));

  it('replays the current breadcrumb to a late subscriber', fakeAsync(async () => {
    setUp();
    router.navigateByUrl('/plan/3');
    tick();
    expect(await firstValueFrom(service.breadcrumb$)).toEqual(PLAN_CRUMB);
  }));
});

describe('findBreadcrumbDefinition', () => {
  function chain(...configs: (object | null)[]) {
    let child: any = null;
    for (let i = configs.length - 1; i >= 0; i--) {
      child = {
        routeConfig: configs[i] ? { data: configs[i] } : null,
        firstChild: child,
      };
    }
    return child;
  }

  it('returns nothing when no route declares one', () => {
    expect(findBreadcrumbDefinition(chain(null, {}))).toBeNull();
  });

  it('takes the deepest route that declares one', () => {
    const found = findBreadcrumbDefinition(
      chain(
        { breadcrumb: { label: 'shallow', backUrl: '/a' } },
        { breadcrumb: { label: 'deep', backUrl: '/b' } }
      )
    );
    expect((found?.definition as BreadCrumb).label).toBe('deep');
  });

  it('keeps an ancestor breadcrumb when the leaf declares none', () => {
    const found = findBreadcrumbDefinition(
      chain({ breadcrumb: { label: 'shallow', backUrl: '/a' } }, {})
    );
    expect((found?.definition as BreadCrumb).label).toBe('shallow');
  });
});
