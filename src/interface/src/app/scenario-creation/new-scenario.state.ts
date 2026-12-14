import { Injectable, inject } from '@angular/core';
import { DataLayersService, ScenarioService } from '@services';
import {
  BaseLayer,
  Constraint,
  DataLayer,
  ScenarioConfig,
  ScenarioDraftConfiguration,
  ScenarioV3Config,
} from '@types';
import {
  BehaviorSubject,
  catchError,
  combineLatest,
  EMPTY,
  filter,
  finalize,
  map,
  mapTo,
  merge,
  Observable,
  of,
  shareReplay,
  startWith,
  switchMap,
} from 'rxjs';
import { distinctUntilChanged } from 'rxjs/operators';
import { ActivatedRoute, Router } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import { SNACK_ERROR_CONFIG } from '@shared';
import { ForsysService } from '@services/forsys.service';
import { ScenarioStepConfig } from '@scenario/scenario.constants';
import { arrayHasChanged } from '@app/scenario/scenario-helper';
import { getPlanPath } from '@plan/plan-helpers';

export interface PriorityWithLayer {
  layer: DataLayer;
  weight: number;
}

@Injectable()
export class NewScenarioState {
  private scenarioService = inject(ScenarioService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private snackbar = inject(MatSnackBar);
  private forsysService = inject(ForsysService);
  private dataLayersService = inject(DataLayersService);

  scenarioId = this.route.snapshot.data['scenarioId'];

  private _scenarioConfig$ = new BehaviorSubject<Partial<ScenarioV3Config>>({});
  public scenarioConfig$ = this._scenarioConfig$.asObservable();

  // user selected excluded areas
  private _excludedAreas$ = new BehaviorSubject<number[]>([]);
  public excludedAreas$ = this._excludedAreas$.asObservable();

  // user selected included areas
  private _includedAreas$ = new BehaviorSubject<number[]>([]);
  public includedAreas$ = this._includedAreas$.asObservable();

  // max slope and/or distance to roads constraints
  private _constraints$ = new BehaviorSubject<Constraint[]>([]);
  public constraints$ = this._constraints$.asObservable();

  private _advConstraints$ = new BehaviorSubject<Constraint[]>([]);
  public advConstraints$ = this._advConstraints$.asObservable();

  private _currentStep$ = new BehaviorSubject<ScenarioStepConfig | null>(null);
  public currentStep$ = this._currentStep$.asObservable();

  private _selectedSubUnitLayer$ = new BehaviorSubject<BaseLayer | null>(null);
  public selectedSubUnitLayer$ = this._selectedSubUnitLayer$.asObservable();

  // flag to track if the base stands are loaded
  private baseStandsReady$ = new BehaviorSubject(false);

  // Flag to check whenever we need to display treated stands
  private _displayTreatedStands$ = new BehaviorSubject(false);
  public displayTreatedStands$ = this._displayTreatedStands$.asObservable();

  private _displayAllTreatableStands$ = new BehaviorSubject(false);
  public displayAllTreatableStands$ =
    this._displayAllTreatableStands$.asObservable();

  public priorityObjectivesDetails$ = this.scenarioConfig$.pipe(
    map((config) => {
      const draft = config as Partial<ScenarioDraftConfiguration>;
      return (draft.priorities ?? []).map((p) => p.datalayer);
    }),
    map((ids) => (Array.isArray(ids) && ids.length > 0 ? ids : [])),
    distinctUntilChanged(
      (prev, curr) => JSON.stringify(prev) === JSON.stringify(curr)
    ),
    switchMap((ids: number[]) =>
      ids.length === 0
        ? of<DataLayer[]>([])
        : this.dataLayersService.getDataLayersByIds(ids).pipe(
            map((layers) => layers ?? ([] as DataLayer[])),
            catchError((error) => {
              console.error('Error fetching data layers:', error);
              return of<DataLayer[]>([]);
            })
          )
    ),
    shareReplay(1)
  );

  public prioritiesDetails$ = this.scenarioConfig$.pipe(
    map((config) => {
      const draft = config as Partial<ScenarioDraftConfiguration>;
      if (draft.priorities && draft.priorities.length > 0) {
        return draft.priorities;
      }
      // Backwards compatibility: drafts saved before weighting only have
      // `priority_objectives` (ids). Treat each as weight 1.
      return (draft.priority_objectives ?? []).map((id) => ({
        datalayer: id,
        weight: 1,
      }));
    }),
    distinctUntilChanged(
      (prev, curr) => JSON.stringify(prev) === JSON.stringify(curr)
    ),
    switchMap((priorities) => {
      if (priorities.length === 0) {
        return of<PriorityWithLayer[]>([]);
      }
      const ids = priorities.map((p) => p.datalayer);
      return this.dataLayersService.getDataLayersByIds(ids).pipe(
        map((layers) => {
          const byId = new Map((layers ?? []).map((l) => [l.id, l]));
          return priorities.flatMap((p) => {
            const layer = byId.get(p.datalayer);
            return layer ? [{ layer, weight: p.weight }] : [];
          });
        }),
        catchError((error) => {
          console.error('Error fetching data layers:', error);
          return of<PriorityWithLayer[]>([]);
        })
      );
    }),
    shareReplay(1)
  );

  public coBenefitsDetails$ = this.scenarioConfig$.pipe(
    map((config: ScenarioConfig) => config.cobenefits),
    map((ids) => (Array.isArray(ids) && ids.length > 0 ? ids : [])),
    distinctUntilChanged(
      (prev, curr) => JSON.stringify(prev) === JSON.stringify(curr)
    ),
    switchMap((ids: number[]) =>
      ids.length === 0
        ? of<DataLayer[]>([])
        : this.dataLayersService.getDataLayersByIds(ids).pipe(
            map((layers) => layers ?? ([] as DataLayer[])),
            catchError((error) => {
              console.error('Error fetching data layers:', error);
              return of<DataLayer[]>([]);
            })
          )
    ),
    shareReplay(1)
  );

  // helper to get standSize from `scenarioConfig$`
  private standSize$ = this.scenarioConfig$.pipe(
    filter((config) => !!config.stand_size),
    map((c) => c.stand_size!),
    distinctUntilChanged()
  );

  // trigger to get available stands
  private _baseStandsLoaded$ = merge(
    this.standSize$.pipe(mapTo(false)), // flip to false on size change
    this.baseStandsReady$.asObservable() // flip to true when loading completes
  ).pipe(
    startWith(false),
    shareReplay({ bufferSize: 1, refCount: true }),
    distinctUntilChanged()
  );

  // the selected layer is only set while the Select Subunits step is mounted,
  // so fall back to the saved config (e.g. after a reload on a later step)
  private subUnitId$ = combineLatest([
    this._selectedSubUnitLayer$,
    this.scenarioConfig$,
  ]).pipe(
    map(([layer, config]) => layer?.id ?? config.sub_units_layer),
    distinctUntilChanged()
  );

  public hasSubUnit$ = this.subUnitId$.pipe(map((id) => !!id));

  public availableStands$ = combineLatest([
    this._baseStandsLoaded$,
    this._currentStep$,
    this.standSize$,
    this.excludedAreas$,
    this.constraints$,
    this.subUnitId$,
    this.includedAreas$,
  ]).pipe(
    filter(([standsLoaded]) => !!standsLoaded),
    // only trigger/refresh on the steps that interact with the map
    filter(([_, step]) => step?.refreshAvailableStands ?? false),
    map(
      ([
        _,
        step,
        standSize,
        excludedAreas,
        constraints,
        subUnitId,
        includedAreas,
      ]) =>
        [
          standSize,
          step?.includeExcludedAreas ? excludedAreas : undefined,
          step?.includeConstraints ? constraints : undefined,
          step?.includeSubUnits ? subUnitId : undefined,
          step?.includeExcludedAreas && includedAreas
            ? includedAreas
            : undefined,
        ] as const
    ),
    // inputs the current step doesn't send (e.g. included areas on the
    // Include Areas step) would otherwise re-fire the same request
    distinctUntilChanged(
      (prev, curr) => JSON.stringify(prev) === JSON.stringify(curr)
    ),
    switchMap(([standSize, excludes, constraints, subUnit, includes]) => {
      this.setAvailableStandsLoading(true);

      return this.scenarioService
        .getExcludedStands(
          this.scenarioId,
          standSize,
          excludes,
          constraints,
          subUnit,
          includes
        )
        .pipe(
          catchError(() => {
            this.showMapError();
            return EMPTY;
          }),
          finalize(() => this.setAvailableStandsLoading(false))
        );
    }),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  isValidToGoNext$: Observable<boolean> = this._currentStep$.pipe(
    switchMap((step) =>
      step === null
        ? of(true)
        : this.availableStands$.pipe(
            map((s) => (Math.floor(s?.summary?.treatable_area) ?? 0) > 0)
          )
    ),
    distinctUntilChanged(),
    shareReplay(1)
  );

  public excludedStands$ = this.availableStands$.pipe(
    map((c) => c.unavailable.by_exclusions)
  );

  public constraintStands$ = this.availableStands$.pipe(
    map((c) => c.unavailable.by_thresholds)
  );

  hasExcludedStands$ = this.excludedStands$.pipe(
    map((stands) => stands.length > 0)
  );

  hasConstrainedStands$ = this.constraintStands$.pipe(
    map((stands) => stands.length > 0)
  );

  public doesNotMeetConstraintsStands$ = this.availableStands$.pipe(
    map((c) => c.unavailable.by_thresholds)
  );

  private _availableStandsLoading$ = new BehaviorSubject(false);
  private _baseStandsLoading$ = new BehaviorSubject(false);
  /**
   * Saving (or running) the step. Kept apart from the stands requests it runs
   * alongside, so whichever finishes first can't hide the other's spinner.
   */
  private _savingStep$ = new BehaviorSubject(false);

  /** tiles or available stands are loading; the excluded stands may be stale */
  public standsLoading$ = combineLatest([
    this._availableStandsLoading$,
    this._baseStandsLoading$,
  ]).pipe(
    map((loadings) => loadings.some((loading) => loading)),
    distinctUntilChanged()
  );

  public loading$ = combineLatest([
    this._availableStandsLoading$,
    this._baseStandsLoading$,
    this._savingStep$,
  ]).pipe(
    map((loadings) => loadings.some((loading) => loading)),
    distinctUntilChanged()
  );

  private _draftFinished$ = new BehaviorSubject(false);

  private slopeId = 0;
  private distanceToRoadsId = 0;

  private readonly planId = this.route.snapshot.data['planId'];

  constructor() {
    this.forsysService.forsysData$.subscribe((forsys) => {
      this.slopeId = forsys.thresholds.slope.id;
      this.distanceToRoadsId = forsys.thresholds.distance_from_roads.id;
    });
  }

  setDraftFinished(isFinished: boolean) {
    this._draftFinished$.next(isFinished);
  }

  isDraftFinishedSnapshot() {
    return this._draftFinished$.value === true;
  }

  setAvailableStandsLoading(isLoading: boolean): void {
    this._availableStandsLoading$.next(isLoading);
  }

  setBaseStandsLoading(isLoading: boolean): void {
    this._baseStandsLoading$.next(isLoading);
  }

  setLoading(isLoading: boolean): void {
    this._savingStep$.next(isLoading);
  }

  setAdvConstraints(value: Constraint[]) {
    this._advConstraints$.next(value);
  }

  setExcludedAreas(value: number[]) {
    const currentValue = this._excludedAreas$.value;

    if (arrayHasChanged(currentValue, value)) {
      this._excludedAreas$.next(value);
    }
  }

  setIncludedAreas(value: number[]) {
    const currentValue = this._includedAreas$.value;

    if (arrayHasChanged(currentValue, value)) {
      this._includedAreas$.next(value);
    }
  }

  setScenarioConfig(config: Partial<ScenarioDraftConfiguration>) {
    this._scenarioConfig$.next(config);
    if (config.excluded_areas) {
      this.setExcludedAreas(config.excluded_areas);
    }
    if (config.included_areas) {
      this.setIncludedAreas(config.included_areas);
    }
    if (config.adv_constraints) {
      this.setAdvConstraints(config.adv_constraints);
    }
  }

  setConstraints(constraints: Constraint[]) {
    this._constraints$.next(constraints);
  }

  setCurrentStep(config: ScenarioStepConfig | null) {
    this._currentStep$.next(config);
  }

  setSelectedSubUnitLayer(layer: BaseLayer | null) {
    this._selectedSubUnitLayer$.next(layer);
  }

  get selectedSubUnitLayerId(): number | null {
    return this._selectedSubUnitLayer$.value?.id ?? null;
  }

  setBaseStandsLoaded(loaded: boolean) {
    this.baseStandsReady$.next(loaded);
  }

  getSlopeId() {
    return this.slopeId;
  }

  getDistanceToRoadsId() {
    return this.distanceToRoadsId;
  }

  setDisplayTreatedStands(show: boolean): void {
    this._displayTreatedStands$.next(show);
  }

  setDisplayAllTreatableStands(show: boolean): void {
    this._displayAllTreatableStands$.next(show);
  }

  showMapError() {
    this.snackbar.open(
      'There was a problem loading your scenario.\n Try editing your draft again or create a new scenario.',
      'Dismiss',
      {
        ...SNACK_ERROR_CONFIG,
        panelClass: ['snackbar-error', 'snackbar-error-multiline'],
      }
    );
    this.setDraftFinished(true);
    this.router.navigate([getPlanPath(this.planId, this.route.snapshot)]);
  }
}
