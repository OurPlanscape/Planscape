import { Component, Inject } from '@angular/core';

import { MatDialogModule } from '@angular/material/dialog';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ModalComponent } from '@styleguide';

@Component({
  selector: 'app-delete-dialog',
  templateUrl: './delete-dialog.component.html',
  imports: [MatDialogModule, ModalComponent],
})
export class DeleteDialogComponent {
  constructor(
    @Inject(MAT_DIALOG_DATA)
    public data: { title: string; body: string; confirmText?: string },
    public dialogRef: MatDialogRef<DeleteDialogComponent>
  ) {}

  cancel(): void {
    this.dialogRef.close(false);
  }

  confirm(): void {
    this.dialogRef.close(true);
  }
}
