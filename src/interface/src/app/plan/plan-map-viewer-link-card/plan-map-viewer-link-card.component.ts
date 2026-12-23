import { Component, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { MapComponent } from '@maplibre/ngx-maplibre-gl';
import { RequestTransformFunction } from 'maplibre-gl';
import { map } from 'rxjs';
import { MapConfigState } from '@app/maplibre-map/map-config.state';
import { MapConfigService } from '@app/maplibre-map/map-config.service';
import {
  addRequestHeaders,
  getBoundsFromGeometry,
} from '@app/maplibre-map/maplibre.helper';
import { baseMapStyles } from '@app/maplibre-map/map-base-layers';
import { PlanningAreaLayerComponent } from '@app/maplibre-map/planning-area-layer/planning-area-layer.component';
import { MapViewerLinkCardComponent } from '@app/workspaces/map-viewer-link-card/map-viewer-link-card.component';
import { FrontendConstants } from '@app/map/map.constants';
import { AuthService } from '@app/services';
import { DEFAULT_BASE_MAP } from '@types';
import { getMapViewerPath } from '@plan/plan-helpers';
import { PlanState } from '../plan.state';

@Component({
  selector: 'app-plan-map-viewer-link-card',
  imports: [
    AsyncPipe,
    MapComponent,
    MapViewerLinkCardComponent,
    PlanningAreaLayerComponent,
  ],
  providers: [MapConfigState],
  templateUrl: './plan-map-viewer-link-card.component.html',
  styleUrl: './plan-map-viewer-link-card.component.scss',
})
export class PlanMapViewerLinkCardComponent {
  private mapConfigState = inject(MapConfigState);
  private mapConfigService = inject(MapConfigService);
  private planState = inject(PlanState);
  private authService = inject(AuthService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  baseLayerUrl = baseMapStyles[DEFAULT_BASE_MAP];

  bounds$ = this.planState.planningAreaGeometry$.pipe(
    map((geometry) => getBoundsFromGeometry(geometry))
  );

  boundsOptions = {
    padding: 8,
    duration: 0,
    maxZoom: FrontendConstants.MAPLIBRE_MAP_MAX_ZOOM,
  };

  constructor() {
    this.mapConfigService.initialize();
    this.mapConfigState.setShowMapControls(false);
  }

  transformRequest: RequestTransformFunction = (url, resourceType) =>
    addRequestHeaders(url, resourceType, this.authService.getAuthCookie());

  navigateToMapViewer() {
    const planId = this.route.snapshot.data['planId'];
    this.router.navigate([getMapViewerPath(planId, this.route.snapshot)]);
  }
}
