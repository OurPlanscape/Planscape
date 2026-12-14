import { Component, Input } from '@angular/core';
import { PopupComponent } from '@maplibre/ngx-maplibre-gl';

import { LngLat } from 'maplibre-gl';

@Component({
  selector: 'app-map-base-layer-tooltip',
  imports: [PopupComponent],
  templateUrl: './map-base-layer-tooltip.component.html',
  styleUrl: './map-base-layer-tooltip.component.scss',
})
export class MapBaseLayerTooltipComponent {
  @Input() content: string | null = null;
  @Input() lngLat: LngLat | null = null;
}
