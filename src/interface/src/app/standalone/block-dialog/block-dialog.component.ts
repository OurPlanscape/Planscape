import { Component, inject } from '@angular/core';
import { ModalComponent } from '@styleguide';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

@Component({
  selector: 'app-block-dialog',
  imports: [ModalComponent],
  templateUrl: './block-dialog.component.html',
})
export class BlockDialogComponent {
  data = inject<{
    title: string;
    body: string;
    primaryCta?: string;
  }>(MAT_DIALOG_DATA);
  dialogRef = inject<MatDialogRef<BlockDialogComponent>>(MatDialogRef);

  close(): void {
    this.dialogRef.close(false);
  }
}
