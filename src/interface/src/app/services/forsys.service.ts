import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, map, shareReplay } from 'rxjs';
import { ModuleService } from './module.service';
import { ApiModule, ForsysData } from '@types';
import { filter } from 'rxjs/operators';

@Injectable({
  providedIn: 'root',
})
export class ForsysService {
  private moduleService = inject(ModuleService);

  private _forsysData$ = new BehaviorSubject<ForsysData | null>(null);
  public forsysData$ = this._forsysData$.asObservable().pipe(
    filter((forsysData): forsysData is ForsysData => !!forsysData),
    shareReplay(1)
  );

  public excludedAreas$ = this.forsysData$.pipe(map((data) => data.exclusions));
  public includedAreas$ = this.forsysData$.pipe(map((data) => data.inclusions));
  public oversizePlanningAreaAcres$ = this.forsysData$.pipe(
    map((data) => data.oversize_planning_area_acres)
  );

  loadForsysData() {
    this.moduleService
      .getModule<ApiModule<ForsysData>>('forsys')
      .subscribe((data) => this._forsysData$.next(data.options));
  }
}
