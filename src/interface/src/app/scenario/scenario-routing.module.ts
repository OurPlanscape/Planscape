import {
  fundingDashboardCrumb,
  fundingReportCrumb,
  planningAreaOverviewCrumb,
  scenarioDashboardCrumb,
  scenarioDetailCrumb,
} from '@app/breadcrumbs/breadcrumb.definitions';
import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { resetDatalayerResolver } from '@resolvers/reset-datalayer.resolver';
import { scenarioLoaderResolver } from '@resolvers/scenario-loader.resolver';
import { ScenarioComponent } from './scenario.component';
import { canDeactivateGuard } from '@services/can-deactivate.guard';
import { ScenarioRoutePlaceholderComponent } from './scenario-route-placeholder/scenario-route-placeholder';
import { DashboardSwitcherComponent } from './dashboard-switcher/dashboard-switcher.component';
import { FundingDashboardComponent } from '@app/funding/funding-dashboard/funding-dashboard.component';
import { FullReportViewComponent } from '@app/funding/full-report-view/full-report-view.component';

export const scenarioModuleRoutes: Routes = [
  {
    path: '',
    component: ScenarioComponent,
    title: 'Scenario Configuration',
    data: { breadcrumb: planningAreaOverviewCrumb },
    resolve: {
      scenarioId: scenarioLoaderResolver,
    },
  },
  {
    path: ':scenarioId/dashboard',
    component: DashboardSwitcherComponent,
    data: { breadcrumb: scenarioDashboardCrumb },
    title: 'Scenario Dashboard',
    canDeactivate: [canDeactivateGuard],
    resolve: {
      scenarioId: scenarioLoaderResolver,
      dataLayerInit: resetDatalayerResolver,
    },
  },
  {
    path: ':scenarioId/funding',
    component: FundingDashboardComponent,
    data: { breadcrumb: fundingDashboardCrumb },
    title: 'Funding Dashboard',
    canDeactivate: [canDeactivateGuard],
    resolve: {
      scenarioId: scenarioLoaderResolver,
      dataLayerInit: resetDatalayerResolver,
    },
  },
  {
    path: ':scenarioId/funding/report',
    component: FullReportViewComponent,
    data: { breadcrumb: fundingReportCrumb },
    title: 'Funding Report',
    canDeactivate: [canDeactivateGuard],
    resolve: {
      scenarioId: scenarioLoaderResolver,
      dataLayerInit: resetDatalayerResolver,
    },
  },
  // This route is used for drafts creation
  {
    path: ':scenarioId',
    component: ScenarioRoutePlaceholderComponent,
    data: { breadcrumb: scenarioDetailCrumb },
    title: 'Scenario Configuration',
    canDeactivate: [canDeactivateGuard],
    resolve: {
      scenarioId: scenarioLoaderResolver,
      dataLayerInit: resetDatalayerResolver,
    },
  },
];

@NgModule({
  imports: [RouterModule.forChild(scenarioModuleRoutes)],
  exports: [RouterModule],
})
export class ScenarioRoutingModule {}
