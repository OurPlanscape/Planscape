import { Component, Input } from '@angular/core';
import { NgClass } from '@angular/common';

export interface OverviewStep {
  icon: string;
  label: string;
  description: string;
}

@Component({
  selector: 'sg-process-overview',
  imports: [NgClass],
  templateUrl: './process-overview.component.html',
  styleUrl: './process-overview.component.scss',
})
export class ProcessOverviewComponent {
  @Input() steps: OverviewStep[] = [];
}
