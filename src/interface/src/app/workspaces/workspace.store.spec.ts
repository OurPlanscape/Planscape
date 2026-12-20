import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, filter, Subject } from 'rxjs';
import { MockProvider } from 'ng-mocks';
import { WebSocketService } from '@services';
import { MOCK_PLAN, MOCK_SCENARIO } from '@services/mocks';
import {
  DATALAYER_CREATED_EVENT,
  DATALAYER_DELETED_EVENT,
  DATALAYER_FAVORITED_EVENT,
  DATALAYER_STATUS_EVENT,
  DATALAYER_UPDATED_EVENT,
  PLANNING_AREA_CREATED_EVENT,
  PLANNING_AREA_DELETED_EVENT,
  PLANNING_AREA_MAP_STATUS_EVENT,
  PLANNING_AREA_UPDATED_EVENT,
  REALTIME_CONNECTED_EVENT,
  Scenario,
  SCENARIO_CREATED_EVENT,
  SCENARIO_DELETED_EVENT,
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
    store.setScenarioList({ plan: PLAN_ID }, '-created_at', [scenario]);

    expect(store.plan(PLAN_ID)).toEqual(MOCK_PLAN);
    expect(store.scenario(5)).toEqual(scenario);
    expect(store.scenarioList({ plan: PLAN_ID }, '-created_at')).toEqual([
      scenario,
    ]);
    expect(store.scenarioList({ plan: PLAN_ID }, 'created_at')).toBeNull();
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
      store.setScenarioList({ plan: PLAN_ID }, '-created_at', [scenario]);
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
      expect(store.scenarioList({ plan: PLAN_ID }, '-created_at')).toBeNull();
    });
  });

  describe('planning area pages', () => {
    const query = { limit: 10, offset: 0, workspace: 1 };
    const page = {
      count: 1,
      results: [{ id: PLAN_ID, name: 'Plan', map_status: 'PENDING' } as any],
    };

    beforeEach(() => store.setPlanningAreaPage(query, page));

    it('keeps them by query', () => {
      expect(store.planningAreaPage({ ...query })).toEqual(page);
      expect(store.planningAreaPage({ ...query, offset: 10 })).toBeNull();
    });

    it('finds the row of a planning area in the pages it has', () => {
      expect(store.listedPlan(PLAN_ID)?.name).toBe('Plan');
      expect(store.listedPlan(99)).toBeNull();
    });

    it('updates the row of a changed planning area, without adding fields', () => {
      messages$.next({
        type: PLANNING_AREA_MAP_STATUS_EVENT,
        object: { kind: 'planning_area', id: PLAN_ID },
        data: { name: 'Renamed', map_status: 'DONE', geometry: {} },
      });

      const row = store.planningAreaPage(query)!.results[0];
      expect(row.map_status).toBe('DONE');
      expect('geometry' in row).toBeFalse();
    });

    it('forgets them when a planning area is created or deleted', () => {
      messages$.next({
        type: PLANNING_AREA_CREATED_EVENT,
        object: { kind: 'planning_area', id: 99 },
      });
      expect(store.planningAreaPage(query)).toBeNull();

      store.setPlanningAreaPage(query, page);
      messages$.next({
        type: PLANNING_AREA_DELETED_EVENT,
        object: { kind: 'planning_area', id: PLAN_ID },
      });
      expect(store.planningAreaPage(query)).toBeNull();
    });

    it('empties with the rest of the store', () => {
      status$.next('disconnected');
      expect(store.planningAreaPage(query)).toBeNull();
    });
  });

  describe('data layer pages', () => {
    const layers = {
      count: 1,
      results: [{ id: 3, name: 'Fuels', status: 'PROCESSING' } as any],
    };

    function dataLayerEvent(type: string, data?: Record<string, unknown>) {
      messages$.next({ type, object: { kind: 'datalayer', id: 3 }, data });
    }

    beforeEach(() => store.setDataLayerPage(1, 1, layers));

    it('keeps them by workspace and page', () => {
      expect(store.dataLayerPage(1, 1)).toEqual(layers);
      expect(store.dataLayerPage(1, 2)).toBeNull();
      expect(store.dataLayerPage(2, 1)).toBeNull();
    });

    it('updates the row of a layer whose status changed, without adding fields', () => {
      dataLayerEvent(DATALAYER_STATUS_EVENT, {
        name: 'Fuels',
        status: 'READY',
        failure_reason: null,
      });

      const row = store.dataLayerPage(1, 1)!.results[0];
      expect(row.status).toBe('READY');
      expect('failure_reason' in row).toBeFalse();
    });

    it('updates the row of a renamed layer', () => {
      dataLayerEvent(DATALAYER_UPDATED_EVENT, { name: 'Heavy fuels' });
      expect(store.dataLayerPage(1, 1)!.results[0].name).toBe('Heavy fuels');
    });

    it('forgets them when a layer is created or deleted', () => {
      dataLayerEvent(DATALAYER_CREATED_EVENT);
      expect(store.dataLayerPage(1, 1)).toBeNull();

      store.setDataLayerPage(1, 1, layers);
      dataLayerEvent(DATALAYER_DELETED_EVENT);
      expect(store.dataLayerPage(1, 1)).toBeNull();
    });

    it('ignores favorites', () => {
      dataLayerEvent(DATALAYER_FAVORITED_EVENT, { name: 'Other' });
      expect(store.dataLayerPage(1, 1)).toEqual(layers);
    });

    it('empties with the rest of the store', () => {
      status$.next('disconnected');
      expect(store.dataLayerPage(1, 1)).toBeNull();
    });
  });

  describe('scenario events', () => {
    beforeEach(() => {
      store.setScenario(scenario);
      store.setScenarioList({ plan: PLAN_ID }, '-created_at', [scenario]);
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
      expect(
        store.scenarioList({ plan: PLAN_ID }, '-created_at')![0].name
      ).toBe('Renamed');
    });

    it('forgets the scenario on a new result status, keeping the row', () => {
      scenarioEvent(SCENARIO_STATUS_EVENT, {
        scenario_result: { status: 'FAILURE', result: null } as any,
      });

      expect(store.scenario(5)).toBeNull();
      expect(
        store.scenarioList({ plan: PLAN_ID }, '-created_at')![0].scenario_result
          ?.status
      ).toBe('FAILURE');
    });

    it('adds no fields the rows did not have', () => {
      scenarioEvent(SCENARIO_UPDATED_EVENT, {
        name: 'Renamed',
        unknown_field: 1,
      } as any);

      expect(
        'unknown_field' in
          store.scenarioList({ plan: PLAN_ID }, '-created_at')![0]
      ).toBeFalse();
    });

    it('updates the row of a child scenario', () => {
      store.setScenarioList({ parent: 9 }, '-created_at', [scenario]);
      scenarioEvent(SCENARIO_UPDATED_EVENT, {
        name: 'Renamed',
        scenario_result: { status: 'SUCCESS', result: null } as any,
      });
      expect(store.scenarioList({ parent: 9 }, '-created_at')![0].name).toBe(
        'Renamed'
      );
    });

    it('forgets the children of the parent of a created scenario', () => {
      store.setScenarioList({ parent: 9 }, '-created_at', []);
      scenarioEvent(SCENARIO_CREATED_EVENT, { parent: 9 });
      expect(store.scenarioList({ parent: 9 }, '-created_at')).toBeNull();
    });

    it('forgets the list a deleted scenario was in', () => {
      store.setScenarioList({ parent: 9 }, '-created_at', [scenario]);
      store.setScenarioList({ parent: 10 }, '-created_at', []);
      scenarioEvent(SCENARIO_DELETED_EVENT);
      expect(store.scenarioList({ parent: 9 }, '-created_at')).toBeNull();
      expect(store.scenarioList({ parent: 10 }, '-created_at')).toEqual([]);
    });

    it('forgets the lists of the plan when a scenario is created', () => {
      scenarioEvent(SCENARIO_CREATED_EVENT);
      expect(store.scenarioList({ plan: PLAN_ID }, '-created_at')).toBeNull();
    });
  });
});
