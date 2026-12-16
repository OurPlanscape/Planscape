import { STAND_SIZE } from '@plan/plan-helpers';
import { EmbeddedDataLayer, StandMetricColumn } from './data-sets';
import { Geometry } from 'geojson';

export type SCENARIO_STATUS = 'ACTIVE' | 'ARCHIVED';
export type ORIGIN_TYPE = 'USER' | 'SYSTEM';
export type SCENARIO_TYPE = 'PRESET' | 'CUSTOM' | 'PROJECT_AREAS';
export type SCENARIO_VERSION = 'V1' | 'V2' | 'V3';

export type ScenarioResultStatus =
  | 'LOADING' // when loading results
  | 'PENDING' // Scenario created, in queue
  | 'RUNNING' // Scenario created, being processed
  | 'SUCCESS' // Run completed successfully
  | 'FAILURE' // Run failed;
  | 'PANIC' // Run failed; panic
  | 'TIMED_OUT'
  | 'DRAFT'; // Creating a scenario but not completed the steps yet.

export const USER_REVISABLE_ERRORS = [
  'NO_AVAILABLE_RESULT',
  'FORSYS_EMPTY_RESULT',
] as const;

export const SYSTEM_ERRORS = [
  'TIME_OUT',
  'GENERIC_PANIC',
  'STAND_METRIC_FAILURE',
  'UNKNOWN_ERROR',
  'STAND_DATA_ERROR',
  'PROJECT_DATA_ERROR',
  'FORSYS_PREPARATION_ERROR',
  'FORSYS_EXECUTION_ERROR',
  'RESULT_PROCESSING_ERROR',
  'PROJECT_AREA_UPDATE_ERROR',
] as const;

// Clean and readable type definition
export type ScenarioResultErrorCode =
  | (typeof USER_REVISABLE_ERRORS)[number]
  | (typeof SYSTEM_ERRORS)[number];

export interface ScenarioResultError {
  error_code: ScenarioResultErrorCode;
  description: string;
}

// Runtime lookup sets (derived from the arrays)
export const USER_REVISABLE_ERRORS_SET = new Set<ScenarioResultErrorCode>(
  USER_REVISABLE_ERRORS
);
export const SYSTEM_ERRORS_SET = new Set<ScenarioResultErrorCode>(
  SYSTEM_ERRORS
);

export type GeoPackageStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'SUCCEEDED'
  | 'FAILED'
  | null;

export type Capabilities =
  | 'IMPACTS'
  | 'FORSYS'
  | 'CLIMATE_FORESIGHT'
  | 'FUNDING_REPORT';

export type PLANNING_APPROACH =
  | 'PRIORITIZE_SUB_UNITS'
  | 'OPTIMIZE_PROJECT_AREAS';

export const PLANNING_APPROACH_LABELS: Record<PLANNING_APPROACH, string> = {
  PRIORITIZE_SUB_UNITS: 'Prioritize Sub-Units',
  OPTIMIZE_PROJECT_AREAS: 'Optimize Project Areas',
};

// Backend scenario model returned by /v2/scenarios endpoints.
export interface Scenario {
  id: number;
  name: string;
  notes?: string;
  creator?: string;
  planning_area: number;
  configuration: ScenarioConfig;
  scenario_result?: ScenarioResult;
  status: SCENARIO_STATUS;
  user: number;
  max_treatment_area?: number;
  created_at?: string;
  max_budget?: number;
  tx_plan_count?: number | undefined;
  origin?: ORIGIN_TYPE;
  treatment_goal?: {
    id: string;
    name: string;
  };
  usage_types?: UsageType[];
  version?: string;
  geopackage_status: GeoPackageStatus;
  geopackage_url: string | null;
  capabilities?: Capabilities[];
  type: SCENARIO_TYPE;
  planning_approach?: PLANNING_APPROACH;
  parent?: number;
}

/**
 * TODO this type is used for the backend payload
 * as well as the frontend interface before saving the scenario.
 * This is bad, as the types are not the same.
 * For example, `treatment_goal` only exists on the FE but does not exists on
 * the backend payload.
 * Similarly, `question_id` only exists on the backend payload, while on the FE side
 * this is part of `treatment_goal`.
 */
// Legacy backend config (V1/V2) stored on Scenario.configuration (flat fields).
export interface ScenarioConfig {
  estimated_cost?: number;
  max_budget?: number;
  max_area?: number | null;
  max_project_count?: number;
  max_slope?: number;
  min_distance_from_road?: number;
  excluded_areas?: number[];
  included_areas?: number[];
  stand_size?: 'SMALL' | 'MEDIUM' | 'LARGE';
  scenario_priorities?: string[];
  question_id?: number;
  scenario_output_fields?: string[]; // this value comes from saved scenarios
  seed?: number | null;
  priority_objectives?: number[];
  cobenefits?: number[];
  sub_units_layer?: number;
}

// Backend scenario run result object.
export interface ScenarioResult {
  status: ScenarioResultStatus;
  completed_at: string;
  result: {
    // this is the FeatureCollection[]
    features: FeatureCollection[]; // TODO this is actually Features[]
    type: string;
  };
  errors?: ScenarioResultError[];
}

// Base draft/wizard shape (legacy flat config fields) used by FE draft types.
export interface ScenarioConfigPayload {
  estimated_cost: number;
  excluded_areas: number[];
  included_areas: number[];
  max_area: number;
  max_slope: number | null;
  min_distance_from_road: number | null;
  stand_size: STAND_SIZE;
  max_budget?: number;
  max_project_count?: number;
}

// Backend V3 config shape stored on Scenario.configuration for V3 scenarios.
export interface ScenarioV3Config {
  excluded_areas: number[];
  included_areas: number[];
  stand_size: STAND_SIZE;
  priority_objectives?: number[]; // TODO: ensure this matches up with backend field
  priorities?: ScenarioPriority[];
  cobenefits?: number[]; // TODO: ensure this matches up with backend field
  constraints: Constraint[]; // the constraints for the scenario, like max slope or distance to roads
  treatment_goal: number;
  sub_units_layer?: number;
  targets: {
    estimated_cost: number;
    max_area?: number;
    max_project_count?: number;
    sub_units_fixed_target?: boolean;
    sub_units_target_value?: number;
  };
  type?: SCENARIO_TYPE;
  planning_approach?: PLANNING_APPROACH;
}

export interface ScenarioV3Payload {
  configuration: Partial<ScenarioV3Config>;
  name: string;
  planning_area: number;
  treatment_goal: number;
  planning_approach: PLANNING_APPROACH;
  sub_units_layer?: number;
}

// TODO is this the right type?
// Backend/analytics GeoJSON feature collection shape for scenario outputs.
export interface FeatureCollection extends GeoJSON.FeatureCollection {
  properties: any;
}

// Backend usage type entry for scenario outputs.
export interface UsageType {
  usage_type: string;
  datalayer: EmbeddedDataLayer;
  weight?: number;
  threshold?: ThresholdCondition[] | null;
}

// Backend scenario goal metadata.
export interface ScenarioGoal {
  id: number;
  name: string;
  description: string;
  priorities: string[];
  category: string;
  group: string;
  group_text: string;
  usage_types?: UsageType[];
}

// Backend constraint definition (thresholds for stands).
export type CONSTRAINT_OPERATOR =
  | 'in'
  | 'nin'
  | 'lt'
  | 'lte'
  | 'gt'
  | 'gte'
  | 'btw';

export interface Constraint {
  datalayer: number;
  operator: CONSTRAINT_OPERATOR;
  value: string;
}

export interface OperatorDefinition {
  value: CONSTRAINT_OPERATOR;
  label: string;
  symbol?: string;
}

export const CONSTRAINT_OPERATORS: OperatorDefinition[] = [
  { value: 'in', label: 'Equal to', symbol: '=' },
  { value: 'nin', label: 'Does not equal', symbol: '!=' },
  { value: 'gt', label: 'Greater than', symbol: '>' },
  { value: 'gte', label: 'Greater than or equal to', symbol: '≥' },
  { value: 'lt', label: 'Less than', symbol: '<' },
  { value: 'lte', label: 'Less than or equal to', symbol: '≤' },
  { value: 'btw', label: 'Between' },
];

export const CONSTRAINT_OPERATOR_MAP = new Map<
  CONSTRAINT_OPERATOR,
  OperatorDefinition
>(CONSTRAINT_OPERATORS.map((op) => [op.value, op]));

export type THRESHOLD_OPERATOR =
  | 'eq'
  | 'dne'
  | 'in'
  | 'nin'
  | 'lt'
  | 'lte'
  | 'gt'
  | 'gte';

export interface ThresholdCondition {
  operator: THRESHOLD_OPERATOR;
  value: number | string;
}

export const THRESHOLD_OPERATOR_SYMBOLS: Record<THRESHOLD_OPERATOR, string> = {
  eq: '=',
  dne: '!=',
  in: '=',
  nin: '!=',
  lt: '<',
  lte: '≤',
  gt: '>',
  gte: '≥',
};

export interface ScenarioPriority {
  datalayer: number;
  weight: number;
}

export interface ProjectArea {
  id: number;
  scenario: number;
  name: string;
  data: {
    YR: number;
    proj_id: number;
    pct_area: number;
    area_acres: number;
    attainment?: {
      [metricName: string]: number;
    };
    total_cost: number;
    stand_count: number;
    pct_excluded: number;
    cost_per_acre: number;
    treatment_rank: number;
    weightedPriority: number;
    [key: string]: any;
  };
  geometry: Geometry;
}

//// These types support the configurations modal

interface Targets {
  max_area: number;
  max_project_count: number;
  estimated_cost: number;
  max_budget: number | null;
  sub_units_fixed_target: number | null;
  sub_units_target_value: number | null;
}

export interface StandLevelConstraint {
  datalayer: MetricLayerInfo;
  operator: CONSTRAINT_OPERATOR;
  value: string; // BE sends numbers as strings, e.g. "1000"
}

interface TreatmentGoalConstraint {
  datalayer: LayerInfo;
  threshold: string; // e.g. "value > 0"
}

interface LayerInfo {
  id: number;
  name: string;
}

// metric_column is null when the layer uses the default stand metric
interface MetricLayerInfo extends LayerInfo {
  metric_column?: StandMetricColumn | null;
}

interface PlanningApproach {
  key: PLANNING_APPROACH;
  label: string;
}

interface StandSize {
  key: STAND_SIZE;
  label: string;
  acres: number;
}

interface PriorityObjective extends MetricLayerInfo {
  weight: number;
}

// This type matches the result from `scenario/:id/get-configuration`
//  not to be confused with the ScenarioConfig-related types above

export interface ScenarioConfigurationDetails {
  version: SCENARIO_VERSION;
  type: SCENARIO_TYPE;
  planning_area: LayerInfo;
  stand_size: StandSize | null;
  planning_approach: PlanningApproach;
  sub_units_layer: LayerInfo | null;
  treatment_goal: LayerInfo;
  priority_objectives: PriorityObjective[];
  cobenefits: MetricLayerInfo[];
  treatment_goal_constraints: TreatmentGoalConstraint[];
  included_areas: LayerInfo[];
  excluded_areas: LayerInfo[];
  stand_level_constraints: StandLevelConstraint[];
  advanced_stand_level_constraints: StandLevelConstraint[];
  targets: Targets;
}
