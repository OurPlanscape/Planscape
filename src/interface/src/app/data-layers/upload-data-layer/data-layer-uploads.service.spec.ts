import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { of, Subject } from 'rxjs';
import { WebSocketService } from '@services';
import { WorkspaceDataLayersService } from '@services/workspace-data-layers.service';
import {
  DataLayerUploadPayload,
  WorkspaceDataLayer,
  WorkspaceEvent,
} from '@types';
import {
  DataLayerUpload,
  DataLayerUploadsService,
  DONE_UPLOAD_LINGER_MS,
} from './data-layer-uploads.service';

const layer = { id: 5, name: 'Canopy cover' } as WorkspaceDataLayer;
const file = new File(['data'], 'canopy.tif', { type: 'image/tiff' });

describe('DataLayerUploadsService', () => {
  let service: DataLayerUploadsService;
  let api: jasmine.SpyObj<WorkspaceDataLayersService>;
  let progress$: Subject<number>;
  let uploads: DataLayerUpload[];
  let statusEvents$: Subject<WorkspaceEvent<DataLayerUploadPayload>>;

  beforeEach(() => {
    progress$ = new Subject();
    api = jasmine.createSpyObj('WorkspaceDataLayersService', [
      'uploadFile',
      'deleteDataLayer',
      'discardOnUnload',
    ]);
    api.uploadFile.and.returnValue(progress$);
    api.deleteDataLayer.and.returnValue(of(undefined));
    statusEvents$ = new Subject();
    TestBed.configureTestingModule({
      providers: [
        { provide: WorkspaceDataLayersService, useValue: api },
        {
          provide: WebSocketService,
          useValue: { on: () => statusEvents$ },
        },
      ],
    });
    service = TestBed.inject(DataLayerUploadsService);
    service.uploads$.subscribe((value) => (uploads = value));
  });

  afterEach(() => service.discardOnLeave());

  function start() {
    service.start(7, layer, 'https://storage.example/session', file);
  }

  it('PUTs the file and reports progress', () => {
    start();
    progress$.next(0.4);

    expect(api.uploadFile).toHaveBeenCalledWith(
      'https://storage.example/session',
      file
    );
    expect(uploads).toEqual([
      {
        layerId: 5,
        workspaceId: 7,
        name: 'Canopy cover',
        progress: 0.4,
        state: 'uploading',
      },
    ]);
    expect(service.has(5)).toBeTrue();
    expect(service.isSending(5)).toBeTrue();
    expect(service.isUploading).toBeTrue();
  });

  it('marks the upload done, then clears it', fakeAsync(() => {
    start();
    progress$.complete();

    expect(uploads[0].state).toBe('done');
    expect(service.isSending(5)).toBeFalse();
    expect(service.isUploading).toBeFalse();

    tick(DONE_UPLOAD_LINGER_MS);
    expect(uploads).toEqual([]);
  }));

  it('keeps the layer tracked after the file is sent, while the server picks it up', fakeAsync(() => {
    start();
    progress$.complete();
    tick(DONE_UPLOAD_LINGER_MS);

    expect(service.has(5)).toBeTrue();
  }));

  it('shows the processing failure on a finished upload, and keeps it', fakeAsync(() => {
    start();
    progress$.complete();
    statusEvents$.next({
      type: 'datasets.datalayer.status_changed',
      object: { kind: 'datalayer', id: 5 },
      data: {
        name: 'Canopy cover',
        status: 'FAILED',
        failure_reason: 'The file is not a readable GeoTIFF.',
        created_by: 1,
      },
    });
    tick(DONE_UPLOAD_LINGER_MS);

    expect(uploads).toEqual([
      jasmine.objectContaining({
        state: 'failed',
        failureReason: 'The file is not a readable GeoTIFF.',
      }),
    ]);
  }));

  it('discards the pending layer when the PUT fails', () => {
    start();
    progress$.error(new Error('offline'));

    expect(api.deleteDataLayer).toHaveBeenCalledWith(7, 5);
    expect(uploads[0].state).toBe('failed');
    expect(service.has(5)).toBeFalse();

    service.dismiss(5);
    expect(uploads).toEqual([]);
  });

  it('stops the PUT and discards the layer when cancelled', () => {
    start();
    service.cancel(5);

    expect(progress$.observed).toBeFalse();
    expect(api.deleteDataLayer).toHaveBeenCalledWith(7, 5);
    expect(uploads).toEqual([]);
  });

  it('does not dismiss an upload still in progress', () => {
    start();
    service.dismiss(5);

    expect(uploads.length).toBe(1);
  });

  describe('leaving the page', () => {
    // a real beforeunload trips Karma's full-page-reload check
    const beforeUnload = () => {
      const event = new Event('beforeunload', {
        cancelable: true,
      }) as BeforeUnloadEvent;
      service.warnBeforeLeaving(event);
      return event;
    };

    it('asks the browser to confirm while uploading', () => {
      start();

      expect(beforeUnload().defaultPrevented).toBeTrue();
    });

    it('lets the page go when nothing is uploading', () => {
      expect(beforeUnload().defaultPrevented).toBeFalse();
    });

    it('discards pending layers with a request that outlives the page', () => {
      start();
      service.discardOnLeave();

      expect(api.discardOnUnload).toHaveBeenCalledWith(7, 5);
      expect(progress$.observed).toBeFalse();
      expect(service.has(5)).toBeFalse();
    });
  });
});
