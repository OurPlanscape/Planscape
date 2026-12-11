import { Component, inject } from '@angular/core';
import { NotesExpandedPanelComponent } from '@app/notes-expanded-panel/notes-expanded-panel.component';
import { ButtonComponent } from '@styleguide';
import { MatDialog } from '@angular/material/dialog';
import { Plan } from '@app/types';
import { PlanNotesService } from '@app/services/plan-notes.service';
import { AsyncPipe } from '@angular/common';
import { PlanState } from '../plan.state';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { distinctUntilChanged, switchMap } from 'rxjs';

@UntilDestroy()
@Component({
  selector: 'app-notes-expansion-card',
  imports: [AsyncPipe, ButtonComponent],
  templateUrl: './notes-expansion-card.component.html',
  styleUrl: './notes-expansion-card.component.scss',
})
export class NotesExpansionCardComponent {
  private dialog = inject(MatDialog);
  private notesService = inject(PlanNotesService);
  private planState = inject(PlanState);

  plan: Plan | null = null;

  notes$ = this.notesService.notes$;

  constructor() {
    this.planState.currentPlan$
      .pipe(untilDestroyed(this))
      .subscribe((plan) => (this.plan = plan));

    this.planState.currentPlan$
      .pipe(
        distinctUntilChanged((a, b) => a.id === b.id),
        switchMap((plan) => this.notesService.getNotes(plan.id)),
        untilDestroyed(this)
      )
      .subscribe();
  }

  openNotesPanel() {
    if (this.plan) {
      this.dialog.open(NotesExpandedPanelComponent, {
        data: { plan: this.plan },
      });
    }
  }
}
