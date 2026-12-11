import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MapMultiProjectAreasComponent } from './map-multi-project-areas.component';
import { MockProvider } from 'ng-mocks';
import { MapConfigService } from '@app/maplibre-map/map-config.service';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of } from 'rxjs';
import { FundingMapConfigState } from '../funding-map-config-state';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('MapMultiProjectAreasComponent', () => {
  let component: MapMultiProjectAreasComponent;
  let fixture: ComponentFixture<MapMultiProjectAreasComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MapMultiProjectAreasComponent],
      providers: [
        MockProvider(FundingMapConfigState, {
          opacity$: of(0.5),
          selectedProjectAreas$: of([]),
        }),
        MockProvider(MapConfigService),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MapMultiProjectAreasComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
