import { Component, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { ExpandedPanelComponent } from '@styleguide';
import { StandDataChartComponent } from '@treatments/stand-data-chart/stand-data-chart.component';
import { DirectImpactsStateService } from '../direct-impacts.state.service';
import { MatDialogRef } from '@angular/material/dialog';
import { MapGeoJSONFeature } from 'maplibre-gl';
import { standIsForested } from '../stands';

@Component({
  selector: 'app-expanded-stand-data-chart',
  imports: [AsyncPipe, StandDataChartComponent, ExpandedPanelComponent],
  templateUrl: './expanded-stand-data-chart.component.html',
  styleUrl: './expanded-stand-data-chart.component.scss',
})
export class ExpandedStandDataChartComponent {
  private directImpactsStateService = inject(DirectImpactsStateService);
  dialogRef =
    inject<MatDialogRef<ExpandedStandDataChartComponent>>(MatDialogRef);

  activeStand$ = this.directImpactsStateService.activeStand$;

  standChartTitle(standFeature: MapGeoJSONFeature) {
    if (standIsForested(standFeature)) {
      return 'Percentage Change From Baseline';
    } else {
      return 'Direct Effects';
    }
  }

  forestedLabel(standFeature: MapGeoJSONFeature) {
    if (standIsForested(standFeature)) {
      return `(Forested Stand)`;
    } else return `(Non-forested Stand)`;
  }

  close() {
    this.dialogRef.close();
  }
}
