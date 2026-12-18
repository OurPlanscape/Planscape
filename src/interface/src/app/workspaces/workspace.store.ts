import { inject, Injectable } from '@angular/core';
import { filter, merge } from 'rxjs';
import { WebSocketService } from '@services';
import {
  Plan,
  PLANNING_AREA_DATA_EVENTS,
  PLANNING_AREA_DELETED_EVENT,
  REALTIME_CONNECTED_EVENT,
  Scenario,
  SCENARIO_CREATED_EVENT,
  SCENARIO_DELETED_EVENT,
  SCENARIO_DETAIL_EVENTS,
  WorkspaceEvent,
} from '@types';

/**
 * Applies the scenario an event carries. Events leave out the project area
 * GeoJSON, so we keep the one we have.
 */
export function mergeScenarioData(
  scenario: Scenario,
  data: Partial<Scenario>
): Scenario {
  return {
    ...scenario,
    ...data,
    scenario_result: data.scenario_result
      ? {
          ...data.scenario_result,
          result: scenario.scenario_result?.result,
        }
      : scenario.scenario_result,
  } as Scenario;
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
  // by plan, then by sort
  private scenarioLists = new Map<number, Map<string, Scenario[]>>();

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

  scenarioList(planId: number, sort: string): Scenario[] | null {
    return this.scenarioLists.get(planId)?.get(sort) ?? null;
  }

  setScenarioList(planId: number, sort: string, scenarios: Scenario[]) {
    if (!this.isSynced()) {
      return;
    }
    if (!this.scenarioLists.has(planId)) {
      this.scenarioLists.set(planId, new Map());
    }
    this.scenarioLists.get(planId)!.set(sort, scenarios);
  }

  clear() {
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
    } else if (object.kind === 'scenario') {
      this.applyToScenario(
        event,
        object.id,
        object['planning_area_id'] as number
      );
    }
  }

  private applyToPlan(event: WorkspaceEvent, id: number) {
    if (event.type === PLANNING_AREA_DELETED_EVENT) {
      this.plans.delete(id);
      this.scenarioLists.delete(id);
      return;
    }
    const plan = this.plans.get(id);
    if (plan && event.data && PLANNING_AREA_DATA_EVENTS.includes(event.type)) {
      this.plans.set(id, { ...plan, ...event.data } as Plan);
    }
  }

  private applyToScenario(event: WorkspaceEvent, id: number, planId: number) {
    // rows would have to be placed by the sort and filters of the list
    if (
      event.type === SCENARIO_CREATED_EVENT ||
      event.type === SCENARIO_DELETED_EVENT
    ) {
      this.scenarios.delete(id);
      this.scenarioLists.delete(planId);
      return;
    }
    if (!event.data || !SCENARIO_DETAIL_EVENTS.includes(event.type)) {
      return;
    }
    const data = event.data as Partial<Scenario>;

    const scenario = this.scenarios.get(id);
    if (scenario) {
      // a new result status comes with a result the event leaves out
      if (data.scenario_result?.status !== scenario.scenario_result?.status) {
        this.scenarios.delete(id);
      } else {
        this.scenarios.set(id, mergeScenarioData(scenario, data));
      }
    }

    this.scenarioLists.get(planId)?.forEach((rows, sort, lists) =>
      lists.set(
        sort,
        rows.map((row) =>
          row.id === id ? mergeScenarioData(row, pick(data, row)) : row
        )
      )
    );
  }
}

// Only the fields the row has, so rows keep the shape the list gave them
function pick(data: Partial<Scenario>, row: Scenario): Partial<Scenario> {
  return Object.fromEntries(
    Object.entries(data).filter(([key]) => key in row)
  ) as Partial<Scenario>;
}
