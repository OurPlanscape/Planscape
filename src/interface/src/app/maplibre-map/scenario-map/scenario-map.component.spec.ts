import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ScenarioMapComponent } from './scenario-map.component';
import { MockDeclarations, MockProvider, MockProviders } from 'ng-mocks';
import { MapConfigState } from '../map-config.state';
import { AuthService, ScenarioService } from '@services';
import { ModuleService } from '@app/services/module.service';
import { ActivatedRoute } from '@angular/router';
import { PlanState } from '@plan/plan.state';
import { EMPTY, Observable, of } from 'rxjs';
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

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        ScenarioMapComponent,
        MockDeclarations(DataLayerNameComponent, MapDataLayerComponent),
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
        MockProvider(ActivatedRoute, {
          children: [],
        }),
        MockProvider(ScenarioService, {
          getScenario: (): Observable<Scenario> =>
            of({
              scenario_result: {
                result: {
                  features: [] as any,
                },
              },
            } as Scenario),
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
          displayTreatedStands$: of(false),
          displayAllTreatableStands$: of(false),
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
});
