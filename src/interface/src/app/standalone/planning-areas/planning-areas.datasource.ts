import {
  BehaviorSubject,
  combineLatest,
  map,
  Observable,
  shareReplay,
  Subject,
  switchMap,
  takeUntil,
  tap,
} from 'rxjs';
import { Pagination, PreviewPlan } from '@types';
import { WorkspaceStore } from '@app/workspaces/workspace.store';
import { PlanService } from '@services';
import { DataSource } from '@angular/cdk/collections';
import { Sort } from '@angular/material/sort';
import { QueryParams, QueryParamsService } from './query-params.service';

export class PlanningAreasDataSource extends DataSource<PreviewPlan> {
  private _dataStream = new BehaviorSubject<PreviewPlan[]>([]);
  private _loading = new BehaviorSubject(false);
  private _hasFilters$ = new BehaviorSubject(false);
  private _initialLoad$ = new BehaviorSubject(true);
  private _pages$ = new BehaviorSubject(0);
  // emits to cancel an in-flight fetch so a stale response can't overwrite newer data
  private _cancelFetch$ = new Subject<void>();

  public sortOptions: Sort = this.queryParamsService.getInitialSortParams();
  public pageOptions = this.queryParamsService.getInitialPageParams();
  public searchTerm = this.queryParamsService.getInitialFilterParam();
  public pages$ = this._pages$.asObservable();
  public data$ = this._dataStream.asObservable();
  /**
   * Emits `true` if loading the first time or applying filters (where number of results change)
   * `false` when done loading.
   */
  public initialLoad$ = this._initialLoad$.asObservable();

  /**
   * Emits `true` if loading data. Includes sorting or changing pages.
   * `false` when done loading.
   */
  public loading$ = this._loading.asObservable();

  /**
   * Emits `true` if there are no results after loading data.
   */
  public noEntries$ = combineLatest([
    this.initialLoad$,
    this._dataStream.asObservable(),
  ]).pipe(
    map(([initialLoad, results]) => !initialLoad && results.length === 0)
  );

  /**
   * Emits `true` if applying filters or searching
   */
  public hasFilters$ = this._hasFilters$.asObservable();

  public creators$ = this.planService.getCreators().pipe(
    shareReplay(1) // Caches the result and replays the last emitted value to new subscribers
  );

  // the ids of the selected creators to filter
  private selectedCreatorsIds = new BehaviorSubject<number[]>(
    this.queryParamsService.getInitialCreatorsIdParam()
  );

  // gets the list of selected creators used for filtering
  public selectedCreators$ = this.selectedCreatorsIds.pipe(
    switchMap((creatorIds) =>
      this.creators$.pipe(
        map((allCreators) =>
          allCreators.filter((singleCreator) =>
            creatorIds.includes(singleCreator.id)
          )
        )
      )
    )
  );

  constructor(
    private planService: PlanService,
    private queryParamsService: QueryParamsService,
    private workspaceId: number,
    private workspaceStore: WorkspaceStore
  ) {
    super();
  }

  connect(): Observable<PreviewPlan[]> {
    return this._dataStream.asObservable();
  }

  data(): Observable<PreviewPlan[]> {
    return this.data$;
  }

  /**
   * this method is required by `DataSource`, however its triggered when
   * we emit an empty array (no results) on _dataStream, which is not what we want.
   * Instead, manually call `destroy` to clean up.
   */
  disconnect() {}

  /**
   * cleanups subscriptions.
   */
  destroy() {
    this._dataStream.complete();
    this._loading.complete();
  }

  loadData() {
    // update filter status when loading data
    this._hasFilters$.next(
      !!this.searchTerm || this.selectedCreatorsIds.value.length > 0
    );

    this._cancelFetch$.next();
    const query = this.query();
    // a page we already have is shown while it is fetched again
    const cached = this.workspaceStore.planningAreaPage(query);
    if (cached) {
      this.show(cached);
    } else {
      this._loading.next(true);
    }
    this.fetchData(query).subscribe((data) => {
      if (!cached || this.listsDiffer(this._dataStream.value, data.results)) {
        this.show(data);
      } else {
        this.setPages(data.count);
      }
    });
  }

  private show(data: Pagination<PreviewPlan>) {
    this.setPages(data.count);
    this.setData(data.results);
    if (this._loading.value) {
      this._loading.next(false);
    }
    this._initialLoad$.next(false);
  }

  /**
   * Fetches data with the current params without emitting on `loading$`,
   * and only updates the data if it changed, so the list is not re-rendered
   * on every poll.
   */
  refresh() {
    return this.fetchData(this.query()).pipe(
      tap((data) => {
        this.setPages(data.count);
        if (this.listsDiffer(this._dataStream.value, data.results)) {
          this.setData(data.results);
        }
      })
    );
  }

  private listsDiffer(listA: PreviewPlan[], listB: PreviewPlan[]) {
    return JSON.stringify(listA) !== JSON.stringify(listB);
  }

  private query() {
    return {
      ...this.getPageOptions(),
      ...this.getSortOptions(),
      ...this.searchOptions(),
      ...this.getCreatorFilters(),
      ...this.getWorkspaceFilter(),
    };
  }

  private fetchData(query: ReturnType<typeof this.query>) {
    return this.planService.getPlanPreviews(query).pipe(
      takeUntil(this._cancelFetch$),
      tap((data) => this.workspaceStore.setPlanningAreaPage(query, data))
    );
  }

  private getWorkspaceFilter() {
    if (this.workspaceId === undefined) {
      return {};
    }
    return {
      workspace: this.workspaceId,
    };
  }

  changeSort(sortOptions: Sort) {
    this.sortOptions = sortOptions;
    this.resetPageAndUpdateUrl(this.sortOptions);
    this.loadData();
  }

  changePageSize(size: number) {
    this.pageOptions.limit = size;
    this.resetPageAndUpdateUrl({ limit: size });
    this.loadData();
  }

  filterCreator(creatorIds: number[]) {
    this._initialLoad$.next(true);
    this.selectedCreatorsIds.next(creatorIds);
    this.resetPageAndUpdateUrl({
      creators: creatorIds.join(',') || undefined,
    });
    this.loadData();
  }

  goToPage(page: number) {
    this.pageOptions.page = page;
    this.queryParamsService.updateUrl({
      // if we are on page 1, omit the page parameter
      page: page > 1 ? page : undefined,
    });
    this.loadData();
  }

  deletePlan(planId: number) {
    return this.planService.deletePlan(planId).pipe(
      tap(() => {
        // the pages we have still list it
        this.workspaceStore.forgetPlanningAreaPages();
        // reload data after removing plan
        this.loadData();
      })
    );
  }

  search(str: string) {
    this._initialLoad$.next(true);
    this.searchTerm = str;
    this.resetPageAndUpdateUrl({
      name: this.searchTerm ? this.searchTerm : undefined,
    });
    this.loadData();
  }

  private resetPageAndUpdateUrl(options?: QueryParams) {
    this.pageOptions.page = 1;
    this.queryParamsService.updateUrl({
      ...options,
      page: undefined,
    });
  }

  private setData(data: PreviewPlan[]) {
    this._dataStream.next(data);
  }

  private setPages(count: number) {
    this._pages$.next(Math.ceil(count / this.pageOptions.limit));
  }

  private getSortOptions() {
    return {
      ordering:
        this.sortOptions.direction === 'desc'
          ? '-' + this.sortOptions.active
          : this.sortOptions.active,
    };
  }

  private getCreatorFilters() {
    const creatorIds = this.selectedCreatorsIds.value;
    if (creatorIds.length === 0) {
      return;
    }
    return {
      creator: creatorIds,
    };
  }

  private getPageOptions() {
    return {
      limit: this.pageOptions.limit,
      offset: (this.pageOptions.page - 1) * this.pageOptions.limit,
    };
  }

  private searchOptions() {
    if (!this.searchTerm) {
      return {};
    }
    return {
      name: this.searchTerm,
    };
  }
}
