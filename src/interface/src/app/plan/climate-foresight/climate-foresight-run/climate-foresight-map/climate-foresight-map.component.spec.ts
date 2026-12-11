import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ClimateForesightMapComponent } from './climate-foresight-map.component';
import { MapConfigState } from '@maplibre-map/map-config.state';
import { MockProvider, MockProviders } from 'ng-mocks';
import { AuthService } from '@services';
import { PlanState } from '@plan/plan.state';
import { MapConfigService } from '@maplibre-map/map-config.service';
import { DataLayersStateService } from '@data-layers/data-layers.state.service';
import { of } from 'rxjs';

describe('ClimateForesightMapComponent', () => {
  let component: ClimateForesightMapComponent;
  let fixture: ComponentFixture<ClimateForesightMapComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ClimateForesightMapComponent],
      providers: [
        MockProvider(DataLayersStateService, {
          viewedDataLayer$: of(null),
          dataLayerWithUrl$: of(null),
          draftStyle$: of(null),
          colorLegendInfo$: of(null),
        }),
        MockProviders(MapConfigState, AuthService, MapConfigService),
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
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ClimateForesightMapComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
