import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  convertToParamMap,
  Navigation,
  Router,
} from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { NEVER, of, throwError } from 'rxjs';
import { Plan } from '@types';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { PlanningAreaNotesService } from '@services';
import { PlanComponent } from './plan.component';
import { PlanModule } from './plan.module';
import { ScenarioState } from '@scenario/scenario.state';
import { MOCK_PLAN } from '@services/mocks';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MockComponents, MockDeclaration } from 'ng-mocks';
import { MapViewerCardComponent } from './map-viewer-card/map-viewer-card.component';
import { PlanMapViewerLinkCardComponent } from './plan-map-viewer-link-card/plan-map-viewer-link-card.component';
import { PlanningAnalyticsToolsComponent } from './analytics-tools/planning-analytics-tools.component';
import { AnalyticsToolsListComponent } from './analytics-tools-list/analytics-tools-list.component';
import { NotesExpansionCardComponent } from './notes-expansion-card/notes-expansion-card.component';
import { ScenariosListComponent } from './plan-summary/scenarios-list/scenarios-list.component';
import { NavBarComponent } from '@app/standalone/nav-bar/nav-bar.component';
import { BreadcrumbService } from '@services/breadcrumb.service';
import { PlanState } from './plan.state';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

const CARDS = [
  MapViewerCardComponent,
  PlanMapViewerLinkCardComponent,
  PlanningAnalyticsToolsComponent,
  AnalyticsToolsListComponent,
  NotesExpansionCardComponent,
  ScenariosListComponent,
];

describe('PlanComponent', () => {
  let router: Router;

  // shared fakes/mocks
  let mockNotesService: PlanningAreaNotesService;

  const fakeGeoJson: GeoJSON.GeoJSON = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'MultiPolygon',
          coordinates: [
            [
              [
                [10, 20],
                [10, 30],
                [15, 15],
              ],
            ],
          ],
        },
        properties: {
          shape_name: 'Test',
        },
      },
    ],
  };

  const fakePlan: Plan = { ...MOCK_PLAN, id: 24, geometry: fakeGeoJson };

  beforeEach(async () => {
    const mockChildRoute = {
      snapshot: {
        params: { id: 'scenario-99' },
        data: { showOverview: true },
        url: [{ path: 'scenario' }],
        paramMap: convertToParamMap({
          scenarioId: 'scenario-99',
        }),
      },
      data: of({ showOverview: true }),
      firstChild: null,
    };

    const fakeRoute: Partial<ActivatedRoute> = {
      snapshot: {
        paramMap: convertToParamMap({ planId: '24' }),
        url: [],
      } as any,
      firstChild: mockChildRoute as any,
      children: [mockChildRoute as any],
    };

    mockNotesService = jasmine.createSpyObj('PlanningAreaNotesService', [
      'getNotes',
      'addNote',
      'deleteNote',
    ]) as unknown as PlanningAreaNotesService;

    (mockNotesService.getNotes as unknown as jasmine.Spy).and.returnValue(
      of([])
    );
    Object.assign(mockNotesService, {
      modelName: 'planning_area',
      multipleUrl: 'mock-multiple-url',
      singleUrl: 'mock-single-url',
    });

    await TestBed.configureTestingModule({
      imports: [
        RouterTestingModule.withRoutes([]),
        NoopAnimationsModule,
        MatDialogModule,
        // keep these if your PlanComponent template relies on them
        MatSnackBarModule,
        PlanModule,
        PlanComponent,
        MockDeclaration(NavBarComponent),
      ],
      providers: [
        { provide: ActivatedRoute, useValue: fakeRoute },
        { provide: PlanningAreaNotesService, useValue: mockNotesService },
        {
          provide: MatSnackBar,
          useValue: jasmine.createSpyObj('MatSnackBar', [
            'open',
            'openFromComponent',
            'dismiss',
          ]),
        },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
      .overrideComponent(PlanComponent, {
        remove: { imports: CARDS },
        add: { imports: MockComponents(...CARDS) },
      })
      .compileComponents();

    router = TestBed.inject(Router);
  });

  // utility to create the component fresh per test
  function create(): ComponentFixture<PlanComponent> {
    const fixture = TestBed.createComponent(PlanComponent);
    return fixture;
  }

  it('should create', () => {
    const fixture = create();
    const component = fixture.componentInstance;
    (component as any).plan = fakePlan;
    fixture.detectChanges();

    expect(component).toBeTruthy();
  });

  it('resets the current scenario id on construction', () => {
    const scenarioState = TestBed.inject(ScenarioState);
    const resetSpy = spyOn(scenarioState, 'resetScenarioId');

    const fixture = create();
    (fixture.componentInstance as any).plan = fakePlan;
    fixture.detectChanges();

    expect(resetSpy).toHaveBeenCalled();
  });

  it('backToOverview navigates back to overview', () => {
    const fixture = create();
    const component = fixture.componentInstance;
    (component as any).plan = fakePlan;
    fixture.detectChanges();

    const navSpy = spyOn(router, 'navigate');

    component.backToOverview();

    expect(navSpy).toHaveBeenCalledOnceWith([`/plan/${fakePlan.id}`]);
  });

  // --- constructor behavior (checkForInProgressModal) ---

  it('opens modal and clears history when flag is present in navigation extras', () => {
    // Arrange BEFORE creating the component (constructor reads it)
    spyOn(router, 'getCurrentNavigation').and.returnValue({
      id: 1,
      initialUrl: router.parseUrl('/plan/24'),
      extractedUrl: router.parseUrl('/plan/24'),
      trigger: 'imperative',
      previousNavigation: null,
      extras: { state: { showInProgressModal: true } },
      finalUrl: router.parseUrl('/plan/24'),
    } as unknown as Navigation);

    window.history.replaceState(
      { showInProgressModal: true, foo: 'bar' },
      document.title
    );
    const replaceSpy = spyOn(window.history, 'replaceState').and.callThrough();

    const showSpy = spyOn(
      PlanComponent.prototype as any,
      'showInProgressModal'
    );

    // setup test
    const fixture = create();
    const component = fixture.componentInstance;
    (component as any).plan = fakePlan;
    fixture.detectChanges();

    expect(showSpy).toHaveBeenCalledTimes(1);
    expect(replaceSpy).toHaveBeenCalled();
    const lastArgs = replaceSpy.calls.mostRecent().args;
    expect(lastArgs[0]).toEqual({ foo: 'bar' });
  });

  it('opens the success modal after a planning area is created', () => {
    spyOn(router, 'getCurrentNavigation').and.returnValue({
      id: 3,
      initialUrl: router.parseUrl('/plan/24'),
      extractedUrl: router.parseUrl('/plan/24'),
      trigger: 'imperative',
      previousNavigation: null,
      extras: { state: { planningAreaCreated: 'uploaded' } },
      finalUrl: router.parseUrl('/plan/24'),
    } as unknown as Navigation);

    window.history.replaceState(
      { planningAreaCreated: 'uploaded', foo: 'bar' },
      document.title
    );
    const replaceSpy = spyOn(window.history, 'replaceState').and.callThrough();
    const showSpy = spyOn(
      PlanComponent.prototype as any,
      'showPlanningAreaCreatedModal'
    );

    const fixture = create();
    const component = fixture.componentInstance;
    (component as any).plan = fakePlan;
    fixture.detectChanges();

    expect(showSpy).toHaveBeenCalledOnceWith('uploaded');
    expect(replaceSpy.calls.mostRecent().args[0]).toEqual({ foo: 'bar' });
  });

  it('does nothing when the flag is missing', () => {
    spyOn(router, 'getCurrentNavigation').and.returnValue({
      id: 2,
      initialUrl: router.parseUrl('/plan/24'),
      extractedUrl: router.parseUrl('/plan/24'),
      trigger: 'imperative',
      previousNavigation: null,
      extras: { state: {} }, // no flag
      finalUrl: router.parseUrl('/plan/24'),
    } as unknown as Navigation);

    const showSpy = spyOn(
      PlanComponent.prototype as any,
      'showInProgressModal'
    );
    const createdSpy = spyOn(
      PlanComponent.prototype as any,
      'showPlanningAreaCreatedModal'
    );
    const replaceSpy = spyOn(window.history, 'replaceState');

    const fixture = create();
    const component = fixture.componentInstance;
    (component as any).plan = fakePlan;
    fixture.detectChanges();

    expect(showSpy).not.toHaveBeenCalled();
    expect(createdSpy).not.toHaveBeenCalled();
    expect(replaceSpy).not.toHaveBeenCalled();
  });

  describe('while the plan loads', () => {
    let planState: PlanState;
    const query = (
      fixture: ComponentFixture<PlanComponent>,
      selector: string
    ) => fixture.nativeElement.querySelector(selector);

    beforeEach(() => {
      planState = TestBed.inject(PlanState);
      (planState as any).currentPlan$ = NEVER;
    });

    it('shows the page from what we know of the plan', () => {
      (planState as any).currentPlanSummary$ = of(fakePlan);
      const fixture = create();
      fixture.detectChanges();

      expect(query(fixture, 'sg-details-card')).not.toBeNull();
      expect(query(fixture, 'sg-overlay-loader')).toBeNull();
    });

    it('shows the loader when we know nothing of it', () => {
      (planState as any).currentPlanSummary$ = of(null);
      const fixture = create();
      fixture.detectChanges();

      expect(query(fixture, 'sg-overlay-loader')).not.toBeNull();
      expect(query(fixture, 'sg-details-card')).toBeNull();
    });

    it('shows the plan is unavailable when it fails to load', () => {
      (planState as any).currentPlanSummary$ = of(fakePlan);
      (planState as any).currentPlan$ = throwError(() => new Error('404'));
      const fixture = create();
      fixture.detectChanges();

      expect(query(fixture, 'app-resource-unavailable')).not.toBeNull();
      expect(query(fixture, 'sg-details-card')).toBeNull();
    });
  });

  describe('breadcrumb', () => {
    let updateSpy: jasmine.Spy;

    beforeEach(() => {
      (TestBed.inject(PlanState) as any).currentPlan$ = of(fakePlan);
      updateSpy = spyOn(TestBed.inject(BreadcrumbService), 'updateBreadCrumb');
    });

    it('points back home outside a workspace', () => {
      create();

      expect(updateSpy).toHaveBeenCalledWith({
        label: 'Home',
        backUrl: '/home',
      });
    });

    it('points back to the workspace when nested under one', () => {
      (TestBed.inject(ActivatedRoute).snapshot as any).pathFromRoot = [
        { paramMap: convertToParamMap({ workspaceId: '7' }) },
      ];

      create();

      expect(updateSpy).toHaveBeenCalledWith({
        label: 'Workspace',
        backUrl: '/workspace/7',
      });
    });
  });

  it('does nothing when getCurrentNavigation() is null', () => {
    spyOn(router, 'getCurrentNavigation').and.returnValue(null);

    const showSpy = spyOn(
      PlanComponent.prototype as any,
      'showInProgressModal'
    );
    const createdSpy = spyOn(
      PlanComponent.prototype as any,
      'showPlanningAreaCreatedModal'
    );
    const replaceSpy = spyOn(window.history, 'replaceState');

    const fixture = create();
    const component = fixture.componentInstance;
    (component as any).plan = fakePlan;
    fixture.detectChanges();

    expect(showSpy).not.toHaveBeenCalled();
    expect(createdSpy).not.toHaveBeenCalled();
    expect(replaceSpy).not.toHaveBeenCalled();
  });
});
