import { Component, inject } from '@angular/core';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { ModalComponent } from '@styleguide/modal/modal.component';

export interface WorkspaceDeletedModalData {
  workspaceName: string;
}

@Component({
  selector: 'app-workspace-deleted-modal',
  imports: [MatDialogModule, ModalComponent],
  templateUrl: './workspace-deleted-modal.component.html',
  styleUrl: './workspace-deleted-modal.component.scss',
})
export class WorkspaceDeletedModalComponent {
  private dialogRef =
    inject<MatDialogRef<WorkspaceDeletedModalComponent>>(MatDialogRef);
  data = inject<WorkspaceDeletedModalData>(MAT_DIALOG_DATA);

  returnToHome(): void {
    this.dialogRef.close(true);
  }
}
