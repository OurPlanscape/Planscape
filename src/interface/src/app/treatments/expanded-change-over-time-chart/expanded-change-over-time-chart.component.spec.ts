import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ExpandedChangeOverTimeChartComponent } from './expanded-change-over-time-chart.component';
import { MockDeclaration, MockProvider } from 'ng-mocks';
import { DirectImpactsStateService } from '../direct-impacts.state.service';
import { ChangeOverTimeChartService } from '@treatments/change-over-time-chart/change-over-time-chart.service';
import { TreatmentsState } from '../treatments.state';
import { MatDialogRef } from '@angular/material/dialog';
import { BehaviorSubject, of } from 'rxjs';
import { StandDataChartComponent } from '@treatments/stand-data-chart/stand-data-chart.component';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TreatedStandsState } from '@treatments/treatment-map/treated-stands.state';
import { MapConfigState } from '@maplibre-map/map-config.state';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('ExpandedChangeOverTimeChartComponent', () => {
  let component: ExpandedChangeOverTimeChartComponent;
  let fixture: ComponentFixture<ExpandedChangeOverTimeChartComponent>;

  beforeEach(async () => {
    const fakeRoute = jasmine.createSpyObj(
      'ActivatedRoute',
      {},
      {
        snapshot: {
          paramMap: convertToParamMap({ id: '24' }),
        },
      }
    );
    await TestBed.configureTestingModule({
      imports: [
        ExpandedChangeOverTimeChartComponent,
        BrowserAnimationsModule,
        MockDeclaration(StandDataChartComponent),
      ],
      providers: [
        TreatmentsState,
        TreatedStandsState,
        MapConfigState,
        { provide: ActivatedRoute, useValue: fakeRoute },
        MockProvider(DirectImpactsStateService, {
          filteredTreatmentTypes$: new BehaviorSubject([]),
          activeStand$: new BehaviorSubject(null),
          selectedProjectArea$: of('All' as any),
          reportMetrics$: of({} as any),
        }),
        MockProvider(ChangeOverTimeChartService, {
          barChartData$: of(undefined),
          hasChartData$: of(false),
          loading$: of(false),
        }),
        { provide: MatDialogRef, useValue: {} },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ExpandedChangeOverTimeChartComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
