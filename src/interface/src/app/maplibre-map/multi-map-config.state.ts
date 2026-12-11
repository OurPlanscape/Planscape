import { Injectable, inject } from '@angular/core';
import { BehaviorSubject, Subject, take } from 'rxjs';
import { MapConfigState } from './map-config.state';
import { MultiMapsStorageService } from '@services/local-storage.service';
import { MAP_WEST_CONUS_BOUNDS } from '@map/map.constants';
import { Extent } from '@types';
import { BaseLayersStateService } from '@base-layers/base-layers.state.service';

export type LayoutOption = 1 | 2 | 4;

@Injectable()
export class MultiMapConfigState extends MapConfigState {
  private multiMapsStorageService = inject(MultiMapsStorageService);
  private baseLayersStateService = inject(BaseLayersStateService);

  // adds additional logic and config for multi map view.
  private _layoutMode$ = new BehaviorSubject<LayoutOption>(1);
  public layoutMode$ = this._layoutMode$.asObservable();

  private _selectedMapId$ = new BehaviorSubject<number | null>(1);
  public selectedMapId$ = this._selectedMapId$.asObservable();

  private _allowClickOnMap$ = new BehaviorSubject(false);
  public allowClickOnMap$ = this._allowClickOnMap$.asObservable();

  private _mapClicked$ = new Subject<number>();
  public mapClicked$ = this._mapClicked$.asObservable();

  private _layerNameClicked$ = new Subject<number>();
  public layerNameClicked$ = this._layerNameClicked$.asObservable();

  constructor() {
    super();
    this._mapExtent$.next(MAP_WEST_CONUS_BOUNDS);
  }

  setLayoutMode(views: LayoutOption) {
    const selectedMapId = this._selectedMapId$.value;
    if (!selectedMapId || views < selectedMapId) {
      this.setSelectedMap(!selectedMapId ? selectedMapId : 1);
    }
    this._layoutMode$.next(views);
  }

  /** Saves:
   * The current map zoom and position
   * The current base map layer style (satellite/road/terrain)
   * The number of visible maps
   */
  saveStateToLocalStorage(extent: Extent) {
    // NOTE: This logic is only relevant when MULTIMAP_STORAGE is enabled.
    this.baseLayersStateService.selectedBaseLayers$
      .pipe(take(1))
      .subscribe((baseLayers) => {
        const existingStorage = this.multiMapsStorageService.getItem();
        this.multiMapsStorageService.setItem({
          ...existingStorage,
          layoutMode: this._layoutMode$.value,
          baseMap: this._baseMap$.value,
          extent: extent,
          baseLayers: baseLayers,
          selectedMapId: this._selectedMapId$.value,
        });
      });
  }

  loadStateFromLocalStorage() {
    // NOTE: This logic is only relevant when MULTIMAP_STORAGE is enabled.
    const options = this.multiMapsStorageService.getItem();
    if (options?.layoutMode) {
      this._layoutMode$.next(options.layoutMode);
    }
    if (options?.baseMap) {
      this._baseMap$.next(options.baseMap);
    }
    if (options?.extent) {
      this._mapExtent$.next(options.extent);
    }
    if (options?.baseLayers) {
      this.baseLayersStateService.setBaseLayers(options.baseLayers);
    }
    if (options?.selectedMapId !== undefined) {
      this._selectedMapId$.next(options.selectedMapId);
    }
  }

  setSelectedMap(id: number | null) {
    this._selectedMapId$.next(id);
  }

  selectClickedMap(id: number) {
    this.setSelectedMap(id);
    this._mapClicked$.next(id);
  }

  goToLayerOnMap(id: number) {
    this.selectClickedMap(id);
    this._layerNameClicked$.next(id);
  }

  resetToFirstMap() {
    if (this._selectedMapId$.value === null) {
      this._selectedMapId$.next(1);
    }
  }

  setAllowClickOnMap(allow: boolean) {
    this._allowClickOnMap$.next(allow);
  }
}
