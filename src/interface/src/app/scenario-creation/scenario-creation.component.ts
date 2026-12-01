import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  HostListener,
  OnInit,
} from '@angular/core';
import { AsyncPipe, NgClass, NgIf } from '@angular/common';
import { StepComponent, StepsComponent, StepsNavComponent } from '@styleguide';
import { CdkStepperModule, StepperSelectionEvent } from '@angular/cdk/stepper';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { SubUnitSelectorComponent } from './sub-unit-selector/sub-unit-selector.component';
import {
  catchError,
  combineLatest,
  finalize,
  map,
  Observable,
  of,
  shareReplay,
  startWith,
  switchMap,
  take,
  throwError,
} from 'rxjs';
import { DataLayersStateService } from '@data-layers/data-layers.state.service';
import { ReactiveFormsModule } from '@angular/forms';
import { ScenarioService, TreatmentGoalsService } from '@services';
import { ActivatedRoute, Router } from '@angular/router';
import {
  BaseLayer,
  Constraint,
  DataLayer,
  Scenario,
  SCENARIO_TYPE,
  ScenarioDraftConfiguration,
  ScenarioV3Config,
  ScenarioV3Payload,
} from '@types';
import { MatDialog } from '@angular/material/dialog';
import {
  convertOldConfigurationToV3Payload,
  isCustomScenario,
  isPlanningApproachSubUnits,
} from '@scenario/scenario-helper';
import { ScenarioErrorModalComponent } from '@scenario/scenario-error-modal/scenario-error-modal.component';
import { NewScenarioState } from './new-scenario.state';
import { BreadcrumbService } from '@services/breadcrumb.service';
import { getPlanPath } from '@plan/plan-helpers';
import { FeaturesModule } from '@features/features.module';
import { FeatureService } from '@features/feature.service';
import { TreatmentTargetComponent } from '@scenario-creation/treatment-target/treatment-target.component';
import { filter } from 'rxjs/operators';
import { ConfirmationDialogComponent } from '@standalone/confirmation-dialog/confirmation-dialog.component';
import {
  CUSTOM_SCENARIO_OVERVIEW_STEPS,
  SCENARIO_OVERVIEW_STEPS,
  ScenarioStepConfig,
  STAND_LEVEL_CONSTRAINTS_STEP_LABEL,
  SUB_UNIT_LAYER_COLOR,
  SUB_UNITS_STEP,
  TREATMENT_GOAL_STEP_LABEL,
} from '@scenario/scenario.constants';
import { SharedModule } from '@shared';
import { ScenarioState } from '@scenario/scenario.state';
import { ExcludeAreasSelectorComponent } from '@scenario-creation/exclude-areas-selector/exclude-areas-selector.component';
import { ScenarioMapComponent } from '@maplibre-map/scenario-map/scenario-map.component';
import { ScenarioSummaryComponent } from '@scenario-creation/scenario-summary/scenario-summary.component';
import { BaseLayersStateService } from '@base-layers/base-layers.state.service';
import { CustomPriorityObjectivesComponent } from '@scenario-creation/custom-priority-objectives/custom-priority-objectives.component';
import { CustomCobenefitsComponent } from '@scenario-creation/custom-cobenefits/custom-cobenefits.component';
import { MAP_MODULE_NAME } from '@services/map-module.token';
import { USE_GEOMETRY } from '@data-layers/data-layers/geometry-datalayers.token';
import { SHOW_FAVORITE_STAR } from '@data-layers/favorite-star/favorite-star.token';
import { BASE_LAYER_STYLE } from '@maplibre-map/map-base-layers/map-base-layers-style.token';
import { ForsysService } from '@services/forsys.service';
import { MapModuleService } from '@services/map-module.service';
import { PlanState } from '@plan/plan.state';
import { WorkspaceState } from '@app/workspaces/workspace.state';
import { TreatmentGoalStepComponent } from '@scenario-creation/treatment-goal-step/treatment-goal-step.component';
import { ImprovedTreatmentGoalStepComponent } from '@scenario-creation/improved-treatment-goal-step/improved-treatment-goal-step.component';
import { Step1WithOverviewComponent } from '@scenario-creation/step1-with-overview/step1-with-overview.component';
import { SubUnitsTreatmentTargetComponent } from './sub-units-treatment-target/sub-units-treatment-target.component';
import { NavBarComponent } from '@app/standalone/nav-bar/nav-bar.component';
import { IncludeAreasSelectorComponent } from './include-areas-selector/include-areas-selector.component';
import { CreateScenarioError } from '@app/services/errors';
import { AdvStandLevelConstraintsComponent } from './step3/adv-stand-level-constraints/adv-stand-level-constraints.component';

@UntilDestroy()
@Component({
  selector: 'app-scenario-creation',
  providers: [
    { provide: MAP_MODULE_NAME, useValue: 'forsys' },
    { provide: USE_GEOMETRY, useValue: true },
    { provide: SHOW_FAVORITE_STAR, useValue: false },
    {
      provide: BASE_LAYER_STYLE,
      useFactory: (state: NewScenarioState) => ({
        fillColor: SUB_UNIT_LAYER_COLOR,
        lineColor: SUB_UNIT_LAYER_COLOR,
        insertBeforeLayer: 'scenario-stands-fill',
        appliesTo: (layer: BaseLayer) =>
          layer.id === state.selectedSubUnitLayerId,
      }),
      deps: [NewScenarioState],
    },
    BaseLayersStateService,
    DataLayersStateService,
    MapModuleService,
  ],
  standalone: true,
  imports: [
    AdvStandLevelConstraintsComponent,
    AsyncPipe,
    CdkStepperModule,
    CustomCobenefitsComponent,
    CustomPriorityObjectivesComponent,
    ExcludeAreasSelectorComponent,
    FeaturesModule,
    ImprovedTreatmentGoalStepComponent,
    IncludeAreasSelectorComponent,
    NavBarComponent,
    NgClass,
    NgIf,
    ReactiveFormsModule,
    ScenarioMapComponent,
    ScenarioSummaryComponent,
    SharedModule,
    Step1WithOverviewComponent,
    Step1WithOverviewComponent,
    StepComponent,
    StepsComponent,
    StepsNavComponent,
    SubUnitSelectorComponent,
    SubUnitsTreatmentTargetComponent,
    TreatmentGoalStepComponent,
    TreatmentTargetComponent,
  ],
  templateUrl: './scenario-creation.component.html',
  styleUrl: './scenario-creation.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScenarioCreationComponent implements OnInit {
  config: Partial<ScenarioV3Config> = {};

  planId = this.route.parent?.snapshot.data['planId'];
  scenarioId = this.route.snapshot.data['scenarioId'];

  loading$ = this.newScenarioState.loading$;

  // last step label on the navigation is different from the overview
  private scenarioSteps = [
    ...SCENARIO_OVERVIEW_STEPS.slice(0, -1),
    {
      ...SCENARIO_OVERVIEW_STEPS.at(-1)!,
      label: 'Save & Run Scenario',
    },
  ];
  // last step label on the navigation is different from the overview
  private customSteps = [
    ...CUSTOM_SCENARIO_OVERVIEW_STEPS.slice(0, -1),
    {
      ...CUSTOM_SCENARIO_OVERVIEW_STEPS.at(-1)!,
      label: 'Save & Run Scenario',
    },
  ];

  steps: ScenarioStepConfig[] = [];

  readonly saveStepFn = this.saveStep.bind(this);

  isOnPreStep$ = this.newScenarioState.currentStep$.pipe(
    map((s) => s === null)
  );
  showMap$ = this.newScenarioState.currentStep$.pipe(
    map((s) => s?.hasMap ?? false)
  );

  showSharedSummary$ = this.newScenarioState.currentStep$.pipe(
    map((s) => (s?.hasMap ?? false) && !this.isImprovedTreatmentGoalStep(s))
  );

  showMapLayerControls$ = this.newScenarioState.currentStep$.pipe(
    map((s) => !this.isImprovedTreatmentGoalStep(s))
  );

  standSize$ = this.newScenarioState.scenarioConfig$.pipe(
    map((config) => config.stand_size)
  );

  treatmentGoals$ = this.treatmentGoalsService
    .getTreatmentGoals(this.planId)
    .pipe(shareReplay(1));

  treatmentGoalId$ = this.newScenarioState.scenarioConfig$.pipe(
    map((config) => config.treatment_goal)
  );

  treatmentGoalName$ = this.treatmentGoalId$.pipe(
    switchMap((id) =>
      this.treatmentGoals$.pipe(
        map((goals) => goals.find((goal) => goal.id == id))
      )
    ),
    map((goal) => goal?.name)
  );

  priorityObjectivesNames$ =
    this.newScenarioState.priorityObjectivesDetails$.pipe(
      map((layers: DataLayer[]) => layers.map((layer) => layer.name).join(', '))
    );

  scenarioType$ = this.scenarioState.currentScenario$.pipe(
    map((scenario) => scenario.type)
  );

  hasParent$ = this.scenarioState.currentScenario$.pipe(
    map((scenario) => scenario?.parent != null),
    shareReplay(1)
  );

  steps$ = combineLatest([
    this.newScenarioState.scenarioConfig$,
    this.hasParent$,
  ]).pipe(
    map(([config, hasParent]) => {
      if (!config?.type) return [];

      const baseSteps = isCustomScenario(config.type)
        ? this.customSteps
        : this.scenarioSteps;

      const subUnitsPrioritized =
        config.planning_approach &&
        isPlanningApproachSubUnits(config.planning_approach);

      const steps =
        subUnitsPrioritized && !hasParent
          ? [SUB_UNITS_STEP, ...baseSteps]
          : baseSteps;

      return this.withImprovedTreatmentGoal(steps);
    }),
    shareReplay(1)
  );

  private isImprovedTreatmentGoalStep(step: ScenarioStepConfig | null) {
    return (
      step?.label === TREATMENT_GOAL_STEP_LABEL &&
      this.featureService.isFeatureEnabled('IMPROVED_TREATMENT_GOAL')
    );
  }

  private withImprovedTreatmentGoal(
    steps: ScenarioStepConfig[]
  ): ScenarioStepConfig[] {
    if (!this.featureService.isFeatureEnabled('IMPROVED_TREATMENT_GOAL')) {
      return steps;
    }
    return steps.map((step) =>
      step.label === TREATMENT_GOAL_STEP_LABEL
        ? { ...step, hasMap: true }
        : step
    );
  }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload($event: any) {
    if (!this.newScenarioState.isDraftFinishedSnapshot()) {
      $event.returnValue =
        'Are you sure you want to leave this page? Your unsaved changes will be lost.';
    }
  }

  viewedDataLayer$ = this.dataLayersStateService.viewedDataLayer$;

  private thresholdLayerIds$ = this.forsysService.forsysData$.pipe(
    map((data) => [
      data.thresholds.slope.id,
      data.thresholds.distance_from_roads.id,
    ]),
    startWith([] as number[]),
    shareReplay(1)
  );

  showDataLayerName$ = combineLatest([
    this.showMapLayerControls$,
    this.newScenarioState.currentStep$,
    this.viewedDataLayer$,
    this.thresholdLayerIds$,
  ]).pipe(
    map(([showControls, step, viewed, thresholdIds]) => {
      if (!showControls) {
        return false;
      }
      const onConstraintsStep =
        step?.label === STAND_LEVEL_CONSTRAINTS_STEP_LABEL;
      return !(
        onConstraintsStep &&
        !!viewed &&
        thresholdIds.includes(viewed.id)
      );
    })
  );

  showClearMapButton$ = combineLatest([
    this.viewedDataLayer$,
    this.showMapLayerControls$,
  ]).pipe(map(([layer, showControls]) => !!layer && showControls));

  constructor(
    private scenarioService: ScenarioService,
    private newScenarioState: NewScenarioState,
    private route: ActivatedRoute,
    private dialog: MatDialog,
    private router: Router,
    private breadcrumbService: BreadcrumbService,
    private scenarioState: ScenarioState,
    private treatmentGoalsService: TreatmentGoalsService,
    private mapModuleService: MapModuleService,
    private planState: PlanState,
    private dataLayersStateService: DataLayersStateService,
    private forsysService: ForsysService,
    private workspaceState: WorkspaceState,
    private featureService: FeatureService,
    private cdr: ChangeDetectorRef
  ) {
    // Pre load goals
    this.treatmentGoals$.pipe(take(1)).subscribe();
  }

  ngOnInit(): void {
    this.scenarioState.currentScenario$
      .pipe(
        take(1),
        filter((s) => isCustomScenario(s.type)),
        switchMap(() => this.planState.planningAreaGeometry$),
        switchMap((geometry) => this.mapModuleService.loadMapModule(geometry))
      )
      .subscribe();

    if (this.scenarioId) {
      this.loadExistingScenario();
    }

    this.steps$.pipe(untilDestroyed(this)).subscribe((steps) => {
      this.steps = steps;
      this.cdr.markForCheck();
    });

    this.followPlanWorkspace();
  }

  private followPlanWorkspace() {
    this.planState.currentPlanWorkspaceId$
      .pipe(untilDestroyed(this))
      .subscribe((workspaceId) => {
        if (workspaceId === null) {
          this.workspaceState.resetWorkspaceId();
        } else {
          this.workspaceState.setWorkspaceId(workspaceId);
        }
      });
  }

  loadExistingScenario() {
    this.scenarioState.currentScenario$
      .pipe(untilDestroyed(this))
      .subscribe((scenario) => {
        // Setting up the breadcrumb
        let scenarioBackUrl = getPlanPath(this.planId, this.route.snapshot);
        // for child scenarios, we want to go to the parent dashboard, instead
        if (scenario.parent) {
          scenarioBackUrl += `/scenario/${scenario.parent}/dashboard`;
        }

        this.breadcrumbService.updateBreadCrumb({
          label: `New Scenario: ${scenario.name}`,
          backUrl: scenarioBackUrl,
          blackText: true,
          icon: 'close',
        });
        // Mapping the backend object to the frontend configuration
        const currentConfig = this.convertSavedConfigToNewConfig(scenario);
        this.newScenarioState.setScenarioConfig(currentConfig);
        // Setting the initial state for the configuration (must be before subUnitsPrioritized check)
        this.config = currentConfig;
      });
  }

  filterOutStandLevelConstraints(constraints: Constraint[]) {
    const slopeId = this.newScenarioState.getSlopeId();
    const distanceToRoadsId = this.newScenarioState.getDistanceToRoadsId();
    return constraints.filter(
      (c) => c.datalayer !== slopeId && c.datalayer !== distanceToRoadsId
    );
  }

  convertSavedConfigToNewConfig(scenario: Scenario): Partial<ScenarioV3Config> {
    const newState = Object.fromEntries(
      Object.entries(scenario.configuration)
        .filter(([, value]) => value != null)
        .map(([key, value]) => [key, value as NonNullable<typeof value>])
    );

    // Adding excluded areas and treatment goal
    newState['excluded_areas'] = scenario.configuration.excluded_areas || [];
    newState['included_areas'] = scenario.configuration.included_areas || [];
    newState['treatment_goal'] = scenario.treatment_goal?.id;
    newState['type'] = scenario.type;
    newState['planning_approach'] = scenario.planning_approach;

    // The constraints arrive as one single array, but for the duration of the draft flow,
    //  we want to keep adv_constraints in a separately updateable collection.
    // Here, we init that collection, but filter out the other constraints
    newState['adv_constraints'] = this.filterOutStandLevelConstraints(
      newState['constraints']
    );
    return newState as Partial<ScenarioDraftConfiguration>;
  }

  saveStep(data: Partial<ScenarioDraftConfiguration>): Observable<boolean> {
    return this.newScenarioState.isValidToGoNext$.pipe(
      take(1),
      switchMap((valid) => {
        if (!valid) {
          this.dialog.open(ScenarioErrorModalComponent, {
            data: {
              title: 'Invalid Scenario Configuration',
              message:
                'Scenario must have Potential Treatable Area in order to move forward with planning. Update your selections to allow for available stands',
            },
          });
          return of(false);
        }
        this.config = { ...this.config, ...data };
        this.newScenarioState.setScenarioConfig(this.config);
        return this.savePatch(data).pipe(catchError(() => of(false)));
      }),
      catchError(() => of(false))
    );
  }

  private savePatch(data: Partial<ScenarioV3Payload>): Observable<boolean> {
    this.newScenarioState.setLoading(true);
    const thresholdsIdMap = new Map<string, number>();
    thresholdsIdMap.set('slope', this.newScenarioState.getSlopeId());
    thresholdsIdMap.set(
      'distance_to_roads',
      this.newScenarioState.getDistanceToRoadsId()
    );
    const payload = convertOldConfigurationToV3Payload(data, thresholdsIdMap);
    return this.scenarioService
      .patchScenarioConfig(this.scenarioId, payload)
      .pipe(
        map((result) => !!result),
        catchError((e: CreateScenarioError) => {
          // Invalid configuration error
          if (e.options.configurationError) {
            let errorMessage = 'Scenario Config is invalid.';
            // Configuration global errors
            if (e.errorMessages['global']?.length) {
              errorMessage = e.errorMessages['global'][0];
            }
            this.dialog.open(ScenarioErrorModalComponent, {
              data: {
                title: 'Invalid Scenario Configuration',
                message: errorMessage,
              },
            });
            return of(false);
          }

          // Rethrow unexpected errors so they can be captured by Sentry
          return throwError(() => e);
        }),
        finalize(() => this.newScenarioState.setLoading(false))
      );
  }

  async onFinish() {
    this.newScenarioState.setLoading(false);
    this.newScenarioState.setDraftFinished(true);
    this.showRunScenarioConfirmation();
  }

  showRunScenarioConfirmation() {
    this.dialog
      .open(ConfirmationDialogComponent, {
        data: {
          title: 'Ready to run the scenario?',
          body: `You're about to run the scenario as it's currently set up. Once the analysis starts, you won't be able to make changes.
                 <br><br>
                 Are you sure you want to proceed?`,
          primaryCta: 'Run Scenario',
        },
      })
      .afterClosed()
      .pipe(filter((confirmed) => !!confirmed))
      .subscribe(() => this.runScenario());
  }

  runScenario() {
    this.newScenarioState.setLoading(true);
    this.scenarioService
      .runScenario(this.scenarioId)
      .pipe(
        finalize(() => {
          this.newScenarioState.setLoading(false);
        })
      )
      .subscribe({
        next: (result) => {
          if (result.id) {
            this.scenarioState.setScenarioId(result.id);
            this.scenarioState.reloadScenario();
          }
          // After initiating a run of the scenario...

          const planPath = getPlanPath(
            result.planning_area,
            this.route.snapshot
          );
          // for scenarios with a parent id, we navigate to the parent scenario dashboard
          if (result.parent) {
            this.router.navigate(
              [planPath, 'scenario', result.parent, 'dashboard'],
              {
                state: { showInProgressModal: true }, // this is passed to the switcher component
              }
            );
          } else {
            // all other scenarios will be directed to the planning area
            this.router.navigate([planPath], {
              state: { showInProgressModal: true },
            });
          }
        },
        error: () => {
          this.dialog.open(ScenarioErrorModalComponent);
          this.newScenarioState.setLoading(false);
        },
        complete: () => {
          this.newScenarioState.setLoading(false);
        },
      });
  }

  stepChanged(cdkIndex: number) {
    this.newScenarioState.setCurrentStep(this.stepConfigAt(cdkIndex));
  }

  handleStepChangeEvent(event: StepperSelectionEvent) {
    if (this.crossesImprovedTreatmentGoalStep(event)) {
      this.clearViewedDataLayer();
    }

    const newStep = event.selectedStep;
    if (newStep instanceof StepComponent && newStep.stepLogic) {
      newStep.stepLogic.beforeStepLoad();
    }
  }

  private stepConfigAt(cdkIndex: number): ScenarioStepConfig | null {
    return cdkIndex === 0 ? null : (this.steps[cdkIndex - 1] ?? null);
  }

  private crossesImprovedTreatmentGoalStep(event: StepperSelectionEvent) {
    return (
      this.isImprovedTreatmentGoalStep(
        this.stepConfigAt(event.previouslySelectedIndex)
      ) ||
      this.isImprovedTreatmentGoalStep(this.stepConfigAt(event.selectedIndex))
    );
  }

  clearViewedDataLayer() {
    this.dataLayersStateService.clearViewedDataLayer();
  }

  isCustomScenario(type: SCENARIO_TYPE) {
    return isCustomScenario(type);
  }

  get subUnitsPrioritized() {
    return (
      this.config.planning_approach &&
      isPlanningApproachSubUnits(this.config.planning_approach)
    );
  }
}
