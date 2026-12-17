import {
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  inject,
} from '@angular/core';
import { AsyncPipe, CommonModule, NgClass } from '@angular/common';
import { MapNavbarComponent } from '@maplibre-map/map-nav-bar/map-nav-bar.component';
import { MapConfigState } from '@maplibre-map/map-config.state';
import { SharedModule } from '@shared';
import { BreadcrumbService } from '@services/breadcrumb.service';
import { MultiMapConfigState } from '@maplibre-map/multi-map-config.state';
import { SyncedMapsComponent } from '@maplibre-map/synced-maps/synced-maps.component';
import { MultiMapControlComponent } from '@maplibre-map/multi-map-control/multi-map-control.component';
import { OpacitySliderComponent } from '@styleguide';
import {
  catchError,
  combineLatest,
  distinctUntilChanged,
  EMPTY,
  filter,
  firstValueFrom,
  ignoreElements,
  map,
  merge,
  of,
  switchMap,
  take,
} from 'rxjs';
import { ExploreStorageService } from '@services/local-storage.service';
import { ExploreModesToggleComponent } from '@maplibre-map/explore-modes-toggle/explore-modes-toggle.component';
import { ExploreSidebarComponent } from '@explore/explore-sidebar/explore-sidebar.component';
import { LegacySidebarComponent } from '@explore/legacy-sidebar/legacy-sidebar.component';
import { SidebarTabs } from '@explore/sidebar-tabs';
import { DataLayersRegistryService } from '@explore/data-layers-registry';
import { WorkspaceState } from '@app/workspaces/workspace.state';
import { DrawService } from '@maplibre-map/draw.service';
import { MapConfigService } from '@maplibre-map/map-config.service';
import { PlanState } from '@plan/plan.state';
import { MapModuleService } from '@services/map-module.service';
import { provideDataOrganizationGeometry } from '@data-layers/data-layers/geometry-datalayers.token';
import { getPlanPath, getWorkspaceId } from '@plan/plan-helpers';

import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { FrontendConstants } from '@map/map.constants';
import { NavBarComponent } from '@app/standalone/nav-bar/nav-bar.component';
import { ActivatedRoute, Router } from '@angular/router';
import { ScenarioState } from '@app/scenario/scenario.state';
import { FeaturesModule } from '@features/features.module';
import { FeatureService } from '@features/feature.service';

// Side panels that show the data layers of a single map
const PER_MAP_TABS = [
  SidebarTabs.DATA_LAYERS,
  SidebarTabs.FAVORITES,
  SidebarTabs.UPLOADED,
];

@UntilDestroy()
@Component({
  selector: 'app-explore',
  imports: [
    AsyncPipe,
    ExploreModesToggleComponent,
    MapNavbarComponent,
    SharedModule,
    SyncedMapsComponent,
    MultiMapControlComponent,
    OpacitySliderComponent,
    NgClass,
    CommonModule,
    FeaturesModule,
    ExploreSidebarComponent,
    LegacySidebarComponent,
    NavBarComponent,
  ],
  templateUrl: './explore.component.html',
  styleUrl: './explore.component.scss',
  providers: [
    DrawService,
    // 1. Create a single instance of the subclass
    { provide: MapConfigState, useClass: MultiMapConfigState },
    // 2. Alias its own type to that same instance
    { provide: MultiMapConfigState, useExisting: MapConfigState },
    MapConfigService,
    provideDataOrganizationGeometry(),
  ],
})
export class ExploreComponent implements OnDestroy, OnInit {
  private breadcrumbService = inject(BreadcrumbService);
  private exploreStorageService = inject(ExploreStorageService);
  private multiMapConfigState = inject(MultiMapConfigState);
  private mapConfigService = inject(MapConfigService);
  private planState = inject(PlanState);
  private scenarioState = inject(ScenarioState);
  private drawService = inject(DrawService);
  private route = inject(ActivatedRoute);
  private featureService = inject(FeatureService);
  private mapModuleService = inject(MapModuleService);
  private workspaceState = inject(WorkspaceState);
  private router = inject(Router);
  private dataLayersRegistry = inject(DataLayersRegistryService);

  dataLayerOpacity$ = this.multiMapConfigState.dataLayersOpacity$;
  defaultDataLayerOpacity = FrontendConstants.MAPLIBRE_MAP_DATA_LAYER_OPACITY;

  panelExpanded = true;
  tabIndex: SidebarTabs = SidebarTabs.DATA_LAYERS;
  dataOrganizationEnabled =
    this.featureService.isFeatureEnabled('DATA_ORGANIZATION');

  showSelectionToggle$ = this.planState.currentPlanId$.pipe(map((id) => !id));

  @HostListener('window:beforeunload')
  beforeUnload() {
    this.saveStateToLocalStorage();
  }

  totalAcres$ = this.drawService.totalAcres$;

  constructor() {
    this.loadStateFromLocalStorage();

    // Each map has its own panel including favorites.
    // Selecting a map updates selectedMapId$ without closing other panels
    this.multiMapConfigState.mapClicked$
      .pipe(untilDestroyed(this))
      .subscribe(() => {
        this.panelExpanded = true;
      });

    // Clicking a map layer name opens it in the Data Layers panel
    this.multiMapConfigState.layerNameClicked$
      .pipe(untilDestroyed(this))
      .subscribe((mapId) => {
        this.tabIndex =
          this.dataLayersRegistry.get(mapId)?.viewedLayerTab === 'uploaded'
            ? SidebarTabs.UPLOADED
            : SidebarTabs.DATA_LAYERS;
      });

    this.planState.currentPlanWorkspaceId$
      .pipe(untilDestroyed(this))
      .subscribe((workspaceId) => {
        if (workspaceId === null) {
          this.workspaceState.resetWorkspaceId();
        } else {
          this.workspaceState.setWorkspaceId(workspaceId);
        }
      });

    this.redirectHomeWhenUnavailable();

    this.mapConfigService.initialize();
  }

  // Saved links outlive access, e.g. a link left over from before signing up
  // as a new user, and would otherwise leave the map viewer empty.
  private redirectHomeWhenUnavailable() {
    const workspaceNotFound$ = getWorkspaceId(this.route.snapshot)
      ? this.workspaceState.workspaceNotFound$.pipe(filter(Boolean))
      : EMPTY;
    const planFailed$ = this.planState.currentPlanId$.pipe(
      switchMap((id) =>
        id == null
          ? EMPTY
          : this.planState.currentPlan$.pipe(
              ignoreElements(),
              catchError(() => of(true))
            )
      )
    );

    merge(workspaceNotFound$, planFailed$)
      .pipe(take(1), untilDestroyed(this))
      .subscribe(() => this.router.navigate(['/home']));
  }

  ngOnInit() {
    const scenarioId = this.route.snapshot.data['scenarioId'];

    // Narrowed to the planning area under DATA_ORGANIZATION. Otherwise reload
    // unfiltered in case another view left the module filtered.
    this.planState.currentPlanOrNull$
      .pipe(
        distinctUntilChanged((a, b) => a?.id === b?.id),
        switchMap((plan) =>
          this.mapModuleService
            .loadMapModule(
              this.dataOrganizationEnabled ? plan?.geometry : undefined
            )
            .pipe(catchError(() => EMPTY))
        ),
        untilDestroyed(this)
      )
      .subscribe();

    this.planState.currentPlanId$
      .pipe(
        take(1),
        switchMap((id) => {
          if (!id) {
            return of({ plan: null, scenario: null });
          }

          return combineLatest({
            plan: this.planState.currentPlan$,
            scenario: scenarioId
              ? this.scenarioState.currentScenario$
              : of(null),
          }).pipe(catchError(() => EMPTY));
        })
      )
      .subscribe(({ plan, scenario }) => {
        const route = this.route.snapshot;
        const workspaceId = getWorkspaceId(route);
        let label = 'New Plan';
        let backUrl = workspaceId ? `/workspace/${workspaceId}` : '/';
        // If we have a scenarioId (from the route) AND plan and scenario
        if (scenarioId && plan && scenario) {
          label = 'Map Viewer: ' + scenario.name;
          backUrl = `${getPlanPath(plan.id, route)}/scenario/${scenarioId}/dashboard`;
          // otherwise, just route back to the planning area
        } else if (plan) {
          label = 'Map Viewer: ' + plan.name;
          backUrl = getPlanPath(plan.id, route);
        }

        this.breadcrumbService.updateBreadCrumb({
          label,
          backUrl,
          blackText: true,
          icon: 'close',
        });
      });
  }

  handleOpacityChange(opacity: number) {
    this.multiMapConfigState.updateDataLayersOpacity(opacity);
  }

  setPanelExpanded(expanded: boolean) {
    this.panelExpanded = expanded;
  }

  ngOnDestroy() {
    this.saveStateToLocalStorage();
  }

  private async saveStateToLocalStorage() {
    const opacity = await firstValueFrom(this.dataLayerOpacity$);
    this.exploreStorageService.setItem({
      tabIndex: this.tabIndex,
      isPanelExpanded: this.panelExpanded,
      opacity: opacity,
    });
  }

  private loadStateFromLocalStorage() {
    const options = this.exploreStorageService.getItem();
    if (options) {
      this.panelExpanded = options.isPanelExpanded || false;
      this.tabIndex = options.tabIndex || SidebarTabs.DATA_LAYERS;
      if (
        this.tabIndex === SidebarTabs.UPLOADED &&
        !this.featureService.isFeatureEnabled('DATA_UPLOAD')
      ) {
        this.tabIndex = SidebarTabs.DATA_LAYERS;
      }
      this.multiMapConfigState.updateDataLayersOpacity(
        options.opacity || FrontendConstants.MAPLIBRE_MAP_DATA_LAYER_OPACITY
      );
      this.applyTabToMaps(this.tabIndex);
    }
  }

  onTabIndexChange(index: SidebarTabs) {
    this.tabIndex = index;
    this.applyTabToMaps(index);
  }

  /**
   * The panels that list a map's data layers need one map selected, and let the
   * user pick it by clicking a map. The others leave no map selected, which is
   * also what gets saved, so the restored tab has to go through here too.
   */
  private applyTabToMaps(index: SidebarTabs) {
    const showsOneMapsLayers = PER_MAP_TABS.includes(index);
    this.multiMapConfigState.setAllowClickOnMap(showsOneMapsLayers);
    if (showsOneMapsLayers) {
      this.multiMapConfigState.resetToFirstMap();
    } else {
      this.multiMapConfigState.setSelectedMap(null);
    }
  }
}
