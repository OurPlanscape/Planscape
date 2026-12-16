


// Factory functions

export function treatmentGoalScenarioFactory(planId: number, name: string) {
  return {
    planning_area: planId,
    name,
    origin: 'SYSTEM',
    type: 'PRESET',
    treatment_goal: 102,
    configuration: {
      stand_size: 'LARGE',
      estimated_cost: 2470,
      max_budget: 0,
      max_area: 0,
      max_project_count: 10,
      max_slope: 100,
      min_distance_from_road: 100,
      excluded_areas: [],
      seed: 0,
    },
    parent: null,
  };
}

export function customScenarioFactory(planId: number, name: string) {
  return {
    planning_area: planId,
    name,
    origin: 'SYSTEM',
    type: 'CUSTOM',
    notes: null,
    configuration: {
      stand_size: 'LARGE',
      estimated_cost: 2470,
      max_budget: 0,
      max_area: 0,
      max_project_count: 10,
      max_slope: 100,
      min_distance_from_road: 100,
      excluded_areas: [],
      seed: 0,
      sub_units_fixed_target: null,
      sub_units_target_value: null,
    },
    parent: null,
  };
}
