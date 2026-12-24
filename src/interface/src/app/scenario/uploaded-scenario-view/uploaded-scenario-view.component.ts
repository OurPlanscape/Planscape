import { Component, Input, inject } from '@angular/core';
import { Scenario } from '@types';
import { map, Observable } from 'rxjs';
import { UntilDestroy } from '@ngneat/until-destroy';
import { TreatmentsTabComponent } from '@scenario/treatments-tab/treatments-tab.component';
import { NewTreatmentFooterComponent } from '@scenario/new-treatment-footer/new-treatment-footer.component';
import { AsyncPipe } from '@angular/common';
import { PlanState } from '@plan/plan.state';
import { userCanAddTreatmentPlan } from '@plan/permissions';
import { scenarioCanHaveTreatmentPlans } from '../scenario-helper';
import { ScenarioState } from '../scenario.state';
import { ActivatedRoute } from '@angular/router';

@UntilDestroy()
@Component({
  imports: [AsyncPipe, TreatmentsTabComponent, NewTreatmentFooterComponent],
  selector: 'app-uploaded-scenario-view',
  templateUrl: './uploaded-scenario-view.component.html',
  styleUrl: './uploaded-scenario-view.component.scss',
})
export class UploadedScenarioViewComponent {
  private planState = inject(PlanState);
  private scenarioState = inject(ScenarioState);
  private route = inject(ActivatedRoute);

  scenario$: Observable<Scenario> = this.scenarioState.currentScenario$;
  planId = this.route.snapshot.parent?.data['planId'];

  @Input() scenario?: Scenario;

  plan$ = this.planState.currentPlan$;

  scenarioCanHaveTreatmentPlans(scenario: Scenario | undefined) {
    return scenarioCanHaveTreatmentPlans(scenario);
  }

  showTreatmentFooter$ = this.plan$.pipe(
    map((plan) => userCanAddTreatmentPlan(plan))
  );
}
