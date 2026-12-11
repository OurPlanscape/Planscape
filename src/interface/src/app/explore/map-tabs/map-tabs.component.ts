import { AsyncPipe } from '@angular/common';
import { Component, Input, inject } from '@angular/core';
import { MatTabsModule } from '@angular/material/tabs';
import { delay, map, shareReplay, startWith } from 'rxjs';
import { MultiMapConfigState } from '@maplibre-map/multi-map-config.state';
import {
  DataLayersPanel,
  DynamicDataLayersComponent,
} from '@explore/dynamic-data-layers/dynamic-data-layers.component';
import { DataLayersRegistryService } from '../data-layers-registry';

/**
 * Data layers for each map, switched with tabs under the search bar.
 * Map viewer panel used when DATA_ORGANIZATION is on.
 */
@Component({
  selector: 'app-map-tabs',
  imports: [AsyncPipe, MatTabsModule, DynamicDataLayersComponent],
  templateUrl: './map-tabs.component.html',
  styleUrl: './map-tabs.component.scss',
})
export class MapTabsComponent {
  private multiMapConfigState = inject(MultiMapConfigState);
  private dataLayersRegistryService = inject(DataLayersRegistryService);

  // Which data layer panel each map shows
  @Input() panel: DataLayersPanel = 'browse';

  layoutMode$ = this.multiMapConfigState.layoutMode$;
  mapsArray$ = this.dataLayersRegistryService.size$.pipe(
    startWith(0),
    delay(0),
    map((size) =>
      Array.from({ length: size }, (_, mapNumber) => mapNumber + 1)
    ),
    // the tabs re-render with each map's panel; they need the maps right away
    shareReplay(1)
  );

  selectedMapId$ = this.multiMapConfigState.selectedMapId$;

  selectMap(mapId: number) {
    this.multiMapConfigState.setSelectedMap(mapId);
  }
}
