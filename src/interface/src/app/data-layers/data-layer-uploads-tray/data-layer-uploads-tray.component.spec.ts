import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { BehaviorSubject, Subject } from 'rxjs';
import {
  DataLayerUpload,
  DataLayerUploadsService,
} from '../upload-data-layer/data-layer-uploads.service';
import { DataLayerUploadsTrayComponent } from './data-layer-uploads-tray.component';

function upload(changes: Partial<DataLayerUpload> = {}): DataLayerUpload {
  return {
    layerId: 5,
    workspaceId: 7,
    name: 'Canopy cover',
    progress: 0.4,
    state: 'uploading',
    ...changes,
  };
}

describe('DataLayerUploadsTrayComponent', () => {
  let fixture: ComponentFixture<DataLayerUploadsTrayComponent>;
  let uploads$: BehaviorSubject<DataLayerUpload[]>;
  let uploadsService: jasmine.SpyObj<DataLayerUploadsService>;
  let confirmed$: Subject<boolean>;

  beforeEach(async () => {
    uploads$ = new BehaviorSubject<DataLayerUpload[]>([]);
    confirmed$ = new Subject();
    uploadsService = jasmine.createSpyObj(
      'DataLayerUploadsService',
      ['cancel', 'dismiss'],
      { uploads$ }
    );
    const dialog = jasmine.createSpyObj('MatDialog', ['open']);
    dialog.open.and.returnValue({ afterClosed: () => confirmed$ });

    await TestBed.configureTestingModule({
      imports: [DataLayerUploadsTrayComponent],
      providers: [
        { provide: DataLayerUploadsService, useValue: uploadsService },
      ],
    })
      .overrideProvider(MatDialog, { useValue: dialog })
      .compileComponents();

    fixture = TestBed.createComponent(DataLayerUploadsTrayComponent);
    fixture.detectChanges();
  });

  const el = (): HTMLElement => fixture.nativeElement;
  const show = (value: DataLayerUpload[]) => {
    uploads$.next(value);
    fixture.detectChanges();
  };

  it('is hidden with no uploads', () => {
    expect(el().querySelector('.tray')).toBeNull();
  });

  it('shows each upload with its progress', () => {
    show([upload(), upload({ layerId: 6, name: 'Fire risk', progress: 0.1 })]);

    expect(el().textContent).toContain('Uploading 2 layers');
    expect(el().textContent).toContain('Canopy cover');
    expect(el().textContent).toContain('40%');
    expect(el().querySelectorAll('[role="progressbar"]').length).toBe(2);
  });

  it('cancels an upload once the user confirms', () => {
    show([upload()]);
    el().querySelector<HTMLButtonElement>('.item .action')!.click();

    expect(uploadsService.cancel).not.toHaveBeenCalled();
    confirmed$.next(true);
    expect(uploadsService.cancel).toHaveBeenCalledWith(5);
  });

  it('keeps uploading when the user declines', () => {
    show([upload()]);
    el().querySelector<HTMLButtonElement>('.item .action')!.click();
    confirmed$.next(false);

    expect(uploadsService.cancel).not.toHaveBeenCalled();
  });

  it('explains a failure and lets the user dismiss it', () => {
    show([upload({ state: 'failed' })]);

    expect(el().textContent).toContain('upload failed');
    el().querySelector<HTMLButtonElement>('.item .action')!.click();
    expect(uploadsService.dismiss).toHaveBeenCalledWith(5);
  });

  it('shows why processing failed, with an error icon', () => {
    show([
      upload({
        state: 'failed',
        failureReason: 'The file is not a readable GeoTIFF.',
      }),
    ]);

    expect(el().querySelector('.failed-icon')).not.toBeNull();
    expect(el().textContent).toContain('not a readable GeoTIFF');
  });

  it('shows a processing upload with no actions', () => {
    show([upload({ state: 'processing', progress: 1 })]);

    expect(el().textContent).toContain('Processing 1 layer');
    expect(el().querySelector('.status')!.textContent).toContain('Processing');
    expect(el().querySelector('[role="progressbar"]')).toBeNull();
    expect(el().querySelector('.item .action')).toBeNull();
  });

  it('collapses to the header', () => {
    show([upload({ state: 'failed' })]);
    expect(el().textContent).toContain('Uploads finished');

    el().querySelector<HTMLButtonElement>('.toggle')!.click();
    fixture.detectChanges();

    expect(el().querySelector('.list')).toBeNull();
  });
});
