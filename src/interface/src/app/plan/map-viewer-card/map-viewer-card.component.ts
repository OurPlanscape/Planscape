import { MapSnapshotDirective } from '@app/maplibre-map/map-snapshot/map-snapshot.directive';
import { Component, Input, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { PlanningAreaLayerComponent } from '@app/maplibre-map/planning-area-layer/planning-area-layer.component';
import { MapComponent, LayerComponent } from '@maplibre/ngx-maplibre-gl';
import { Map, Map as MapLibreMap, RequestTransformFunction } from 'maplibre-gl';
import { AsyncPipe } from '@angular/common';
import { MapConfigState } from '@app/maplibre-map/map-config.state';
import { MapConfigService } from '@app/maplibre-map/map-config.service';
import {
  addRequestHeaders,
  getBoundsFromGeometry,
} from '@app/maplibre-map/maplibre.helper';
import { AuthService } from '@app/services';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { FrontendConstants } from '@app/map/map.constants';
import { baseMapStyles } from '@app/maplibre-map/map-base-layers';
import { PlanState } from '../plan.state';
import { map } from 'rxjs';
import { MapProjectAreasComponent } from '@app/maplibre-map/map-project-areas/map-project-areas.component';
import { CardLinkComponent, CardLinkHeight } from '@styleguide';
import { getMapViewerPath } from '@plan/plan-helpers';

@Component({
  selector: 'app-map-viewer-card',
  imports: [
    AsyncPipe,
    MapComponent,
    LayerComponent,
    MapProjectAreasComponent,
    MatIconModule,
    PlanningAreaLayerComponent,
    RouterModule,
    CardLinkComponent,
    MapSnapshotDirective,
  ],
  providers: [MapConfigState],
  templateUrl: './map-viewer-card.component.html',
  styleUrl: './map-viewer-card.component.scss',
})
export class MapViewerCardComponent {
  private mapConfigState = inject(MapConfigState);
  private mapConfigService = inject(MapConfigService);
  private planState = inject(PlanState);
  private authService = inject(AuthService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  @Input() height: CardLinkHeight = 'normal';

  @Input() showProjectAreas: boolean = false;

  mapLibreMap!: MapLibreMap;
  baseLayerUrl = baseMapStyles['terrain'];

  bounds$ = this.planState.planningAreaGeometry$.pipe(
    map((geometry) => {
      return getBoundsFromGeometry(geometry);
    })
  );

  boundsOptions = {
    padding: {
      top: 18,
      bottom: 76,
      left: 20,
      right: 20,
    },
    duration: 0,
    maxZoom: FrontendConstants.MAPLIBRE_MAP_MAX_ZOOM,
  };

  scenarioId = this.route.snapshot.data['scenarioId'];
  planId = this.route.snapshot.data['planId'];

  get snapshotKey() {
    const projectAreas = this.showProjectAreas ? this.scenarioId : 'none';
    return `map-viewer-card:${this.planId}:${projectAreas}:${this.height}`;
  }

  constructor() {
    this.mapConfigService.initialize();
    this.mapConfigState.setShowMapControls(false);
  }

  onMapLoad(map: Map) {
    this.mapLibreMap = map;
  }

  transformRequest: RequestTransformFunction = (url, resourceType) =>
    addRequestHeaders(url, resourceType, this.authService.getAuthCookie());

  // If we have scenarioId we want to display project areas on explore, if not we just navigate to explore/plan
  navigateToExplore() {
    const path = getMapViewerPath(this.planId, this.route.snapshot);
    this.router.navigate(this.scenarioId ? [path, this.scenarioId] : [path]);
  }
}
