import { Component, Input, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import {
  Plan,
  TREATMENT_PLAN_LIST_EVENTS,
  TreatmentPlan,
  TreatmentStatus,
} from '@app/types';
import { ButtonComponent } from '@styleguide/button/button.component';
import { TreatmentPlanCardComponent } from '@styleguide/treatment-plan-card/treatment-plan-card.component';
import { AsyncPipe } from '@angular/common';
import { TreatmentsService } from '@app/services/treatments.service';
import {
  canCloneTreatmentPlan,
  canDeleteTreatmentPlan,
  canEditTreatmentPlan,
  userCanAddTreatmentPlan,
} from '@app/plan/permissions';
import { BreadcrumbService } from '@app/services/breadcrumb.service';
import { ActivatedRoute, Router } from '@angular/router';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  SNACK_BOTTOM_NOTICE_CONFIG,
  SNACK_ERROR_CONFIG,
  SNACK_NOTICE_CONFIG,
} from '@app/shared';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { DeleteDialogComponent } from '@app/standalone/delete-dialog/delete-dialog.component';
import {
  BehaviorSubject,
  combineLatest,
  shareReplay,
  startWith,
  switchMap,
  take,
  tap,
} from 'rxjs';
import { WebSocketService } from '@app/services';
import { CreateTreatmentDialogComponent } from '@app/scenario/create-treatment-dialog/create-treatment-dialog.component';
import { AnalyticsService } from '@app/services/analytics.service';

@Component({
  selector: 'app-treatment-plans-list',
  imports: [
    AsyncPipe,
    ButtonComponent,
    MatIconModule,
    MatProgressSpinnerModule,
    TreatmentPlanCardComponent,
  ],
  templateUrl: './treatment-plans-list.component.html',
  styleUrl: './treatment-plans-list.component.scss',
})
export class TreatmentPlansListComponent {
  private treatmentsService = inject(TreatmentsService);
  private webSocketService = inject(WebSocketService);
  private breadcrumbService = inject(BreadcrumbService);
  private analyticsService = inject(AnalyticsService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private matSnackBar = inject(MatSnackBar);
  private dialog = inject(MatDialog);

  sortSelection$ = new BehaviorSubject<string>('-created_at');
  loading$ = new BehaviorSubject<boolean>(false);
  @Input() scenarioId!: number;
  @Input() isProjectArea: boolean = false;
  @Input() planningArea!: Plan;
  manualRefresh$ = new BehaviorSubject<void>(undefined);

  treatments$ = combineLatest([this.sortSelection$, this.manualRefresh$]).pipe(
    tap(() => this.loading$.next(true)),
    // Every time sort or manual trigger changes...
    switchMap(([sort]) =>
      // listen again, reading the list once to start with
      this.webSocketService
        .scenarioUpdates$(this.scenarioId, TREATMENT_PLAN_LIST_EVENTS)
        .pipe(
          startWith(null),
          // always for the latest change
          switchMap(() =>
            this.treatmentsService.listTreatmentPlans(this.scenarioId, sort)
          )
        )
    ),
    tap(() => this.loading$.next(false)),
    startWith(null),
    shareReplay(1)
  );

  creatingTreatment = false;

  handleSortChange() {
    this.loading$.next(true);
    this.sortSelection$.next(
      this.sortSelection$.value === '-created_at' ? 'created_at' : '-created_at'
    );
  }

  trackByFn(index: number, item: TreatmentPlan) {
    return item.id;
  }

  goToTreatment(treatment: TreatmentPlan, status: TreatmentStatus) {
    const route = ['.', treatment.id];

    if (status === 'SUCCESS') {
      route.push('impacts');
      this.breadcrumbService.updateBreadCrumb({
        label: 'Direct Treatment Impacts: ' + treatment.name,
        backUrl: this.router.url,
        blackText: true,
      });
    } else {
      this.breadcrumbService.updateBreadCrumb({
        label: 'Treatment Plan: ' + treatment.name,
        backUrl: this.router.url,
        blackText: true,
        icon: 'close',
      });
    }
    this.router.navigate(route, { relativeTo: this.route });
  }

  userCanAddTreatmentPlan(): boolean {
    return (
      this.planningArea !== null && userCanAddTreatmentPlan(this.planningArea)
    );
  }

  userCanDelete(): boolean {
    return (
      this.planningArea !== null && canDeleteTreatmentPlan(this.planningArea)
    );
  }

  userCanEdit(): boolean {
    return (
      this.planningArea !== null && canEditTreatmentPlan(this.planningArea)
    );
  }

  userCanDuplicate(): boolean {
    return (
      this.planningArea !== null && canCloneTreatmentPlan(this.planningArea)
    );
  }

  deleteTreatment(treatment: TreatmentPlan) {
    this.treatmentsService.deleteTreatmentPlan(treatment.id).subscribe({
      next: () => {
        this.manualRefresh$.next();

        this.matSnackBar.open(
          `Deleted Treatment Plan '${treatment.name}'`,
          'Dismiss',
          SNACK_NOTICE_CONFIG
        );
      },
      error: () => {
        this.matSnackBar.open(
          `[Error] Cannot delete treatment plan '${treatment.name}'`,
          'Dismiss',
          SNACK_ERROR_CONFIG
        );
      },
    });
  }

  openDeleteDialog(treatment: TreatmentPlan) {
    const dialogRef: MatDialogRef<DeleteDialogComponent> = this.dialog.open(
      DeleteDialogComponent,
      {
        data: {
          title: 'Delete "' + treatment.name + '"?',
          body: `<b>Warning</b>: This operation cannot be reversed.`,
        },
      }
    );
    dialogRef
      .afterClosed()
      .pipe(take(1))
      .subscribe((confirmed) => {
        if (confirmed) {
          this.deleteTreatment(treatment);
        }
      });
  }

  duplicateTreatment(treatment: TreatmentPlan) {
    this.loading$.next(true);

    this.treatmentsService.duplicateTreatmentPlan(treatment.id).subscribe({
      next: (t) => {
        this.manualRefresh$.next();

        this.matSnackBar.open(
          `Duplicated Treatment Plan '${treatment.name}'`,
          'Dismiss',
          SNACK_NOTICE_CONFIG
        );
      },
      error: () => {
        this.loading$.next(false);
        this.matSnackBar.open(
          `[Error] Cannot duplicate treatment plan '${treatment.name}'`,
          'Dismiss',
          SNACK_ERROR_CONFIG
        );
      },
    });
  }

  openNewTreatmentDialog() {
    this.analyticsService.emitEvent(
      'new_treatment_plan',
      'treatment_effects_list',
      'New Treatment Plan'
    );
    this.dialog
      .open(CreateTreatmentDialogComponent, {
        data: { requestStandSize: this.isProjectArea },
      })
      .afterClosed()
      .pipe(take(1))
      .subscribe((args) => {
        if (args) {
          this.createTreatmentPlan({
            name: args.treatmentName,
            standSize: args.standSize,
          });
        }
      });
  }

  renameTreatment(treatment: TreatmentPlan) {
    if (!canEditTreatmentPlan(this.planningArea)) {
      return;
    }

    const dialogRef: MatDialogRef<CreateTreatmentDialogComponent> =
      this.dialog.open(CreateTreatmentDialogComponent, {
        data: {
          requestStandSize: false,
          mode: 'RENAME',
        },
      });
    dialogRef
      .afterClosed()
      .pipe(take(1))
      .subscribe((newName) => {
        this.treatmentsService
          .updateTreatmentPlan(treatment.id, { name: newName })
          .subscribe({
            next: () => {
              this.matSnackBar.open(
                `Treatment Plan name has been updated`,
                'Dismiss',
                SNACK_BOTTOM_NOTICE_CONFIG
              );
            },
            error: () => {
              this.matSnackBar.open(
                `Treatment Plan could not be updated`,
                'Dismiss',
                SNACK_ERROR_CONFIG
              );
            },
          });
      });
  }

  createTreatmentPlan(options: { name: string; standSize?: string }) {
    this.creatingTreatment = true;

    this.treatmentsService
      .createTreatmentPlan(Number(this.scenarioId), options)
      .subscribe({
        next: (result) => {
          this.goToTreatment(result, result.status);
        },
        error: () => {
          this.creatingTreatment = false;
          this.matSnackBar.open(
            '[Error] Cannot create a new treatment plan',
            'Dismiss',
            SNACK_ERROR_CONFIG
          );
        },
      });
  }
}
