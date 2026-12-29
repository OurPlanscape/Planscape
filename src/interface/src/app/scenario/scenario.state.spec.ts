import { TestBed } from '@angular/core/testing';
import { ScenarioState } from './scenario.state';
import { ScenarioService, WebSocketService } from '@services';
import {
  Resource,
  Scenario,
  SCENARIO_DETAIL_EVENTS,
  SCENARIO_STATUS_EVENT,
  SCENARIO_UPDATED_EVENT,
  WorkspaceEvent,
} from '@types';
import { of, Subject, throwError } from 'rxjs';
import { MockProvider } from 'ng-mocks';
import { WorkspaceStore } from '@app/workspaces/workspace.store';

describe('ScenarioState', () => {
  let scenarioState: ScenarioState;
  let scenarioServiceSpy: jasmine.SpyObj<ScenarioService>;
  let updates$: Subject<WorkspaceEvent | null>;
  let roleChanges$: Subject<WorkspaceEvent<any>>;
  let scenarioUpdates: jasmine.Spy;
  let cachedScenario: Scenario | null;
  let listedScenario: Scenario | null;

  const mockScenario: Scenario = {
    id: 1,
    name: 'Test Scenario',
    planning_area: 1,
    configuration: {
      estimated_cost: 1000,
      max_budget: 5000,
      max_slope: 20,
      max_area: 0.5,
      min_distance_from_road: 10,
      stand_size: 'MEDIUM',
      excluded_areas: [],
      scenario_priorities: [],
      scenario_output_fields: [],
      question_id: 42,
    },
    status: 'ACTIVE',
    user: 1,
    max_treatment_area: 100,
    created_at: '2025-04-01T00:00:00Z',
    max_budget: 5000,
    tx_plan_count: 3,
    origin: 'USER',
    scenario_result: {
      status: 'SUCCESS',
      completed_at: '2025-04-02T12:00:00Z',
      result: {
        type: 'FeatureCollection',
        features: [],
      },
    },
    geopackage_status: null,
    geopackage_url: null,
    type: 'PRESET',
  };

  beforeEach(() => {
    const spy = jasmine.createSpyObj('ScenarioService', ['getScenario']);
    updates$ = new Subject();
    cachedScenario = null;
    listedScenario = null;
    roleChanges$ = new Subject();
    scenarioUpdates = jasmine
      .createSpy('scenarioUpdates$')
      .and.returnValue(updates$);

    TestBed.configureTestingModule({
      providers: [
        ScenarioState,
        { provide: ScenarioService, useValue: spy },
        MockProvider(WorkspaceStore, {
          scenario: () => cachedScenario,
          listedScenario: () => listedScenario,
        }),
        MockProvider(WebSocketService, {
          scenarioUpdates$: scenarioUpdates,
          ownRoleChanged$: () => roleChanges$,
        }),
      ],
    });

    scenarioServiceSpy = TestBed.inject(
      ScenarioService
    ) as jasmine.SpyObj<ScenarioService>;
    scenarioState = TestBed.inject(ScenarioState);
  });

  it('should be created', () => {
    expect(scenarioState).toBeTruthy();
  });

  it('should emit loading and then data when getScenario succeeds', (done) => {
    scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));

    const emissions: any[] = [];

    // Subscribe before setScenarioId so we catch all emissions
    scenarioState.currentScenarioResource$.subscribe((value) => {
      emissions.push(value);

      if (!value.isLoading && value.data) {
        expect(emissions.length).toBe(2);
        expect(emissions[0].isLoading).toBeTrue();
        expect(emissions[1].data).toEqual(mockScenario);
        expect(emissions[1].isLoading).toBeFalse();
        done();
      }
    });

    scenarioState.setScenarioId(1);
  });

  it('should emit loading and then error when getScenario fails', (done) => {
    const mockError = new Error('API Error');
    scenarioServiceSpy.getScenario.and.returnValue(throwError(() => mockError));

    const emissions: any[] = [];

    scenarioState.currentScenarioResource$.subscribe((value) => {
      emissions.push(value);

      if (!value.isLoading && value.error) {
        expect(emissions.length).toBe(2);
        expect(emissions[0].isLoading).toBeTrue();
        expect(emissions[1].isLoading).toBeFalse();
        expect(emissions[1].error).toEqual(mockError);
        done();
      }
    });

    scenarioState.setScenarioId(1);
  });

  it('should emit scenario data in currentScenario$', (done) => {
    scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));
    scenarioState.setScenarioId(1);

    scenarioState.currentScenario$.subscribe((scenario) => {
      expect(scenario).toEqual(mockScenario);
      done();
    });
  });

  it('should emit true then false in isScenarioLoading$', (done) => {
    scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));

    const loadingStates: boolean[] = [];

    // Subscribe before setScenarioId so we catch all emissions
    scenarioState.isScenarioLoading$.subscribe((loading) => {
      loadingStates.push(loading);
      if (loadingStates.length === 2) {
        expect(loadingStates).toEqual([true, false]);
        done();
      }
    });

    scenarioState.setScenarioId(1);
  });

  it('should allow reloading the scenario manually', (done) => {
    scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));
    scenarioState.setScenarioId(1);

    let callCount = 0;

    scenarioState.currentScenarioResource$.subscribe((value) => {
      if (!value.isLoading && value.data) {
        callCount++;
        // the one we had, then the one fetched again
        if (callCount === 3) {
          expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(2);
          done();
        }
      }
    });

    setTimeout(() => {
      scenarioState.reloadScenario();
    }, 0);
  });

  it('does not refetch when the same scenario id is selected again', () => {
    scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));
    const sub = scenarioState.currentScenarioResource$.subscribe();

    // e.g. navigating between a scenario's sub-routes, each re-running the
    // loader resolver, should not trigger a new request.
    scenarioState.setScenarioId(1);
    scenarioState.setScenarioId(1);

    expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(1);
    sub.unsubscribe();
  });

  it('refetches the same scenario after resetScenarioId is called', () => {
    scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));
    const sub = scenarioState.currentScenarioResource$.subscribe();

    // e.g. opening a scenario, going back to the planning area (which resets
    // the id), then reopening the same scenario should load it again.
    scenarioState.setScenarioId(1);
    scenarioState.resetScenarioId();
    scenarioState.setScenarioId(1);

    expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(2);
    sub.unsubscribe();
  });

  it('shows the scenario it had while fetching it again', () => {
    scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));
    const emissions: Resource<Scenario>[] = [];
    const sub = scenarioState.currentScenarioResource$.subscribe((r) =>
      emissions.push(r)
    );

    scenarioState.setScenarioId(1);
    scenarioState.resetScenarioId();
    const refetch$ = new Subject<Scenario>();
    scenarioServiceSpy.getScenario.and.returnValue(refetch$);
    scenarioState.setScenarioId(1);

    expect(emissions.map((r) => r.isLoading)).toEqual([true, false, false]);
    expect(emissions[2].data).toEqual(mockScenario);
    sub.unsubscribe();
  });

  it('shows the scenario the workspace store has while fetching it', () => {
    cachedScenario = { ...mockScenario, name: 'Cached' };
    scenarioServiceSpy.getScenario.and.returnValue(new Subject<Scenario>());
    const emissions: Resource<Scenario>[] = [];
    const sub = scenarioState.currentScenarioResource$.subscribe((r) =>
      emissions.push(r)
    );

    scenarioState.setScenarioId(1);

    expect(emissions).toEqual([{ data: cachedScenario, isLoading: false }]);
    sub.unsubscribe();
  });

  it('does not go back to loading when reloaded', () => {
    scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));
    const loading: boolean[] = [];
    const sub = scenarioState.isScenarioLoading$.subscribe((l) =>
      loading.push(l)
    );

    scenarioState.setScenarioId(1);
    scenarioState.reloadScenario();

    expect(loading).toEqual([true, false]);
    expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(2);
    sub.unsubscribe();
  });

  describe('following the scenario', () => {
    const pending: Scenario = {
      ...mockScenario,
      scenario_result: { status: 'PENDING' } as any,
    };
    let latest: Scenario | undefined;
    let sub: { unsubscribe(): void };

    function load(scenario: Scenario) {
      scenarioServiceSpy.getScenario.and.returnValue(of(scenario));
      sub = scenarioState.currentScenario$.subscribe((s) => (latest = s));
      scenarioState.setScenarioId(1);
    }

    afterEach(() => sub.unsubscribe());

    it('fetches again when it changed while we fetched it', () => {
      const first$ = new Subject<Scenario>();
      const fresh = { ...mockScenario, name: 'Fresh' };
      scenarioServiceSpy.getScenario.and.returnValues(first$, of(fresh));
      sub = scenarioState.currentScenario$.subscribe((s) => (latest = s));
      scenarioState.setScenarioId(1);

      updates$.next({
        type: SCENARIO_UPDATED_EVENT,
        data: { name: 'Fresh' },
      });
      first$.next({ ...mockScenario, name: 'Stale' });

      expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(2);
      expect(latest).toEqual(fresh);
    });

    it('does not fetch again for a poll while we fetched it', () => {
      const first$ = new Subject<Scenario>();
      scenarioServiceSpy.getScenario.and.returnValue(first$);
      sub = scenarioState.currentScenario$.subscribe();
      scenarioState.setScenarioId(1);

      updates$.next(null);
      first$.next(mockScenario);

      expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(1);
    });

    it('listens to the events of this scenario', () => {
      load(mockScenario);
      expect(scenarioUpdates).toHaveBeenCalledWith(1, SCENARIO_DETAIL_EVENTS);
    });

    it('applies what an event carries without fetching', () => {
      load(mockScenario);

      updates$.next({
        type: SCENARIO_UPDATED_EVENT,
        data: {
          name: 'Renamed',
          scenario_result: { status: 'SUCCESS', result: null },
        },
      });

      expect(latest?.name).toBe('Renamed');
      // events leave out the project area GeoJSON
      expect(latest?.scenario_result?.result).toEqual(
        mockScenario.scenario_result!.result
      );
      expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(1);
    });

    it('fetches when the result status changes, to get the result', () => {
      load(pending);
      scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));

      updates$.next({
        type: SCENARIO_STATUS_EVENT,
        data: { scenario_result: { status: 'SUCCESS', result: null } },
      });

      expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(2);
      expect(latest).toEqual(mockScenario);
    });

    it('fetches on an event without data, like a reconnect', () => {
      load(mockScenario);
      updates$.next({ type: 'realtime.connected' });
      expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(2);
    });

    it('fetches when our role changes', () => {
      load(mockScenario);
      roleChanges$.next({ type: 'workspace.member.role_changed' });
      expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(2);
    });

    it('polls without a connection only while the run is going', () => {
      load(pending);
      updates$.next(null);
      expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(2);

      scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));
      updates$.next(null);
      expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(3);

      updates$.next(null);
      expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(3);
    });

    it('polls without a connection while the geopackage is built', () => {
      load({ ...mockScenario, geopackage_status: 'PROCESSING' });
      updates$.next(null);
      expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(2);
    });
  });

  it('refetches when a different scenario id is selected', () => {
    scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));
    const sub = scenarioState.currentScenarioResource$.subscribe();

    scenarioState.setScenarioId(1);
    scenarioState.setScenarioId(2);

    expect(scenarioServiceSpy.getScenario).toHaveBeenCalledTimes(2);
    expect(scenarioServiceSpy.getScenario).toHaveBeenCalledWith(2);
    sub.unsubscribe();
  });

  describe('currentScenarioSummary$', () => {
    let summaries: (Scenario | null)[];

    beforeEach(() => {
      summaries = [];
      scenarioState.currentScenarioSummary$.subscribe((s) =>
        summaries.push(s as Scenario | null)
      );
    });

    it('is the row of a list while the scenario loads, then the scenario', () => {
      listedScenario = { ...mockScenario, name: 'Row' };
      const fetched$ = new Subject<Scenario>();
      scenarioServiceSpy.getScenario.and.returnValue(fetched$);

      scenarioState.setScenarioId(1);
      expect(summaries.at(-1)?.name).toBe('Row');

      fetched$.next(mockScenario);
      expect(summaries.at(-1)).toEqual(mockScenario);
    });

    it('is null while we have neither, as on a reload', () => {
      scenarioServiceSpy.getScenario.and.returnValue(new Subject<Scenario>());
      scenarioState.setScenarioId(1);
      expect(summaries.at(-1)).toBeNull();
    });

    it('is never the previous scenario', () => {
      scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));
      scenarioState.setScenarioId(1);
      scenarioServiceSpy.getScenario.and.returnValue(new Subject<Scenario>());
      scenarioState.setScenarioId(2);
      expect(summaries.at(-1)).toBeNull();
    });
  });

  describe('scenarioCapabilities$', () => {
    it('emits the loaded scenario capabilities', (done) => {
      const scenarioWithCaps: Scenario = {
        ...mockScenario,
        capabilities: ['FUNDING_REPORT'],
      };
      scenarioServiceSpy.getScenario.and.returnValue(of(scenarioWithCaps));
      scenarioState.setScenarioId(1);

      scenarioState.scenarioCapabilities$.subscribe((capabilities) => {
        expect(capabilities).toEqual(['FUNDING_REPORT']);
        done();
      });
    });

    it('emits an empty array when the scenario has no capabilities', (done) => {
      scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));
      scenarioState.setScenarioId(1);

      scenarioState.scenarioCapabilities$.subscribe((capabilities) => {
        expect(capabilities).toEqual([]);
        done();
      });
    });
  });

  describe('currentSubUnitsLayerId', () => {
    it('should return null when no scenario is loaded', () => {
      expect(scenarioState.currentSubUnitsLayerId).toBeNull();
    });

    it('should return the sub_units_layer id from the loaded scenario', (done) => {
      const scenarioWithSubUnits: Scenario = {
        ...mockScenario,
        configuration: {
          ...mockScenario.configuration,
          sub_units_layer: 42,
        } as any,
      };
      scenarioServiceSpy.getScenario.and.returnValue(of(scenarioWithSubUnits));
      scenarioState.setScenarioId(1);

      scenarioState.currentScenario$.subscribe(() => {
        expect(scenarioState.currentSubUnitsLayerId).toBe(42);
        done();
      });
    });

    it('should return null when scenario has no sub_units_layer', (done) => {
      scenarioServiceSpy.getScenario.and.returnValue(of(mockScenario));
      scenarioState.setScenarioId(1);

      scenarioState.currentScenario$.subscribe(() => {
        expect(scenarioState.currentSubUnitsLayerId).toBeNull();
        done();
      });
    });
  });
});
