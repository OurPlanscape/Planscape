import { Component, inject } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';

import { AuthService } from '@services';
import { ResetPasswordDialogComponent } from '@standalone/reset-password-dialog/reset_password_dialog.component';

import {
  EMAIL_VALIDATION_REGEX,
  MSG_RESET_PASSWORD_ERROR,
  SharedModule,
} from '@shared';
import { FormMessageType } from '@types';

import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { AboutComponent } from '@standalone/about/about.component';
import { MatDialog } from '@angular/material/dialog';

@Component({
  selector: 'app-forget-password',
  templateUrl: './forget-password.component.html',
  styleUrls: ['./forget-password.component.scss'],
  imports: [
    AboutComponent,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    ReactiveFormsModule,
    SharedModule,
  ],
})
export class ForgetPasswordComponent {
  private authService = inject(AuthService);
  private formBuilder = inject(FormBuilder);
  private router = inject(Router);
  private readonly dialog = inject(MatDialog);

  readonly resetText: string = `
    Enter the email address associated with your account, and we'll email you a link to reset your password.
  `;
  protected readonly RESET_ERROR = MSG_RESET_PASSWORD_ERROR;
  protected accountError = '';
  protected emailError: string = '';
  form: FormGroup;
  FormMessageType = FormMessageType;

  constructor() {
    this.form = this.formBuilder.group({
      email: this.formBuilder.control('', [
        Validators.required,
        Validators.pattern(EMAIL_VALIDATION_REGEX),
      ]),
    });
  }

  checkEmailErrors() {
    if (this.form.controls['email'].errors !== null) {
      this.emailError = 'Email must be in a proper format.';
    }
  }

  clearEmailErrors() {
    if (this.emailError !== '') {
      this.emailError = '';
    }
  }

  submit() {
    if (!this.form.valid) return;

    const email: string = this.form.get('email')?.value;
    this.authService.sendPasswordResetEmail(email).subscribe({
      next: () => {
        this.dialog.open(ResetPasswordDialogComponent);
      },
      error: (err) => {
        this.accountError = this.RESET_ERROR;
      },
    });
  }

  cancel() {
    this.router.navigate(['login']);
  }
}
