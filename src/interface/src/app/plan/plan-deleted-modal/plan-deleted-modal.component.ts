import { Component, inject } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { ModalComponent } from '@styleguide/modal/modal.component';

export interface PlanDeletedModalData {
  planName: string;
}

@Component({
  selector: 'app-plan-deleted-modal',
  imports: [MatDialogModule, ModalComponent],
  templateUrl: './plan-deleted-modal.component.html',
  styleUrl: './plan-deleted-modal.component.scss',
})
export class PlanDeletedModalComponent {
  private dialogRef =
    inject<MatDialogRef<PlanDeletedModalComponent>>(MatDialogRef);
  data = inject<PlanDeletedModalData>(MAT_DIALOG_DATA);

  close(): void {
    this.dialogRef.close(true);
  }
}
