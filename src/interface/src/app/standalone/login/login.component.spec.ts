import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { By } from '@angular/platform-browser';

import { AuthService } from '@services';
import { LoginComponent } from './login.component';
import { RouterTestingModule } from '@angular/router/testing';
import { of, Subject, throwError } from 'rxjs';
import { Location } from '@angular/common';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { overrideFeatureFlags } from '@features/testing';

@Component({
  template: '',
})
class DummyComponent {}

describe('LoginComponent', () => {
  let component: LoginComponent;
  let fixture: ComponentFixture<LoginComponent>;
  let fakeAuthService: jasmine.SpyObj<AuthService>;

  function setUpComponent(flags: string[] = []) {
    fakeAuthService = jasmine.createSpyObj<AuthService>('AuthService', [
      'login',
    ]);
    TestBed.configureTestingModule({
      imports: [
        LoginComponent,
        FormsModule,
        ReactiveFormsModule,
        MatButtonModule,
        MatFormFieldModule,
        MatInputModule,
        MatSnackBarModule,
        BrowserAnimationsModule,
        RouterTestingModule.withRoutes([
          { path: 'home', component: DummyComponent },
          { path: 'map-viewer', component: DummyComponent },
          { path: 'signup', component: DummyComponent },
        ]),
      ],
      declarations: [],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      providers: [{ provide: AuthService, useValue: fakeAuthService }],
    });
    overrideFeatureFlags(...flags);

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
  }

  beforeEach(async () => {
    setUpComponent();
  });

  it('can load instance', () => {
    expect(component).toBeTruthy();
  });

  describe('login', () => {
    it('login is disabled if form is invalid', () => {
      component.login();

      expect(fakeAuthService.login).toHaveBeenCalledTimes(0);
    });

    it('calls auth service if form is valid', () => {
      component.form.get('email')?.setValue('test@test.com');
      component.form.get('password')?.setValue('password');
      fakeAuthService.login.and.returnValue(of('home'));
      const router = TestBed.inject(Router);
      spyOn(router, 'navigate');
      component.login();

      expect(fakeAuthService.login).toHaveBeenCalledOnceWith(
        'test@test.com',
        'password'
      );
    });

    it('redirects to `home` if login successful', () => {
      const router = TestBed.inject(Router);
      spyOn(router, 'navigate');
      component.form.get('email')?.setValue('test@test.com');
      component.form.get('password')?.setValue('password');
      fakeAuthService.login.and.returnValue(of('home'));
      component.login();
      expect(router.navigate).toHaveBeenCalledOnceWith(['home']);
    });

    describe('while the request is in flight', () => {
      let response$: Subject<string>;

      const submitButton = (): HTMLButtonElement =>
        fixture.nativeElement.querySelector('button[type="submit"]');
      const spinner = () => submitButton().querySelector('mat-spinner');

      beforeEach(() => {
        response$ = new Subject<string>();
        fakeAuthService.login.and.returnValue(response$);
        spyOn(TestBed.inject(Router), 'navigate');
        component.form.setValue({
          email: 'test@test.com',
          password: 'password',
        });
        fixture.detectChanges();
        expect(submitButton().disabled).toBeFalse();
        expect(spinner()).toBeNull();

        submitButton().click();
        fixture.detectChanges();
      });

      it('disables the button and shows a spinner', () => {
        expect(submitButton().disabled).toBeTrue();
        expect(spinner()).not.toBeNull();
      });

      it('ignores further submits', () => {
        component.login();

        expect(fakeAuthService.login).toHaveBeenCalledTimes(1);
      });

      it('stays disabled after success, while navigating away', () => {
        response$.next('home');
        response$.complete();
        fixture.detectChanges();

        expect(submitButton().disabled).toBeTrue();
        expect(spinner()).not.toBeNull();
      });

      it('allows retrying after an error', () => {
        response$.error({
          error: {
            errors: {
              global: ['Unable to log in with provided credentials.'],
            },
          },
        });
        fixture.detectChanges();
        expect(spinner()).toBeNull();

        component.form.get('password')?.setValue('another password');
        fixture.detectChanges();
        expect(submitButton().disabled).toBeFalse();
      });
    });

    describe('error messages', () => {
      const failWith = (error: unknown) => {
        fixture.detectChanges();
        fakeAuthService.login.and.returnValue(throwError(() => error));
        component.form.setValue({
          email: 'test@test.com',
          password: 'password',
        });
        component.form.markAllAsTouched();
        component.login();
        fixture.detectChanges();
      };
      const globalError = (message: string) => ({
        error: { errors: { global: [message] } },
      });
      const banner = (): HTMLElement | null =>
        fixture.nativeElement.querySelector('sg-banner');

      it('reports wrong credentials', () => {
        failWith(globalError('Unable to log in with provided credentials.'));

        expect(banner()?.textContent).toContain('password');
        expect(banner()?.textContent).toContain('is incorrect');
        expect(banner()?.querySelector('a')).toBeNull();
      });

      it('asks to verify the account and offers to resend the email', () => {
        failWith(globalError('E-mail is not verified.'));

        expect(banner()?.textContent).toContain(
          'Please check your email to verify your account.'
        );
        expect(banner()?.textContent).not.toContain('is incorrect');
        expect(banner()?.querySelector('a')).not.toBeNull();
      });

      it('shows other backend messages as they are', () => {
        failWith(globalError('Account is locked.'));

        expect(banner()?.textContent).toContain('Account is locked.');
      });

      it('shows email errors on the email field', () => {
        failWith({ error: { errors: { email: ['Invalid.'] } } });

        expect(banner()).toBeNull();
        expect(
          fixture.nativeElement.querySelector('mat-error').textContent
        ).toContain('Email must be in the proper format.');
      });

      [
        { name: 'network failure', error: { status: 0, error: {} } },
        { name: 'empty body', error: { status: 502, error: null } },
        { name: 'HTML body', error: { status: 500, error: '<html></html>' } },
      ].forEach(({ name, error }) => {
        it(`shows a generic message and allows retrying on ${name}`, () => {
          failWith(error);

          expect(banner()?.textContent).toContain('Something went wrong');
          expect(
            fixture.nativeElement.querySelector('button[type="submit"]')
              .disabled
          ).toBeFalse();
        });
      });

      it('clears the previous error when the next failure differs', () => {
        failWith(globalError('E-mail is not verified.'));
        failWith({ status: 0, error: {} });

        expect(banner()?.textContent).not.toContain('verify');
        expect(banner()?.querySelector('a')).toBeNull();
      });
    });
  });

  describe('signup', () => {
    it('navigates to signup page', () => {
      const routerStub: Router = fixture.debugElement.injector.get(Router);
      spyOn(routerStub, 'navigate');

      component.signup();

      expect(routerStub.navigate).toHaveBeenCalledOnceWith(['signup']);
    });
  });

  describe('create account', () => {
    it('navigates to signup', async () => {
      fixture.detectChanges();
      const button = fixture.debugElement.query(
        By.css('[data-id="create-account"]')
      );
      button.nativeElement.click();
      await fixture.whenStable();

      // check current URL
      const location = TestBed.inject(Location);
      fixture.detectChanges();
      expect(location.path()).toEqual('/signup');
    });
  });

  it('forget password navigates to reset', async () => {
    const routerStub: Router = fixture.debugElement.injector.get(Router);
    spyOn(routerStub, 'navigate');

    const forgetPasswordLink: HTMLElement = fixture.debugElement.query(
      By.css('.forget-password-link')
    ).nativeElement;

    expect(forgetPasswordLink.getAttribute('href')).toEqual('reset/');
  });
});
