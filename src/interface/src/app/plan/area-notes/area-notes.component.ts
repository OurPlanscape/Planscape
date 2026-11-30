import { Component, Input, OnInit, inject } from '@angular/core';
import { take } from 'rxjs';
import { Plan } from '@types';
import { AuthService, Note, PlanningAreaNotesService } from '@services';
import {
  NOTE_DELETE_DIALOG,
  SNACK_ERROR_CONFIG,
  SNACK_NOTICE_CONFIG,
} from '@shared';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { DeleteDialogComponent } from '@standalone/delete-dialog/delete-dialog.component';
import { MatIconButton } from '@angular/material/button';
import { MatMenuTrigger, MatMenu, MatMenuItem } from '@angular/material/menu';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatInput, MatSuffix } from '@angular/material/input';
import { CdkTextareaAutosize } from '@angular/cdk/text-field';
import { FormsModule } from '@angular/forms';
import { MatProgressSpinner } from '@angular/material/progress-spinner';
import { NgClass, DatePipe } from '@angular/common';

@Component({
  selector: 'app-area-notes',
  templateUrl: './area-notes.component.html',
  styleUrls: ['./area-notes.component.scss'],
  imports: [
    MatIconButton,
    MatMenuTrigger,
    MatIcon,
    MatMenu,
    MatMenuItem,
    MatFormField,
    CdkTextareaAutosize,
    MatInput,
    FormsModule,
    MatProgressSpinner,
    MatSuffix,
    NgClass,
    DatePipe,
  ],
})
export class AreaNotesComponent implements OnInit {
  private notesService = inject(PlanningAreaNotesService);
  private dialog = inject(MatDialog);
  private snackbar = inject(MatSnackBar);
  private authService = inject(AuthService);

  @Input() plan!: Plan;
  notes: Note[] = [];
  note = '';
  saving = false;

  ngOnInit() {
    this.loadNotes();
  }

  loadNotes() {
    this.notesService
      .getNotes(this.plan?.id)
      .subscribe((notes) => (this.notes = notes));
  }

  openDeleteNoteDialog(note: Note) {
    const dialogRef = this.dialog.open(DeleteDialogComponent, {
      data: NOTE_DELETE_DIALOG,
    });
    dialogRef
      .afterClosed()
      .pipe(take(1))
      .subscribe((confirmed) => {
        if (confirmed) {
          this.notesService.deleteNote(this.plan?.id, note.id).subscribe({
            next: () => {
              this.snackbar.open(
                `Deleted note`,
                'Dismiss',
                SNACK_NOTICE_CONFIG
              );
              this.loadNotes();
            },
            error: (err) => {
              this.snackbar.open(
                `Error: ${err.statusText}`,
                'Dismiss',
                SNACK_ERROR_CONFIG
              );
            },
          });
        }
      });
  }

  addNote(event: Event) {
    if (this.note) {
      this.saving = true;
      this.notesService.addNote(this.plan?.id, this.note).subscribe({
        next: (noteResult: Note) => {
          // add the note to the shown list
          this.notes.unshift(noteResult);
          // but then refresh as well.
          this.loadNotes();
          this.saving = false;
          this.note = '';
        },
        error: (error: any) => {
          this.snackbar.open(
            `Error adding note.`,
            'Dismiss',
            SNACK_ERROR_CONFIG
          );
          this.saving = false;
          this.note = '';
        },
      });
    }
    event.preventDefault();
  }

  canDelete(note: Note) {
    const userId = this.authService.loggedInUser$.value?.id;
    return note.user_id === userId || this.plan.user === userId;
  }
}
