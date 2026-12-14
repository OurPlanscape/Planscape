import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

@Component({
  selector: 'app-loading-value',
  imports: [CommonModule, MatProgressSpinnerModule],
  template: `
    @if (value === null) {
      <mat-spinner [diameter]="spinnerDiameter"></mat-spinner>
    }
    @if (value !== null) {
      {{ (value | number: format) || '--' }}{{ unit ? ' ' + unit : '' }}
    }
  `,
})
export class LoadingValueComponent {
  @Input() value: number | null = null;
  @Input() format = '1.0-2';
  @Input() unit = 'acres';
  @Input() spinnerDiameter = 16;
}
