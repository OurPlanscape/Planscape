import { Component, Input } from '@angular/core';
import { PopupComponent } from '@maplibre/ngx-maplibre-gl';

import { LngLat } from 'maplibre-gl';

@Component({
  selector: 'app-map-tooltip',
  imports: [PopupComponent],
  templateUrl: './map-tooltip.component.html',
  styleUrl: './map-tooltip.component.scss',
})
export class MapTooltipComponent {
  @Input() lngLat!: LngLat;
}
