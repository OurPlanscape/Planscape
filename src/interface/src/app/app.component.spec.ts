import { BehaviorSubject, of } from 'rxjs';
import { AuthService, WebSocketService } from '@services';
import { User } from '@types';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { AppComponent } from './app.component';
import { FeaturesModule } from '@features/features.module';
import { MockComponent, MockProvider } from 'ng-mocks';
import { TopBarComponent } from '@shared/top-bar/top-bar.component';
import { DataLayerUploadsTrayComponent } from '@app/data-layers/data-layer-uploads-tray/data-layer-uploads-tray.component';
import { PlanDeletedListenerService } from '@plan/plan-deleted-listener.service';
import { WorkspaceDeletedListenerService } from '@app/workspaces/workspace-deleted-listener.service';
import { DataLayerUploadListenerService } from '@app/workspaces/data-layer-upload-listener.service';
import { WorkspaceState } from '@app/workspaces/workspace.state';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('AppComponent', () => {
  let component: AppComponent;
  let fixture: ComponentFixture<AppComponent>;
  let isLoggedIn$: BehaviorSubject<boolean | null>;
  let currentWorkspaceId$: BehaviorSubject<number | null>;
  let loggedInUser$: BehaviorSubject<User | null | undefined>;
  let connect: jasmine.Spy;
  let disconnect: jasmine.Spy;

  beforeEach(async () => {
    isLoggedIn$ = new BehaviorSubject<boolean | null>(null);
    currentWorkspaceId$ = new BehaviorSubject<number | null>(null);
    loggedInUser$ = new BehaviorSubject<User | null | undefined>({
      id: 1,
      username: 'username',
    } as User);
    const fakeAuthService = jasmine.createSpyObj<AuthService>(
      'AuthService',
      { refreshLoggedInUser: of({ username: 'username' }) },
      { isLoggedIn$, loggedInUser$ }
    );
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule, FeaturesModule, AppComponent],
      providers: [
        { provide: AuthService, useValue: fakeAuthService },
        MockProvider(WebSocketService),
        MockProvider(WorkspaceState, { currentWorkspaceId$ }),
        MockProvider(WorkspaceDeletedListenerService),
        MockProvider(PlanDeletedListenerService),
        MockProvider(DataLayerUploadListenerService),
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    })
      .overrideComponent(AppComponent, {
        remove: { imports: [TopBarComponent, DataLayerUploadsTrayComponent] },
        add: {
          imports: [
            MockComponent(TopBarComponent),
            MockComponent(DataLayerUploadsTrayComponent),
          ],
        },
      })
      .compileComponents();

    spyOn(TestBed.inject(WorkspaceDeletedListenerService), 'start');
    spyOn(TestBed.inject(PlanDeletedListenerService), 'start');
    spyOn(TestBed.inject(DataLayerUploadListenerService), 'start');
    connect = spyOn(TestBed.inject(WebSocketService), 'connect');
    disconnect = spyOn(TestBed.inject(WebSocketService), 'disconnect');

    fixture = TestBed.createComponent(AppComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create the app', () => {
    expect(component).toBeTruthy();
  });

  describe('ngOnInit', () => {
    it('should refresh user token', () => {
      const authServiceStub: AuthService =
        fixture.debugElement.injector.get(AuthService);
      expect(authServiceStub.refreshLoggedInUser).toHaveBeenCalled();
    });

    it('opens the connection of the workspace we walk into', () => {
      expect(connect).not.toHaveBeenCalled();

      currentWorkspaceId$.next(5);

      expect(connect).toHaveBeenCalledWith(5);
    });

    it('closes it on the way out of the workspace', () => {
      currentWorkspaceId$.next(5);

      currentWorkspaceId$.next(null);

      expect(disconnect).toHaveBeenCalled();
    });

    it('waits for the session before opening it', () => {
      loggedInUser$.next(undefined);
      connect.calls.reset();

      currentWorkspaceId$.next(5);
      expect(connect).not.toHaveBeenCalled();

      loggedInUser$.next({ id: 1, username: 'username' } as User);
      expect(connect).toHaveBeenCalledWith(5);
    });

    it('closes it on logout', () => {
      currentWorkspaceId$.next(5);
      disconnect.calls.reset();
      connect.calls.reset();

      loggedInUser$.next(null);

      expect(disconnect).toHaveBeenCalled();
      expect(connect).not.toHaveBeenCalled();
    });

    it('opens it again for the next user of the same workspace', () => {
      currentWorkspaceId$.next(5);
      loggedInUser$.next(null);
      connect.calls.reset();

      loggedInUser$.next({ id: 2, username: 'other' } as User);

      expect(connect).toHaveBeenCalledWith(5);
    });

    it('leaves it alone when the same user is emitted again', () => {
      currentWorkspaceId$.next(5);
      disconnect.calls.reset();
      connect.calls.reset();

      loggedInUser$.next({ id: 1, username: 'renamed' } as User);

      expect(disconnect).not.toHaveBeenCalled();
      expect(connect).not.toHaveBeenCalled();
    });

    it('starts listening for deleted plans', () => {
      expect(
        TestBed.inject(PlanDeletedListenerService).start
      ).toHaveBeenCalled();
    });

    it('starts listening for deleted workspaces', () => {
      expect(
        TestBed.inject(WorkspaceDeletedListenerService).start
      ).toHaveBeenCalled();
    });

    it('starts listening for finished uploads', () => {
      expect(
        TestBed.inject(DataLayerUploadListenerService).start
      ).toHaveBeenCalled();
    });
  });
});
