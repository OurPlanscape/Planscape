import { Component, inject, OnInit } from '@angular/core';

import {
  InputDirective,
  InputFieldComponent,
  ModalComponent,
} from '@styleguide';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { ScenarioService } from '@services';
import { Router, UrlTree } from '@angular/router';
import { Scenario, SCENARIO_TYPE } from '@types';
import { EMPTY, from, map, Observable, switchMap, take, tap } from 'rxjs';
import { ForsysService } from '@services/forsys.service';
import { getFieldError } from '@services/errors';
import { ForsysData } from '../../types/module.types';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { getPlanPath } from '@plan/plan-helpers';

@Component({
  selector: 'app-scenario-setup-modal',
  imports: [
    MatProgressSpinnerModule,
    ModalComponent,
    InputDirective,
    ReactiveFormsModule,
    InputFieldComponent,
  ],
  templateUrl: './scenario-setup-modal.component.html',
})
export class ScenarioSetupModalComponent implements OnInit {
  data = inject<{
    planId: number;
    fromClone: boolean;
    scenario?: Scenario;
    defaultName?: string;
    parentId?: number;
    type: SCENARIO_TYPE;
  }>(MAT_DIALOG_DATA);
  private scenarioService = inject(ScenarioService);
  private router = inject(Router);
  private forsysService = inject(ForsysService);

  readonly dialogRef = inject(MatDialogRef<ScenarioSetupModalComponent>);

  scenarioNameForm = new FormGroup({
    scenarioName: new FormControl(
      this.data.defaultName ?? '',
      Validators.required
    ),
  });
  submitting = false;
  errorMessage: string = '';

  constructor() {
    this.forsysService.forsysData$
      .pipe(take(1))
      .subscribe((forsys: ForsysData) => {
        this.thresholdsData = forsys.thresholds;
      });
  }

  thresholdsData: any = null;
  loading = false;

  get editMode(): boolean {
    return this.data.scenario !== undefined && this.data.fromClone !== true;
  }

  get primaryCTA(): string {
    if (this.errorMessage !== '') {
      return 'Try Again';
    } else if (this.editMode) {
      return 'Done';
    }
    return 'Get Started';
  }

  ngOnInit(): void {
    // In case we are in edit mode we prefill the scenario name
    if (this.editMode && this.data.scenario) {
      this.scenarioNameForm
        .get('scenarioName')
        ?.setValue(this.data.scenario.name);
    }
    // if we are trying to clone a scenario but don't have a name yet...
    // we disable the form
    if (this.data.fromClone && this.data.defaultName === null) {
      this.loading = true;
    }
  }

  cancel(): void {
    this.dialogRef.close(false);
  }

  setName(name: string): void {
    this.loading = false;
    this.data.defaultName = name;
    this.scenarioNameForm.get('scenarioName')?.setValue(this.data.defaultName);
    this.scenarioNameForm.get('scenarioName')?.enable();
  }

  handleSubmit(): void {
    if (this.scenarioNameForm.valid) {
      this.submitting = true;
      this.errorMessage = '';
      const scenarioName =
        this.scenarioNameForm.get('scenarioName')?.value || '';

      // in handleSubmit
      if (this.data.fromClone && !this.editMode && this.data.scenario) {
        this.handleClone(this.data.scenario, scenarioName).subscribe({
          error: (e) => this.showError(e, 'Unable to copy scenario.'),
        });
      } else if (!this.editMode) {
        this.createScenario(scenarioName);
      } else {
        this.editScenarioName(scenarioName);
      }
    }
  }

  private handleClone(
    oldScenario: Scenario,
    newName: string
  ): Observable<void> {
    this.submitting = true;
    return this.scenarioService.cloneScenario(oldScenario.id!, newName).pipe(
      // wait for the route reload to finish so the spinner stays up until then
      switchMap((result) =>
        from(
          this.reloadTo(
            `${this.planPath(result.planning_area)}/scenario/${result.id}`
          )
        )
      ),
      tap(() => this.dialogRef.close(true)),
      map(() => void 0)
    );
  }

  async reloadTo(url: string | UrlTree) {
    // Force reload a url route
    await this.router.navigateByUrl('/', { skipLocationChange: true });
    await this.router.navigateByUrl(url);
  }

  // Dialogs only see the root route, so read the workspace off the router state.
  private planPath(planId: number) {
    return getPlanPath(planId, this.router.routerState.snapshot.root);
  }

  private createScenario(name: string) {
    if (!this.data.planId) {
      this.dialogRef.close();
      return;
    }

    const { planId, type, fromClone, parentId } = this.data;

    this.scenarioService
      .createScenario(name, planId, type, parentId)
      .pipe(
        tap((newScenario) => {
          this.dialogRef.close(newScenario);
          this.submitting = false;
        }),
        switchMap((newScenario) => {
          if (!fromClone && newScenario.id) {
            this.router.navigate([
              this.planPath(planId),
              'scenario',
              newScenario.id,
            ]);
          }
          return EMPTY;
        })
      )
      .subscribe({
        error: (e) => this.showError(e, 'Unable to create scenario.'),
      });
  }

  private editScenarioName(name: string) {
    if (!this.data.planId || !this.data.scenario?.id) {
      this.dialogRef.close();
      return;
    }
    this.scenarioService
      .editScenarioName(this.data.scenario.id, name, this.data.planId)
      .subscribe({
        next: () => {
          this.dialogRef.close(true);
          this.submitting = false;
        },
        error: (e) => this.showError(e, 'Unable to rename scenario.'),
      });
  }

  submitIfValid(event: Event) {
    if (this.submitting || this.scenarioNameForm.invalid) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    this.handleSubmit();
  }

  private showError(e: any, fallbackMessage: string) {
    this.submitting = false;
    this.errorMessage = this.getNameError(e) || fallbackMessage;
  }

  // Returns the message to show on the name field, or '' if the error is unrelated to it
  private getNameError(e: any): string {
    const isNameConflict = getFieldError(e, 'global')?.includes(
      'The fields planning_area, name must make a unique set.'
    );
    if (isNameConflict) {
      return 'This name is already used by another scenario in this planning area.';
    }
    return getFieldError(e, 'name') ?? '';
  }
}
