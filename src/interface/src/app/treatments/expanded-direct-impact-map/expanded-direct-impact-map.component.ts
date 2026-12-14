import { Component, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { ExpandedPanelComponent } from '@styleguide';
import { MatDialogRef } from '@angular/material/dialog';
import { TreatmentLegendComponent } from '@treatments/treatment-legend/treatment-legend.component';
import { MapConfigState } from '@maplibre-map/map-config.state';
import { DirectImpactsMapComponent } from '@treatments/direct-impacts-map/direct-impacts-map.component';
import { TreatedStandsState } from '@treatments/treatment-map/treated-stands.state';

@Component({
  selector: 'app-expanded-direct-impact-map',
  imports: [
    AsyncPipe,
    TreatmentLegendComponent,
    ExpandedPanelComponent,
    DirectImpactsMapComponent,
  ],
  templateUrl: './expanded-direct-impact-map.component.html',
  styleUrl: './expanded-direct-impact-map.component.scss',
})
export class ExpandedDirectImpactMapComponent {
  private mapConfigState = inject(MapConfigState);
  private treatedStandsState = inject(TreatedStandsState);
  dialogRef =
    inject<MatDialogRef<ExpandedDirectImpactMapComponent>>(MatDialogRef);

  showTreatmentLegend$ = this.mapConfigState.showTreatmentLegend$;
  treatmentActionsUsed$ = this.treatedStandsState.treatmentActionsUsed$;

  close() {
    this.dialogRef.close();
  }
}
