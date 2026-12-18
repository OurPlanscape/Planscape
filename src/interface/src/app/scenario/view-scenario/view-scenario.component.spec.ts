import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ViewScenarioComponent } from './view-scenario.component';
import { RouterTestingModule } from '@angular/router/testing';
import {
  MockComponent,
  MockComponents,
  MockProvider,
  MockProviders,
} from 'ng-mocks';
import { ScenarioState } from '../scenario.state';
import { DataLayersStateService } from '@data-layers/data-layers.state.service';
import { MOCK_PLAN, MOCK_SCENARIO } from '@services/mocks';
import { DataLayersComponent } from '@data-layers/data-layers/data-layers.component';
import { DataLayersRailComponent } from '@data-layers/data-layers-rail/data-layers-rail.component';
import { BehaviorSubject, of, ReplaySubject, Subject } from 'rxjs';
import { Plan, Scenario, ScenarioResult, WorkspaceEvent } from '@types';
import { ScenarioResultsComponent } from '@scenario/scenario-results/scenario-results.component';
import { TreatmentsTabComponent } from '@scenario/treatments-tab/treatments-tab.component';
import { PlanState } from '@plan/plan.state';
import { ScenarioService, WebSocketService } from '@services';
import { BaseLayersComponent } from '@base-layers/base-layers/base-layers.component';
import { MatDialogModule } from '@angular/material/dialog';
import { MapModuleService } from '@services/map-module.service';
import { overrideFeatureFlags } from '@features/testing';

describe('ViewScenarioComponent', () => {
  let fixture: ComponentFixture<ViewScenarioComponent>;
  let component: ViewScenarioComponent;

  let scenario$!: ReplaySubject<Scenario>;
  let updates$!: Subject<WorkspaceEvent | null>;
  let scenarioUpdates$!: jasmine.Spy;
  let scenarioStateSpy!: { currentScenario$: any };
  let currentPlanOrNull$!: BehaviorSubject<Plan | null>;
  let loadMapModule!: jasmine.Spy;

  const SCENARIO_ID = 7;

  /** What the component reads off the route: the ids of the page it is on. */
  const routeStub = {
    snapshot: {
      data: { scenarioId: SCENARIO_ID },
      parent: { data: { planId: 3 } },
      pathFromRoot: [],
      firstChild: null,
    },
  };

  const baseScenario: Scenario = {
    ...MOCK_SCENARIO,
    scenario_result: { status: 'PENDING' } as ScenarioResult,
    geopackage_status: null,
  };

  function makeScenario(status: ScenarioResult['status']): Scenario {
    return { ...baseScenario, scenario_result: { status } as ScenarioResult };
  }

  beforeEach(async () => {
    scenario$ = new ReplaySubject<Scenario>(1);
    updates$ = new Subject<WorkspaceEvent | null>();
    scenarioUpdates$ = jasmine
      .createSpy('scenarioUpdates$')
      .and.returnValue(updates$);
    scenarioStateSpy = {
      currentScenario$: scenario$.asObservable(),
    };
    currentPlanOrNull$ = new BehaviorSubject<Plan | null>(MOCK_PLAN);
    loadMapModule = jasmine.createSpy('loadMapModule').and.returnValue(of({}));

    await TestBed.configureTestingModule({
      imports: [
        MatDialogModule,
        RouterTestingModule,
        MockComponent(ScenarioResultsComponent),
        TreatmentsTabComponent,
        ViewScenarioComponent,
      ],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        MockProvider(PlanState, { currentPlanOrNull$ }),
        MockProviders(ScenarioService),
        MockProvider(MapModuleService, { loadMapModule }),
        MockProvider(DataLayersStateService, {
          paths$: of([]),
          favoritesEnabled$: of(false),
          selection$: of(null),
        }),
        MockProvider(WebSocketService, { scenarioUpdates$ }),
        { provide: ActivatedRoute, useValue: routeStub },
        { provide: ScenarioState, useValue: scenarioStateSpy },
      ],
    })
      .overrideComponent(ViewScenarioComponent, {
        remove: {
          imports: [
            DataLayersComponent,
            DataLayersRailComponent,
            BaseLayersComponent,
          ],
        },
        add: {
          imports: MockComponents(
            DataLayersComponent,
            DataLayersRailComponent,
            BaseLayersComponent
          ),
        },
      })
      .compileComponents();

    TestBed.overrideComponent(ViewScenarioComponent, {});
  });

  function createComponent() {
    fixture = TestBed.createComponent(ViewScenarioComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  it('should create', () => {
    scenario$.next(makeScenario('SUCCESS'));
    createComponent();

    expect(component).toBeTruthy();
  });

  describe('map module', () => {
    beforeEach(() => {
      scenario$.next(makeScenario('SUCCESS'));
      overrideFeatureFlags('DATA_ORGANIZATION');
    });

    it("loads it narrowed to the plan's geometry", () => {
      createComponent();
      expect(loadMapModule).toHaveBeenCalledOnceWith(MOCK_PLAN.geometry);
    });

    it('loads it unfiltered when DATA_ORGANIZATION is off', () => {
      overrideFeatureFlags();
      createComponent();
      expect(loadMapModule).toHaveBeenCalledOnceWith(undefined);
    });

    it('does not reload when the same plan emits again', () => {
      createComponent();
      currentPlanOrNull$.next({ ...MOCK_PLAN });
      expect(loadMapModule).toHaveBeenCalledTimes(1);
    });
  });
});
