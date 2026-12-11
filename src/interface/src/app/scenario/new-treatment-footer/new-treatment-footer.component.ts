import { Component, Input, inject } from '@angular/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ButtonComponent } from '@styleguide';
import { CreateTreatmentDialogComponent } from '@scenario/create-treatment-dialog/create-treatment-dialog.component';
import { take } from 'rxjs';
import { SNACK_ERROR_CONFIG } from '@shared';
import { ActivatedRoute, Router } from '@angular/router';
import { TreatmentsService } from '@services/treatments.service';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatDialog } from '@angular/material/dialog';
import { AnalyticsService } from '@services/analytics.service';

@Component({
  selector: 'app-new-treatment-footer',
  imports: [MatProgressSpinnerModule, ButtonComponent],
  templateUrl: './new-treatment-footer.component.html',
  styleUrl: './new-treatment-footer.component.scss',
})
export class NewTreatmentFooterComponent {
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private treatmentsService = inject(TreatmentsService);
  private matSnackBar = inject(MatSnackBar);
  private dialog = inject(MatDialog);
  private analyticsService = inject(AnalyticsService);

  @Input() scenarioId!: number | undefined;

  creatingTreatment = false;

  goToTreatment(id: number) {
    this.router.navigate(['treatment', id], {
      relativeTo: this.route,
    });
  }

  openNewTreatmentDialog() {
    this.analyticsService.emitEvent(
      'new_treatment_plan',
      'uploaded_scenario_page',
      'New Treatment Plan'
    );
    this.dialog
      .open(CreateTreatmentDialogComponent, {
        data: { requestStandSize: false },
      })
      .afterClosed()
      .pipe(take(1))
      .subscribe((args) => {
        if (args && args.treatmentName) {
          this.createTreatmentPlan({
            name: args.treatmentName,
            standSize: args.standSize,
          });
        }
      });
  }

  createTreatmentPlan(options: { name: string; standSize?: string }) {
    this.creatingTreatment = true;
    this.treatmentsService
      .createTreatmentPlan(Number(this.scenarioId), options)
      .subscribe({
        next: (result) => {
          this.goToTreatment(result.id);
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
