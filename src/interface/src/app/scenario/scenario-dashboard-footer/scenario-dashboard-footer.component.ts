import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, Output, inject } from '@angular/core';
import { FileSaverService } from '@app/services';
import { Scenario } from '@app/types';
import { ButtonComponent } from '@styleguide';
import { ScenarioState } from '../scenario.state';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatDialog } from '@angular/material/dialog';
import { getSafeFileName } from '@app/shared/files';
import { FEEDBACK_URL, SNACK_ERROR_CONFIG } from '@app/shared';
import { GeopackageFailureModalComponent } from '../geopackage-failure-modal/geopackage-failure-modal.component';
import { MatMenuModule } from '@angular/material/menu';
import { ActivatedRoute, Router } from '@angular/router';
import { GEO_PACKAGE_LABELS } from '../scenario.constants';
import { FeaturesModule } from '@app/features/features.module';
import { ScenarioConfigListOverlayComponent } from '../scenario-config-list-overlay/scenario-config-list-overlay.component';

@Component({
  selector: 'app-scenario-dashboard-footer',
  imports: [
    CommonModule,
    ButtonComponent,
    FeaturesModule,
    MatMenuModule,
    ScenarioConfigListOverlayComponent,
  ],
  templateUrl: './scenario-dashboard-footer.component.html',
  styleUrl: './scenario-dashboard-footer.component.scss',
})
export class ScenarioDashboardFooterComponent {
  private scenarioState = inject(ScenarioState);
  private fileSaverService = inject(FileSaverService);
  private snackbar = inject(MatSnackBar);
  private dialog = inject(MatDialog);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  @Input() scenario!: Scenario;
  @Output() copyScenario = new EventEmitter();

  downloadingScenario = false;
  displayScenarioConfigOverlay$ = this.scenarioState.displayConfigOverlay$;

  buttonLabels = GEO_PACKAGE_LABELS;

  handleButton() {
    if (this.scenario?.geopackage_status === 'SUCCEEDED') {
      this.handleDownload();
    } else if (this.scenario?.geopackage_status === 'FAILED') {
      this.displayFailureModal();
    }
    // other states should be disabled, so do nothing
  }

  handleDownload() {
    if (this.downloadingScenario) {
      return;
    }

    if (this.scenario?.geopackage_url && this.scenario?.name) {
      this.downloadingScenario = true;
      const filename = getSafeFileName(this.scenario.name) + '.zip';
      this.fileSaverService
        .downloadGeopackage(this.scenario.geopackage_url)
        .subscribe({
          next: (data) => {
            this.downloadingScenario = false;
            const blob = new Blob([data], {
              type: 'application/zip',
            });
            this.fileSaverService.saveAs(blob, filename);
          },
          error: (e) => {
            this.downloadingScenario = false;
            console.error('Error downloading: ', e);
            this.snackbar.open(
              `Error: Could not generate a GeoPackage.`,
              'Dismiss',
              SNACK_ERROR_CONFIG
            );
          },
        });
    }
  }

  displayFailureModal() {
    const dialogRef = this.dialog.open(GeopackageFailureModalComponent);
    return dialogRef.afterClosed();
  }

  setDisplayOverlay(display: boolean) {
    this.scenarioState.setDisplayOverlay(display);
  }

  navigateToScenario() {
    this.router.navigate(['../'], { relativeTo: this.route });
  }

  scenarioHasFailed(scenario: Scenario) {
    const status = scenario.scenario_result?.status;
    return status === 'FAILURE' || status === 'PANIC' || status === 'TIMED_OUT';
  }

  handleFeedback() {
    window.open(FEEDBACK_URL, '_blank');
  }
}
