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

describe('DashboardSwitcherComponent', () => {
  let component: DashboardSwitcherComponent;
  let fixture: ComponentFixture<DashboardSwitcherComponent>;
  let resource$: BehaviorSubject<Resource<Scenario>>;
  let summary$: BehaviorSubject<Scenario | null>;

  beforeEach(async () => {
    resource$ = new BehaviorSubject<Resource<Scenario>>({ isLoading: true });
    summary$ = new BehaviorSubject<Scenario | null>(null);
    await TestBed.configureTestingModule({
      imports: [DashboardSwitcherComponent],
      providers: [
        MockProvider(ScenarioState, {
          currentScenarioSummary$: summary$,
          currentScenarioResource$: resource$,
        }),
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
    expect(shown('sg-overlay-loader')).toBeTrue();
    expect(shown('app-scenario-dashboard')).toBeFalse();
  });

  it('does not wait for a scenario whose type we know', () => {
    summary$.next({ ...MOCK_SCENARIO, type: 'PROJECT_AREAS' });
    expect(shown('app-project-area-dashboard')).toBeTrue();
    expect(shown('sg-overlay-loader')).toBeFalse();
  });

  it('shows the scenario dashboard once it loaded', () => {
    summary$.next(MOCK_SCENARIO);
    resource$.next({ isLoading: false, data: MOCK_SCENARIO });
    expect(shown('app-scenario-dashboard')).toBeTrue();
    expect(shown('sg-overlay-loader')).toBeFalse();
  });

  it('shows the project area dashboard for project areas', () => {
    summary$.next({ ...MOCK_SCENARIO, type: 'PROJECT_AREAS' });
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

  describe('in progress modal flag', () => {
    afterEach(() => history.replaceState({}, document.title));

    it('reads the flag and clears it from the history state', () => {
      history.replaceState(
        { showInProgressModal: true, foo: 'bar' },
        document.title
      );

      const switcher = TestBed.createComponent(
        DashboardSwitcherComponent
      ).componentInstance;

      expect(switcher.showInProgressModal).toBeTrue();
      expect(history.state).toEqual({ foo: 'bar' });
    });

    it('is off when the flag is not set', () => {
      history.replaceState({ foo: 'bar' }, document.title);

      const switcher = TestBed.createComponent(
        DashboardSwitcherComponent
      ).componentInstance;

      expect(switcher.showInProgressModal).toBeFalse();
      expect(history.state).toEqual({ foo: 'bar' });
    });
  });
});
