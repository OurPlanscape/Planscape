import { Component, Input, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ToggleComponent } from '@styleguide';
import { BaseLayersStateService } from '@base-layers/base-layers.state.service';
import { BaseLayer } from '@types';

@Component({
  selector: 'app-sub-unit-toggle',
  imports: [FormsModule, ToggleComponent],
  templateUrl: './sub-unit-toggle.component.html',
  styleUrl: './sub-unit-toggle.component.scss',
})
export class SubUnitToggleComponent {
  private baseLayersStateService = inject(BaseLayersStateService);

  @Input({ required: true }) layer!: BaseLayer;

  showBaseLayer = true;

  toggleBaseLayer(layer: BaseLayer) {
    if (this.showBaseLayer) {
      this.baseLayersStateService.pinLayer(layer);
    } else {
      this.baseLayersStateService.unpinLayer(layer.id);
    }
  }
}
