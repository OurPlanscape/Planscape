import { Component, inject } from '@angular/core';
import { ScenarioDashboardComponent } from '../scenario-dashboard/scenario-dashboard.component';
import { ProjectAreaDashboardComponent } from '../project-area-dashboard/project-area-dashboard.component';
import { AsyncPipe } from '@angular/common';
import { ScenarioState } from '../scenario.state';

@Component({
  selector: 'app-dashboard-switcher',
  templateUrl: 'dashboard-switcher.component.html',
  imports: [
    AsyncPipe,
    ProjectAreaDashboardComponent,
    ScenarioDashboardComponent,
  ],
})
export class DashboardSwitcherComponent {
  private scenarioState = inject(ScenarioState);

  isProjectArea = false;
  currentScenario$ = this.scenarioState.currentScenario$;
  showInProgressModal = false;

  constructor() {
    const navState = window.history.state;
    this.showInProgressModal = navState?.['showInProgressModal'] ?? false;
  }
}
