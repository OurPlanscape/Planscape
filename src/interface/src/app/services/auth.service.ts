import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import {
  ActivatedRouteSnapshot,
  CanMatchFn,
  Router,
  RouterStateSnapshot,
} from '@angular/router';
import { CookieService } from 'ngx-cookie-service';
import { SNACK_NOTICE_CONFIG } from '@shared';
import {
  BehaviorSubject,
  catchError,
  concatMap,
  EMPTY,
  filter,
  map,
  Observable,
  of,
  switchMap,
  take,
  tap,
  throwError,
} from 'rxjs';
import { User } from '@types';
import { RedirectService } from './redirect.service';
import { environment } from '@env/environment';
import { MatSnackBar } from '@angular/material/snack-bar';
import {
  ExploreStorageService,
  HomeParametersStorageService,
  LoginRedirectStorageService,
  MultiMapsStorageService,
} from './local-storage.service';
import * as Sentry from '@sentry/browser';

interface LogoutResponse {
  detail: string;
}

export interface PasswordResetToken {
  userId: string;
  token: string;
}

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private http = inject(HttpClient);
  private cookieService = inject(CookieService);
  private snackbar = inject(MatSnackBar);
  private redirectService = inject(RedirectService);
  private loginRedirectStorageService = inject(LoginRedirectStorageService);
  private homeParametersStorageService = inject(HomeParametersStorageService);
  private multiMapsStorageService = inject(MultiMapsStorageService);
  private exploreStorageService = inject(ExploreStorageService);

  private readonly authTokenKey = 'my-app-auth';
  private readonly authTokenRefreshKey = 'my-refresh-token';
  loggedInStatus$ = new BehaviorSubject<boolean | null>(null);
  isLoggedIn$: Observable<boolean | null> = this.loggedInStatus$;
  loggedInUser$ = new BehaviorSubject<User | null | undefined>(undefined);

  private readonly API_ROOT = environment.backend_endpoint + '/dj-rest-auth/';

  currentUser() {
    return this.loggedInUser$.value;
  }

  refreshTokenIsSet(): boolean {
    return document.cookie
      .split(';')
      .some((cookie) => cookie.trim().startsWith(this.authTokenRefreshKey));
  }

  login(email: string, password: string) {
    return this.http
      .post(
        this.API_ROOT.concat('login/'),
        { email, password },
        { withCredentials: true }
      )
      .pipe(
        map((response) => {
          const redirectUrl = this.redirectService.shouldRedirect(email);
          // remove redirect
          this.redirectService.removeRedirect();
          return redirectUrl || 'home';
        }),
        tap((_) => {
          this.loggedInStatus$.next(true);
          this.getLoggedInUser()
            .pipe(take(1))
            .subscribe((user) => {
              this.loggedInUser$.next(user);
            });
        })
      );
  }

  signup(
    email: string,
    password1: string,
    password2: string,
    firstName: string,
    lastName: string
  ) {
    return this.http
      .post(this.API_ROOT.concat('registration/'), {
        password1,
        password2,
        email,
        first_name: firstName,
        last_name: lastName,
      })
      .pipe(
        tap(() => {
          const redirect = this.redirectService.shouldRedirect(email);
          if (redirect) {
            // associate the redirect with the newly created user
            this.redirectService.setRedirect(redirect, email);
          }
        })
      );
  }

  resendValidationEmail(email: string) {
    return this.http.post(this.API_ROOT.concat('registration/resend-email/'), {
      email,
    });
  }

  logout() {
    return this.http
      .get<LogoutResponse>(this.API_ROOT.concat('logout/'), {
        withCredentials: true,
      })
      .pipe(
        tap((response) => {
          this.loggedInStatus$.next(false);
          this.loggedInUser$.next(null);
          this.clearLocalStorage();
          this.snackbar.open(response.detail, 'Dismiss', SNACK_NOTICE_CONFIG);
        })
      );
  }

  private clearLocalStorage() {
    this.loginRedirectStorageService.removeItem();
    this.homeParametersStorageService.removeItem();
    this.multiMapsStorageService.removeItem();
    this.exploreStorageService.removeItem();
  }

  validateAccount(token: string): Observable<boolean> {
    return this.http
      .post(this.API_ROOT.concat('registration/account-confirm-email/'), {
        key: token,
      })
      .pipe(
        map((_) => true),
        catchError((error: Error) => {
          return of(false);
        })
      );
  }

  refreshToken() {
    const token = this.cookieService.get(this.authTokenRefreshKey);
    if (!token) {
      this.loggedInStatus$.next(false);
      // No refresh token means logged out — resolve the user to null (not the
      // initial `undefined`) so views waiting on a known auth state can render.
      this.loggedInUser$.next(null);
      return EMPTY;
    }
    return this.http
      .post(
        this.API_ROOT.concat('token/refresh/'),
        { refresh: token },
        { withCredentials: true }
      )
      .pipe(
        tap((response: any) => {
          this.loggedInStatus$.next(!!response.access);
        }),
        catchError((err: HttpErrorResponse) => {
          this.loggedInStatus$.next(false);
          this.loggedInUser$.next(null);
          // 400/401 are expected when the session/token is expired — not a real error.
          // Dont propagate this error to the user
          if (err.status === 400 || err.status === 401) {
            // but notify sentry
            Sentry.captureException(err);
            return EMPTY;
          }
          return throwError(() => err);
        })
      );
  }

  /** Fetch the currently logged in user from the backend. */
  refreshLoggedInUser(): Observable<User> {
    // Must refresh the auth cookie to retrieve user
    return this.refreshToken().pipe(
      concatMap((_) => {
        return this.getLoggedInUser();
      })
    );
  }

  getAuthCookie() {
    return this.cookieService.get(this.authTokenKey);
  }

  /**
   * removes the cookies for tokens
   */
  removeCookie() {
    this.cookieService.delete(this.authTokenRefreshKey);
    this.cookieService.delete(this.authTokenKey);
  }

  public getLoggedInUser(): Observable<User> {
    return this.http
      .get(this.API_ROOT.concat('user/'), { withCredentials: true })
      .pipe(
        map((response: any) => {
          const user: User = {
            email: response.email,
            username: response.username,
            firstName: response.first_name,
            lastName: response.last_name,
            id: response.pk,
          };
          this.loggedInUser$.next(user);
          return user;
        })
      );
  }

  changePassword(
    currentPassword: string,
    newPassword1: string,
    newPassword2: string
  ): Observable<any> {
    return this.http.post(
      this.API_ROOT.concat('password/change/'),
      {
        old_password: currentPassword,
        new_password1: newPassword1,
        new_password2: newPassword2,
      },
      {
        withCredentials: true,
      }
    );
  }

  sendPasswordResetEmail(email: string): Observable<any> {
    return this.http.post(
      this.API_ROOT.concat('password/reset/'),
      {
        email: email,
      },
      {
        withCredentials: true,
      }
    );
  }

  resetPassword(
    userId: string,
    token: string,
    password1: string,
    password2: string
  ): Observable<boolean> {
    return this.http
      .post(
        this.API_ROOT.concat('password/reset/confirm/'),
        {
          uid: userId,
          token: token,
          new_password1: password1,
          new_password2: password2,
        },
        {
          withCredentials: true,
        }
      )
      .pipe(
        map((response: any) => {
          return response.success;
        })
      );
  }

  /** Gets a user given the id. */
  getUser(userId: number): Observable<User> {
    const url = environment.backend_endpoint.concat(
      `/users/get_user_by_id/?id=${userId}`
    );
    return this.http
      .get(url, {
        withCredentials: true,
      })
      .pipe(
        take(1),
        map((response: any) => {
          const user: User = {
            email: response.email,
            username: response.username,
            firstName: response.first_name,
            lastName: response.last_name,
          };
          return user;
        })
      );
  }

  updateUserInfo(newUser: Partial<User>): Observable<User> {
    return this.http
      .patch(
        this.API_ROOT.concat('user'),
        {
          first_name: newUser.firstName,
          last_name: newUser.lastName,
        },
        {
          withCredentials: true,
        }
      )
      .pipe(
        map((response: any) => {
          const user: User = {
            email: response.email,
            username: response.username,
            firstName: response.first_name,
            lastName: response.last_name,
            id: response.pk,
          };
          this.loggedInUser$.next(user);
          return user;
        })
      );
  }

  /**
   * "Deletes" user from backend. The behavior of this command is to disable the user account,
   *  not fully delete it, so data can be restored later if necessary.
   */
  deactivateUser(user: User, password: string): Observable<boolean> {
    return this.http
      .post(
        environment.backend_endpoint.concat('/users/deactivate/'),
        {
          password: password,
          email: user.email,
        },
        {
          withCredentials: true,
        }
      )
      .pipe(
        take(1),
        map((result: any) => {
          this.loggedInStatus$.next(false);
          this.loggedInUser$.next(null);
          return result.deleted;
        })
      );
  }

  validatePasswordResetToken(tokenDetails: PasswordResetToken) {
    return this.http.get(
      this.API_ROOT.concat(
        'password/reset/',
        tokenDetails.userId,
        '/',
        tokenDetails.token
      )
    );
  }
}

/** An AuthGuard used to prevent access to pages that require sign-in. If the user is not signed
 *  in, redirect to the sign-in page.
 */
@Injectable({
  providedIn: 'root',
})
export class AuthGuard {
  private authService = inject(AuthService);
  private router = inject(Router);
  private redirectService = inject(RedirectService);

  canActivate(
    route?: ActivatedRouteSnapshot,
    state?: RouterStateSnapshot
  ): Observable<boolean> {
    return this.authService.isLoggedIn$.pipe(
      switchMap((loggedIn) => {
        if (loggedIn) {
          return of(true);
        }
        return this.authService.getLoggedInUser().pipe(map(() => true));
      }),
      catchError((_) => {
        if (state) {
          this.redirectService.setRedirect(state.url);
        }
        this.router.navigate(['login']);
        return of(false);
      })
    );
  }
}

/**
 * Guards to pick between routes that share the same path, based on whether the
 * user is signed in. Unlike `AuthGuard`, not matching here doesn't redirect to
 * login: the router just skips this route config and tries the next one.
 *
 * They wait for the first known (non null) value of `isLoggedIn$`, since the
 * app resolves the logged in user asynchronously on startup.
 */
const matchLoggedInStatus =
  (expected: boolean): CanMatchFn =>
  () =>
    inject(AuthService).isLoggedIn$.pipe(
      filter((loggedIn): loggedIn is boolean => loggedIn !== null),
      take(1),
      map((loggedIn) => loggedIn === expected)
    );

export const loggedInMatchGuard = matchLoggedInStatus(true);
export const loggedOutMatchGuard = matchLoggedInStatus(false);
