export const SUB_UNIT_LAYER_COLOR = '#356A72'; // $color-brand-teal

export const TREATMENT_GOAL_STEP_LABEL = 'Treatment Goal';

export const STAND_LEVEL_CONSTRAINTS_STEP_LABEL = 'Stand-level Constraints';

export interface ScenarioStepConfig {
  label: string; // label for the step
  description: string; // description for the step
  icon: string; // icon for the step
  includeSubUnits?: boolean; // if the step should include sub units when fetching available stands
  hideExcludedStands?: boolean; // if excluded stands should be removed from the map instead of greyed out
  includeConstraints: boolean; // if the step works with the stand-level constraints
  includeExcludedAreas: boolean; // if the step works with the included and excluded areas
  refreshAvailableStands: boolean; // if the step needs to refresh available stands
  hasMap: boolean; // if the step shows the map
  showSubUnitToggle?: boolean; // defaults to true; set false to hide the sub unit toggle
}

export const SUB_UNITS_STEP: ScenarioStepConfig = {
  label: 'Select Subunits',
  description: '',
  icon: '',
  includeConstraints: false,
  includeExcludedAreas: false,
  refreshAvailableStands: true,
  hasMap: true,
  showSubUnitToggle: false,
  includeSubUnits: true,
};

export const exitModalData = (scenarioName: string) => ({
  title: `Exit '${scenarioName}'?`,
  body: `Are you sure you want to exit "${scenarioName}"? Saved steps will be kept in draft form; any steps you haven't saved will be lost.`,
  primaryCta: 'Stay',
  secondaryCta: 'Exit Workflow',
});

export const SCENARIO_OVERVIEW_STEPS: ScenarioStepConfig[] = [
  {
    label: TREATMENT_GOAL_STEP_LABEL,
    description:
      'Select important data layers that will be used throughout the workflow.',
    icon: '/assets/svg/icons/overview/treatment-goal.svg',
    includeConstraints: false,
    includeExcludedAreas: false,
    refreshAvailableStands: true,
    hasMap: false,
    includeSubUnits: true,
    hideExcludedStands: true,
  },
  {
    label: 'Include Areas',
    description: 'Include stands based on their ownership.',
    icon: '/assets/svg/icons/overview/include-areas.svg',
    includeConstraints: false,
    includeExcludedAreas: false,
    refreshAvailableStands: true,
    hasMap: true,
    includeSubUnits: true,
    hideExcludedStands: true,
  },
  {
    label: 'Exclude Areas',
    description: 'Exclude stands based on management characteristics.',
    icon: '/assets/svg/icons/overview/exclude-areas.svg',
    includeConstraints: false,
    includeExcludedAreas: true,
    refreshAvailableStands: true,
    hasMap: true,
  },
  {
    label: STAND_LEVEL_CONSTRAINTS_STEP_LABEL,
    description:
      'Define the conditions under which a stand is eligible for treatment.',
    icon: '/assets/svg/icons/overview/stand-level.svg',
    includeConstraints: true,
    includeExcludedAreas: true,
    refreshAvailableStands: true,
    hasMap: true,
  },
  {
    label: 'Treatment Target',
    description:
      'Set limits on treatment areas to align with real-world restrictions.',
    icon: '/assets/svg/icons/overview/treatment-target.svg',
    includeConstraints: true,
    includeExcludedAreas: true,
    refreshAvailableStands: false,
    hasMap: true,
  },
  {
    label: 'Generate Output',
    description: 'View scenario results from Forsys.',
    icon: '/assets/svg/icons/overview/generate-output.svg',
    includeConstraints: true,
    includeExcludedAreas: true,
    refreshAvailableStands: false,
    hasMap: true,
  },
];

export const CUSTOM_SCENARIO_OVERVIEW_STEPS: ScenarioStepConfig[] = [
  {
    label: 'Priority Objectives',
    description: 'Choose your key objectives that ForSys will prioritize.',
    icon: '/assets/svg/icons/overview/priority.svg',
    includeConstraints: false,
    includeExcludedAreas: false,
    refreshAvailableStands: true,
    hasMap: true,
  },
  {
    label: 'Co-Benefits',
    description: 'Add supporting objectives to refine your plan further.',
    icon: '/assets/svg/icons/overview/co-benefits.svg',
    includeConstraints: false,
    includeExcludedAreas: false,
    refreshAvailableStands: true,
    hasMap: true,
  },
  {
    label: 'Include Areas',
    description: 'Include stands based on their ownership.',
    icon: '/assets/svg/icons/overview/include-areas.svg',
    includeConstraints: false,
    includeExcludedAreas: false,
    refreshAvailableStands: true,
    hasMap: true,
    includeSubUnits: true,
    hideExcludedStands: true,
  },
  {
    label: 'Exclude Areas',
    description: 'Exclude stands based on management characteristics.',
    icon: '/assets/svg/icons/overview/exclude-areas.svg',
    includeConstraints: false,
    includeExcludedAreas: true,
    refreshAvailableStands: true,
    hasMap: true,
  },
  {
    label: STAND_LEVEL_CONSTRAINTS_STEP_LABEL,
    description:
      'Define the conditions under which a stand is eligible for treatment.',
    icon: '/assets/svg/icons/overview/stand-level.svg',
    includeConstraints: true,
    includeExcludedAreas: true,
    refreshAvailableStands: true,
    hasMap: true,
  },
  {
    label: 'Treatment Target',
    description:
      'Set limits on treatment areas to align with real-world restrictions.',
    icon: '/assets/svg/icons/overview/treatment-target.svg',
    includeConstraints: true,
    includeExcludedAreas: true,
    refreshAvailableStands: false,
    hasMap: true,
  },
  {
    label: 'Generate Output',
    description: 'View scenario results from Forsys.',
    icon: '/assets/svg/icons/overview/generate-output.svg',
    includeConstraints: true,
    includeExcludedAreas: true,
    refreshAvailableStands: false,
    hasMap: true,
  },
];

export const GEO_PACKAGE_LABELS: { [key: string]: string } = {
  FAILED: 'GeoPackage Failed',
  SUCCEEDED: 'Download GeoPackage',
  PENDING: 'Generating GeoPackage',
  PROCESSING: 'Generating GeoPackage',
};
