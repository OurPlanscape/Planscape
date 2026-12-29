import {
  climateForesightAnalysisCrumb,
  climateForesightRunCrumb,
  planCrumb,
  planningAreaOverviewCrumb,
} from '@app/breadcrumbs/breadcrumb.definitions';
import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { PlanComponent } from './plan.component';
import { AuthGuard } from '@services';
import { planLoaderResolver } from '@resolvers/plan-loader.resolver';

export const planModuleRoutes: Routes = [
  // the url `/plan/` is not being used and invalid, redirect
  {
    path: '',
    redirectTo: '/',
    pathMatch: 'full',
  },
  {
    path: ':planId',
    title: 'Plan Details',
    component: PlanComponent,
    canActivate: [AuthGuard],
    resolve: {
      planId: planLoaderResolver,
    },
    data: { showOverview: true, breadcrumb: planCrumb },
  },
  {
    path: ':planId/climate-foresight',
    title: 'Climate Foresight',
    data: { breadcrumb: planningAreaOverviewCrumb },
    loadComponent: () =>
      import('@plan/climate-foresight/climate-foresight.component').then(
        (m) => m.ClimateForesightComponent
      ),
    canActivate: [AuthGuard],
    resolve: {
      planId: planLoaderResolver,
    },
  },
  {
    path: ':planId/climate-foresight/run/:runId',
    title: 'Climate Foresight Run',
    data: { breadcrumb: climateForesightRunCrumb },
    loadComponent: () =>
      import(
        '@plan/climate-foresight/climate-foresight-run/climate-foresight-run.component'
      ).then((m) => m.ClimateForesightRunComponent),
    canActivate: [AuthGuard],
    resolve: {
      planId: planLoaderResolver,
    },
  },
  {
    path: ':planId/climate-foresight/run/:runId/analysis',
    title: 'Climate Foresight Analysis',
    data: { breadcrumb: climateForesightAnalysisCrumb },
    loadComponent: () =>
      import(
        '@plan/climate-foresight/climate-foresight-run/analysis/analysis.component'
      ).then((m) => m.AnalysisComponent),
    canActivate: [AuthGuard],
    resolve: {
      planId: planLoaderResolver,
    },
  },
];

@NgModule({
  imports: [RouterModule.forChild(planModuleRoutes)],
  exports: [RouterModule],
})
export class PlanRoutingModule {}
