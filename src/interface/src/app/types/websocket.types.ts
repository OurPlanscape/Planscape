import { WorkspaceDataLayerStatus } from './data-sets';
import { Plan } from './plan.types';
import { Scenario, ScenarioResult } from './scenario.types';

export type WebSocketStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';

export interface WorkspaceEventObject {
  kind: string;
  id: number;
  [key: string]: unknown;
}

export interface WorkspaceEvent<T = Record<string, unknown>> {
  type: string;
  workspace_id?: number;
  object?: WorkspaceEventObject;
  data?: T;
  // Who caused it or null when a background task did
  actor_id?: number | null;
  timestamp?: string;
}

export const REALTIME_CONNECTED_EVENT = 'realtime.connected';

// The planning areas of the workspace changed
export const PLANNING_AREA_CREATED_EVENT = 'planning.planning_area.created';
export const PLANNING_AREA_UPDATED_EVENT = 'planning.planning_area.updated';
export const PLANNING_AREA_DELETED_EVENT = 'planning.planning_area.deleted';
export const PLANNING_AREA_MAP_STATUS_EVENT =
  'planning.planning_area.map_status_changed';

// A data layer joined or left the favorites, which the workspace shares
export const DATALAYER_FAVORITED_EVENT = 'datasets.datalayer.favorited';
export const DATALAYER_UNFAVORITED_EVENT = 'datasets.datalayer.unfavorited';

// Workspace uploads: created, moved through processing, or deleted
export const DATALAYER_CREATED_EVENT = 'datasets.datalayer.created';
export const DATALAYER_STATUS_EVENT = 'datasets.datalayer.status_changed';
export const DATALAYER_DELETED_EVENT = 'datasets.datalayer.deleted';
export const DATALAYER_UPDATED_EVENT = 'datasets.datalayer.updated';

export const DATALAYER_UPLOAD_EVENTS = [
  DATALAYER_CREATED_EVENT,
  DATALAYER_STATUS_EVENT,
  DATALAYER_DELETED_EVENT,
  DATALAYER_UPDATED_EVENT,
];

// Everything that changes what the list of planning areas shows
export const PLANNING_AREA_LIST_EVENTS = [
  PLANNING_AREA_CREATED_EVENT,
  PLANNING_AREA_UPDATED_EVENT,
  PLANNING_AREA_DELETED_EVENT,
  PLANNING_AREA_MAP_STATUS_EVENT,
];

// These carry the planning area as the API returns it, minus the geometry
export const PLANNING_AREA_DATA_EVENTS = [
  PLANNING_AREA_UPDATED_EVENT,
  PLANNING_AREA_MAP_STATUS_EVENT,
];

// The planning area as the API returns it, without the geometry, which is too
// large to push
export type PlanningAreaEventData = Omit<Plan, 'geometry'>;

export function isPlanningAreaDataEvent(
  event: WorkspaceEvent<unknown> | null
): event is WorkspaceEvent<PlanningAreaEventData> & {
  data: PlanningAreaEventData;
} {
  return !!event?.data && PLANNING_AREA_DATA_EVENTS.includes(event.type);
}

export const SCENARIO_CREATED_EVENT = 'planning.scenario.created';
export const SCENARIO_UPDATED_EVENT = 'planning.scenario.updated';
export const SCENARIO_DELETED_EVENT = 'planning.scenario.deleted';
export const SCENARIO_STATUS_EVENT = 'planning.scenario.status_changed';
export const SCENARIO_GEOPACKAGE_EVENT =
  'planning.scenario.geopackage_status_changed';

// Everything that changes what the list of scenarios of a plan shows
export const SCENARIO_LIST_EVENTS = [
  SCENARIO_CREATED_EVENT,
  SCENARIO_UPDATED_EVENT,
  SCENARIO_DELETED_EVENT,
  SCENARIO_STATUS_EVENT,
];

export const SCENARIO_DETAIL_EVENTS = [
  SCENARIO_UPDATED_EVENT,
  SCENARIO_STATUS_EVENT,
  SCENARIO_GEOPACKAGE_EVENT,
];

// The scenario as the API returns it, without the project area GeoJSON
export type ScenarioEventResult = Omit<ScenarioResult, 'result'> & {
  result: null;
};

export type ScenarioEventData = Omit<Scenario, 'scenario_result'> & {
  scenario_result?: ScenarioEventResult | null;
};

export function isScenarioDataEvent(
  event: WorkspaceEvent<unknown> | null
): event is WorkspaceEvent<ScenarioEventData> & { data: ScenarioEventData } {
  return !!event?.data && SCENARIO_DETAIL_EVENTS.includes(event.type);
}

export const TREATMENT_PLAN_CREATED_EVENT = 'impacts.treatment_plan.created';
export const TREATMENT_PLAN_DELETED_EVENT = 'impacts.treatment_plan.deleted';
export const TREATMENT_PLAN_STATUS_EVENT =
  'impacts.treatment_plan.status_changed';
export const TREATMENT_PLAN_GEOPACKAGE_EVENT =
  'impacts.treatment_plan.geopackage_status_changed';

export const TREATMENT_PLAN_LIST_EVENTS = [
  TREATMENT_PLAN_CREATED_EVENT,
  TREATMENT_PLAN_DELETED_EVENT,
  TREATMENT_PLAN_STATUS_EVENT,
];

export const FUNDING_REPORT_CREATED_EVENT = 'funding_report.report.created';
export const FUNDING_REPORT_STATUS_EVENT =
  'funding_report.report.status_changed'; // this includes two statuses in payload
export const FUNDING_REPORT_GEOPACKAGE_EVENT =
  'funding_report.report.geopackage_status_changed';

export const FUNDING_REPORT_EVENTS = [
  FUNDING_REPORT_CREATED_EVENT,
  FUNDING_REPORT_STATUS_EVENT,
  FUNDING_REPORT_GEOPACKAGE_EVENT,
];

export const MEMBER_ROLE_CHANGED_EVENT = 'workspace.member.role_changed';

// Data of workspace.member.role_changed
export interface MemberRoleChangedPayload {
  user_id: number;
  role: string;
}

// The workspace itself is gone the backend closes the socket right after
export const WORKSPACE_DELETED_EVENT = 'workspace.workspace.deleted';

// Data of workspace.workspace.deleted
export interface WorkspaceDeletedPayload {
  workspace_id: number;
}

// Data of the datasets.datalayer.* upload events
export interface DataLayerUploadPayload {
  name: string;
  status: WorkspaceDataLayerStatus;
  failure_reason: string | null;
  created_by: number;
}
