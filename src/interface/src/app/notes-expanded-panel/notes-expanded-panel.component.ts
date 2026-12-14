import { Component, inject } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialog,
  MatDialogRef,
} from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { canAddScenario } from '@app/plan/permissions';
import { Note } from '@app/services';
import { PlanNotesService } from '@app/services/plan-notes.service';
import {
  NOTE_DELETE_DIALOG,
  SNACK_ERROR_CONFIG,
  SNACK_NOTICE_CONFIG,
} from '@app/shared';
import { DeleteDialogComponent } from '@app/standalone/delete-dialog/delete-dialog.component';
import { Plan } from '@app/types';
import { ExpandedPanelComponent, NotesPanelState } from '@styleguide';
import { NotesPanelComponent } from '@styleguide';
import { take } from 'rxjs';

@Component({
  selector: 'app-notes-expanded-panel',
  imports: [ExpandedPanelComponent, NotesPanelComponent],
  templateUrl: './notes-expanded-panel.component.html',
  styleUrl: './notes-expanded-panel.component.scss',
})
export class NotesExpandedPanelComponent {
  dialogRef = inject<MatDialogRef<NotesExpandedPanelComponent>>(MatDialogRef);
  private notesService = inject(PlanNotesService);
  private snackbar = inject(MatSnackBar);
  private dialog = inject(MatDialog);
  data = inject<{
    plan: Plan;
  }>(MAT_DIALOG_DATA);

  notes: Note[] = [];
  notesPanelState: NotesPanelState = 'INITIAL';
  plan!: Plan;

  constructor() {
    this.plan = this.data.plan;
    this.loadNotes();
  }

  hasPermission(plan: any) {
    return canAddScenario(plan);
  }

  close() {
    this.dialogRef.close();
  }

  //notes handling functions
  addNote(comment: string) {
    this.notesPanelState = 'SAVING';
    this.notesService.addNote(this.plan.id, comment).subscribe({
      next: () => {
        this.loadNotes();
      },
      error: () => {
        this.snackbar.open(
          `Error: Could not add note.`,
          'Dismiss',
          SNACK_ERROR_CONFIG
        );
      },
      complete: () => {
        this.notesPanelState = 'READY';
      },
    });
  }

  handleNoteDelete(note: Note) {
    const dialogRef = this.dialog.open(DeleteDialogComponent, {
      data: NOTE_DELETE_DIALOG,
    });
    dialogRef
      .afterClosed()
      .pipe(take(1))
      .subscribe((confirmed: boolean) => {
        if (confirmed) {
          this.notesService.deleteNote(this.plan.id, note.id).subscribe({
            next: () => {
              this.snackbar.open(
                `Deleted note`,
                'Dismiss',
                SNACK_NOTICE_CONFIG
              );
            },
            error: () => {
              this.snackbar.open(
                `Error: Could not delete note.`,
                'Dismiss',
                SNACK_ERROR_CONFIG
              );
            },
            complete: () => {
              this.loadNotes();
            },
          });
        }
      });
  }

  loadNotes() {
    if (this.plan.id) {
      this.notesService.getNotes(this.plan.id).subscribe((notes: Note[]) => {
        this.notes = notes;
        this.notesPanelState = 'READY';
      });
    }
  }
}
