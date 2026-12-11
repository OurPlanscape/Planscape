import { Component, inject } from '@angular/core';

import {
  MAT_DIALOG_DATA,
  MatDialogRef,
  MatDialogModule,
} from '@angular/material/dialog';
import { ModalComponent } from '@styleguide';

export interface DeleteRunModalData {
  runName: string;
}

@Component({
  selector: 'app-delete-run-modal',
  imports: [MatDialogModule, ModalComponent],
  templateUrl: './delete-run-modal.component.html',
  styleUrls: ['./delete-run-modal.component.scss'],
})
export class DeleteRunModalComponent {
  private dialogRef =
    inject<MatDialogRef<DeleteRunModalComponent>>(MatDialogRef);
  data = inject<DeleteRunModalData>(MAT_DIALOG_DATA);

  onDelete(): void {
    this.dialogRef.close(true);
  }

  onCancel(): void {
    this.dialogRef.close(false);
  }
}
