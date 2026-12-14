import { Component, EventEmitter, inject, Input, Output } from '@angular/core';
import { ModalComponent, ModalConfirmationDialogComponent } from '@styleguide';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

@Component({
  selector: 'app-scenario-create-confirmation',
  imports: [ModalComponent, ModalConfirmationDialogComponent],
  templateUrl: './scenario-create-confirmation.component.html',
  styleUrl: './scenario-create-confirmation.component.scss',
})
export class ScenarioCreateConfirmationComponent {
  data = inject(MAT_DIALOG_DATA);

  @Input() scenarioName = this.data.name;
  @Output() proceed = new EventEmitter<boolean>();
  readonly dialogRef = inject(
    MatDialogRef<ScenarioCreateConfirmationComponent>
  );

  closeModal(): void {
    this.dialogRef.close(false);
  }

  goToTreatmentPlans(): void {
    this.dialogRef.close(true);
  }
}
