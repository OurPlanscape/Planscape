import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { DashboardSwitcherComponent } from './dashboard-switcher.component';
import { ActivatedRoute } from '@angular/router';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';
import { BehaviorSubject } from 'rxjs';
import { MockComponents, MockProvider } from 'ng-mocks';
import { Resource, Scenario } from '@types';
import { MOCK_SCENARIO } from '@services/mocks';
import { ScenarioState } from '../scenario.state';
import { ScenarioDashboardComponent } from '../scenario-dashboard/scenario-dashboard.component';
import { ProjectAreaDashboardComponent } from '../project-area-dashboard/project-area-dashboard.component';
import { ResourceUnavailableComponent } from '@shared/resource-unavailable/resource-unavailable.component';
import { WorkspaceStore } from '@app/workspaces/workspace.store';

describe('DashboardSwitcherComponent', () => {
  let component: DashboardSwitcherComponent;
  let fixture: ComponentFixture<DashboardSwitcherComponent>;
  let resource$: BehaviorSubject<Resource<Scenario>>;
  let listed: Scenario | null;

  beforeEach(async () => {
    resource$ = new BehaviorSubject<Resource<Scenario>>({ isLoading: true });
    listed = null;
    await TestBed.configureTestingModule({
      imports: [DashboardSwitcherComponent],
      providers: [
        MockProvider(ScenarioState, {
          currentScenarioId$: new BehaviorSubject<number | null>(
            MOCK_SCENARIO.id
          ),
          currentScenarioResource$: resource$,
        }),
        MockProvider(WorkspaceStore, { listedScenario: () => listed }),
        { provide: ActivatedRoute, useValue: { snapshot: {} } },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
      .overrideComponent(DashboardSwitcherComponent, {
        remove: {
          imports: [
            ScenarioDashboardComponent,
            ProjectAreaDashboardComponent,
            ResourceUnavailableComponent,
          ],
        },
        add: {
          imports: MockComponents(
            ScenarioDashboardComponent,
            ProjectAreaDashboardComponent,
            ResourceUnavailableComponent
          ),
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(DashboardSwitcherComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  function shown(selector: string): boolean {
    fixture.detectChanges();
    return !!fixture.nativeElement.querySelector(selector);
  }

  it('shows a spinner while the scenario loads', () => {
    expect(shown('mat-spinner')).toBeTrue();
    expect(shown('app-scenario-dashboard')).toBeFalse();
  });

  it('does not wait for a scenario we have a row of', () => {
    listed = { ...MOCK_SCENARIO, type: 'PROJECT_AREAS' };
    fixture = TestBed.createComponent(DashboardSwitcherComponent);
    expect(shown('app-project-area-dashboard')).toBeTrue();
    expect(shown('.spinner-row')).toBeFalse();
  });

  it('does not show the previous scenario while the next one loads', () => {
    resource$.next({ isLoading: false, data: { ...MOCK_SCENARIO, id: 999 } });
    expect(shown('app-scenario-dashboard')).toBeFalse();
    expect(shown('mat-spinner')).toBeTrue();
  });

  it('shows the scenario dashboard once it loaded', () => {
    resource$.next({ isLoading: false, data: MOCK_SCENARIO });
    expect(shown('app-scenario-dashboard')).toBeTrue();
    expect(shown('mat-spinner')).toBeFalse();
  });

  it('shows the project area dashboard for project areas', () => {
    resource$.next({
      isLoading: false,
      data: { ...MOCK_SCENARIO, type: 'PROJECT_AREAS' },
    });
    expect(shown('app-project-area-dashboard')).toBeTrue();
  });

  it('says the scenario is unavailable when it fails to load', () => {
    resource$.next({ isLoading: false, error: new Error('404') });
    expect(shown('app-resource-unavailable')).toBeTrue();
  });
});
