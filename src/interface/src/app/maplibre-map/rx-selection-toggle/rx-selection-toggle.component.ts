import { Component, inject } from '@angular/core';
import { AsyncPipe, NgClass } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MapConfigState } from '../map-config.state';

@Component({
  selector: 'app-rx-selection-toggle',
  imports: [AsyncPipe, MatIconModule, MatTooltipModule, NgClass],
  templateUrl: './rx-selection-toggle.component.html',
  styleUrl: './rx-selection-toggle.component.scss',
})
export class RxSelectionToggleComponent {
  private mapConfigState = inject(MapConfigState);

  standSelectionEnabled$ = this.mapConfigState.standSelectionEnabled$;

  toggleRxSelection() {
    this.mapConfigState.setStandSelectionEnabled(true);
  }

  togglePan() {
    this.mapConfigState.setStandSelectionEnabled(false);
  }
}
