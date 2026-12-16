import { CommonModule } from '@angular/common';
import { Component, Input } from '@angular/core';

@Component({
  selector: 'sg-dashboard-layout',
  imports: [CommonModule],
  templateUrl: './dashboard-layout.component.html',
  styleUrl: './dashboard-layout.component.scss',
})
export class DashboardLayoutComponent {
  @Input() layoutVariant: 'default' | 'disable-right-scroll' = 'default';
  @Input() leftColumnPadding: 'default' | 'even' = 'default';
}
