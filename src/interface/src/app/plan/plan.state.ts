import { Injectable, inject } from '@angular/core';
import {
  isPlanningAreaDataEvent,
  Plan,
  PLANNING_AREA_DATA_EVENTS,
  PreviewPlan,
  Resource,
  WorkspaceEvent,
} from '@types';
import { Geometry } from 'geojson';
import {
  BehaviorSubject,
  catchError,
  combineLatest,
  defer,
  distinctUntilChanged,
  EMPTY,
  filter,
  finalize,
  interval,
  map,
  merge,
  Observable,
  of,
  shareReplay,
  switchMap,
  tap,
} from 'rxjs';
import { PlanService, WebSocketService } from '@services';
import { mergePlanData, WorkspaceStore } from '@app/workspaces/workspace.store';
import { fetchNoticingChanges } from '@app/workspaces/fetch-noticing-changes';
import { asResource } from '@shared/as-resource';

// Events are best effort, so a plan that is still processing checks on itself
export const PROCESSING_CHECK_INTERVAL = 60000;

const PROCESSING_MAP_STATUSES = ['PENDING', 'IN_PROGRESS', 'STANDS_DONE'];

// Stands in for a change that came while we fetched the plan: it has no
// data to merge, so it makes us fetch the plan again
const CHANGED_WHILE_FETCHING: WorkspaceEvent = { type: 'missed_updates' };

/** What the planning area list rows and the plan share. */
export type PlanSummary = PreviewPlan;

@Injectable({
  providedIn: 'root',
})
export class PlanState {
  private planService = inject(PlanService);
  private webSocketService = inject(WebSocketService);
  private workspaceStore = inject(WorkspaceStore);

  // The ID of the current plan
  private _currentPlanId$ = new BehaviorSubject<number | null>(null);
  public currentPlanId$ = this._currentPlanId$.asObservable();

  // Listen to ID changes and trigger network calls, returning typed results.
  private currentPlanResource$: Observable<Resource<Plan>> =
    this._currentPlanId$.pipe(
      distinctUntilChanged(),
      switchMap((id) =>
        id == null
          ? of({ isLoading: false } as Resource<Plan>)
          : this.loadPlan$(id)
      ),
      shareReplay(1)
    );

  /**
   * This observable filter currentPlanResource$ to only emit when we have a plan,
   * and we are not loading.
   * Throws error if `currentPlanResource$` has errors
   */
  public currentPlan$ = this.currentPlanResource$.pipe(
    filter((d) => !d.isLoading),
    filter((d) => {
      if (d.error) throw d.error; // throw real errors
      return !!d.data; // only emit when we actually have a plan
    }),
    map((d) => d.data as Plan)
  );

  /**
   * The current plan, or until it loads its row from a planning area list we
   * have, so the page can show what it knows.
   */
  public currentPlanSummary$: Observable<PlanSummary | null> = combineLatest([
    this._currentPlanId$,
    this.currentPlanResource$,
  ]).pipe(
    map(([id, resource]) =>
      resource.data?.id === id
        ? resource.data
        : id
          ? this.workspaceStore.listedPlan(id)
          : null
    ),
    distinctUntilChanged()
  );

  /**
   * Observable that maps only to loading status.
   */
  public isPlanLoading$ = this.currentPlanResource$.pipe(
    map((d) => d.isLoading),
    distinctUntilChanged()
  );

  /**
   *
   * The Planning Area geometry for the current active plan. It can't be edited,
   * so it only changes along with the plan.
   */
  planningAreaGeometry$ = this.currentPlan$.pipe(
    distinctUntilChanged((a, b) => a.id === b.id),
    map((plan) => plan.geometry as Geometry)
  );

  /**
   * The current plan, or null right away when there is none (or it failed to
   * load), so consumers don't wait on a plan that will never arrive.
   */
  currentPlanOrNull$: Observable<Plan | null> = this._currentPlanId$.pipe(
    distinctUntilChanged(),
    switchMap((id) =>
      id == null ? of(null) : this.currentPlan$.pipe(catchError(() => of(null)))
    ),
    shareReplay(1)
  );

  currentPlanWorkspaceId$: Observable<number | null> =
    this.currentPlanOrNull$.pipe(
      filter((plan): plan is Plan => !!plan),
      map((plan) => plan.workspace ?? null),
      distinctUntilChanged()
    );

  setPlanId(id: number) {
    this._currentPlanId$.next(id);
  }

  resetPlanId() {
    this._currentPlanId$.next(null);
  }

  /**
   * Fetches the plan and follows it from there. One we already have is shown
   * while it is fetched again.
   */
  private loadPlan$(id: number): Observable<Resource<Plan>> {
    const cached = this.workspaceStore.plan(id);
    const changes$ = this.updates$(id).pipe(filter((update) => !!update));
    return fetchNoticingChanges(
      this.planService.getPlan(id.toString()),
      changes$
    ).pipe(
      switchMap(([plan, changed]) => this.followPlan$(plan, changed)),
      tap((plan) => this.workspaceStore.setPlan(plan)),
      asResource(cached)
    );
  }

  /** The plan as it is now, and every change to it from there on. */
  private followPlan$(initial: Plan, changed: boolean): Observable<Plan> {
    let plan = initial;
    let fetching = false;

    const fetchPlan$ = defer(() => {
      fetching = true;
      return this.planService.getPlan(initial.id.toString());
    }).pipe(
      // the plan we have is still better than none
      catchError(() => EMPTY),
      finalize(() => (fetching = false))
    );

    const changes$ = merge(
      changed ? of(CHANGED_WHILE_FETCHING) : EMPTY,
      this.updates$(initial.id),
      interval(PROCESSING_CHECK_INTERVAL).pipe(map(() => null))
    ).pipe(
      // null is a timer, which only matters for what events would report, and
      // must not cancel a fetch that is on its way
      filter((update) => !!update || (!fetching && this.isProcessing(plan))),
      switchMap((update) =>
        isPlanningAreaDataEvent(update)
          ? of(mergePlanData(plan, update.data))
          : fetchPlan$
      )
    );

    return merge(of(initial), changes$).pipe(tap((next) => (plan = next)));
  }

  private updates$(id: number) {
    return merge(
      this.webSocketService.planUpdates$(id, PLANNING_AREA_DATA_EVENTS),
      this.webSocketService.ownRoleChanged$()
    );
  }

  private isProcessing(plan: Plan): boolean {
    return PROCESSING_MAP_STATUSES.includes(plan.map_status ?? '');
  }
}
