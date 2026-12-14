import { Component, inject } from '@angular/core';
import { AsyncPipe } from '@angular/common';
import { FeaturesModule } from '@features/features.module';
import { BaseLayersPanelComponent } from '@base-layers/base-layers-panel/base-layers-panel.component';
import { LegacyBaseLayersComponent } from '@base-layers/legacy-base-layers/legacy-base-layers.component';
import { MapModuleService } from '@services/map-module.service';
import { ButtonComponent } from '@styleguide';
import { MessageCardComponent } from '@styleguide/message-card/message-card.component';

@Component({
  selector: 'app-base-layers',
  imports: [
    AsyncPipe,
    ButtonComponent,
    MessageCardComponent,
    FeaturesModule,
    BaseLayersPanelComponent,
    LegacyBaseLayersComponent,
  ],
  templateUrl: './base-layers.component.html',
  styleUrl: './base-layers.component.scss',
})
export class BaseLayersComponent {
  private mapModuleService = inject(MapModuleService);

  loadError$ = this.mapModuleService.loadError$;

  retryLoad() {
    this.mapModuleService.retryLoadMapModule();
  }
}
