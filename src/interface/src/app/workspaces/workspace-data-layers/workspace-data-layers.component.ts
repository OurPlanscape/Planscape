import { Component, ElementRef, inject, OnInit } from '@angular/core';
import { AsyncPipe, DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  BehaviorSubject,
  catchError,
  combineLatest,
  filter,
  map,
  merge,
  of,
  startWith,
  Subject,
  switchMap,
  tap,
} from 'rxjs';
import {
  ButtonComponent,
  EmptyStateComponent,
  OverlayLoaderComponent,
  PaginatorComponent,
  StatusChipComponent,
} from '@styleguide';
import { StatusChipStatus } from '@styleguide/status-chip/status-chip.component';
import { NavBarComponent } from '@app/standalone/nav-bar/nav-bar.component';
import { ResourceUnavailableComponent } from '@app/shared/resource-unavailable/resource-unavailable.component';
import { DeleteDialogComponent } from '@standalone/delete-dialog/delete-dialog.component';
import { BreadcrumbService } from '@app/services/breadcrumb.service';
import { AuthService, WebSocketService } from '@app/services';
import { WorkspaceDataLayersService } from '@services/workspace-data-layers.service';
import { FeatureService } from '@features/feature.service';
import { SNACK_BOTTOM_NOTICE_CONFIG, SNACK_ERROR_CONFIG } from '@shared';
import {
  DATALAYER_UPLOAD_EVENTS,
  Workspace,
  WorkspaceDataLayer,
  WorkspaceDataLayerStatus,
} from '@types';
import {
  UploadDataLayerComponent,
  UploadDataLayerData,
} from '@data-layers/upload-data-layer/upload-data-layer.component';
import { DataLayerUploadsService } from '@app/data-layers/upload-data-layer/data-layer-uploads.service';
import { WorkspaceState } from '../workspace.state';
import { canManageDataLayers } from '../data-layer-access';
import { WorkspaceStore } from '@app/workspaces/workspace.store';

export const DATA_LAYERS_PAGE_SIZE = 20;

const STATUS_CHIPS: Record<
  WorkspaceDataLayerStatus,
  { status: StatusChipStatus; label: string }
> = {
  PENDING: { status: 'running', label: 'Processing' },
  PROCESSING: { status: 'running', label: 'Processing' },
  READY: { status: 'success', label: 'Ready' },
  FAILED: { status: 'failed', label: 'Failed' },
};

const UPLOADING_CHIP = {
  status: 'running' as StatusChipStatus,
  label: 'Uploading',
};

const INTERRUPTED_CHIP = {
  status: 'failed' as StatusChipStatus,
  label: 'Upload interrupted',
};

@Component({
  selector: 'app-workspace-data-layers',
  imports: [
    AsyncPipe,
    DatePipe,
    RouterLink,
    MatDialogModule,
    MatIconModule,
    MatMenuModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatTooltipModule,
    ButtonComponent,
    EmptyStateComponent,
    OverlayLoaderComponent,
    PaginatorComponent,
    StatusChipComponent,
    NavBarComponent,
    ResourceUnavailableComponent,
  ],
  templateUrl: './workspace-data-layers.component.html',
  styleUrl: './workspace-data-layers.component.scss',
})
export class WorkspaceDataLayersComponent implements OnInit {
  private route = inject(ActivatedRoute);
  private dialog = inject(MatDialog);
  private snackBar = inject(MatSnackBar);
  private breadcrumbService = inject(BreadcrumbService);
  private webSocketService = inject(WebSocketService);
  private workspaceState = inject(WorkspaceState);
  private featureService = inject(FeatureService);
  private workspaceDataLayersService = inject(WorkspaceDataLayersService);
  private authService = inject(AuthService);
  private activeUploads = inject(DataLayerUploadsService);
  private workspaceStore = inject(WorkspaceStore);
  private host: HTMLElement = inject(ElementRef).nativeElement;

  readonly pageSize = DATA_LAYERS_PAGE_SIZE;
  readonly formatFileSize = formatFileSize;
  readonly workspaceId: number = this.route.snapshot.data['workspaceId'];

  currentWorkspace$ = this.workspaceState.currentWorkspace$;
  isWorkspaceLoading$ = this.workspaceState.isWorkspaceLoading$;
  workspaceNotFound$ = this.workspaceState.workspaceNotFound$;

  page$ = new BehaviorSubject(1);
  loadFailed = false;
  pageLoading = false;
  private reload$ = new Subject<void>();

  dataLayers$ = combineLatest([
    this.page$,
    merge(
      of(null),
      this.reload$,
      this.webSocketService.workspaceUpdates$(DATALAYER_UPLOAD_EVENTS)
    ),
  ]).pipe(
    switchMap(([page]) => {
      const cached = this.workspaceStore.dataLayerPage(this.workspaceId, page);
      const fetched$ = this.workspaceDataLayersService
        .listDataLayers(
          this.workspaceId,
          this.pageSize,
          (page - 1) * this.pageSize
        )
        .pipe(
          tap((result) => {
            this.workspaceStore.setDataLayerPage(
              this.workspaceId,
              page,
              result
            );
            this.loadFailed = false;
            this.pageLoading = false;
          }),
          catchError(() => {
            this.loadFailed = true;
            this.pageLoading = false;
            return of(null);
          })
        );
      return cached ? fetched$.pipe(startWith(cached)) : fetched$;
    }),
    filter((result) => {
      // deleting the last row of a page leaves nothing to show on it
      const page = this.page$.value;
      if (result && result.results.length === 0 && page > 1) {
        this.pageLoading = true;
        this.page$.next(page - 1);
        return false;
      }
      return true;
    }),
    map((result) =>
      result
        ? {
            count: result.count,
            pageCount: Math.ceil(result.count / this.pageSize),
            layers: result.results,
          }
        : null
    )
  );

  ngOnInit() {
    this.breadcrumbService.updateBreadCrumb({
      label: 'Map Viewer',
      backUrl: `/map-viewer/workspace/${this.workspaceId}`,
    });
  }

  canManage(workspace: Workspace) {
    return canManageDataLayers(workspace, this.featureService);
  }

  statusChip(layer: WorkspaceDataLayer) {
    if (layer.status === 'PENDING' && this.activeUploads.isSending(layer.id)) {
      return UPLOADING_CHIP;
    }
    return this.isInterrupted(layer)
      ? INTERRUPTED_CHIP
      : STATUS_CHIPS[layer.status];
  }

  canDiscard(layer: WorkspaceDataLayer) {
    return layer.status === 'FAILED' || this.isInterrupted(layer);
  }

  // Your own upload that this tab isn't sending was left behind by a reload
  // or a closed tab. Someone else's could still be uploading.
  private isInterrupted(layer: WorkspaceDataLayer) {
    return (
      layer.status === 'PENDING' &&
      layer.created_by === this.authService.currentUser()?.id &&
      !this.activeUploads.has(layer.id)
    );
  }

  retry() {
    this.loadFailed = false;
    this.reload$.next();
  }

  goToPage(page: number) {
    this.pageLoading = !this.workspaceStore.dataLayerPage(
      this.workspaceId,
      page
    );
    this.host.querySelector('.scroll-area')?.scrollTo({ top: 0 });
    this.page$.next(page);
  }

  upload() {
    this.dialog
      .open<UploadDataLayerComponent, UploadDataLayerData, WorkspaceDataLayer>(
        UploadDataLayerComponent,
        {
          data: { workspaceId: this.workspaceId },
        }
      )
      .afterClosed()
      .pipe(filter((layer) => !!layer))
      .subscribe(() => {
        this.pageLoading = true;
        this.page$.next(1);
        this.reload$.next();
      });
  }

  delete(layer: WorkspaceDataLayer) {
    this.dialog
      .open(DeleteDialogComponent, {
        data: {
          title: `Delete "${layer.name}"?`,
          body: ` It will be hidden from your view and disabled for future use, but kept in our database. Existing scenarios and analyses using this layer will still display it in their configuration.`,
        },
      })
      .afterClosed()
      .pipe(
        filter((confirmed) => !!confirmed),
        tap(() => (this.pageLoading = true)),
        switchMap(() =>
          this.workspaceDataLayersService.deleteDataLayer(
            this.workspaceId,
            layer.id
          )
        )
      )
      .subscribe({
        next: () => {
          this.reload$.next();
          this.snackBar.open(
            `"${layer.name}" deleted.`,
            'Dismiss',
            SNACK_BOTTOM_NOTICE_CONFIG
          );
        },
        error: () => {
          this.pageLoading = false;
          this.snackBar.open(
            `[Error] Unable to delete "${layer.name}".`,
            'Dismiss',
            SNACK_ERROR_CONFIG
          );
        },
      });
  }

  trackById(_: number, layer: WorkspaceDataLayer) {
    return layer.id;
  }
}

export function formatFileSize(bytes: number | null): string {
  if (bytes === null) {
    return '—';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
}
