import { Component, EventEmitter, Input, Output } from '@angular/core';
import { AsyncPipe, NgClass, NgForOf, NgIf } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { DataLayer, DataLayerSearchResult } from '@types';
import {
  ButtonComponent,
  HighlighterDirective,
  ToggleComponent,
} from '@styleguide';
import { MatRadioModule } from '@angular/material/radio';
import { DataLayersStateService } from '../data-layers.state.service';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { map } from 'rxjs';
import { MatMenuModule } from '@angular/material/menu';
import { DataLayerTooltipComponent } from '@data-layers/data-layer-tooltip/data-layer-tooltip.component';
import { MatTooltipModule } from '@angular/material/tooltip';
import { unselectableReason } from '@app/shared';
import {
  MatCheckboxChange,
  MatCheckboxModule,
} from '@angular/material/checkbox';
import { FormsModule } from '@angular/forms';
import { FavoriteStarComponent } from '@data-layers/favorite-star/favorite-star.component';
import { SingleOpenMenuDirective } from '@standalone/single-open-menu-directive/single-open-menu.directive';

@Component({
  selector: 'app-data-set',
  standalone: true,
  imports: [
    NgForOf,
    MatIconModule,
    ButtonComponent,
    NgIf,
    NgClass,
    MatProgressSpinnerModule,
    MatRadioModule,
    HighlighterDirective,
    AsyncPipe,
    MatMenuModule,
    DataLayerTooltipComponent,
    SingleOpenMenuDirective,
    MatTooltipModule,
    MatCheckboxModule,
    ToggleComponent,
    FormsModule,
    FavoriteStarComponent,
  ],
  templateUrl: './data-set.component.html',
  styleUrl: './data-set.component.scss',
})
export class DataSetComponent {
  @Input() name = '';
  @Input() organizationName = '';
  /** Only set for simple categories; null shows the generic category icon. */
  @Input() categoryIcon?: string | null;
  @Input() layers?: DataLayerSearchResult[];
  @Input() path?: string[];
  @Input() searchTerm = '';
  @Input() displayAddButton = false;

  @Output() selectDataset = new EventEmitter<void>();

  loadingDataLayer$ = this.dataLayersStateService.loadingLayer$;

  selectedDataLayerId$ = this.dataLayersStateService.viewedDataLayer$.pipe(
    map((dl) => dl?.id)
  );

  displayTooltipLayer = false;

  isSelectionCompleted$ = this.dataLayersStateService.selectedDataLayers$.pipe(
    map(
      (layers) =>
        layers.length === this.dataLayersStateService.getMaxSelectedLayers()
    )
  );

  isUnselectable(layer: DataLayer) {
    return this.dataLayersStateService.isLayerUnselectable(layer);
  }

  getTooltipText(
    layer: DataLayer,
    isSelectionCompleted: boolean | null
  ): string {
    if (!this.isDatalayerSelected(layer)) {
      const uLayer = this.dataLayersStateService.getUnselectableLayer(layer);
      if (uLayer) {
        return unselectableReason[uLayer.reason];
      }
      if (isSelectionCompleted) {
        return 'You have selected the maximum number of layers';
      }
    }
    return '';
  }

  // selectedIds$ = this.dataLayersStateService.selectedDataLayers$.pipe(
  //   map((layers) => new Set(layers.map((l) => l.id)))
  // );

  constructor(protected dataLayersStateService: DataLayersStateService) {}

  selectDataLayer(dataLayer: DataLayer, event: Event) {
    const target = event.target as HTMLInputElement;

    this.dataLayersStateService.viewDataLayer(
      target.checked ? dataLayer : null
    );
  }

  isDatalayerSelected(layer: DataLayer) {
    return this.dataLayersStateService.isSelectedLayer(layer);
  }

  toggleDataLayerSelection(dl: DataLayer, event: MatCheckboxChange) {
    this.dataLayersStateService.handleLayerClick(dl);
    event.source.checked = this.dataLayersStateService.isSelectedLayer(dl);
  }
}
