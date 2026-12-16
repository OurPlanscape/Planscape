import { Component, inject } from '@angular/core';

import { MatDialogModule } from '@angular/material/dialog';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ModalComponent } from '@styleguide/modal/modal.component';

@Component({
  selector: 'app-delete-dialog',
  templateUrl: './delete-dialog.component.html',
  imports: [MatDialogModule, ModalComponent],
})
export class DeleteDialogComponent {
  data = inject<{
    title: string;
    body: string;
    confirmText?: string;
  }>(MAT_DIALOG_DATA);
  dialogRef = inject<MatDialogRef<DeleteDialogComponent>>(MatDialogRef);

  cancel(): void {
    this.dialogRef.close(false);
  }

  confirm(): void {
    this.dialogRef.close(true);
  }
}
