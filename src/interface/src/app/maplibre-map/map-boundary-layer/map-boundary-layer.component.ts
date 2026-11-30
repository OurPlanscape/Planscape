import { Component, inject } from '@angular/core';

import { AsyncPipe } from '@angular/common';
import {
  LayerComponent,
  GeoJSONSourceComponent,
} from '@maplibre/ngx-maplibre-gl';
import { DrawService } from '../draw.service';

@Component({
  selector: 'app-map-boundary-layer',
  imports: [AsyncPipe, LayerComponent, GeoJSONSourceComponent],
  templateUrl: './map-boundary-layer.component.html',
  styleUrl: './map-boundary-layer.component.scss',
})
export class MapBoundaryLayerComponent {
  private drawService = inject(DrawService);

  boundaryShape$ = this.drawService.loadDrawingBoundary();
}
