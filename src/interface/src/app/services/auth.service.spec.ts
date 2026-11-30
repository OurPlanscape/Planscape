import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { CookieService } from 'ngx-cookie-service';
import { BehaviorSubject, of } from 'rxjs';
import { User } from '@types';
import {
  AuthGuard,
  AuthService,
  loggedInMatchGuard,
  loggedOutMatchGuard,
} from './auth.service';
import { RedirectService } from './redirect.service';
import { MockProvider } from 'ng-mocks';
import { environment } from '@env/environment';
import { RouterTestingModule } from '@angular/router/testing';
import {
  ExploreStorageService,
  HomeParametersStorageService,
  LoginRedirectStorageService,
  MultiMapsStorageService,
} from './local-storage.service';

// Define a dummy component for the route
import { Component } from '@angular/core';
import { provideRouter, Router, Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideLocationMocks } from '@angular/common/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { createFeatureMatchGuard } from '@features/feature.guard';
import { FeatureService } from '@features/feature.service';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

@Component({
  template: '',
  standalone: false,
})
class DummyComponent {}

describe('AuthService', () => {
  let httpTestingController: HttpTestingController;
  let service: AuthService;

  beforeEach(() => {
    const cookieServiceStub = () => ({ get: (string: string) => ({}) });
    const snackbarSpy = jasmine.createSpyObj<MatSnackBar>(
      'MatSnackBar',
      {
        open: undefined,
      },
      {}
    );
    TestBed.configureTestingModule({
      imports: [],
      providers: [
        AuthService,
        MockProvider(RedirectService),
        MockProvider(LoginRedirectStorageService),
        MockProvider(HomeParametersStorageService),
        MockProvider(MultiMapsStorageService),
        MockProvider(ExploreStorageService),
        { provide: CookieService, useFactory: cookieServiceStub },
        {
          provide: MatSnackBar,
          useValue: snackbarSpy,
        },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(AuthService);
    httpTestingController = TestBed.inject(HttpTestingController);
  });

  it('can load instance', () => {
    expect(service).toBeTruthy();
  });

  it(`isLoggedIn$ has default value`, () => {
    expect(service.isLoggedIn$).toEqual(service.loggedInStatus$);
  });

  describe('login', () => {
    it('makes request to backend /login endpoint', (done) => {
      const mockResponse = {
        accessToken: 'test',
      };

      service.login('email', 'password').subscribe((res) => {
        expect(res).toEqual('home');
        done();
      });

      const req = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/login/'
      );
      expect(req.request.method).toEqual('POST');
      req.flush(mockResponse);
      httpTestingController
        .expectOne(environment.backend_endpoint + '/dj-rest-auth/user/')
        .flush({ email: 'test@test.com' });
      httpTestingController.verify();
    });

    it('should return redirect url if saved on redirectService', () => {
      const redirectService = TestBed.inject(RedirectService);
      const url = 'path/to/somewhere';
      spyOn(redirectService, 'shouldRedirect').and.returnValue(url);
      service.login('email', 'password').subscribe((res) => {
        expect(res).toEqual(url);
      });
      const req = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/login/'
      );
      req.flush('');
    });

    it('should clear out redirect service', () => {
      const redirectService = TestBed.inject(RedirectService);
      const url = 'path/to/somewhere';
      spyOn(redirectService, 'shouldRedirect').and.returnValue(url);
      spyOn(redirectService, 'removeRedirect');
      service.login('email', 'password').subscribe((res) => {
        expect(redirectService.removeRedirect).toHaveBeenCalled();
      });
      const req = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/login/'
      );
      req.flush('');
    });

    it('if successful, updates logged in status to true', (done) => {
      const mockResponse = {
        accessToken: 'test',
      };

      service.login('email', 'password').subscribe((_) => {
        expect(service.loggedInStatus$.value).toBeTrue();
        done();
      });

      const req = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/login/'
      );
      req.flush(mockResponse);
    });

    it('if unsuccessful, does not update logged in status', (done) => {
      service.login('email', 'password').subscribe(
        (_) => {},
        (_) => {
          expect(service.loggedInStatus$.value).toBeNull();
          done();
        }
      );

      const req = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/login/'
      );
      req.flush('Unsuccessful', { status: 400, statusText: 'Bad request' });
    });

    it('if successful, makes request to backend /user endpoint', (done) => {
      const mockResponse = {
        accessToken: 'test',
      };
      const mockUser = {
        email: 'test@test.com',
      };

      service.login('email', 'password').subscribe((_) => {
        expect(service.loggedInStatus$.value).toBeTrue();
        done();
      });

      const req1 = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/login/'
      );
      req1.flush(mockResponse);

      const req2 = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/user/'
      );
      req2.flush(mockUser);
    });

    it('if unsuccessful, does not make request to backend /user endpoint', (done) => {
      service.login('email', 'password').subscribe(
        (_) => {
          expect(service.loggedInStatus$.value).toBeNull();
          done();
        },
        (_) => {
          expect(service.loggedInStatus$.value).toBeNull();
          done();
        }
      );

      const req = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/login/'
      );
      req.flush('Unsuccessful', { status: 400, statusText: 'Bad request' });
      httpTestingController.verify();
    });
  });

  describe('signup', () => {
    it('if successful, does not make a call to the backend login/ endpoint', (done) => {
      const mockResponse = {
        accessToken: 'test',
      };

      service
        .signup('email', 'password1', 'password2', 'Foo', 'Bar')
        .subscribe((_) => {
          expect(service.loggedInStatus$.value).toBeNull();
          done();
        });

      const req1 = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/registration/'
      );
      req1.flush(mockResponse);
    });

    it('if should redirect, set redirection with email', (done) => {
      const mockResponse = {
        accessToken: 'test',
      };

      const redirectService = TestBed.inject(RedirectService);
      spyOn(redirectService, 'shouldRedirect').and.returnValue('some/url');
      spyOn(redirectService, 'setRedirect');

      service
        .signup('email', 'password1', 'password2', 'Foo', 'Bar')
        .subscribe((_) => {
          expect(redirectService.setRedirect).toHaveBeenCalled();
          done();
        });

      const req1 = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/registration/'
      );
      req1.flush(mockResponse);
    });

    it('if unsuccessful, does not make request to backend /login endpoint', (done) => {
      service.signup('email', 'password1', 'password2', 'Foo', 'Bar').subscribe(
        (_) => {},
        (_) => {
          expect(service.loggedInStatus$.value).toBeNull();
          done();
        }
      );

      const req = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/registration/'
      );
      req.flush('Unsuccessful', { status: 400, statusText: 'Bad request' });
      httpTestingController.verify();
    });
  });

  describe('logout', () => {
    it('makes request to backend', (done) => {
      const mockResponse = {
        detail: 'Successfully logged out',
      };

      service.logout().subscribe((res) => {
        expect(res).toEqual(mockResponse);
        done();
      });

      const req = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/logout/'
      );
      expect(req.request.method).toEqual('GET');
      req.flush(mockResponse);
      httpTestingController.verify();
    });

    it('updates logged in status to false and logged in user to be null', (done) => {
      const mockResponse = {
        detail: 'Successfully logged out',
      };

      service.logout().subscribe((_) => {
        expect(service.loggedInStatus$.value).toBeFalse();
        expect(service.loggedInUser$.value).toBeNull();
        done();
      });

      const req = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/logout/'
      );
      req.flush(mockResponse);
    });

    it('clears app local storage on logout', (done) => {
      const loginRedirectStorageService = TestBed.inject(
        LoginRedirectStorageService
      );
      const homeParametersStorageService = TestBed.inject(
        HomeParametersStorageService
      );
      const multiMapsStorageService = TestBed.inject(MultiMapsStorageService);
      const exploreStorageService = TestBed.inject(ExploreStorageService);

      spyOn(loginRedirectStorageService, 'removeItem');
      spyOn(homeParametersStorageService, 'removeItem');
      spyOn(multiMapsStorageService, 'removeItem');
      spyOn(exploreStorageService, 'removeItem');

      service.logout().subscribe((_) => {
        expect(loginRedirectStorageService.removeItem).toHaveBeenCalled();
        expect(homeParametersStorageService.removeItem).toHaveBeenCalled();
        expect(multiMapsStorageService.removeItem).toHaveBeenCalled();
        expect(exploreStorageService.removeItem).toHaveBeenCalled();
        done();
      });

      const req = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/logout/'
      );
      req.flush({ detail: 'Successfully logged out' });
    });
  });

  describe('refreshLoggedInUser', () => {
    it('makes request to backend for access token and user', (done) => {
      const cookieServiceStub: CookieService = TestBed.inject(CookieService);
      spyOn(cookieServiceStub, 'get').and.callThrough();
      const mockResponse = { access: true };
      const mockUser = {
        email: 'test@test.com',
        username: 'test',
        first_name: 'Foo',
        last_name: 'Bar',
        pk: 10,
      };

      service.refreshLoggedInUser().subscribe((res) => {
        expect(res).toEqual({
          email: 'test@test.com',
          username: 'test',
          firstName: 'Foo',
          lastName: 'Bar',
          id: 10,
        });
        done();
      });

      const req1 = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/token/refresh/'
      );
      expect(req1.request.method).toEqual('POST');
      expect(cookieServiceStub.get).toHaveBeenCalled();
      req1.flush(mockResponse);

      const req2 = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/user/'
      );
      expect(req2.request.method).toEqual('GET');
      req2.flush(mockUser);

      httpTestingController.verify();
    });

    it('updates loggedInStatus to true when token is refreshed', (done) => {
      const mockResponse = { access: true };
      const mockUser = {
        email: 'test@test.com',
        username: 'test',
        first_name: 'Foo',
        last_name: 'Bar',
        pk: 12,
      };

      service.refreshLoggedInUser().subscribe((_) => {
        expect(service.loggedInStatus$.value).toBeTrue();
        expect(service.loggedInUser$.value).toEqual({
          email: 'test@test.com',
          username: 'test',
          firstName: 'Foo',
          lastName: 'Bar',
          id: 12,
        });
        done();
      });

      httpTestingController
        .expectOne(
          environment.backend_endpoint + '/dj-rest-auth/token/refresh/'
        )
        .flush(mockResponse);
      httpTestingController
        .expectOne(environment.backend_endpoint + '/dj-rest-auth/user/')
        .flush(mockUser);
    });

    it('updates loggedInStatus to false when token refresh returns 400, and completes without error', (done) => {
      service.refreshLoggedInUser().subscribe({
        next: () => fail('should not emit'),
        error: () => fail('400 is an expected error and should not propagate'),
        complete: () => {
          expect(service.loggedInStatus$.value).toBeFalse();
          expect(service.loggedInUser$.value).toBeNull();
          done();
        },
      });

      httpTestingController
        .expectOne(
          environment.backend_endpoint + '/dj-rest-auth/token/refresh/'
        )
        .flush('Unsuccessful', { status: 400, statusText: 'Bad request' });
      httpTestingController.verify();
    });

    it('completes without error when token refresh returns 401 (session expired)', (done) => {
      service.refreshLoggedInUser().subscribe({
        next: () => fail('should not emit'),
        error: () => fail('401 is an expected error and should not propagate'),
        complete: () => {
          expect(service.loggedInStatus$.value).toBeFalse();
          expect(service.loggedInUser$.value).toBeNull();
          done();
        },
      });

      httpTestingController
        .expectOne(
          environment.backend_endpoint + '/dj-rest-auth/token/refresh/'
        )
        .flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });
      httpTestingController.verify();
    });

    it('does not make HTTP request when refresh token cookie is empty', (done) => {
      const cookieServiceStub: CookieService = TestBed.inject(CookieService);
      spyOn(cookieServiceStub, 'get').and.returnValue('');

      service.refreshLoggedInUser().subscribe({
        next: () => fail('should not emit'),
        error: () => fail('should not error when token is absent'),
        complete: () => {
          expect(service.loggedInStatus$.value).toBeFalse();
          // Logged-out state must resolve the user to null (not the initial
          // undefined) so auth-gated views can render.
          expect(service.loggedInUser$.value).toBeNull();
          httpTestingController.expectNone(
            environment.backend_endpoint + '/dj-rest-auth/token/refresh/'
          );
          done();
        },
      });
    });
  });

  describe('changePassword', () => {
    it('makes request to backend', () => {
      service.changePassword('password', 'testpass', 'testpass').subscribe();

      const req = httpTestingController.expectOne(
        environment.backend_endpoint + '/dj-rest-auth/password/change/'
      );
      expect(req.request.method).toEqual('POST');
      expect(req.request.body).toEqual({
        old_password: 'password',
        new_password1: 'testpass',
        new_password2: 'testpass',
      });
      req.flush({ details: 'success' });
      httpTestingController.verify();
    });
  });

  describe('getUser', () => {
    it('should make HTTP request to backend', () => {
      const user: User = {
        email: undefined,
        username: undefined,
        firstName: undefined,
        lastName: undefined,
      };

      service.getUser(1).subscribe((res) => {
        expect(res).toEqual(user);
      });

      const req = httpTestingController.expectOne(
        environment.backend_endpoint.concat('/users/get_user_by_id/?id=1')
      );
      expect(req.request.method).toEqual('GET');
      req.flush(user);
      httpTestingController.verify();
    });
  });

  describe('deactivateUser', () => {
    it('makes request to backend', (done) => {
      const user = {
        firstName: 'Foo',
        lastName: 'Bar',
        username: 'test',
        email: 'test@test.com',
        id: 10,
      };

      service.deactivateUser(user, 'password').subscribe((res) => {
        expect(res).toBeTrue();
        done();
      });

      const req = httpTestingController.expectOne(
        environment.backend_endpoint + '/users/deactivate/'
      );
      expect(req.request.method).toEqual('POST');
      expect(req.request.body).toEqual({
        email: 'test@test.com',
        password: 'password',
      });
      req.flush({ deleted: true });
      httpTestingController.verify();
    });
  });

  it('logs out user if successful', (done) => {
    const user = {
      firstName: 'Foo',
      lastName: 'Bar',
      username: 'test',
      email: 'test@test.com',
    };

    service.deactivateUser(user, 'password').subscribe((res) => {
      expect(service.loggedInStatus$.value).toBeFalse();
      expect(service.loggedInUser$.value).toBeNull();
      done();
    });

    httpTestingController
      .expectOne(environment.backend_endpoint + '/users/deactivate/')
      .flush({ deleted: true });
  });
});

describe('AuthGuard', () => {
  let service: AuthGuard;

  beforeEach(() => {
    const cookieServiceStub = () => ({ get: (string: string) => ({}) });
    const snackbarSpy = jasmine.createSpyObj<MatSnackBar>(
      'MatSnackBar',
      {
        open: undefined,
      },
      {}
    );
    TestBed.configureTestingModule({
      imports: [
        RouterTestingModule.withRoutes([
          { path: 'login', component: DummyComponent },
        ]),
      ],
      providers: [
        AuthService,
        AuthGuard,
        { provide: CookieService, useFactory: cookieServiceStub },
        {
          provide: MatSnackBar,
          useValue: snackbarSpy,
        },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    });
    service = TestBed.inject(AuthGuard);
  });

  it('can load instance', () => {
    expect(service).toBeTruthy();
  });

  describe('canActivate', () => {
    it('returns true if user is logged in', (done) => {
      const authServiceStub: AuthService = TestBed.inject(AuthService);
      authServiceStub.isLoggedIn$ = of(true);

      service.canActivate().subscribe((result) => {
        expect(result).toBeTrue();
        done();
      });
    });

    it('checks for getLoggedInUser if user is not logged in', (done) => {
      const authServiceStub: AuthService = TestBed.inject(AuthService);
      authServiceStub.isLoggedIn$ = of(false);
      spyOn(authServiceStub, 'getLoggedInUser');

      service.canActivate().subscribe((result) => {
        expect(authServiceStub.getLoggedInUser).toHaveBeenCalled();
        done();
      });
    });

    it('goes to login if getLoggedInUser throws error ', (done) => {
      const authServiceStub: AuthService = TestBed.inject(AuthService);
      const router = TestBed.inject(Router);
      spyOn(router, 'navigate');
      authServiceStub.isLoggedIn$ = of(null);
      spyOn(authServiceStub, 'getLoggedInUser').and.throwError('some error');

      service.canActivate().subscribe((result) => {
        expect(result).toBeFalse();
        expect(router.navigate).toHaveBeenCalledWith(['login']);
        done();
      });
    });
  });
});

@Component({ standalone: true, template: 'welcome' })
class WelcomeStubComponent {}

@Component({ standalone: true, template: 'workspaces' })
class WorkspacesStubComponent {}

@Component({ standalone: true, template: 'home' })
class HomeStubComponent {}

describe('logged in match guards', () => {
  let loggedIn$: BehaviorSubject<boolean | null>;
  let featureServiceSpy: jasmine.SpyObj<FeatureService>;

  // mirrors the `home` routes: logged out -> welcome, logged in -> home,
  // logged in + flag -> workspaces
  const routes: Routes = [
    {
      path: 'home',
      canMatch: [loggedOutMatchGuard],
      component: WelcomeStubComponent,
    },
    {
      path: 'home',
      canMatch: [loggedInMatchGuard, createFeatureMatchGuard('TEST_FEATURE')],
      component: WorkspacesStubComponent,
    },
    { path: 'home', component: HomeStubComponent },
  ];

  beforeEach(() => {
    loggedIn$ = new BehaviorSubject<boolean | null>(null);
    featureServiceSpy = jasmine.createSpyObj('FeatureService', [
      'isFeatureEnabled',
    ]);

    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { isLoggedIn$: loggedIn$ } },
        { provide: FeatureService, useValue: featureServiceSpy },
        provideRouter(routes),
        provideLocationMocks(),
      ],
    });
  });

  it('shows welcome when logged out, even with the flag on', async () => {
    featureServiceSpy.isFeatureEnabled.and.returnValue(true);
    loggedIn$.next(false);

    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/home');

    expect(component).toBeInstanceOf(WelcomeStubComponent);
  });

  it('shows workspaces when logged in and the flag is on', async () => {
    featureServiceSpy.isFeatureEnabled.and.returnValue(true);
    loggedIn$.next(true);

    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/home');

    expect(component).toBeInstanceOf(WorkspacesStubComponent);
  });

  it('shows home when logged in and the flag is off', async () => {
    featureServiceSpy.isFeatureEnabled.and.returnValue(false);
    loggedIn$.next(true);

    const harness = await RouterTestingHarness.create();
    const component = await harness.navigateByUrl('/home');

    expect(component).toBeInstanceOf(HomeStubComponent);
  });

  it('waits for the logged in status to resolve before matching', async () => {
    featureServiceSpy.isFeatureEnabled.and.returnValue(true);
    // status is still unknown (null), as it is while the app boots
    const harness = await RouterTestingHarness.create();
    const navigation = harness.navigateByUrl('/home');

    loggedIn$.next(false);

    expect(await navigation).toBeInstanceOf(WelcomeStubComponent);
  });
});
