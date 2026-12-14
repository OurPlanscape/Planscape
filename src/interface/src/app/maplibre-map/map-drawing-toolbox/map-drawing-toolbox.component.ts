import { Component, inject } from '@angular/core';
import { AsyncPipe, NgClass } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { ControlComponent } from '@maplibre/ngx-maplibre-gl';
import { DrawService } from '../draw.service';
import { MatTooltipModule } from '@angular/material/tooltip';

@Component({
  selector: 'app-map-drawing-toolbox',
  imports: [
    AsyncPipe,
    ControlComponent,
    MatIconModule,
    MatTooltipModule,
    NgClass,
  ],
  templateUrl: './map-drawing-toolbox.component.html',
  styleUrl: './map-drawing-toolbox.component.scss',
})
export class MapDrawingToolboxComponent {
  private drawService = inject(DrawService);

  currentDrawingMode$ = this.drawService.currentDrawingMode$;
  selectedFeatureId$ = this.drawService.selectedFeatureId$;

  handlePolygonButton() {
    this.drawService.setMode('polygon');
  }
  handleSelectButton() {
    this.drawService.setMode('select');
  }
  handleDeleteFeature() {
    this.drawService.deleteSelectedFeature();
  }
  handleTrashButton() {
    this.drawService.clearFeatures();
  }
}
