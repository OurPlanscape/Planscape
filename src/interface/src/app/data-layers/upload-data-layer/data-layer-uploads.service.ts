import { inject, Injectable } from '@angular/core';
import { BehaviorSubject, fromEvent, Subscription, timer } from 'rxjs';
import { WebSocketService } from '@services';
import { WorkspaceDataLayersService } from '@services/workspace-data-layers.service';
import {
  DATALAYER_STATUS_EVENT,
  DataLayerUploadPayload,
  WorkspaceDataLayer,
} from '@types';

export type DataLayerUploadState = 'uploading' | 'done' | 'failed';

export interface DataLayerUpload {
  layerId: number;
  workspaceId: number;
  name: string;
  progress: number;
  state: DataLayerUploadState;
  failureReason?: string;
}

export const DONE_UPLOAD_LINGER_MS = 5000;

/** Sends data layer files in the background, so the user can keep working. */
@Injectable({ providedIn: 'root' })
export class DataLayerUploadsService {
  private workspaceDataLayersService = inject(WorkspaceDataLayersService);
  private webSocketService = inject(WebSocketService);

  private uploadsSubject = new BehaviorSubject<DataLayerUpload[]>([]);
  readonly uploads$ = this.uploadsSubject.asObservable();

  private requests = new Map<number, Subscription>();
  // The file is sent, but the layer stays PENDING until the server picks it up
  private sent = new Set<number>();

  constructor() {
    fromEvent<BeforeUnloadEvent>(window, 'beforeunload').subscribe((event) =>
      this.warnBeforeLeaving(event)
    );
    fromEvent(window, 'pagehide').subscribe(() => this.discardOnLeave());
    // Small files can fail processing while their row still shows
    this.webSocketService
      .on<DataLayerUploadPayload>(DATALAYER_STATUS_EVENT)
      .subscribe((event) => {
        const layerId = event.object?.id;
        if (event.data?.status === 'FAILED' && layerId !== undefined) {
          this.update(layerId, {
            state: 'failed',
            failureReason: event.data.failure_reason ?? undefined,
          });
        }
      });
  }

  get isUploading() {
    return this.requests.size > 0;
  }

  isSending(layerId: number) {
    return this.requests.has(layerId);
  }

  /** Whether this tab is sending, or has sent, the layer's file. */
  has(layerId: number) {
    return this.requests.has(layerId) || this.sent.has(layerId);
  }

  start(
    workspaceId: number,
    layer: WorkspaceDataLayer,
    uploadUrl: string,
    file: File
  ) {
    const layerId = layer.id;
    this.uploadsSubject.next([
      ...this.uploadsSubject.value,
      {
        layerId,
        workspaceId,
        name: layer.name,
        progress: 0,
        state: 'uploading',
      },
    ]);
    const request = this.workspaceDataLayersService
      .uploadFile(uploadUrl, file)
      .subscribe({
        next: (progress) => this.update(layerId, { progress }),
        error: () => {
          this.requests.delete(layerId);
          this.discard(workspaceId, layerId);
          this.update(layerId, { state: 'failed' });
        },
        complete: () => {
          this.requests.delete(layerId);
          this.sent.add(layerId);
          this.update(layerId, { progress: 1, state: 'done' });
          timer(DONE_UPLOAD_LINGER_MS).subscribe(() => {
            if (this.find(layerId)?.state === 'done') {
              this.remove(layerId);
            }
          });
        },
      });
    if (!request.closed) {
      this.requests.set(layerId, request);
    }
  }

  cancel(layerId: number) {
    const request = this.requests.get(layerId);
    const upload = this.find(layerId);
    if (!request || !upload) {
      return;
    }
    request.unsubscribe();
    this.requests.delete(layerId);
    this.discard(upload.workspaceId, layerId);
    this.remove(layerId);
  }

  dismiss(layerId: number) {
    if (!this.requests.has(layerId)) {
      this.remove(layerId);
    }
  }

  warnBeforeLeaving(event: BeforeUnloadEvent) {
    if (this.isUploading) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  // The page is going away, so a regular request would be aborted with it
  discardOnLeave() {
    this.requests.forEach((request, layerId) => {
      request.unsubscribe();
      const upload = this.find(layerId);
      if (upload) {
        this.workspaceDataLayersService.discardOnUnload(
          upload.workspaceId,
          layerId
        );
      }
    });
    this.requests.clear();
  }

  // Without this the PENDING layer would hold on to its name until it expires
  private discard(workspaceId: number, layerId: number) {
    this.workspaceDataLayersService
      .deleteDataLayer(workspaceId, layerId)
      .subscribe({ error: () => undefined });
  }

  private find(layerId: number) {
    return this.uploadsSubject.value.find((u) => u.layerId === layerId);
  }

  private update(layerId: number, changes: Partial<DataLayerUpload>) {
    this.uploadsSubject.next(
      this.uploadsSubject.value.map((upload) =>
        upload.layerId === layerId ? { ...upload, ...changes } : upload
      )
    );
  }

  private remove(layerId: number) {
    this.uploadsSubject.next(
      this.uploadsSubject.value.filter((upload) => upload.layerId !== layerId)
    );
  }
}
