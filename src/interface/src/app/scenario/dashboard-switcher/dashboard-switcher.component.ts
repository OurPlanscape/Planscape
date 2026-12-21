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
    const { showInProgressModal, ...rest } = history.state ?? {};
    this.showInProgressModal = !!showInProgressModal;
    if (showInProgressModal) {
      // One time flag: clear it so a reload or going back doesn't show it again
      history.replaceState(rest, document.title);
    }
  }
}
