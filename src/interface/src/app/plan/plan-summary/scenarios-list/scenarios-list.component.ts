import { Component, Input, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService, ScenarioService, WebSocketService } from '@services';
import {
  catchError,
  EMPTY,
  merge,
  startWith,
  Subject,
  switchMap,
  take,
  tap,
} from 'rxjs';
import { Plan, Scenario, SCENARIO_LIST_EVENTS, SCENARIO_TYPE } from '@types';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import {
  getPlanPath,
  isValidTotalArea,
  planningAreaMetricsAreReady,
  planningAreaMetricsFailed,
} from '@plan/plan-helpers';
import { MatDialog } from '@angular/material/dialog';
import { SNACK_ERROR_CONFIG } from '@shared';
import { canAddScenario } from '@plan/permissions';
import { UploadProjectAreasModalComponent } from '@plan/upload-project-areas-modal/upload-project-areas-modal.component';
import { ScenarioCreateConfirmationComponent } from '@plan/scenario-create-confirmation/scenario-create-confirmation.component';
import { TreatmentsService } from '@services/treatments.service';
import { BreadcrumbService } from '@services/breadcrumb.service';
import { ScenarioSetupModalComponent } from '@scenario/scenario-setup-modal/scenario-setup-modal.component';
import { PlanState } from '@plan/plan.state';
import {
  ScenarioListOf,
  WorkspaceStore,
} from '@app/workspaces/workspace.store';
import { MatSnackBar } from '@angular/material/snack-bar';
import { BannerComponent, ButtonComponent } from '@styleguide';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';

import { MatIconModule } from '@angular/material/icon';
import { DecimalPipe } from '@angular/common';
import { ForsysService } from '@services/forsys.service';
import { ProjectAreasEmptyListComponent } from '@app/scenario/project-areas-empty-list/project-areas-empty-list.component';
import { ScenariosCardListComponent } from '../scenarios-card-list/scenarios-card-list.component';
import { ScenariosEmptyListComponent } from '../scenarios-empty-list/scenarios-empty-list.component';

export type ScenarioListMode = 'plan' | 'project-area';

export interface ScenarioRow extends Scenario {
  selected?: boolean;
  created_at?: string;
}

@UntilDestroy()
@Component({
  selector: 'app-scenarios-list',
  imports: [
    BannerComponent,
    ButtonComponent,
    MatMenuModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    MatIconModule,
    ProjectAreasEmptyListComponent,
    ScenariosCardListComponent,
    ScenariosEmptyListComponent,
    DecimalPipe,
  ],
  templateUrl: './scenarios-list.component.html',
  styleUrl: './scenarios-list.component.scss',
})
export class ScenariosListComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private authService = inject(AuthService);
  private router = inject(Router);
  private snackbar = inject(MatSnackBar);
  private scenarioService = inject(ScenarioService);
  private dialog = inject(MatDialog);
  private treatmentsService = inject(TreatmentsService);
  private breadcrumbService = inject(BreadcrumbService);
  private planState = inject(PlanState);
  private webSocketService = inject(WebSocketService);
  private workspaceStore = inject(WorkspaceStore);
  private forsysService = inject(ForsysService);

  planId: number | null = null;
  plan: Plan | null = null;
  user$ = this.authService.loggedInUser$;
  highlightedScenarioRow: ScenarioRow | null = null;
  loading = true;
  activeScenarios: ScenarioRow[] = [];
  selectedTabIndex = 0;
  totalScenarios = 0;
  sortSelection = '-created_at';
  oversizePlanningAreaAcres: number | null = null;

  @Input() mode: 'plan' | 'project-area' = 'plan';

  // Only required when mode === 'project-area'.
  @Input() projectAreaId?: number;

  private manualFetch$ = new Subject<void>();

  ngOnInit(): void {
    if (this.mode === 'project-area' && this.projectAreaId == null) {
      throw new Error(
        'ScenariosListComponent: projectAreaId is required when mode is "project-area"'
      );
    }

    this.planId = this.route.snapshot.params['planId'];

    this.planState.currentPlan$
      .pipe(untilDestroyed(this))
      .subscribe((plan) => (this.plan = plan));

    this.forsysService.oversizePlanningAreaAcres$
      .pipe(untilDestroyed(this))
      .subscribe((acres) => (this.oversizePlanningAreaAcres = acres));

    this.showCachedScenarios();
    this.listenForChanges();
  }

  // what we had for this list, shown while we fetch it again
  private showCachedScenarios() {
    const cached = this.workspaceStore.scenarioList(
      this.listOf(),
      this.sortSelection
    );
    if (cached) {
      this.activeScenarios = cached;
      this.totalScenarios = cached.length;
      this.loading = false;
    }
  }

  private listOf(): ScenarioListOf {
    return this.mode === 'project-area'
      ? { parent: this.projectAreaId! }
      : { plan: Number(this.planId) };
  }

  private listenForChanges() {
    merge(
      this.manualFetch$,
      this.webSocketService.planUpdates$(
        Number(this.planId),
        SCENARIO_LIST_EVENTS
      )
    )
      .pipe(
        startWith(null),
        // always for the latest change
        switchMap(() => this.fetchScenarios$()),
        untilDestroyed(this)
      )
      .subscribe();
  }

  handleSortChange() {
    this.sortSelection =
      this.sortSelection === '-created_at' ? 'created_at' : '-created_at';
    this.loading = true;
    this.showCachedScenarios();
    this.fetchScenarios();
  }

  listsDiffer(listA: Scenario[], listB: Scenario[]) {
    return JSON.stringify(listA) !== JSON.stringify(listB);
  }

  fetchScenarios(): void {
    this.manualFetch$.next();
  }

  private fetchScenarios$() {
    const sort = this.sortSelection;
    const listOf = this.listOf();
    const request$ =
      this.mode === 'project-area'
        ? this.scenarioService.getProjectAreaChildScenarios(
            this.projectAreaId!,
            sort
          )
        : this.scenarioService.getScenariosForPlan(this.planId!, sort);

    return request$.pipe(
      take(1),
      tap((scenarios) => {
        this.totalScenarios = scenarios.length;
        if (this.listsDiffer(this.activeScenarios, scenarios)) {
          this.activeScenarios = scenarios;
        }
        this.loading = false;
        this.workspaceStore.setScenarioList(listOf, sort, scenarios);
      }),

      // keep listening on errors
      catchError(() => {
        this.loading = false;
        return EMPTY;
      })
    );
  }

  removeScenarioFromList(scenario: Scenario, list: 'activeScenarios') {
    this[list] = this[list].filter((s) => s.id !== scenario.id);
    this.fetchScenarios();
  }

  get canAddScenarioForPlan(): boolean {
    return !!this.plan && canAddScenario(this.plan);
  }

  // Check PA for acreage, and if it doesn't have active scenarios
  get planningAreaIsLarge() {
    return this.plan?.map_status === 'OVERSIZE';
  }

  get scenarioDisabledTooltipReason() {
    if (this.planningAreaIsLarge) {
      return 'New Scenario not available';
    } else if (!this.planningAreaIsReady) {
      return 'Your Planning Area is being prepared';
    } else {
      return 'Planning Area is less than 100 acres';
    }
  }

  get planningAreaIsReady() {
    return !!this.plan && planningAreaMetricsAreReady(this.plan);
  }

  get planningAreaFailed() {
    return !!this.plan && planningAreaMetricsFailed(this.plan);
  }

  public openScenarioSetupDialog(type: SCENARIO_TYPE) {
    return this.dialog.open(ScenarioSetupModalComponent, {
      maxWidth: '560px',
      data: {
        planId: this.plan?.id,
        fromClone: false,
        type,
        ...(this.mode === 'project-area'
          ? { parentId: this.projectAreaId }
          : {}),
      },
    });
  }

  navigateToScenario(clickedScenario: ScenarioRow): void {
    const wasSuccessful = clickedScenario.scenario_result?.status === 'SUCCESS';

    const hasFailed =
      clickedScenario.scenario_result &&
      ['FAILURE', 'PANIC', 'SUCCESS'].includes(
        clickedScenario.scenario_result.status
      );

    const isFinished = hasFailed || wasSuccessful;

    if (this.mode === 'project-area') {
      const base = [
        getPlanPath(this.plan!.id, this.route.snapshot),
        'scenario',
        clickedScenario.id,
      ];
      // Note that these child scenarios should not navigate to a dashboard on completion
      this.router.navigate(isFinished ? [...base] : base);
      this.breadcrumbService.updateBreadCrumb({
        label: 'Project Area Dashboard',
        backUrl: getPlanPath(
          clickedScenario.planning_area,
          this.route.snapshot
        ),
      });
    } else {
      const base = ['scenario', clickedScenario.id];

      // Only navigate to 'dashboard' if it's successful (DONE), otherwise use base
      this.router.navigate(wasSuccessful ? [...base, 'dashboard'] : base, {
        relativeTo: this.route,
      });
      if (wasSuccessful) {
        this.breadcrumbService.updateBreadCrumb({
          label: 'Planning Area Overview',
          backUrl: getPlanPath(
            clickedScenario.planning_area,
            this.route.snapshot
          ),
        });
      }
    }
  }

  get isValidPlanningArea() {
    if (!this.plan || !this.planningAreaIsReady) {
      return false;
    }
    return isValidTotalArea(this.plan.area_acres);
  }

  openConfirmationDialog(newScenarioResponse: any): void {
    this.dialog
      .open(ScenarioCreateConfirmationComponent, {
        data: newScenarioResponse,
      })
      .afterClosed()
      .subscribe((modalResponse: any) => {
        if (modalResponse) {
          this.createNewTreatmentPlan(newScenarioResponse?.id);
        }
      });
  }

  createNewTreatmentPlan(scenarioId: string): void {
    this.treatmentsService
      .createTreatmentPlan(Number(scenarioId), { name: 'New Treatment Plan' })
      .subscribe({
        next: (result) => {
          this.router.navigate(
            ['scenario', scenarioId, 'treatment', result.id],
            {
              relativeTo: this.route,
            }
          );
        },
        error: () => {
          this.snackbar.open(
            '[Error] Cannot create a new treatment plan',
            'Dismiss',
            SNACK_ERROR_CONFIG
          );
        },
      });
  }

  openUploadDialog(): void {
    this.dialog
      .open(UploadProjectAreasModalComponent, {
        data: {
          planning_area_name: this.plan?.name,
          planId: this.plan?.id,
        },
      })
      .afterClosed()
      .subscribe((res: any) => {
        if (res) {
          this.openConfirmationDialog(res.response);
        }
      });
  }
}
