import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';

import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatDialogRef } from '@angular/material/dialog';

@Component({
  selector: 'app-password-confirmation-dialog',
  templateUrl: './password-confirmation-dialog.component.html',
  imports: [MatButtonModule, MatDialogModule],
})
export class PasswordConfirmationDialogComponent {
  private readonly dialogRef =
    inject<MatDialogRef<PasswordConfirmationDialogComponent>>(MatDialogRef);
  private router = inject(Router);

  protected readonly checkImageUrl = '/assets/png/gm_done_gm_grey_24dp.png';

  close() {
    this.dialogRef.close();
    this.router.navigate(['login']);
  }
}
