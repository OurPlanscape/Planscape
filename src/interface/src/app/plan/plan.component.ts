import { Component, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Plan } from '@types';
import { MatDialog } from '@angular/material/dialog';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { BreadcrumbService } from '@services/breadcrumb.service';
import { PlanState } from './plan.state';
import { ScenarioState } from '@scenario/scenario.state';
import { canAddScenario } from './permissions';
import {
  getPlanPath,
  getWorkspaceId,
  PlanningAreaCreationOrigin,
} from './plan-helpers';
import { SuccessDialogComponent } from '@styleguide/dialogs/success-dialog/success-dialog.component';
import { OverlayLoaderComponent } from '../../styleguide/overlay-loader/overlay-loader.component';
import { ResourceUnavailableComponent } from '../shared/resource-unavailable/resource-unavailable.component';
import { DashboardLayoutComponent } from '../../styleguide/dashboard-layout/dashboard-layout.component';
import { NavBarComponent } from '../standalone/nav-bar/nav-bar.component';
import { DetailsCardComponent } from '../../styleguide/details-card/details-card.component';
import { MapViewerCardComponent } from './map-viewer-card/map-viewer-card.component';
import { PlanningAnalyticsToolsComponent } from './analytics-tools/planning-analytics-tools.component';
import { NotesExpansionCardComponent } from './notes-expansion-card/notes-expansion-card.component';
import { ScenariosListComponent } from './plan-summary/scenarios-list/scenarios-list.component';
import { AsyncPipe } from '@angular/common';
import { FeatureService } from '@app/features/feature.service';
import { PlanMapViewerLinkCardComponent } from './plan-map-viewer-link-card/plan-map-viewer-link-card.component';
import { AnalyticsToolsListComponent } from './analytics-tools-list/analytics-tools-list.component';

@UntilDestroy()
@Component({
  selector: 'app-plan',
  templateUrl: './plan.component.html',
  styleUrls: ['./plan.component.scss'],
  imports: [
    OverlayLoaderComponent,
    ResourceUnavailableComponent,
    DashboardLayoutComponent,
    NavBarComponent,
    DetailsCardComponent,
    MapViewerCardComponent,
    PlanningAnalyticsToolsComponent,
    PlanMapViewerLinkCardComponent,
    AnalyticsToolsListComponent,
    NotesExpansionCardComponent,
    ScenariosListComponent,
    AsyncPipe,
  ],
})
export class PlanComponent {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private dialog = inject(MatDialog);
  private breadcrumbService = inject(BreadcrumbService);
  private planState = inject(PlanState);
  private scenarioState = inject(ScenarioState);
  private featureService = inject(FeatureService);

  planId = this.route.snapshot.paramMap.get('planId');
  planNotFound: boolean = !this.planId;
  // shown from the list row until the plan loads
  summary$ = this.planState.currentPlanSummary$;
  dataUploadEnabled = this.featureService.isFeatureEnabled('DATA_UPLOAD');

  constructor() {
    // reset scenario id if any
    this.scenarioState.resetScenarioId();

    if (this.planId === null) {
      return;
    }
    const workspaceId = getWorkspaceId(this.route.snapshot);
    this.breadcrumbService.updateBreadCrumb(
      workspaceId
        ? { label: 'Workspace', backUrl: `/workspace/${workspaceId}` }
        : { label: 'Home', backUrl: '/home' }
    );
    this.planState.currentPlan$.pipe(untilDestroyed(this)).subscribe({
      error: () => (this.planNotFound = true),
    });

    this.checkForInProgressModal();
    this.checkForPlanningAreaCreatedModal();
  }

  backToOverview() {
    this.router.navigate([getPlanPath(this.planId!, this.route.snapshot)]);
  }

  canAddScenario(plan: Plan) {
    return canAddScenario(plan) || false;
  }

  private checkForInProgressModal() {
    if (this.consumeNavState('showInProgressModal')) {
      this.showInProgressModal();
    }
  }

  private checkForPlanningAreaCreatedModal() {
    const origin: PlanningAreaCreationOrigin | undefined = this.consumeNavState(
      'planningAreaCreated'
    );

    if (origin) {
      this.showPlanningAreaCreatedModal(origin);
    }
  }

  // Reads a one time navigation flag, clearing it so it won't persist on refresh/back
  private consumeNavState(key: string) {
    const value = this.router.getCurrentNavigation()?.extras.state?.[key];

    if (value) {
      const { [key]: _, ...rest } = history.state ?? {};
      history.replaceState(rest, document.title);
    }
    return value;
  }

  private showPlanningAreaCreatedModal(origin: PlanningAreaCreationOrigin) {
    this.dialog.open(SuccessDialogComponent, {
      data: {
        headline:
          origin === 'uploaded'
            ? 'Your Planning Area Has Been Uploaded Successfully'
            : 'Your Planning Area Has Been Created Successfully',
        message:
          'Welcome to your Planning Area Overview, where you can add project areas, run planning area tools, and manage data.',
      },
    });
  }

  private showInProgressModal() {
    this.dialog.open(SuccessDialogComponent, {
      data: {
        headline: 'Your Scenario Analysis is in Progress',
        message:
          'You’ll be notified when it’s ready. The completed scenario can be viewed in Planning Area Overview page.',
      },
    });
  }
}
