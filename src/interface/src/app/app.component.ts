import { Component, OnInit, inject } from '@angular/core';
import { combineLatest, distinctUntilChanged, map, take } from 'rxjs';
import { AuthService, WebSocketService } from '@services';
import { OverlayLoaderService } from '@services/overlay-loader.service';

import { environment } from '@env/environment';
import { ForsysService } from '@services/forsys.service';
import { MapModuleService } from '@services/map-module.service';
import { ProductAnalyticsService } from '@services/product-analytics.service';
import { PlanDeletedListenerService } from '@plan/plan-deleted-listener.service';
import { WorkspaceDeletedListenerService } from '@app/workspaces/workspace-deleted-listener.service';
import { DataLayerUploadListenerService } from '@app/workspaces/data-layer-upload-listener.service';
import { WorkspaceState } from '@app/workspaces/workspace.state';
import { RouterOutlet } from '@angular/router';
import { AsyncPipe } from '@angular/common';
import { OverlayLoaderComponent } from '@styleguide/overlay-loader/overlay-loader.component';
import { TopBarComponent } from '@shared/top-bar/top-bar.component';
import { DataLayerUploadsTrayComponent } from '@app/data-layers/data-layer-uploads-tray/data-layer-uploads-tray.component';

@Component({
  selector: 'app-root',
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.scss'],
  imports: [
    TopBarComponent,
    RouterOutlet,
    DataLayerUploadsTrayComponent,
    OverlayLoaderComponent,
    AsyncPipe,
  ],
})
export class AppComponent implements OnInit {
  private authService = inject(AuthService);
  private overlayLoaderService = inject(OverlayLoaderService);
  private forsysService = inject(ForsysService);
  private mapModuleService = inject(MapModuleService);
  private productAnalyticsService = inject(ProductAnalyticsService);
  private webSocketService = inject(WebSocketService);
  private workspaceState = inject(WorkspaceState);
  private workspaceDeletedListener = inject(WorkspaceDeletedListenerService);
  private planDeletedListener = inject(PlanDeletedListenerService);
  private dataLayerUploadListener = inject(DataLayerUploadListenerService);

  sidebarOpen = false;

  readonly isCatalogEnvironment =
    (environment as typeof environment & { isCatalogEnvironment?: boolean })
      .isCatalogEnvironment ?? false;

  isLoading$ = this.overlayLoaderService.isLoading$;

  toggleSidebar(event: Event) {
    this.sidebarOpen = !this.sidebarOpen;
  }

  ngOnInit(): void {
    // load initial forsys data
    this.forsysService.loadForsysData();
    // load map data
    this.mapModuleService.loadMapModule().subscribe();
    // Refresh the user's logged in status when the app initializes.
    this.authService.refreshLoggedInUser().pipe(take(1)).subscribe();
    this.productAnalyticsService.init();
    this.followCurrentWorkspace();
    this.workspaceDeletedListener.start();
    this.planDeletedListener.start();
    this.dataLayerUploadListener.start();
  }

  // There is one connection per workspace, and everything inside a workspace
  // listens to it so it is open for as long as we are in one. A socket keeps
  // the user it was opened with, so it is also tied to the session.
  private followCurrentWorkspace() {
    combineLatest([
      this.workspaceState.currentWorkspaceId$,
      this.authService.loggedInUser$.pipe(map((user) => user?.id ?? null)),
    ])
      .pipe(
        distinctUntilChanged(
          ([workspaceA, userA], [workspaceB, userB]) =>
            workspaceA === workspaceB && userA === userB
        )
      )
      .subscribe(([workspaceId, userId]) => {
        this.webSocketService.disconnect();
        if (workspaceId !== null && userId !== null) {
          this.webSocketService.connect(workspaceId);
        }
      });
  }
}
