import { Component, inject } from '@angular/core';

import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { DialogData } from '../dialogs';
import { ModalComponent } from '@styleguide/modal/modal.component';
import { ModalConfirmationDialogComponent } from '@styleguide/modal-confirmation-dialog/modal-confirmation-dialog.component';

@Component({
  selector: 'sg-pending-dialog',
  imports: [ModalComponent, ModalConfirmationDialogComponent],
  templateUrl: './pending-dialog.component.html',
})
export class PendingDialogComponent {
  data = inject<DialogData>(MAT_DIALOG_DATA);
  dialogRef = inject<MatDialogRef<PendingDialogComponent>>(MatDialogRef);

  close(): void {
    this.dialogRef.close(false);
  }

  confirm(): void {
    this.dialogRef.close(true);
  }
}
