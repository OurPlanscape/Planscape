import { Component, Input, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { BreadcrumbService } from '@services/breadcrumb.service';
import { getPlanPath } from '@plan/plan-helpers';
import { Capabilities } from '@types';
import { ToolLinkComponent } from '@app/standalone/tool-link/tool-link.component';

@Component({
  selector: 'app-analytics-tools-list',
  imports: [ToolLinkComponent],
  templateUrl: './analytics-tools-list.component.html',
  styleUrl: './analytics-tools-list.component.scss',
})
export class AnalyticsToolsListComponent {
  private breadcrumbService = inject(BreadcrumbService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  @Input() planningAreaCapabilities: Capabilities[] = [];

  get showClimateForesight(): boolean {
    return this.planningAreaCapabilities.includes('CLIMATE_FORESIGHT');
  }

  openClimateForesight(): void {
    const planId = this.route.snapshot.data['planId'];
    if (!planId) {
      return;
    }
    const planPath = getPlanPath(planId, this.route.snapshot);
    this.breadcrumbService.updateBreadCrumb({
      label: 'Planning Area Overview',
      backUrl: planPath,
    });
    this.router.navigate([planPath, 'climate-foresight']);
  }
}
