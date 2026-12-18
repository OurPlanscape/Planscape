import { CommonModule } from '@angular/common';
import { Component, Input, OnInit, inject } from '@angular/core';
import { SharedModule } from '@app/shared';
import { DashboardLayoutComponent } from '@styleguide/dashboard-layout/dashboard-layout.component';
import { UntilDestroy } from '@ngneat/until-destroy';
import { NavBarComponent } from '@app/standalone/nav-bar/nav-bar.component';
import { DetailsCardComponent } from '@styleguide/details-card/details-card.component';
import { PlanState } from '@app/plan/plan.state';
import { OverlayLoaderComponent } from '@styleguide';
import { BreadcrumbService } from '@app/services/breadcrumb.service';
import { getPlanPath } from '@app/plan/plan-helpers';
import { ActivatedRoute, Router } from '@angular/router';
import { MapViewerCardComponent } from '@app/plan/map-viewer-card/map-viewer-card.component';
import { ScenarioState } from '../scenario.state';
import { ScenarioToolsComponent } from '@scenario/scenario-tools/scenario-tools.component';
import { FeaturesModule } from '@features/features.module';
import { SuccessDialogComponent } from '@styleguide/dialogs/success-dialog/success-dialog.component';
import { MatDialog } from '@angular/material/dialog';
import { ScenariosListComponent } from '@app/plan/plan-summary/scenarios-list/scenarios-list.component';

@UntilDestroy()
@Component({
  selector: 'app-project-area-dashboard',
  imports: [
    CommonModule,
    FeaturesModule,
    SharedModule,
    DashboardLayoutComponent,
    MapViewerCardComponent,
    NavBarComponent,
    DetailsCardComponent,
    ScenariosListComponent,
    OverlayLoaderComponent,
    ScenarioToolsComponent,
  ],
  templateUrl: './project-area-dashboard.component.html',
  styleUrl: './project-area-dashboard.component.scss',
})
export class ProjectAreaDashboardComponent implements OnInit {
  private scenarioState = inject(ScenarioState);
  private planState = inject(PlanState);
  private breadcrumbService = inject(BreadcrumbService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private dialog = inject(MatDialog);

  currentPlan$ = this.planState.currentPlan$;
  loadingPlan$ = this.planState.isPlanLoading$;
  loadingProjectArea$ = this.scenarioState.isScenarioLoading$;
  currentScenario$ = this.scenarioState.currentScenario$;
  planId = this.route.parent?.snapshot.data['planId'];
  scenarioId: number = this.route.snapshot.data['scenarioId'];
  @Input() shouldShowInProgressModal = false;

  dashboardTools: {
    id: string;
    backgroundImage: string;
    backgroundColor?: string;
    title: string;
    enabled: boolean;
  }[] = [];

  ngOnInit(): void {
    this.breadcrumbService.updateBreadCrumb({
      label: 'Planning Area Overview',
      backUrl: getPlanPath(this.planId, this.route.snapshot),
    });
    if (this.shouldShowInProgressModal) {
      this.showInProgressModal();
    }
  }

  onToolClick(route: string): void {
    const planId = this.route.snapshot.data['planId'];
    if (planId) {
      this.breadcrumbService.updateBreadCrumb({
        label: 'Project Area Dashboard',
        backUrl: `../projdashboard`,
      });
      this.router.navigate([route], { relativeTo: this.route });
    }
  }

  private showInProgressModal() {
    this.dialog.open(SuccessDialogComponent, {
      data: {
        headline: 'Your Scenario Analysis is in Progress',
        message:
          'You’ll be notified when it’s ready. The completed scenario can be viewed in Project Area Dashboard page.',
      },
    });
  }
}
