import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize, take } from 'rxjs';
import { Plan } from '@types';
import { Note, PlanningAreaNotesService } from '@services';
import { NotesPanelState } from '@styleguide';
import {
  NOTE_DELETE_DIALOG,
  SNACK_ERROR_CONFIG,
  SNACK_NOTICE_CONFIG,
} from '@shared';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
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
import { DeleteDialogComponent } from '@standalone/delete-dialog/delete-dialog.component';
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
  providers: [PlanningAreaNotesService],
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
export class PlanComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private notesService = inject(PlanningAreaNotesService);
  private dialog = inject(MatDialog);
  private snackbar = inject(MatSnackBar);
  private breadcrumbService = inject(BreadcrumbService);
  private planState = inject(PlanState);
  private scenarioState = inject(ScenarioState);
  private featureService = inject(FeatureService);

  planId = this.route.snapshot.paramMap.get('planId');
  planNotFound: boolean = !this.planId;
  panelNotes: Note[] = [];
  notesPanelState: NotesPanelState = 'READY';
  currentPlan$ = this.planState.currentPlan$;
  dataUploadEnabled = this.featureService.isFeatureEnabled('DATA_UPLOAD');

  loadingPlan = false;

  constructor() {
    // reset scenario id if any
    this.scenarioState.resetScenarioId();

    this.loadingPlan = true;
    if (this.planId === null) {
      this.planNotFound = true;
      return;
    }
    this.currentPlan$
      .pipe(
        untilDestroyed(this),
        finalize(() => {
          this.loadingPlan = false;
        })
      )
      .subscribe({
        next: (plan) => {
          this.loadingPlan = false;

          const workspaceId = getWorkspaceId(this.route.snapshot);
          this.breadcrumbService.updateBreadCrumb(
            workspaceId
              ? { label: 'Workspace', backUrl: `/workspace/${workspaceId}` }
              : { label: 'Home', backUrl: '/home' }
          );
        },
        error: () => {
          this.planNotFound = true;
        },
      });

    this.checkForInProgressModal();
    this.checkForPlanningAreaCreatedModal();
  }

  ngOnInit() {
    this.loadNotes();
  }

  backToOverview() {
    this.router.navigate([getPlanPath(this.planId!, this.route.snapshot)]);
  }

  //notes handling functions
  addNote(comment: string) {
    this.notesPanelState = 'SAVING';
    if (this.planId) {
      this.notesService.addNote(this.planId, comment).subscribe({
        next: () => {
          this.loadNotes();
        },
        error: () => {
          this.snackbar.open(
            `Error: could not add note.`,
            'Dismiss',
            SNACK_ERROR_CONFIG
          );
        },
        complete: () => {
          this.notesPanelState = 'READY';
        },
      });
    }
  }

  handleNoteDelete(n: Note) {
    const dialogRef = this.dialog.open(DeleteDialogComponent, {
      data: NOTE_DELETE_DIALOG,
    });
    dialogRef
      .afterClosed()
      .pipe(take(1))
      .subscribe((confirmed: boolean) => {
        if (confirmed && this.planId) {
          this.notesService.deleteNote(this.planId, n.id).subscribe({
            next: () => {
              this.snackbar.open(
                `Deleted note`,
                'Dismiss',
                SNACK_NOTICE_CONFIG
              );
              this.loadNotes();
            },
            error: () => {
              this.snackbar.open(
                `Error: Could not delete note.`,
                'Dismiss',
                SNACK_ERROR_CONFIG
              );
            },
          });
        }
      });
  }

  loadNotes() {
    if (this.planId) {
      this.notesService.getNotes(this.planId).subscribe((notes: Note[]) => {
        this.panelNotes = notes;
      });
    }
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
