import { Component, inject, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { MapConfigService } from '@app/maplibre-map/map-config.service';
import { BreadcrumbService } from '@app/services/breadcrumb.service';
import { NavBarComponent } from '@app/standalone/nav-bar/nav-bar.component';
import {
  ButtonComponent,
  CardLinkComponent,
  OverlayLoaderComponent,
} from '@styleguide';
import { DashboardLayoutComponent } from '@styleguide/dashboard-layout/dashboard-layout.component';
import { WorkspaceState } from '../workspace.state';
import { WorkspaceActionsService } from '../workspace-actions.service';
import { AsyncPipe, DatePipe } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { ResourceUnavailableComponent } from '@app/shared/resource-unavailable/resource-unavailable.component';
import { PlanningAreaListComponent } from '../planning-area-list/planning-area-list.component';
import { Workspace } from '@types';
import { FeatureService } from '@app/features/feature.service';
import { MapViewerLinkCardComponent } from '../map-viewer-link-card/map-viewer-link-card.component';

@Component({
  selector: 'app-workspace-dashboard',
  standalone: true,
  imports: [
    DashboardLayoutComponent,
    NavBarComponent,
    ButtonComponent,
    DatePipe,
    MatIconModule,
    CardLinkComponent,
    AsyncPipe,
    OverlayLoaderComponent,
    ResourceUnavailableComponent,
    PlanningAreaListComponent,
    MapViewerLinkCardComponent,
  ],
  templateUrl: './workspace-dashboard.component.html',
  providers: [MapConfigService],

  styleUrl: './workspace-dashboard.component.scss',
})
export class WorkspaceDashboardComponent implements OnInit {
  private breadcrumbService = inject(BreadcrumbService);
  private route = inject(ActivatedRoute);
  private workspaceState = inject(WorkspaceState);
  private workspaceActionsService = inject(WorkspaceActionsService);
  private router: Router = inject(Router);
  private featureService: FeatureService = inject(FeatureService);

  workspaceId = this.route.snapshot.data['workspaceId'];

  dataUploadEnabled = this.featureService.isFeatureEnabled('DATA_UPLOAD');

  currentWorkspace$ = this.workspaceState.currentWorkspace$;

  isWorkspaceLoading$ = this.workspaceState.isWorkspaceLoading$;

  workspaceNotFound$ = this.workspaceState.workspaceNotFound$;

  canShare(workspace: Workspace): boolean {
    return workspace.permissions.includes('add_collaborator');
  }

  shareWorkspace(workspace: Workspace) {
    this.workspaceActionsService.shareWorkspace(workspace);
  }

  ngOnInit(): void {
    this.breadcrumbService.updateBreadCrumb({
      label: 'Home ',
      backUrl: '/home',
    });
  }

  handleNavigation() {
    this.router.navigate(['/map-viewer/workspace', this.workspaceId]);
  }
}
