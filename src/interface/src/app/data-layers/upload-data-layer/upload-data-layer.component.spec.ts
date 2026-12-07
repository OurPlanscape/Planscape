import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { of, Subject } from 'rxjs';
import { WorkspaceDataLayersService } from '@services/workspace-data-layers.service';
import { DataLayerUploadsService } from './data-layer-uploads.service';
import { WorkspaceDataLayer, WorkspaceDataLayerCreated } from '@types';
import {
  MAX_UPLOAD_BYTES,
  nameFromFile,
  UploadDataLayerComponent,
} from './upload-data-layer.component';

const layer = { id: 5, name: 'Canopy cover' } as WorkspaceDataLayer;

function tif(name = 'canopy_cover.tif', size?: number) {
  const file = new File(['data'], name, { type: 'image/tiff' });
  if (size !== undefined) {
    Object.defineProperty(file, 'size', { value: size });
  }
  return file;
}

describe('UploadDataLayerComponent', () => {
  let component: UploadDataLayerComponent;
  let fixture: ComponentFixture<UploadDataLayerComponent>;
  let service: jasmine.SpyObj<WorkspaceDataLayersService>;
  let uploads: jasmine.SpyObj<DataLayerUploadsService>;
  let dialogRef: jasmine.SpyObj<MatDialogRef<UploadDataLayerComponent>>;
  let created$: Subject<WorkspaceDataLayerCreated>;

  beforeEach(async () => {
    created$ = new Subject();
    service = jasmine.createSpyObj('WorkspaceDataLayersService', [
      'createUpload',
      'deleteDataLayer',
    ]);
    service.createUpload.and.returnValue(created$);
    service.deleteDataLayer.and.returnValue(of(undefined));
    uploads = jasmine.createSpyObj('DataLayerUploadsService', ['start']);
    dialogRef = jasmine.createSpyObj('MatDialogRef', ['close']);

    await TestBed.configureTestingModule({
      imports: [UploadDataLayerComponent, NoopAnimationsModule],
      providers: [
        { provide: WorkspaceDataLayersService, useValue: service },
        { provide: DataLayerUploadsService, useValue: uploads },
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: MAT_DIALOG_DATA, useValue: { workspaceId: 7 } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(UploadDataLayerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  function layerCreated() {
    created$.next({
      datalayer: layer,
      upload_to: { url: 'https://storage.example/session' },
    });
    created$.complete();
  }

  describe('picking a file', () => {
    it('suggests a name from the file name', () => {
      component.handleFile(tif('canopy_cover-2024.TIFF'));

      expect(component.form.controls.name.value).toBe('canopy cover 2024');
      expect(component.canSubmit).toBeTrue();
    });

    it('keeps a name the user typed', () => {
      component.form.controls.name.setValue('My layer');
      component.handleFile(tif());

      expect(component.form.controls.name.value).toBe('My layer');
    });

    it('replaces its own suggestion when the file changes', () => {
      component.handleFile(tif('first.tif'));
      component.handleFile(tif('second.tif'));

      expect(component.form.controls.name.value).toBe('second');
    });

    it('rejects files that are not GeoTIFFs', () => {
      component.handleFile(new File(['x'], 'area.zip'));

      expect(component.fileStatus).toBe('failed');
      expect(component.error).toContain('GeoTIFF');
      expect(component.canSubmit).toBeFalse();
    });

    it('rejects files over the size limit', () => {
      component.handleFile(tif('big.tif', MAX_UPLOAD_BYTES + 1));

      expect(component.error).toContain('2 GB');
      expect(component.canSubmit).toBeFalse();
    });

    it('needs a non-blank name', () => {
      component.handleFile(tif());
      component.form.controls.name.setValue('   ');

      expect(component.canSubmit).toBeFalse();
    });
  });

  describe('uploading', () => {
    it('creates the layer, then hands the file to the background uploads and closes', () => {
      const file = tif();
      component.handleFile(file);
      component.submit();

      expect(service.createUpload).toHaveBeenCalledWith(7, {
        name: 'canopy cover',
        original_name: 'canopy_cover.tif',
        size: file.size,
      });
      expect(component.starting).toBeTrue();
      expect(component.form.disabled).toBeTrue();

      layerCreated();

      expect(uploads.start).toHaveBeenCalledWith(
        7,
        layer,
        'https://storage.example/session',
        file
      );
      expect(dialogRef.close).toHaveBeenCalledWith(layer);
    });

    it('shows the field error when create is rejected', () => {
      component.handleFile(tif());
      component.submit();
      created$.error(
        new HttpErrorResponse({
          status: 400,
          error: { errors: { name: ['A data layer with this name exists.'] } },
        })
      );

      expect(component.error).toBe('A data layer with this name exists.');
      expect(component.starting).toBeFalse();
      expect(component.form.enabled).toBeTrue();
      expect(uploads.start).not.toHaveBeenCalled();
      expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it('explains when uploads are not available', () => {
      component.handleFile(tif());
      component.submit();
      created$.error(new HttpErrorResponse({ status: 501 }));

      expect(component.error).toContain("aren't available");
    });
  });

  describe('closing', () => {
    it('closes right away', () => {
      component.close();

      expect(dialogRef.close).toHaveBeenCalledWith();
    });

    it('discards the layer once it exists when closed while being created', () => {
      component.handleFile(tif());
      component.submit();
      component.close();

      expect(service.deleteDataLayer).not.toHaveBeenCalled();
      layerCreated();

      expect(uploads.start).not.toHaveBeenCalled();
      expect(service.deleteDataLayer).toHaveBeenCalledWith(7, layer.id);
      expect(dialogRef.close).toHaveBeenCalledOnceWith();
    });
  });

  describe('nameFromFile', () => {
    it('drops the extension and separators', () => {
      expect(nameFromFile('fire_risk-v2.tif')).toBe('fire risk v2');
    });
  });
});
