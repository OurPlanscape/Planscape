import { Component, inject } from '@angular/core';
import { ModalComponent } from '@styleguide/modal/modal.component';
import { ModalConfirmationDialogComponent } from '@styleguide/modal-confirmation-dialog/modal-confirmation-dialog.component';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { DialogData } from '../dialogs';

@Component({
  selector: 'sg-error-dialog',
  imports: [ModalComponent, ModalConfirmationDialogComponent],
  templateUrl: './error-dialog.component.html',
})
export class ErrorDialogComponent {
  data = inject<DialogData>(MAT_DIALOG_DATA);
  dialogRef = inject<MatDialogRef<ErrorDialogComponent>>(MatDialogRef);

  close(): void {
    this.dialogRef.close(false);
  }

  confirm(): void {
    this.dialogRef.close(true);
  }
}
