import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import {
  DialogData,
  ModalComponent,
  ModalConfirmationDialogComponent,
} from '@styleguide';

@Component({
  selector: 'sg-success-dialog',
  imports: [ModalComponent, ModalConfirmationDialogComponent],
  templateUrl: './success-dialog.component.html',
})
export class SuccessDialogComponent {
  data = inject<DialogData>(MAT_DIALOG_DATA);
  dialogRef = inject<MatDialogRef<SuccessDialogComponent>>(MatDialogRef);

  close(): void {
    this.dialogRef.close(false);
  }

  confirm(): void {
    this.dialogRef.close(true);
  }
}
