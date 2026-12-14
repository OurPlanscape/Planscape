import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { MapBaseLayersComponent } from './map-base-layers.component';
import { MockProvider } from 'ng-mocks';
import { BaseLayersStateService } from '@base-layers/base-layers.state.service';
import { of } from 'rxjs';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('MapBaseLayersComponent', () => {
  let component: MapBaseLayersComponent;
  let fixture: ComponentFixture<MapBaseLayersComponent>;

  let mockMapLibreMap = {
    on: jasmine.createSpy('on'),
    off: jasmine.createSpy('off'),
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MapBaseLayersComponent],
      providers: [
        MockProvider(BaseLayersStateService, {
          displayedBaseLayers$: of([]),
        }),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MapBaseLayersComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('mapLibreMap', mockMapLibreMap as any);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
