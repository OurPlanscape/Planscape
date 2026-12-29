import { Component, Input, inject } from '@angular/core';

import { AsyncPipe } from '@angular/common';
import { Params, RouterModule } from '@angular/router';
import { HomeParametersStorageService } from '@services/local-storage.service';
import { BreadcrumbService } from '@app/breadcrumbs/breadcrumb.service';
import { ButtonComponent } from '@styleguide';

@Component({
  selector: 'app-nav-bar',
  imports: [AsyncPipe, ButtonComponent, RouterModule],
  templateUrl: './nav-bar.component.html',
  styleUrls: ['./nav-bar.component.scss'],
})
export class NavBarComponent {
  private homeParametersStorageService = inject(HomeParametersStorageService);
  private breadcrumbService = inject(BreadcrumbService);

  breadcrumb$ = this.breadcrumbService.breadcrumb$;

  /**
   * The page, sort and filters the planning area list was left on. Carried onto
   * the back link so going back lands on the list as the user left it.
   */
  savedListParams: Params | null = this.homeParametersStorageService.getItem();

  @Input() showForsysLogo = false;
}
