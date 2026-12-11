import { Component, inject } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ModalComponent } from '@styleguide';

@Component({
  selector: 'app-scenario-error-modal',
  imports: [ModalComponent],
  templateUrl: './scenario-error-modal.component.html',
  styleUrl: './scenario-error-modal.component.scss',
})
export class ScenarioErrorModalComponent {
  private dialogRef =
    inject<MatDialogRef<ScenarioErrorModalComponent>>(MatDialogRef);
  data? = inject<{
    title: string;
    message: string;
  }>(MAT_DIALOG_DATA, { optional: true });

  cancelExit(): void {
    this.dialogRef.close(false);
  }

  confirmExit(): void {
    this.dialogRef.close(true);
  }
}
