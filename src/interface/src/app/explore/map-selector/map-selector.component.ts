import { AsyncPipe } from '@angular/common';
import { Component, inject } from '@angular/core';
import { ButtonComponent } from '@styleguide';
import { delay, map, startWith } from 'rxjs';
import { MultiMapConfigState } from '@maplibre-map/multi-map-config.state';
import { DynamicDataLayersComponent } from '@explore/dynamic-data-layers/dynamic-data-layers.component';
import { DataLayersRegistryService } from '../data-layers-registry';

@Component({
  selector: 'app-map-selector',
  imports: [AsyncPipe, ButtonComponent, DynamicDataLayersComponent],
  templateUrl: './map-selector.component.html',
  styleUrl: './map-selector.component.scss',
})
export class MapSelectorComponent {
  private multiMapConfigState = inject(MultiMapConfigState);
  private dataLayersRegistryService = inject(DataLayersRegistryService);

  layoutMode$ = this.multiMapConfigState.layoutMode$;
  mapsArray$ = this.dataLayersRegistryService.size$.pipe(
    startWith(0),
    delay(0),
    map((layoutMode) =>
      Array.from({ length: layoutMode }, (_, mapNumber) => mapNumber + 1)
    )
  );

  selectedMapId$ = this.multiMapConfigState.selectedMapId$;

  setSelectedMap(id: number) {
    this.multiMapConfigState.setSelectedMap(id);
  }
}
