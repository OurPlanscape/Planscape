import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MockComponent, MockDeclarations, MockProviders } from 'ng-mocks';
import { BaseLayersComponent } from '@base-layers/base-layers/base-layers.component';
import { TreatmentProjectAreaComponent } from './treatment-project-area.component';
import { RouterTestingModule } from '@angular/router/testing';
import { TreatmentMapComponent } from '@treatments/treatment-map/treatment-map.component';
import { MapConfigState } from '@maplibre-map/map-config.state';
import { SelectedStandsState } from '@treatments/treatment-map/selected-stands.state';
import { TreatmentsState } from '../treatments.state';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { of } from 'rxjs';
import { Geometry } from 'geojson';
import { AcresTreatedComponent } from '@treatments/acres-treated/acres-treated.component';
import { DataLayersStateService } from '@data-layers/data-layers.state.service';
import { DataLayersComponent } from '@data-layers/data-layers/data-layers.component';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('TreatmentProjectAreaComponent', () => {
  let component: TreatmentProjectAreaComponent;
  let fixture: ComponentFixture<TreatmentProjectAreaComponent>;

  beforeEach(async () => {
    const mockGeometry: Geometry = {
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
    };
    await TestBed.configureTestingModule({
      imports: [
        TreatmentProjectAreaComponent,
        MockComponent(BaseLayersComponent),
        RouterTestingModule,
        BrowserAnimationsModule,
        MockDeclarations(
          TreatmentMapComponent,
          AcresTreatedComponent,
          DataLayersComponent
        ),
      ],
      providers: [
        MockProviders(
          MapConfigState,
          SelectedStandsState,
          TreatmentsState,
          DataLayersStateService
        ),
        {
          provide: TreatmentsState,
          useValue: {
            setShowApplyTreatmentsDialog: jasmine.createSpy(
              'setShowApplyTreatmentsDialog'
            ),
            planningArea$: of({ geometry: mockGeometry }),
            activeProjectArea$: of({
              geometry: mockGeometry,
              prescriptions: [],
            }),
            summary$: of(null),
            projectAreaId$: of(undefined),
            reloadingSummary$: of(false),
          },
        },
        {
          provide: DataLayersStateService,
          useValue: {
            paths$: of([]),
            favoritesEnabled$: of(false),
            selection$: of(null),
            selectedDataLayers$: of([]),
            selectedLayersCount$: of(0),
            viewedDataLayer$: of(null),
            dataSets$: of([]),
            categories$: of([]),
            dataTree$: of(null),
            hasNoTreeData$: of(false),
            searchTerm$: of(''),
            searchResults$: of(null),
            isBrowsing$: of(true),
            loading$: of(false),
            loadError$: of(false),
            loadingLayer$: of(false),
            canUploadDataLayers$: of(false),
            canEditFavorites$: of(false),
            favorites$: of([]),
          },
        },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TreatmentProjectAreaComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
