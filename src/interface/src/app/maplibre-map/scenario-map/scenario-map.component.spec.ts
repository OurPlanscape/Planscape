import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ScenarioMapComponent } from './scenario-map.component';
import { MockDeclarations, MockProvider, MockProviders } from 'ng-mocks';
import { By } from '@angular/platform-browser';
import { BehaviorSubject } from 'rxjs';
import { ScenarioState } from '@scenario/scenario.state';
import {
  ControlComponent,
  LayerComponent,
  MapComponent,
} from '@maplibre/ngx-maplibre-gl';
import { PlanningAreaLayerComponent } from '@maplibre-map/planning-area-layer/planning-area-layer.component';
import { MapZoomControlComponent } from '@maplibre-map/map-zoom-control/map-zoom-control.component';
import { MapBaseLayersComponent } from '@maplibre-map/map-base-layers/map-base-layers.component';
import { MapLayerColorLegendComponent } from '@maplibre-map/map-layer-color-legend/map-layer-color-legend.component';
import { ScenarioLegendComponent } from '@scenario-creation/scenario-legend/scenario-legend.component';
import { SubUnitToggleComponent } from '@maplibre-map/sub-unit-toggle/sub-unit-toggle.component';
import { TreatedStandsToggleComponent } from '../treated-stands-toggle/treated-stands-toggle.component';
import { AllTreatableStandsToggleComponent } from '../all-treatable-stands-toggle/all-treatable-stands-toggle.component';
import { StandsComponent } from '../stands/stands.component';
import { TreatedStandsComponent } from '../treated-stands/treated-stands.component';
import { AllTreatableStandsComponent } from '../all-treatable-stands/all-treatable-stands.component';
import { MapProjectAreasComponent } from '@maplibre-map/map-project-areas/map-project-areas.component';
import { createMapLibreMock } from '@testing/maplibre-gl.mock';
import { MapConfigState } from '../map-config.state';
import { AuthService, ScenarioService } from '@services';
import { ModuleService } from '@app/services/module.service';
import { ActivatedRoute } from '@angular/router';
import { PlanState } from '@plan/plan.state';
import { EMPTY, Observable, map, of } from 'rxjs';
import { Scenario } from '@types';
import { DataLayerNameComponent } from '@data-layers/data-layer-name/data-layer-name.component';
import { MapDataLayerComponent } from '@maplibre-map/map-data-layer/map-data-layer.component';
import { MapConfigService } from '../map-config.service';
import { NewScenarioState } from '@scenario-creation/new-scenario.state';
import { BaseLayersStateService } from '@base-layers/base-layers.state.service';
import { DataLayersStateService } from '@data-layers/data-layers.state.service';
import { BaseLayer } from '@types';

describe('ScenarioMapComponent', () => {
  let component: ScenarioMapComponent;
  let fixture: ComponentFixture<ScenarioMapComponent>;

  // The layer visibility tests drive these, so each one has to be settable.
  let currentScenarioId$: BehaviorSubject<number | null>;
  let currentScenario$: BehaviorSubject<Scenario>;
  let displayTreatedStands$: BehaviorSubject<boolean>;
  let displayAllTreatableStands$: BehaviorSubject<boolean>;

  const scenarioWith = (overrides: Partial<Scenario>): Scenario =>
    ({
      scenario_result: { result: { features: [] as any } },
      ...overrides,
    }) as Scenario;

  /** Whether a layer component made it into the rendered map. */
  const shows = (what: any) =>
    fixture.debugElement.queryAll(By.directive(what)).length > 0;

  /** The map only renders its layers once MapLibre reports it has loaded. */
  const loadMap = () => {
    component.mapLoaded(createMapLibreMock());
    fixture.detectChanges();
  };

  const scenarioThatRan = (planningApproach: string) =>
    scenarioWith({
      scenario_result: { status: 'SUCCESS', result: { features: [] } },
      planning_approach: planningApproach,
    } as any);

  beforeEach(async () => {
    currentScenarioId$ = new BehaviorSubject<number | null>(null);
    currentScenario$ = new BehaviorSubject<Scenario>(scenarioWith({}));
    displayTreatedStands$ = new BehaviorSubject(false);
    displayAllTreatableStands$ = new BehaviorSubject(false);

    await TestBed.configureTestingModule({
      imports: [
        ScenarioMapComponent,
        // mgl-map projects no content of its own, so the layers only reach the
        // DOM — and these assertions — once it is mocked.
        MockDeclarations(
          MapComponent,
          LayerComponent,
          ControlComponent,
          DataLayerNameComponent,
          MapDataLayerComponent,
          PlanningAreaLayerComponent,
          MapZoomControlComponent,
          MapBaseLayersComponent,
          MapLayerColorLegendComponent,
          ScenarioLegendComponent,
          SubUnitToggleComponent,
          TreatedStandsToggleComponent,
          AllTreatableStandsToggleComponent,
          StandsComponent,
          TreatedStandsComponent,
          AllTreatableStandsComponent,
          MapProjectAreasComponent
        ),
      ],
      providers: [
        MockProvider(PlanState, {
          currentPlanId$: of(null),
          planningAreaGeometry$: of({
            type: 'Polygon',
            coordinates: [
              [
                [0, 0],
                [0, 1],
                [1, 1],
                [1, 0],
                [0, 0],
              ],
            ],
          } as any),
        }),
        MockProvider(ScenarioState, {
          currentScenarioId$,
          currentScenario$,
          isScenarioSuccessful$: currentScenario$.pipe(
            map((scenario) => scenario.scenario_result?.status === 'SUCCESS')
          ),
          hasScenarioCompleted$: currentScenario$.pipe(
            map((scenario) => scenario.scenario_result?.status === 'SUCCESS')
          ),
        }),
        MockProvider(ActivatedRoute, {
          children: [],
        }),
        MockProvider(ScenarioService, {
          getScenario: (): Observable<Scenario> => currentScenario$,
        }),
        MockProvider(NewScenarioState, {
          currentStep$: of(null),
          scenarioConfig$: of({}),
          selectedSubUnitLayer$: of(null),
          loading$: of(false),
          availableStands$: EMPTY,
          hasExcludedStands$: of(false),
          hasConstrainedStands$: of(false),
          hasSubUnit$: of(false),
          displayTreatedStands$,
          displayAllTreatableStands$,
        }),
        MockProvider(DataLayersStateService, {
          viewedDataLayer$: of(null),
          dataLayerWithUrl$: of(null),
          draftStyle$: of(null),
          colorLegendInfo$: of(null),
        }),
        MockProviders(
          MapConfigState,
          AuthService,
          MapConfigService,
          ModuleService
        ),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ScenarioMapComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('unpins the sub-unit layer on destroy so it does not leak to other maps', () => {
    const baseLayersState = TestBed.inject(BaseLayersStateService);
    const unpinSpy = spyOn(baseLayersState, 'unpinLayer');
    const layer = { id: 42 } as unknown as BaseLayer;

    // simulate the sub-unit layer having been pinned in the app-wide state
    (component as any).addedSubUnitLayer = layer;

    component.ngOnDestroy();

    expect(unpinSpy).toHaveBeenCalledWith(42);
  });

  describe('which layers the map shows', () => {
    it('draws no layer until MapLibre reports the map loaded', () => {
      expect(shows(StandsComponent)).toBe(false);
      expect(shows(MapProjectAreasComponent)).toBe(false);
    });

    it('draws the stands while no scenario has been picked yet', () => {
      loadMap();

      expect(shows(StandsComponent)).toBe(true);
    });

    it('keeps drawing the stands while the scenario is a draft', () => {
      currentScenarioId$.next(7);
      currentScenario$.next(
        scenarioWith({ scenario_result: { status: 'DRAFT' } } as any)
      );
      loadMap();

      expect(shows(StandsComponent)).toBe(true);
    });

    it('drops the stands once the scenario has run', () => {
      currentScenarioId$.next(7);
      currentScenario$.next(scenarioThatRan('OPTIMIZE_PROJECT_AREAS'));
      loadMap();

      expect(shows(StandsComponent)).toBe(false);
    });

    it('draws the project areas only for a scenario that succeeded', () => {
      currentScenarioId$.next(7);
      currentScenario$.next(
        scenarioWith({ scenario_result: { status: 'DRAFT' } } as any)
      );
      loadMap();
      expect(shows(MapProjectAreasComponent)).toBe(false);

      currentScenario$.next(
        scenarioWith({
          scenario_result: { status: 'SUCCESS', result: { features: [{}] } },
        } as any)
      );
      fixture.detectChanges();

      expect(shows(MapProjectAreasComponent)).toBe(true);
    });

    it('draws the treated stands only once the toggle is on and the run used sub-units', () => {
      currentScenarioId$.next(7);
      currentScenario$.next(scenarioThatRan('PRIORITIZE_SUB_UNITS'));
      loadMap();
      expect(shows(TreatedStandsComponent)).toBe(false);

      displayTreatedStands$.next(true);
      fixture.detectChanges();

      expect(shows(TreatedStandsComponent)).toBe(true);
    });

    it('leaves the treated stands off when the run did not use sub-units', () => {
      currentScenarioId$.next(7);
      currentScenario$.next(scenarioThatRan('OPTIMIZE_PROJECT_AREAS'));
      displayTreatedStands$.next(true);
      loadMap();

      expect(shows(TreatedStandsComponent)).toBe(false);
    });

    it('draws all treatable stands only once the toggle is on and the run did not use sub-units', () => {
      currentScenarioId$.next(7);
      currentScenario$.next(scenarioThatRan('OPTIMIZE_PROJECT_AREAS'));
      loadMap();
      expect(shows(AllTreatableStandsComponent)).toBe(false);

      displayAllTreatableStands$.next(true);
      fixture.detectChanges();

      expect(shows(AllTreatableStandsComponent)).toBe(true);
    });

    it('leaves all treatable stands off when the run used sub-units', () => {
      currentScenarioId$.next(7);
      currentScenario$.next(scenarioThatRan('PRIORITIZE_SUB_UNITS'));
      displayAllTreatableStands$.next(true);
      loadMap();

      expect(shows(AllTreatableStandsComponent)).toBe(false);
    });
  });
});
