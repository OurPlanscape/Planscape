import { inject, Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ScenarioService, WebSocketService } from '@services';
import {
  Capabilities,
  isScenarioDataEvent,
  LoadedResult,
  Resource,
  Scenario,
  SCENARIO_DETAIL_EVENTS,
  ScenarioV3Config,
  WorkspaceEvent,
} from '@types';
import {
  BehaviorSubject,
  catchError,
  combineLatest,
  defer,
  distinctUntilChanged,
  EMPTY,
  filter,
  finalize,
  map,
  merge,
  Observable,
  of,
  shareReplay,
  startWith,
  switchMap,
  tap,
} from 'rxjs';
import {
  mergeScenarioData,
  WorkspaceStore,
} from '@app/workspaces/workspace.store';

// The fields a scenario row of a list has too
export type ScenarioSummary = Pick<
  Scenario,
  | 'id'
  | 'name'
  | 'type'
  | 'parent'
  | 'planning_approach'
  | 'capabilities'
  | 'scenario_result'
>;

// Carries no data, so it is fetched
const MISSED_UPDATES: WorkspaceEvent = { type: 'missed_updates' };

@Injectable({
  providedIn: 'root',
})
export class ScenarioState {
  private scenarioService: ScenarioService = inject(ScenarioService);
  private webSocketService = inject(WebSocketService);
  private workspaceStore = inject(WorkspaceStore);

  // The store only holds scenarios while the socket is up, this is the one we
  // have on screen either way
  private lastScenario: Scenario | null = null;

  // The ID of the current scenario
  private _currentScenarioId$ = new BehaviorSubject<number | null>(null);
  public currentScenarioId$ = this._currentScenarioId$.asObservable();

  // BehaviorSubject that we are going to use to manually reload the scenario
  private _reloadScenario$ = new BehaviorSubject<void>(undefined);

  // Listen to ID changes and trigger network calls, returning typed results.
  currentScenarioResource$: Observable<Resource<Scenario>> = combineLatest([
    this._currentScenarioId$.pipe(
      // distinctUntilChanged must run before the filter so the null emitted by
      // resetScenarioId() is observed; otherwise navigating away and back to the
      // same scenario looks like a consecutive duplicate and never reloads.
      distinctUntilChanged(),
      filter((id): id is number => !!id)
    ),
    this._reloadScenario$,
  ]).pipe(
    switchMap(([id]) => this.loadScenario$(id)),
    // ensure each new subscriber gets the cached result immediately without re-fetching
    shareReplay(1)
  );

  /**
   * Flag to turn on or off the visibility of the config overlay
   */
  private _displayConfigOverlay$ = new BehaviorSubject<boolean>(false);
  public displayConfigOverlay$ = this._displayConfigOverlay$.asObservable();

  /**
   * This observable filter currentScenarioResource$ to only emit when we have a scenario,
   * and we are not loading.
   * Use this when you know you should have a scenario. If you might not have a scenario check scenarioId$ first
   */
  public currentScenario$ = this.currentScenarioResource$.pipe(
    filter((d): d is LoadedResult<Scenario> => !d.isLoading && !!d.data),
    map((d) => d.data)
  );

  private _currentSubUnitsLayerId = toSignal(
    this.currentScenario$.pipe(
      map(
        (scenario) =>
          (scenario?.configuration as ScenarioV3Config)?.sub_units_layer ?? null
      )
    ),
    { initialValue: null }
  );
  get currentSubUnitsLayerId(): number | null {
    return this._currentSubUnitsLayerId();
  }

  /**
   * What the lists also know about the current scenario: the scenario once
   * loaded, and the row we opened it from until then. Null while we have
   * neither, as on a reload.
   */
  public currentScenarioSummary$: Observable<ScenarioSummary | null> =
    combineLatest([
      this._currentScenarioId$,
      this.currentScenarioResource$,
    ]).pipe(
      map(([id, resource]) =>
        resource.data?.id === id
          ? resource.data
          : id
            ? this.workspaceStore.listedScenario(id)
            : null
      ),
      distinctUntilChanged()
    );

  public scenarioCapabilities$: Observable<Capabilities[]> =
    this.currentScenarioSummary$.pipe(
      filter((scenario): scenario is ScenarioSummary => !!scenario),
      map((scenario) => scenario.capabilities ?? []),
      shareReplay(1)
    );

  /**
   * Observable that maps only to loading status.
   */
  public isScenarioLoading$ = this.currentScenarioResource$.pipe(
    map((d) => d.isLoading),
    distinctUntilChanged()
  );

  public isScenarioSuccessful$ = this.currentScenarioId$.pipe(
    switchMap((id) => {
      if (!id) {
        return of(false);
      }
      return this.currentScenario$.pipe(
        map((plan) => plan.scenario_result?.status === 'SUCCESS')
      );
    })
  );

  public hasScenarioCompleted$ = this.currentScenarioId$.pipe(
    switchMap((id) => {
      if (!id) {
        return of(false);
      }
      return this.currentScenario$.pipe(
        map(
          (plan) =>
            plan.scenario_result?.status === 'SUCCESS' ||
            plan.scenario_result?.status === 'FAILURE'
        )
      );
    })
  );

  setScenarioId(id: number) {
    this._currentScenarioId$.next(id);
  }

  resetScenarioId(): void {
    this._currentScenarioId$.next(null);
  }

  // Reload the current scenario manually
  reloadScenario() {
    this._reloadScenario$.next();
  }

  setDisplayOverlay(display: boolean) {
    this._displayConfigOverlay$.next(display);
  }

  /**
   * Fetches the scenario and follows it from there. One we already have is
   * shown while it is fetched again, so it doesn't go back to loading.
   */
  private loadScenario$(id: number): Observable<Resource<Scenario>> {
    const cached =
      this.workspaceStore.scenario(id) ??
      (this.lastScenario?.id === id ? this.lastScenario : null);
    return defer(() => {
      // a change made while we fetch may or may not be in what we get back
      let missed = false;
      const early = this.updates$(id)
        .pipe(filter((update) => !!update))
        .subscribe(() => (missed = true));
      return this.scenarioService.getScenario(id).pipe(
        tap(() => early.unsubscribe()),
        switchMap((scenario) => this.followScenario$(scenario, missed)),
        finalize(() => early.unsubscribe())
      );
    }).pipe(
      map((data) => ({ data, isLoading: false }) as LoadedResult<Scenario>),
      catchError((error) => of({ isLoading: false, error })),
      startWith(
        cached
          ? ({ data: cached, isLoading: false } as LoadedResult<Scenario>)
          : { isLoading: true }
      ),
      tap((resource) => {
        if (resource.data) {
          this.lastScenario = resource.data;
          this.workspaceStore.setScenario(resource.data);
        }
      })
    );
  }

  /** The scenario as it is now, and every change to it from there on. */
  private followScenario$(
    initial: Scenario,
    missed: boolean
  ): Observable<Scenario> {
    let scenario = initial;
    let fetching = false;

    const fetchScenario$ = defer(() => {
      fetching = true;
      return this.scenarioService.getScenario(initial.id);
    }).pipe(
      // the scenario we have is still better than none
      catchError(() => EMPTY),
      finalize(() => (fetching = false))
    );

    const changes$ = merge(
      missed ? of(MISSED_UPDATES) : EMPTY,
      this.updates$(initial.id)
    ).pipe(
      // null is the fallback poll, only worth it while something is running
      filter(
        (update) => !!update || (!fetching && this.isProcessing(scenario))
      ),
      switchMap((update) => {
        const patched = this.patch(scenario, update);
        return patched ? of(patched) : fetchScenario$;
      })
    );

    return merge(of(initial), changes$).pipe(tap((next) => (scenario = next)));
  }

  private updates$(id: number) {
    return merge(
      this.webSocketService.scenarioUpdates$(id, SCENARIO_DETAIL_EVENTS),
      this.webSocketService.ownRoleChanged$()
    );
  }

  /** A new result status needs a fetch, for the result the event leaves out. */
  private patch(
    scenario: Scenario,
    update: WorkspaceEvent<unknown> | null
  ): Scenario | null {
    if (!isScenarioDataEvent(update)) {
      return null;
    }
    if (
      update.data.scenario_result?.status !== scenario.scenario_result?.status
    ) {
      return null;
    }
    return mergeScenarioData(scenario, update.data);
  }

  private isProcessing(scenario: Scenario): boolean {
    const status = scenario.scenario_result?.status;
    const geoPackageStatus = scenario.geopackage_status;
    return (
      status === 'PENDING' ||
      status === 'RUNNING' ||
      geoPackageStatus === 'PENDING' ||
      geoPackageStatus === 'PROCESSING'
    );
  }
}
