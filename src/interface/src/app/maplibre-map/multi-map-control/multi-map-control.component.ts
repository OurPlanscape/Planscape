import { Component, inject } from '@angular/core';
import { MultiMapConfigState } from '../multi-map-config.state';
import { AsyncPipe, NgClass } from '@angular/common';
import { MapConfigState } from '../map-config.state';

@Component({
  selector: 'app-multi-map-control',
  imports: [AsyncPipe, NgClass],
  templateUrl: './multi-map-control.component.html',
  styleUrl: './multi-map-control.component.scss',
})
export class MultiMapControlComponent {
  private multiMapConfigState = inject(MultiMapConfigState);
  private mapConfigState = inject(MapConfigState);

  layoutMode$ = this.multiMapConfigState.layoutMode$;

  // we disable this control when we're in drawing mode
  mapInteractionMode$ = this.mapConfigState.mapInteractionMode$;

  setLayoutMode(view: 1 | 2 | 4) {
    this.multiMapConfigState.setLayoutMode(view);
  }
}
