import { Component, inject } from '@angular/core';
import { Router } from '@angular/router';

import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatDialogRef } from '@angular/material/dialog';

/**  Component for reset password confirmation dialog. */
@Component({
  selector: 'app-reset-password-dialog',
  templateUrl: './reset_password_dialog.component.html',
  styleUrls: ['./reset-password.component.scss'],
  imports: [MatButtonModule, MatDialogModule],
})
export class ResetPasswordDialogComponent {
  private readonly dialogRef =
    inject<MatDialogRef<ResetPasswordDialogComponent>>(MatDialogRef);
  private router = inject(Router);

  protected readonly checkUrl = '/assets/png/gm_done_gm_grey_24dp.png';

  protected close() {
    this.dialogRef.close({});
    this.router.navigate(['home']);
  }
}
