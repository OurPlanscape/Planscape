import { Component, inject } from '@angular/core';
import { ScenarioDashboardComponent } from '../scenario-dashboard/scenario-dashboard.component';
import { ProjectAreaDashboardComponent } from '../project-area-dashboard/project-area-dashboard.component';
import { AsyncPipe } from '@angular/common';
import { ScenarioState } from '../scenario.state';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ResourceUnavailableComponent } from '@shared/resource-unavailable/resource-unavailable.component';
import { WorkspaceStore } from '@app/workspaces/workspace.store';
import { SCENARIO_TYPE } from '@types';
import { combineLatest, distinctUntilChanged, map, Observable } from 'rxjs';

@Component({
  selector: 'app-dashboard-switcher',
  templateUrl: 'dashboard-switcher.component.html',
  styleUrl: 'dashboard-switcher.component.scss',
  imports: [
    AsyncPipe,
    MatProgressSpinnerModule,
    ResourceUnavailableComponent,
    ProjectAreaDashboardComponent,
    ScenarioDashboardComponent,
  ],
})
export class DashboardSwitcherComponent {
  private scenarioState = inject(ScenarioState);
  private workspaceStore = inject(WorkspaceStore);

  /**
   * Which dashboard to show. It only takes the type of the scenario, which
   * the row we came from already has, so we don't wait for the scenario.
   */
  dashboard$: Observable<SCENARIO_TYPE | 'loading' | 'error'> = combineLatest([
    this.scenarioState.currentScenarioId$,
    this.scenarioState.currentScenarioResource$,
  ]).pipe(
    map(([id, resource]) => {
      if (resource.error) {
        return 'error';
      }
      const scenario =
        resource.data?.id === id
          ? resource.data
          : id
            ? this.workspaceStore.listedScenario(id)
            : null;
      return scenario?.type ?? 'loading';
    }),
    distinctUntilChanged()
  );
  showInProgressModal = false;

  constructor() {
    const navState = window.history.state;
    this.showInProgressModal = navState?.['showInProgressModal'] ?? false;
  }
}
