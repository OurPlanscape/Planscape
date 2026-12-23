import { Component, inject } from '@angular/core';
import { ScenarioDashboardComponent } from '../scenario-dashboard/scenario-dashboard.component';
import { ProjectAreaDashboardComponent } from '../project-area-dashboard/project-area-dashboard.component';
import { AsyncPipe } from '@angular/common';
import { ScenarioState } from '../scenario.state';
import { OverlayLoaderComponent } from '@styleguide';
import { ResourceUnavailableComponent } from '@shared/resource-unavailable/resource-unavailable.component';
import { SCENARIO_TYPE } from '@types';
import { combineLatest, distinctUntilChanged, map, Observable } from 'rxjs';

@Component({
  selector: 'app-dashboard-switcher',
  templateUrl: 'dashboard-switcher.component.html',
  imports: [
    AsyncPipe,
    OverlayLoaderComponent,
    ResourceUnavailableComponent,
    ProjectAreaDashboardComponent,
    ScenarioDashboardComponent,
  ],
})
export class DashboardSwitcherComponent {
  private scenarioState = inject(ScenarioState);

  /**
   * Which dashboard to show. It only takes the type of the scenario, which
   * the row we came from already has, so we don't wait for the scenario.
   */
  dashboard$: Observable<SCENARIO_TYPE | 'loading' | 'error'> = combineLatest([
    this.scenarioState.currentScenarioSummary$,
    this.scenarioState.currentScenarioResource$,
  ]).pipe(
    map(([summary, resource]) =>
      resource.error ? 'error' : (summary?.type ?? 'loading')
    ),
    distinctUntilChanged()
  );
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
