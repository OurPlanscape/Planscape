import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ScenarioDashboardComponent } from './scenario-dashboard.component';
import { NavBarComponent } from '@app/standalone/nav-bar/nav-bar.component';
import { MockDeclarations, MockProvider } from 'ng-mocks';
import { OverlayLoaderComponent, TileButtonComponent } from '@styleguide';
import { DashboardLayoutComponent } from '@styleguide/dashboard-layout/dashboard-layout.component';
import { DetailsCardComponent } from '@styleguide/details-card/details-card.component';
import { ScenarioState } from '../scenario.state';
import { PlanState } from '@app/plan/plan.state';
import { ActivatedRoute } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { MOCK_SCENARIO } from '@app/services/mocks';
import { ScenarioService } from '@app/services';
import { FeatureService } from '@features/feature.service';

describe('ScenarioDashboardComponent', () => {
  let component: ScenarioDashboardComponent;
  let fixture: ComponentFixture<ScenarioDashboardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        ScenarioDashboardComponent,
        MockDeclarations(
          NavBarComponent,
          OverlayLoaderComponent,
          DashboardLayoutComponent,
          DetailsCardComponent,
          TileButtonComponent
        ),
      ],
      providers: [
        MockProvider(ScenarioState, {
          currentScenario$: new BehaviorSubject(MOCK_SCENARIO),
          currentScenarioSummary$: new BehaviorSubject(MOCK_SCENARIO),
        }),
        MockProvider(PlanState),
        MockProvider(ScenarioService),
        MockProvider(FeatureService),
        { provide: ActivatedRoute, useValue: { firstChild: {} } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ScenarioDashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
