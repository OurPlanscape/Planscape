import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ScenarioDashboardFooterComponent } from './scenario-dashboard-footer.component';
import { MockDeclarations, MockProviders } from 'ng-mocks';
import { ScenarioService } from '@app/services';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ButtonComponent } from '@styleguide';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute } from '@angular/router';
import { MOCK_SCENARIO } from '@app/services/mocks';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('ScenarioDashboardFooterComponent', () => {
  let component: ScenarioDashboardFooterComponent;
  let fixture: ComponentFixture<ScenarioDashboardFooterComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        ScenarioDashboardFooterComponent,
        MockDeclarations(ButtonComponent),
      ],
      providers: [
        MockProviders(MatSnackBar, MatDialog, ScenarioService),
        { provide: ActivatedRoute, useValue: { firstChild: {} } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ScenarioDashboardFooterComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('scenario', MOCK_SCENARIO);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
