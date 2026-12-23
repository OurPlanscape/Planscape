import { Component } from '@angular/core';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

@Component({
  selector: 'app-map-placeholder',
  standalone: true,
  imports: [MatProgressSpinnerModule],
  template: '<mat-spinner diameter="24"></mat-spinner>',
  styleUrl: './map-placeholder.component.scss',
})
export class MapPlaceholderComponent {}
