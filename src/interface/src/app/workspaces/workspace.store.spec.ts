import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, filter, Subject } from 'rxjs';
import { MockProvider } from 'ng-mocks';
import { WebSocketService } from '@services';
import { MOCK_PLAN, MOCK_SCENARIO } from '@services/mocks';
import {
  PLANNING_AREA_DELETED_EVENT,
  PLANNING_AREA_UPDATED_EVENT,
  REALTIME_CONNECTED_EVENT,
  Scenario,
  SCENARIO_CREATED_EVENT,
  SCENARIO_STATUS_EVENT,
  SCENARIO_UPDATED_EVENT,
  WebSocketStatus,
  WorkspaceEvent,
} from '@types';
import { WorkspaceStore } from './workspace.store';

describe('WorkspaceStore', () => {
  let store: WorkspaceStore;
  let status$: BehaviorSubject<WebSocketStatus>;
  let messages$: Subject<WorkspaceEvent>;
  let roleChanges$: Subject<WorkspaceEvent<any>>;

  const PLAN_ID = MOCK_PLAN.id;
  const scenario: Scenario = {
    ...MOCK_SCENARIO,
    id: 5,
    planning_area: PLAN_ID,
    scenario_result: {
      status: 'SUCCESS',
      completed_at: '',
      result: { type: 'FeatureCollection', features: [] },
    },
  };

  function scenarioEvent(type: string, data?: Partial<Scenario>) {
    messages$.next({
      type,
      object: { kind: 'scenario', id: 5, planning_area_id: PLAN_ID },
      data: data as Record<string, unknown>,
    });
  }

  beforeEach(() => {
    status$ = new BehaviorSubject<WebSocketStatus>('connected');
    messages$ = new Subject();
    roleChanges$ = new Subject();

    TestBed.configureTestingModule({
      providers: [
        WorkspaceStore,
        MockProvider(WebSocketService, {
          status$,
          messages$,
          get status() {
            return status$.value;
          },
          on: (type: string) =>
            messages$.pipe(filter((e) => e.type === type)) as any,
          ownRoleChanged$: () => roleChanges$,
        }),
      ],
    });
    store = TestBed.inject(WorkspaceStore);
  });

  it('keeps what it is given while connected', () => {
    store.setPlan(MOCK_PLAN);
    store.setScenario(scenario);
    store.setScenarioList(PLAN_ID, '-created_at', [scenario]);

    expect(store.plan(PLAN_ID)).toEqual(MOCK_PLAN);
    expect(store.scenario(5)).toEqual(scenario);
    expect(store.scenarioList(PLAN_ID, '-created_at')).toEqual([scenario]);
    expect(store.scenarioList(PLAN_ID, 'created_at')).toBeNull();
  });

  it('keeps nothing without a connection', () => {
    status$.next('error');
    store.setPlan(MOCK_PLAN);
    expect(store.plan(PLAN_ID)).toBeNull();
  });

  it('empties when the connection drops', () => {
    store.setPlan(MOCK_PLAN);
    status$.next('disconnected');
    expect(store.plan(PLAN_ID)).toBeNull();
  });

  it('empties on a reconnect, as events are not replayed', () => {
    store.setPlan(MOCK_PLAN);
    messages$.next({ type: REALTIME_CONNECTED_EVENT });
    expect(store.plan(PLAN_ID)).toBeNull();
  });

  it('empties when our role changes', () => {
    store.setPlan(MOCK_PLAN);
    roleChanges$.next({ type: 'workspace.member.role_changed' });
    expect(store.plan(PLAN_ID)).toBeNull();
  });

  describe('planning area events', () => {
    beforeEach(() => {
      store.setPlan(MOCK_PLAN);
      store.setScenarioList(PLAN_ID, '-created_at', [scenario]);
    });

    it('applies what an update carries, keeping what it leaves out', () => {
      messages$.next({
        type: PLANNING_AREA_UPDATED_EVENT,
        object: { kind: 'planning_area', id: PLAN_ID },
        data: { name: 'Renamed' },
      });

      expect(store.plan(PLAN_ID)?.name).toBe('Renamed');
      expect(store.plan(PLAN_ID)?.geometry).toEqual(MOCK_PLAN.geometry);
    });

    it('forgets a deleted plan and its scenarios', () => {
      messages$.next({
        type: PLANNING_AREA_DELETED_EVENT,
        object: { kind: 'planning_area', id: PLAN_ID },
      });

      expect(store.plan(PLAN_ID)).toBeNull();
      expect(store.scenarioList(PLAN_ID, '-created_at')).toBeNull();
    });
  });

  describe('scenario events', () => {
    beforeEach(() => {
      store.setScenario(scenario);
      store.setScenarioList(PLAN_ID, '-created_at', [scenario]);
    });

    it('applies an update to the scenario and its row', () => {
      scenarioEvent(SCENARIO_UPDATED_EVENT, {
        name: 'Renamed',
        scenario_result: { status: 'SUCCESS', result: null } as any,
      });

      expect(store.scenario(5)?.name).toBe('Renamed');
      expect(store.scenario(5)?.scenario_result?.result).toEqual(
        scenario.scenario_result!.result
      );
      expect(store.scenarioList(PLAN_ID, '-created_at')![0].name).toBe(
        'Renamed'
      );
    });

    it('forgets the scenario on a new result status, keeping the row', () => {
      scenarioEvent(SCENARIO_STATUS_EVENT, {
        scenario_result: { status: 'FAILURE', result: null } as any,
      });

      expect(store.scenario(5)).toBeNull();
      expect(
        store.scenarioList(PLAN_ID, '-created_at')![0].scenario_result?.status
      ).toBe('FAILURE');
    });

    it('adds no fields the rows did not have', () => {
      scenarioEvent(SCENARIO_UPDATED_EVENT, {
        name: 'Renamed',
        unknown_field: 1,
      } as any);

      expect(
        'unknown_field' in store.scenarioList(PLAN_ID, '-created_at')![0]
      ).toBeFalse();
    });

    it('forgets the lists of the plan when a scenario is created', () => {
      scenarioEvent(SCENARIO_CREATED_EVENT);
      expect(store.scenarioList(PLAN_ID, '-created_at')).toBeNull();
    });
  });
});
