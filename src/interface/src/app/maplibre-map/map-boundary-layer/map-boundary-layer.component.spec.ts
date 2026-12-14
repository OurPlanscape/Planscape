import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DrawService } from '../draw.service';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MapBoundaryLayerComponent } from './map-boundary-layer.component';
import { FeatureService } from '@features/feature.service';
import { MockProvider } from 'ng-mocks';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('MapBoundaryLayerComponent', () => {
  let component: MapBoundaryLayerComponent;
  let fixture: ComponentFixture<MapBoundaryLayerComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MapBoundaryLayerComponent],
      providers: [
        DrawService,
        MockProvider(FeatureService),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MapBoundaryLayerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
