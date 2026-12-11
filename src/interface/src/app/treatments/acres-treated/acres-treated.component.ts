import { Component, inject } from '@angular/core';

import { AsyncPipe, DecimalPipe, NgClass } from '@angular/common';
import { TreatmentsState } from '../treatments.state';
import { distinctUntilChanged, filter, of, switchMap } from 'rxjs';
import { TreatmentSummary } from '@types';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';

@Component({
  selector: 'app-acres-treated',
  imports: [DecimalPipe, AsyncPipe, MatProgressSpinnerModule, NgClass],
  templateUrl: './acres-treated.component.html',
  styleUrl: './acres-treated.component.scss',
})
export class AcresTreatedComponent {
  private treatmentsState = inject(TreatmentsState);

  summary$ = this.treatmentsState.summary$.pipe(
    filter((ts): ts is TreatmentSummary => !!ts)
  );

  totals$ = this.treatmentsState.activeProjectArea$.pipe(
    distinctUntilChanged(),
    switchMap((projectArea) => {
      if (projectArea) {
        return of(projectArea);
      }
      return this.summary$;
    })
  );

  reloading$ = this.treatmentsState.reloadingSummary$;
}
