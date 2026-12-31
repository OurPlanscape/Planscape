import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { WorkspaceDashboardComponent } from './workspace-dashboard.component';
import { ActivatedRoute, Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { MockProvider } from 'ng-mocks';
import { WorkspaceActionsService } from '../workspace-actions.service';
import { FeatureService } from '@app/features/feature.service';
import { WebSocketService } from '@app/services';
import { EMPTY, of } from 'rxjs';
import { CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import { Workspace } from '@types';
import { WorkspaceState } from '../workspace.state';
import { PlanningAreaListComponent } from '../planning-area-list/planning-area-list.component';
import { NavBarComponent } from '@app/standalone/nav-bar/nav-bar.component';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('WorkspaceDashboardComponent', () => {
  let component: WorkspaceDashboardComponent;
  let fixture: ComponentFixture<WorkspaceDashboardComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [WorkspaceDashboardComponent, RouterTestingModule],
      providers: [
        MockProvider(WorkspaceActionsService),
        MockProvider(FeatureService),
        MockProvider(WebSocketService, { workspaceUpdates$: () => EMPTY }),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: {
                workspaceId: 1,
              },
            },
          },
        },
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(WorkspaceDashboardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('navigates to the workspace map viewer', () => {
    const router = TestBed.inject(Router);
    const navigateSpy = spyOn(router, 'navigate');

    component.handleNavigation();

    expect(navigateSpy).toHaveBeenCalledWith(['/map-viewer/workspace', 1]);
  });

  describe('workspace summary', () => {
    const workspace = {
      id: 1,
      name: "John's Project",
      creator: 'John Doe',
      created_at: '2024-12-16T12:00:00Z',
      permissions: [] as string[],
    } as Workspace;

    const render = (permissions: string[]) => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [WorkspaceDashboardComponent],
        providers: [
          MockProvider(WorkspaceActionsService),
          MockProvider(FeatureService),
          MockProvider(WorkspaceState, {
            currentWorkspace$: of({ ...workspace, permissions }),
            isWorkspaceLoading$: of(false),
            workspaceNotFound$: of(false),
          }),
          {
            provide: ActivatedRoute,
            useValue: { snapshot: { data: { workspaceId: 1 } } },
          },
        ],
      });
      TestBed.overrideComponent(WorkspaceDashboardComponent, {
        remove: { imports: [PlanningAreaListComponent, NavBarComponent] },
        add: { schemas: [CUSTOM_ELEMENTS_SCHEMA] },
      });
      fixture = TestBed.createComponent(WorkspaceDashboardComponent);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };

    it('shows the workspace details', () => {
      const el = render([]);
      expect(el.querySelector('.title')?.textContent).toContain(
        "John's Project"
      );
      expect(el.textContent).toContain('Creator: John Doe');
      expect(el.textContent).toContain('Created Date: Dec 16, 2024');
    });

    it('shares the workspace', () => {
      const el = render(['add_collaborator']);
      const share = spyOn(
        TestBed.inject(WorkspaceActionsService),
        'shareWorkspace'
      );
      el.querySelector<HTMLButtonElement>('.summary button')!.click();
      expect(share).toHaveBeenCalled();
    });

    it('hides share without permission', () => {
      const el = render([]);
      expect(el.querySelector('.summary button')).toBeNull();
    });
  });
});
