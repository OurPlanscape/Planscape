import { isNumber } from '@turf/helpers';
import {
  Capabilities,
  Constraint,
  CONSTRAINT_OPERATOR,
  CONSTRAINT_OPERATOR_MAP,
  PLANNING_APPROACH,
  Scenario,
  SCENARIO_TYPE,
  ScenarioDraftConfiguration,
  ScenarioGoal,
  ScenarioV3Config,
  ScenarioV3Payload,
  THRESHOLD_OPERATOR_SYMBOLS,
  ThresholdCondition,
} from '@types';

/**
 * This method will get a list of scenarioGoal and will return the grouped version of it
 * @param goals : List of scenario goals
 */
export function getGroupedGoals(
  goals: ScenarioGoal[]
): Record<string, ScenarioGoal[]> {
  return goals.reduce<Record<string, ScenarioGoal[]>>((acc, goal) => {
    const categoryLabel = goal.category;

    if (!acc[categoryLabel]) {
      acc[categoryLabel] = [];
    }

    acc[categoryLabel].push(goal);
    return acc;
  }, {});
}

/***
 * This function contains the business logic for whether a particular scenario can
 * create a treatment plan.
 *
 */
export function scenarioCanHaveTreatmentPlans(
  scenario: Scenario | undefined
): boolean {
  if (scenario && scenario.capabilities?.includes('IMPACTS')) {
    return true;
  }
  return false;
}

/**
 * Whether a scenario exposes a given capability. Capabilities are returned by
 * the backend on the scenario and gate scenario-specific tools (e.g. the
 * funding opportunity report requires `FUNDING_REPORT`).
 */
export function scenarioHasCapability(
  scenario: Scenario | undefined,
  capability: Capabilities
): boolean {
  return !!scenario?.capabilities?.includes(capability);
}

// TODO this needs to be refactored.
// We should be taking all formData to configuration by default, and treat
// outliers separately, not the other way around.
export function convertOldConfigurationToV3Payload(
  formData: Partial<ScenarioDraftConfiguration>,
  thresholdIds: Map<string, number>
): Partial<ScenarioV3Payload> {
  const payload: Partial<ScenarioV3Payload> = {};
  const config: Partial<ScenarioV3Config> = {};
  if (formData.treatment_goal !== undefined) {
    payload.treatment_goal = formData.treatment_goal;
  }
  if (formData.stand_size !== undefined) {
    config.stand_size = formData.stand_size;
  }
  if (
    formData.excluded_areas !== undefined &&
    Array.isArray(formData.excluded_areas)
  ) {
    config.excluded_areas = Array.from(formData.excluded_areas);
  }
  if (
    formData.included_areas !== undefined &&
    Array.isArray(formData.included_areas)
  ) {
    config.included_areas = Array.from(formData.included_areas);
  }
  // targets
  const targets: any = {};
  if (formData.estimated_cost !== undefined) {
    targets.estimated_cost = formData.estimated_cost;
  }
  if (formData.max_area !== undefined) {
    targets.max_area = formData.max_area;
  }
  if (formData.max_project_count !== undefined) {
    targets.max_project_count = formData.max_project_count;
  }

  // Sub-Units targes
  if (formData.sub_units_fixed_target !== undefined) {
    targets.sub_units_fixed_target = formData.sub_units_fixed_target;
  }
  if (formData.sub_units_target_value !== undefined) {
    targets.sub_units_target_value = formData.sub_units_target_value;
  }

  if (Object.keys(targets).length > 0) {
    config.targets = targets;
  }

  // Constraints
  const constraints: Constraint[] = [];
  // this will be true if we are on the constraints step
  let onConstraintsStep =
    formData.min_distance_from_road !== undefined ||
    formData.max_slope !== undefined ||
    formData.adv_constraints !== undefined;

  const roadLayerId = thresholdIds.get('distance_to_roads');
  if (formData.min_distance_from_road && roadLayerId) {
    constraints.push({
      datalayer: roadLayerId,
      operator: 'lte',
      value: String(formData.min_distance_from_road),
    });
  }
  const slopeId = thresholdIds.get('slope');
  if (formData.max_slope && slopeId) {
    constraints.push({
      datalayer: slopeId,
      operator: 'lt',
      value: String(formData.max_slope),
    });
  }
  // Map the adv stand level constraints to constraints array
  if (formData.adv_constraints) {
    formData.adv_constraints.map((c) => {
      constraints.push({
        datalayer: c.datalayer,
        operator: c.operator,
        value: c.value,
      });
    });
  }
  // if we have no values, we should still send an empty constraints array,
  // so the backend overwrites the constraints with an empty array
  if (onConstraintsStep) {
    config.constraints = constraints;
  }

  // Custom Scenarios - priority objectives
  if (formData.priority_objectives) {
    config.priority_objectives = formData.priority_objectives;
  }
  if (formData.priorities) {
    config.priorities = formData.priorities;
  }

  // Custom Scenarios - co-benefits
  if (formData.cobenefits) {
    config.cobenefits = formData.cobenefits;
  }

  if (formData.planning_approach) {
    // TODO UPDATE THIS
    payload.planning_approach = formData.planning_approach;
  }
  if (formData.sub_units_layer) {
    config.sub_units_layer = formData.sub_units_layer;
  }

  payload.configuration = config;
  return payload;
}

export function suggestUniqueName(providedName: string, knownNames: string[]) {
  let newName = providedName;
  //wrap in "Copy of '<>'", but only if name doesn't already have that format.
  if (newName.substring(0, 7) !== 'Copy of') {
    newName = `Copy of '${newName}'`;
  }

  //strip any trailing number to get the baseName
  const lastSpace = newName.lastIndexOf(' ');
  let baseName = newName.substring(0, lastSpace);
  const anySuffix = newName.substring(lastSpace);
  if (!isNumber(Number(anySuffix))) {
    // there's no number suffix, so the basename is just the full name
    baseName = newName;
  } //otherwise assume the baseName is just the part before the suffix

  let suggestedName = baseName;
  // any incremented numbering starts with 2
  let i = 2;
  //keep incrementing until we get a unique name
  while (knownNames.includes(suggestedName)) {
    suggestedName = `${baseName} ${i++}`;
  }
  return suggestedName;
}

export function isScenarioPending(scenario: Scenario) {
  return scenario.scenario_result?.status === 'PENDING';
}

/** Waiting to run, or running. */
export function isScenarioRunning(scenario: Scenario) {
  const status = scenario.scenario_result?.status;
  return status === 'PENDING' || status === 'RUNNING';
}

export function isCustomScenario(type: SCENARIO_TYPE) {
  return type === 'CUSTOM';
}

export function isPlanningApproachSubUnits(type: PLANNING_APPROACH) {
  return type === 'PRIORITIZE_SUB_UNITS';
}

/**
 * Headline for the ranked results table. A child scenario ranks the project
 * areas within a single subunit, so only a top level subunits scenario lists
 * subunits.
 */
export function getResultsTableHeadline(
  planningApproach: PLANNING_APPROACH,
  parent: number | null | undefined
) {
  return isPlanningApproachSubUnits(planningApproach) && !parent
    ? 'Top 10 Subunits'
    : 'Project Areas';
}

function stripEmptyConfigurations(
  config: Partial<ScenarioV3Config>
): Partial<ScenarioV3Config> {
  return Object.entries(config).reduce((acc, [key, value]) => {
    // If it's an array, only keep it if it has items
    if (Array.isArray(value)) {
      if (value.length > 0) acc[key] = value;
    } else if (value !== null && typeof value === 'object') {
      if (Object.keys(value).length > 0) acc[key] = value;
    } else if (value !== undefined && value !== null) {
      acc[key] = value;
    }
    return acc;
  }, {} as any);
}

// if the configs are incomplete, we do some sanitization here to avoid violating BE constraints
export function sanitizePayloadForScenarioType(
  scenario: Scenario,
  payload: Partial<ScenarioV3Payload>
): Partial<ScenarioV3Payload> {
  const { type } = scenario;
  const currentConfig = payload.configuration ?? {};
  const hasObjectives =
    (Array.isArray(currentConfig.priority_objectives) &&
      currentConfig.priority_objectives.length > 0) ||
    (Array.isArray(currentConfig.priorities) &&
      currentConfig.priorities.length > 0);
  const hasGoal =
    payload.treatment_goal !== undefined && payload.treatment_goal !== null;
  let finalConfig = stripEmptyConfigurations(currentConfig);
  // If we're missing the core requirements for the type, just include stand_size if exists
  if (
    (type === 'PRESET' && !hasGoal) ||
    (type === 'CUSTOM' && !hasObjectives)
  ) {
    finalConfig = currentConfig.stand_size
      ? { stand_size: currentConfig.stand_size }
      : {};
  }
  return {
    ...payload,
    configuration: finalConfig,
  };
}

// Function that returns if an array has changed or not
export function arrayHasChanged(source: number[], compare: number[]): boolean {
  const hasChanged =
    source.length !== compare.length ||
    source.some((item, index) => item !== compare[index]);

  return hasChanged;
}

export function getConstraintDisplayName(
  constraint: Pick<Constraint, 'operator' | 'value'>,
  layer: { name: string } | undefined // optional, can still accept DataLayer type
): string {
  const layerName = layer ? layer.name : 'Unknown Layer';
  if (constraint.operator === 'btw' && constraint.value.includes(',')) {
    const [num1, num2] = constraint.value.split(',').map(Number);
    return `${layerName}: ${Math.min(num1, num2)}-${Math.max(num1, num2)}`;
  }
  return `${layerName}: ${getOperatorDisplayText(constraint.operator)} ${constraint.value}`;
}

export function getOperatorDisplayText(operator: CONSTRAINT_OPERATOR): string {
  const def = CONSTRAINT_OPERATOR_MAP.get(operator);
  return def?.symbol ? def.symbol : operator;
}

export function getThresholdDisplayText(
  conditions: ThresholdCondition[] | null | undefined
): string {
  if (!conditions?.length) {
    return '';
  }
  return conditions
    .map(
      (condition) =>
        `${THRESHOLD_OPERATOR_SYMBOLS[condition.operator] ?? condition.operator} ${condition.value}`
    )
    .join(' and ');
}
