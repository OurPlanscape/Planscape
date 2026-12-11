import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import {
  ControlComponent,
  LayerComponent,
  MapComponent,
} from '@maplibre/ngx-maplibre-gl';
import { AuthService } from '@services';
import { Map as MapLibreMap, RequestTransformFunction } from 'maplibre-gl';
import {
  addRequestHeaders,
  getBoundsFromGeometry,
} from '@maplibre-map/maplibre.helper';
import { MapConfigState } from '@maplibre-map/map-config.state';
import { map } from 'rxjs';
import { OpacitySliderComponent } from '@styleguide';

import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { PlanState } from '@plan/plan.state';
import { MapConfigService } from '@maplibre-map/map-config.service';
import { MapNavbarComponent } from '@maplibre-map/map-nav-bar/map-nav-bar.component';
import { MapZoomControlComponent } from '@maplibre-map/map-zoom-control/map-zoom-control.component';
import { PlanningAreaLayerComponent } from '@maplibre-map/planning-area-layer/planning-area-layer.component';
import { MapDataLayerComponent } from '@maplibre-map/map-data-layer/map-data-layer.component';
import { MapBaseLayersComponent } from '@maplibre-map/map-base-layers/map-base-layers.component';
import { MapLayerColorLegendComponent } from '@maplibre-map/map-layer-color-legend/map-layer-color-legend.component';
import { FrontendConstants } from '@map/map.constants';
import { DataLayerNameComponent } from '@data-layers/data-layer-name/data-layer-name.component';
import { FeaturesModule } from '@features/features.module';

@Component({
  selector: 'app-climate-foresight-map',
  imports: [
    CommonModule,
    CommonModule,
    MapComponent,
    MapNavbarComponent,
    OpacitySliderComponent,
    MapZoomControlComponent,
    PlanningAreaLayerComponent,
    LayerComponent,
    MapDataLayerComponent,
    ControlComponent,
    MapLayerColorLegendComponent,
    MatProgressSpinnerModule,
    MapBaseLayersComponent,
    DataLayerNameComponent,
    FeaturesModule,
  ],
  templateUrl: './climate-foresight-map.component.html',
  styleUrl: './climate-foresight-map.component.scss',
})
export class ClimateForesightMapComponent {
  private mapConfigState = inject(MapConfigState);
  private authService = inject(AuthService);
  private planState = inject(PlanState);
  private mapConfigService = inject(MapConfigService);

  constructor() {
    this.mapConfigService.initialize();
  }

  /**
   * The mapLibreMap instance, set by the map `mapLoad` event.
   */
  mapLibreMap!: MapLibreMap;

  /**
   * Maplibre defaults
   */
  minZoom = FrontendConstants.MAPLIBRE_MAP_MIN_ZOOM;
  maxZoom = FrontendConstants.MAPLIBRE_MAP_MAX_ZOOM;

  /**
   * Observable that provides the url to load the selected map base layer
   */
  baseLayerUrl$ = this.mapConfigState.baseMapUrl$;

  loading$ = this.planState.isPlanLoading$;

  mapIsLoaded = false;

  bounds$ = this.planState.planningAreaGeometry$.pipe(
    map((geometry) => {
      return getBoundsFromGeometry(geometry);
    })
  );

  opacity$ = this.mapConfigState.dataLayersOpacity$;

  mapLoaded(event: MapLibreMap) {
    this.mapIsLoaded = true;
    this.mapLibreMap = event;
  }

  handleOpacityChange(opacity: number) {
    this.mapConfigState.updateDataLayersOpacity(opacity);
  }

  transformRequest: RequestTransformFunction = (url, resourceType) =>
    addRequestHeaders(url, resourceType, this.authService.getAuthCookie());
}
