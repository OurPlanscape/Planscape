import { Component, inject } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  Validators,
  FormsModule,
  ReactiveFormsModule,
} from '@angular/forms';

import { AuthService } from '@services';
import { User } from '@types';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatIcon } from '@angular/material/icon';
import { MatFormField, MatLabel, MatInput } from '@angular/material/input';
import { MatButton } from '@angular/material/button';

@Component({
  selector: 'app-delete-account-dialog',
  templateUrl: './delete-account-dialog.component.html',
  styleUrls: ['./delete-account-dialog.component.scss'],
  imports: [
    MatIcon,
    FormsModule,
    ReactiveFormsModule,
    MatFormField,
    MatLabel,
    MatInput,
    MatButton,
  ],
})
export class DeleteAccountDialogComponent {
  private authService = inject(AuthService);
  private data = inject<{
    user: User;
  }>(MAT_DIALOG_DATA);
  private fb = inject(FormBuilder);
  private dialogRef =
    inject<MatDialogRef<DeleteAccountDialogComponent>>(MatDialogRef);

  deleteAccountForm: FormGroup;
  disableDeleteButton: boolean = false;
  error: any;

  constructor() {
    this.deleteAccountForm = this.fb.group({
      currentPassword: this.fb.control('', [Validators.required]),
    });
  }

  cancel(): void {
    this.dialogRef.close();
  }

  deleteAccount(): void {
    this.disableDeleteButton = true;
    this.authService
      .deactivateUser(
        this.data.user,
        this.deleteAccountForm.get('currentPassword')?.value
      )
      .subscribe({
        next: () => {
          this.dialogRef.close({
            deletedAccount: true,
          });
        },
        error: (err) => {
          if (err.status === 403) {
            this.error = 'Password was incorrect.';
          } else if (err.status === 401) {
            this.error = 'User is not logged in.';
          } else {
            this.error = 'An unknown error has occured.';
          }

          this.disableDeleteButton = false;
        },
      });
  }
}
