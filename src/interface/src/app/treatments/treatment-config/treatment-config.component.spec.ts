import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { TreatmentConfigComponent } from './treatment-config.component';
import { MockDeclarations, MockProvider, MockProviders } from 'ng-mocks';
import { TreatmentMapComponent } from '@treatments/treatment-map/treatment-map.component';
import { TreatmentsState } from '../treatments.state';
import { RouterTestingModule } from '@angular/router/testing';
import { TreatmentsService } from '@services/treatments.service';
import { SharedModule } from '@shared';
import { TreatmentNavbarMenuComponent } from '@treatments/treatment-navbar-menu/treatment-navbar-menu.component';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { DirectImpactsStateService } from '../direct-impacts.state.service';
import { of } from 'rxjs';
import { NavBarComponent } from '@app/standalone/nav-bar/nav-bar.component';
import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('TreatmentLayoutComponent', () => {
  let component: TreatmentConfigComponent;
  let fixture: ComponentFixture<TreatmentConfigComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [
        MockDeclarations(
          TreatmentMapComponent,
          NavBarComponent,
          TreatmentNavbarMenuComponent
        ),
      ],
      imports: [
        BrowserAnimationsModule,
        TreatmentConfigComponent,
        RouterTestingModule,
        SharedModule,
        MatDialogModule,
        MatSnackBarModule,
      ],
      providers: [
        MockProviders(TreatmentsState, TreatmentsService),
        MockProvider(DirectImpactsStateService, {
          selectedProjectArea$: of('All' as any),
        }),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TreatmentConfigComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
