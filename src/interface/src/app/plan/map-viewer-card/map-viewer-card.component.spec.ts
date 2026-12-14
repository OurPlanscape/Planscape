import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MapViewerCardComponent } from './map-viewer-card.component';
import { Map } from 'maplibre-gl';
import { AuthService } from '@services';
import { MapConfigService } from '@maplibre-map/map-config.service';
import { MockProvider, MockProviders } from 'ng-mocks';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute } from '@angular/router';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('MapViewerCardComponent', () => {
  let component: MapViewerCardComponent;
  let fixture: ComponentFixture<MapViewerCardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MapViewerCardComponent],
      providers: [
        MockProviders(MapConfigService, AuthService),
        MockProvider(ActivatedRoute, {
          snapshot: { data: { planId: 24 } } as any,
        }),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MapViewerCardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should set mapLibreMap on map load', () => {
    const mockMap = {} as Map;
    component.onMapLoad(mockMap);
    expect(component.mapLibreMap).toBe(mockMap);
  });
});
