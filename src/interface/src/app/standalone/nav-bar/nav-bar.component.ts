import { Component, Input, OnInit, inject } from '@angular/core';

import { Params, RouterModule } from '@angular/router';
import { HomeParametersStorageService } from '@services/local-storage.service';
import { MatDialogModule } from '@angular/material/dialog';
import { PlanState } from '@plan/plan.state';
import { BreadcrumbService } from '@services/breadcrumb.service';
import { ButtonComponent } from '@styleguide/button/button.component';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-nav-bar',
  imports: [CommonModule, ButtonComponent, RouterModule, MatDialogModule],
  templateUrl: './nav-bar.component.html',
  styleUrls: ['./nav-bar.component.scss'],
})
export class NavBarComponent implements OnInit {
  private homeParametersStorageService = inject(HomeParametersStorageService);
  private planState = inject(PlanState);
  private breadcrumbService = inject(BreadcrumbService);

  @Input() area:
    | 'SCENARIOS'
    | 'EXPLORE'
    | 'SCENARIO' // remove after SCENARIO_CONFIG_UI
    | 'NEW_SCENARIO'
    | 'TREATMENTS'
    | 'TREATMENTS_PROJECT_AREA'
    | 'DIRECT_IMPACTS'
    | 'CLIMATE_FORESIGHT' = 'EXPLORE';

  params: Params | null = null;

  currentPlan$ = this.planState.currentPlan$;

  breadcrumb$ = this.breadcrumbService.breadcrumb$;

  @Input() showForsysLogo = false;

  ngOnInit(): void {
    this.params = this.homeParametersStorageService.getItem();
  }
}
