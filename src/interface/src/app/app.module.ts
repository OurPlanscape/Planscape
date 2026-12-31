import { DataLayerUploadsTrayComponent } from '@app/data-layers/data-layer-uploads-tray/data-layer-uploads-tray.component';
import { LayoutModule } from '@angular/cdk/layout';
import { CommonModule, CurrencyPipe } from '@angular/common';
import {
  HTTP_INTERCEPTORS,
  provideHttpClient,
  withInterceptorsFromDi,
  withXsrfConfiguration,
} from '@angular/common/http';
import { ErrorHandler, NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MAT_ICON_DEFAULT_OPTIONS } from '@angular/material/icon';
import { BrowserModule } from '@angular/platform-browser';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';
import { RouterModule } from '@angular/router';
import {
  NgxGoogleAnalyticsModule,
  NgxGoogleAnalyticsRouterModule,
} from 'ngx-google-analytics';
import { AppRoutingModule } from './app-routing.module';
import { AppComponent } from './app.component';
import { ButtonComponent, OverlayLoaderComponent } from '@styleguide';
import { ChipInputComponent } from '@styleguide/chip-input/chip-input.component';

import { FeaturesModule } from '@features/features.module';
import { JwtInterceptor, WINDOW_PROVIDERS } from '@services';

import { NgxMaskModule } from 'ngx-mask';

import { SharedModule } from '@shared';
import { environment } from '@env/environment';
import { DeleteDialogComponent } from '@standalone/delete-dialog/delete-dialog.component';

import { MatDialogModule } from '@angular/material/dialog';
import { MatSnackBarModule } from '@angular/material/snack-bar';
import * as Sentry from '@sentry/angular';
import { LoggingHttpInterceptor } from '@services/logging-http.interceptor';

@NgModule({
  bootstrap: [AppComponent],
  imports: [
    AppRoutingModule,
    BrowserAnimationsModule,
    BrowserModule,
    CommonModule,
    FeaturesModule,
    FormsModule,
    LayoutModule,
    NgxGoogleAnalyticsModule.forRoot(environment.google_analytics_id),
    NgxGoogleAnalyticsRouterModule,
    RouterModule,
    SharedModule,
    ReactiveFormsModule,
    MatDialogModule,
    MatSnackBarModule,
    NgxMaskModule.forRoot(),
    ButtonComponent,
    DeleteDialogComponent,
    OverlayLoaderComponent,
    ChipInputComponent,
    DataLayerUploadsTrayComponent,
    AppComponent,
  ],
  providers: [
    {
      provide: MAT_ICON_DEFAULT_OPTIONS,
      useValue: { fontSet: 'material-symbols-outlined' },
    },
    WINDOW_PROVIDERS,
    CurrencyPipe,
    {
      provide: HTTP_INTERCEPTORS,
      useClass: LoggingHttpInterceptor,
      multi: true,
    },
    {
      provide: HTTP_INTERCEPTORS,
      useClass: JwtInterceptor,
      multi: true,
    },
    {
      provide: ErrorHandler,
      useValue: Sentry.createErrorHandler(),
    },
    provideHttpClient(
      withInterceptorsFromDi(),
      withXsrfConfiguration({
        cookieName: 'csrftoken',
        headerName: 'X-CSRFTOKEN',
      })
    ),
  ],
})
export class AppModule {}
