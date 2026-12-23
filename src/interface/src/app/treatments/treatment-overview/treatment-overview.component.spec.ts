import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { TreatmentOverviewComponent } from './treatment-overview.component';
import {
  MockComponent,
  MockDeclarations,
  MockProvider,
  MockProviders,
} from 'ng-mocks';
import { RouterTestingModule } from '@angular/router/testing';
import { WebSocketService } from '@services';
import { TreatmentsState } from '../treatments.state';
import { TreatedStandsState } from '@treatments/treatment-map/treated-stands.state';
import { ProjectAreasTabComponent } from '@treatments/project-areas-tab/project-areas-tab.component';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MapConfigState } from '@maplibre-map/map-config.state';
import { TreatmentPlanTabsComponent } from '@treatments/treatment-plan-tabs/treatment-plan-tabs.component';
import { AcresTreatedComponent } from '@treatments/acres-treated/acres-treated.component';
import { TreatmentSummaryButtonComponent } from '@treatments/treatment-summary-button/treatment-summary-button.component';
import { DataLayersComponent } from '@data-layers/data-layers/data-layers.component';
import { TreatmentPlanNotesComponent } from '@treatments/treatment-plan-notes/treatment-plan-notes.component';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';
import { WorkspaceStore } from '@app/workspaces/workspace.store';

describe('TreatmentOverviewComponent', () => {
  let component: TreatmentOverviewComponent;
  let fixture: ComponentFixture<TreatmentOverviewComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        TreatmentOverviewComponent,
        RouterTestingModule,
        BrowserAnimationsModule,
        MockComponent(TreatmentSummaryButtonComponent),
        MockDeclarations(
          ProjectAreasTabComponent,
          TreatmentPlanTabsComponent,
          AcresTreatedComponent,
          DataLayersComponent,
          TreatmentPlanNotesComponent
        ),
      ],
      providers: [
        MockProvider(WebSocketService),
        MockProvider(WorkspaceStore),
        MockProviders(MapConfigState, TreatedStandsState),
        MockProvider(TreatmentsState),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TreatmentOverviewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
