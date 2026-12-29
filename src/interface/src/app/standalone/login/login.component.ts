import { Component, inject } from '@angular/core';
import {
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '@services';
import { FormMessageType } from '@types';

import {
  EMAIL_VALIDATION_REGEX,
  SharedModule,
  SNACK_ERROR_CONFIG,
  SNACK_NOTICE_CONFIG,
} from '@shared';
import { MatCardModule } from '@angular/material/card';

import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { AboutComponent } from '@standalone/about/about.component';
import { MatSnackBar } from '@angular/material/snack-bar';
import { BannerComponent, ButtonComponent } from '@styleguide';

@Component({
  selector: 'app-login',
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.scss'],
  imports: [
    AboutComponent,
    MatCardModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSnackBarModule,
    ReactiveFormsModule,
    RouterModule,
    SharedModule,
    BannerComponent,
    ButtonComponent,
  ],
})
export class LoginComponent {
  private authService = inject(AuthService);
  private formBuilder = inject(FormBuilder);
  private router = inject(Router);
  private snackbar = inject(MatSnackBar);

  protected submitting = false;
  protected offerReverify: boolean = false;
  protected loginError = '';
  protected passwordError: string = '';
  protected emailError: string = '';
  form: FormGroup;
  FormMessageType = FormMessageType;

  constructor() {
    this.form = this.formBuilder.group({
      email: this.formBuilder.control('', [
        Validators.required,
        Validators.pattern(EMAIL_VALIDATION_REGEX),
      ]),
      password: this.formBuilder.control('', Validators.required),
    });
  }

  resendVerification() {
    const email = this.form.get('email')?.value;
    this.authService.resendValidationEmail(email).subscribe({
      next: () => {
        this.offerReverify = false;
        this.snackbar.open(
          'Sent verification email.',
          'Dismiss',
          SNACK_NOTICE_CONFIG
        );
      },
      error: (err: String) => {
        this.snackbar.open(`Error: ${err}`, 'Dismiss', SNACK_ERROR_CONFIG);
      },
    });
  }

  login() {
    if (!this.form.valid || this.submitting) return;

    this.submitting = true;

    const email: string = this.form.get('email')?.value;
    const password: string = this.form.get('password')?.value;

    this.authService.login(email, password).subscribe(
      (redirect) => {
        this.router.navigate([redirect]);
      },
      (error) => {
        this.submitting = false;
        this.loginError = '';
        this.offerReverify = false;

        // determine the cause of the error...
        // errors from the backend can be in a variety of formats

        // present the user with the strings that we decided for UX, rather than
        //  the errors provided by the backend and dj-rest-auth
        let errorMsg: string = '';
        // missing when the server is unreachable or fails unexpectedly
        const errorObject = error.error?.errors ?? {};

        if (errorObject.email) {
          this.form.controls['email'].setErrors({
            email: 'Email must be in the proper format.',
          });
        }
        if (errorObject.global) {
          errorMsg = errorObject.global[0];
          this.form.setErrors({ error: errorMsg });
          if (errorMsg === 'E-mail is not verified.') {
            this.loginError = 'Please check your email to verify your account.';
            this.offerReverify = true;
          } else if (
            errorMsg === 'Unable to log in with provided credentials.'
          ) {
            this.loginError =
              'Either the user name or password that you have entered is incorrect. Please try again.';
          } else {
            this.loginError = errorMsg;
          }
        } else if (!errorObject.email) {
          this.loginError =
            'Something went wrong while logging in. Please try again.';
        }
      }
    );
  }

  signup() {
    this.router.navigate(['signup']);
  }
}
