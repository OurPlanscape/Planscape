import { inject, Injectable } from '@angular/core';
import { filter, merge } from 'rxjs';
import { WebSocketService } from '@services';
import {
  DATALAYER_CREATED_EVENT,
  DATALAYER_DELETED_EVENT,
  DATALAYER_STATUS_EVENT,
  DATALAYER_UPDATED_EVENT,
  isPlanningAreaDataEvent,
  isScenarioDataEvent,
  Pagination,
  Plan,
  PLANNING_AREA_CREATED_EVENT,
  PLANNING_AREA_DELETED_EVENT,
  PlanningAreaEventData,
  REALTIME_CONNECTED_EVENT,
  Scenario,
  SCENARIO_CREATED_EVENT,
  SCENARIO_DELETED_EVENT,
  ScenarioEventData,
  ScenarioEventResult,
  PreviewPlan,
  ScenarioResult,
  WorkspaceDataLayer,
  WorkspaceEvent,
} from '@types';

export function mergePlanData(plan: Plan, data: PlanningAreaEventData): Plan {
  return { ...plan, ...data };
}

export function mergeScenarioData(
  scenario: Scenario,
  data: Partial<ScenarioEventData>
): Scenario {
  const { scenario_result, ...rest } = data;
  return {
    ...scenario,
    ...rest,
    scenario_result: mergeResult(scenario.scenario_result, scenario_result),
  };
}

// Keeps the project area GeoJSON we have, which events leave out
function mergeResult(
  current: ScenarioResult | undefined,
  next: ScenarioEventResult | null | undefined
): ScenarioResult | undefined {
  if (!current || !next) {
    return current;
  }
  return { ...next, result: current.result };
}

// The scenarios of a plan, or the children of a project areas scenario
export type ScenarioListOf = { plan: number } | { parent: number };

function listKey(of: ScenarioListOf): string {
  return 'plan' in of ? `plan:${of.plan}` : `parent:${of.parent}`;
}

/**
 * What we loaded in the workspace we are connected to, kept current by its
 * socket, so pages we come back to have something to show at once. Pages
 * still fetch what they show: this is only what they show meanwhile.
 *
 * It only holds what the socket keeps current, so it empties whenever it
 * can't: without a connection, on a reconnect as events are not replayed, and
 * when our role changes, which changes our permissions on everything.
 */
@Injectable({
  providedIn: 'root',
})
export class WorkspaceStore {
  private webSocketService = inject(WebSocketService);

  private plans = new Map<number, Plan>();
  private scenarios = new Map<number, Scenario>();
  // by whose list it is, then by sort
  private scenarioLists = new Map<string, Map<string, Scenario[]>>();
  // by the query of the page: filters, sort and page
  private planningAreaPages = new Map<string, Pagination<PreviewPlan>>();
  // the workspace's uploads, by workspace and page
  private dataLayerPages = new Map<string, Pagination<WorkspaceDataLayer>>();

  constructor() {
    merge(
      this.webSocketService.status$.pipe(
        filter((status) => status !== 'connected')
      ),
      this.webSocketService.on(REALTIME_CONNECTED_EVENT),
      this.webSocketService.ownRoleChanged$()
    ).subscribe(() => this.clear());

    this.webSocketService.messages$.subscribe((event) => this.apply(event));
  }

  plan(id: number): Plan | null {
    return this.plans.get(id) ?? null;
  }

  setPlan(plan: Plan) {
    if (this.isSynced()) {
      this.plans.set(plan.id, plan);
    }
  }

  scenario(id: number): Scenario | null {
    return this.scenarios.get(id) ?? null;
  }

  setScenario(scenario: Scenario) {
    if (this.isSynced()) {
      this.scenarios.set(scenario.id, scenario);
    }
  }

  scenarioList(of: ScenarioListOf, sort: string): Scenario[] | null {
    return this.scenarioLists.get(listKey(of))?.get(sort) ?? null;
  }

  setScenarioList(of: ScenarioListOf, sort: string, scenarios: Scenario[]) {
    if (!this.isSynced()) {
      return;
    }
    const key = listKey(of);
    if (!this.scenarioLists.has(key)) {
      this.scenarioLists.set(key, new Map());
    }
    this.scenarioLists.get(key)!.set(sort, scenarios);
  }

  /** The row of a scenario in a list we have: fewer fields than the scenario. */
  listedScenario(id: number): Scenario | null {
    for (const lists of this.scenarioLists.values()) {
      for (const rows of lists.values()) {
        const row = rows.find((r) => r.id === id);
        if (row) {
          return row;
        }
      }
    }
    return null;
  }

  /** The row of a planning area in a page we have: no geometry. */
  listedPlan(id: number): PreviewPlan | null {
    for (const page of this.planningAreaPages.values()) {
      const row = page.results.find((r) => r.id === id);
      if (row) {
        return row;
      }
    }
    return null;
  }

  planningAreaPage(query: object): Pagination<PreviewPlan> | null {
    return this.planningAreaPages.get(JSON.stringify(query)) ?? null;
  }

  setPlanningAreaPage(query: object, page: Pagination<PreviewPlan>) {
    if (this.isSynced()) {
      this.planningAreaPages.set(JSON.stringify(query), page);
    }
  }

  forgetPlanningAreaPages() {
    this.planningAreaPages.clear();
  }

  dataLayerPage(
    workspaceId: number,
    page: number
  ): Pagination<WorkspaceDataLayer> | null {
    return this.dataLayerPages.get(`${workspaceId}:${page}`) ?? null;
  }

  setDataLayerPage(
    workspaceId: number,
    page: number,
    layers: Pagination<WorkspaceDataLayer>
  ) {
    if (this.isSynced()) {
      this.dataLayerPages.set(`${workspaceId}:${page}`, layers);
    }
  }

  clear() {
    this.dataLayerPages.clear();
    this.planningAreaPages.clear();
    this.plans.clear();
    this.scenarios.clear();
    this.scenarioLists.clear();
  }

  private isSynced(): boolean {
    return this.webSocketService.status === 'connected';
  }

  private apply(event: WorkspaceEvent) {
    const object = event.object;
    if (!object) {
      return;
    }
    if (object.kind === 'planning_area') {
      this.applyToPlan(event, object.id);
    } else if (object.kind === 'datalayer') {
      this.applyToDataLayer(event, object.id);
    } else if (object.kind === 'scenario') {
      this.applyToScenario(
        event,
        object.id,
        object['planning_area_id'] as number
      );
    }
  }

  private applyToPlan(event: WorkspaceEvent, id: number) {
    // rows move across pages
    if (event.type === PLANNING_AREA_CREATED_EVENT) {
      this.planningAreaPages.clear();
      return;
    }
    if (event.type === PLANNING_AREA_DELETED_EVENT) {
      this.planningAreaPages.clear();
      this.plans.delete(id);
      this.scenarioLists.delete(listKey({ plan: id }));
      return;
    }
    if (!isPlanningAreaDataEvent(event)) {
      return;
    }
    const data = event.data;
    const plan = this.plans.get(id);
    if (plan) {
      this.plans.set(id, mergePlanData(plan, data));
    }
    // a change can also move the row, which the next fetch of the page fixes
    this.planningAreaPages.forEach((page, query, pages) =>
      pages.set(query, {
        ...page,
        results: page.results.map((row) =>
          row.id === id ? { ...row, ...pick(data, row) } : row
        ),
      })
    );
  }

  private applyToDataLayer(event: WorkspaceEvent, id: number) {
    // rows move across pages
    if (
      event.type === DATALAYER_CREATED_EVENT ||
      event.type === DATALAYER_DELETED_EVENT
    ) {
      this.dataLayerPages.clear();
      return;
    }
    if (
      (event.type !== DATALAYER_STATUS_EVENT &&
        event.type !== DATALAYER_UPDATED_EVENT) ||
      !event.data
    ) {
      return;
    }
    const data = event.data as Partial<WorkspaceDataLayer>;
    this.dataLayerPages.forEach((page, key, pages) =>
      pages.set(key, {
        ...page,
        results: page.results.map((row) =>
          row.id === id ? { ...row, ...pick(data, row) } : row
        ),
      })
    );
  }

  private applyToScenario(event: WorkspaceEvent, id: number, planId: number) {
    // rows would have to be placed by the sort and filters of the list
    if (
      event.type === SCENARIO_CREATED_EVENT ||
      event.type === SCENARIO_DELETED_EVENT
    ) {
      this.scenarios.delete(id);
      this.scenarioLists.delete(listKey({ plan: planId }));
      const parent = (event.data as Partial<Scenario> | undefined)?.parent;
      if (parent) {
        this.scenarioLists.delete(listKey({ parent }));
      }
      // a deleted scenario carries no data to say whose child it was
      this.scenarioLists.forEach((lists, key) => {
        lists.forEach((rows) => {
          if (rows.some((row) => row.id === id)) {
            this.scenarioLists.delete(key);
          }
        });
      });
      return;
    }
    if (!isScenarioDataEvent(event)) {
      return;
    }
    const data = event.data;

    const scenario = this.scenarios.get(id);
    if (scenario) {
      // a new result status comes with a result the event leaves out
      if (data.scenario_result?.status !== scenario.scenario_result?.status) {
        this.scenarios.delete(id);
      } else {
        this.scenarios.set(id, mergeScenarioData(scenario, data));
      }
    }

    this.scenarioLists.forEach((lists) =>
      lists.forEach((rows, sort) =>
        lists.set(
          sort,
          rows.map((row) =>
            row.id === id ? mergeScenarioData(row, pick(data, row)) : row
          )
        )
      )
    );
  }
}

// Only the fields the row has: list rows carry fewer than the scenario
function pick<T extends object>(data: T, row: object): Partial<T> {
  return Object.fromEntries(
    Object.entries(data).filter(([key]) => key in row)
  ) as Partial<T>;
}
