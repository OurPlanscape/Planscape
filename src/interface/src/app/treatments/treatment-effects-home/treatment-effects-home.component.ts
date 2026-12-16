import { Component, inject } from '@angular/core';
import { ToolInfoCardComponent } from '@styleguide/tool-info-card/tool-info-card.component';
import { DashboardLayoutComponent } from '@styleguide/dashboard-layout/dashboard-layout.component';
import { TreatmentPlansListComponent } from '../treatment-plans-list/treatment-plans-list.component';
import { AsyncPipe } from '@angular/common';
import { ScenarioState } from '@app/scenario/scenario.state';
import { PlanState } from '@app/plan/plan.state';
import { TREATMENT_EFFECTS_URL, SharedModule } from '@app/shared';
import { BreadcrumbService } from '@app/services/breadcrumb.service';
import { NavBarComponent } from '@app/standalone/nav-bar/nav-bar.component';

@Component({
  selector: 'app-treatment-effects-home',
  imports: [
    AsyncPipe,
    DashboardLayoutComponent,
    NavBarComponent,
    ToolInfoCardComponent,
    TreatmentPlansListComponent,
    SharedModule,
  ],
  templateUrl: './treatment-effects-home.component.html',
  styleUrl: './treatment-effects-home.component.scss',
})
export class TreatmentEffectsHomeComponent {
  private scenarioState = inject(ScenarioState);
  private planState = inject(PlanState);
  private breadcrumbService = inject(BreadcrumbService);

  currentScenario$ = this.scenarioState.currentScenario$;
  currentPlan$ = this.planState.currentPlan$;

  constructor() {
    this.breadcrumbService.updateBreadCrumb({
      label: 'Scenario Dashboard ',
      backUrl: '../dashboard',
    });
  }

  openTooltipLink() {
    window.open(TREATMENT_EFFECTS_URL, '_blank');
  }
}
