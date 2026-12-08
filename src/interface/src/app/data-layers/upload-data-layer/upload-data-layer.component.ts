import { Component, OnDestroy, inject } from '@angular/core';
import { NgIf } from '@angular/common';
import {
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import {
  MAT_DIALOG_DATA,
  MatDialogModule,
  MatDialogRef,
} from '@angular/material/dialog';
import { HttpErrorResponse } from '@angular/common/http';
import {
  FileUploadFieldComponent,
  InputDirective,
  InputFieldComponent,
  ModalComponent,
  ModalInfoComponent,
} from '@styleguide';
import {
  MimeType,
  UploadStatus,
} from '@styleguide/file-upload-field/file-upload-field.component';
import { WorkspaceDataLayersService } from '@services/workspace-data-layers.service';
import { WorkspaceDataLayer } from '@types';
import { DataLayerUploadsService } from './data-layer-uploads.service';

export interface UploadDataLayerData {
  workspaceId: number;
}

export const MAX_UPLOAD_BYTES = 2 * 1024 ** 3;

const SUPPORTED_TYPES: MimeType[] = [
  { mime: 'image/tiff', suffix: 'tif' },
  { mime: 'image/tiff', suffix: 'tiff' },
];

@Component({
  selector: 'app-upload-data-layer',
  standalone: true,
  imports: [
    NgIf,
    ReactiveFormsModule,
    MatDialogModule,
    ModalComponent,
    ModalInfoComponent,
    FileUploadFieldComponent,
    InputFieldComponent,
    InputDirective,
  ],
  templateUrl: './upload-data-layer.component.html',
  styleUrl: './upload-data-layer.component.scss',
})
export class UploadDataLayerComponent implements OnDestroy {
  readonly supportedTypes = SUPPORTED_TYPES;

  readonly data = inject<UploadDataLayerData>(MAT_DIALOG_DATA);
  readonly dialogRef =
    inject<MatDialogRef<UploadDataLayerComponent, WorkspaceDataLayer>>(
      MatDialogRef
    );
  private workspaceDataLayersService = inject(WorkspaceDataLayersService);
  private uploads = inject(DataLayerUploadsService);

  form = new FormGroup({
    name: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.pattern(/\S/)],
    }),
  });

  file: File | null = null;
  fileStatus: UploadStatus = 'default';
  error: string | null = null;
  starting = false;

  private suggestedName = '';
  private cancelled = false;

  get canSubmit() {
    return !!this.file && this.form.valid && !this.starting;
  }

  handleFile(file: File | undefined) {
    this.error = null;
    this.file = null;
    if (!file) {
      this.fileStatus = 'default';
      return;
    }
    const problem = fileProblem(file);
    if (problem) {
      this.fileStatus = 'failed';
      this.error = problem;
      return;
    }
    this.file = file;
    this.fileStatus = 'uploaded';
    const name = this.form.controls.name;
    if (!name.value.trim() || name.value === this.suggestedName) {
      this.suggestedName = nameFromFile(file.name);
      name.setValue(this.suggestedName);
    }
  }

  // Creates the layer here, so name errors show in the form; the file itself
  // is sent in the background.
  submit() {
    const file = this.file;
    if (!file || !this.canSubmit) {
      return;
    }
    this.error = null;
    this.cancelled = false;
    this.starting = true;
    this.form.disable();

    const workspaceId = this.data.workspaceId;
    this.workspaceDataLayersService
      .createUpload(workspaceId, {
        name: this.form.getRawValue().name.trim(),
        original_name: file.name,
        size: file.size,
      })
      .subscribe({
        next: ({ datalayer, upload_to }) => {
          if (this.cancelled) {
            this.workspaceDataLayersService
              .deleteDataLayer(workspaceId, datalayer.id)
              .subscribe({ error: () => undefined });
            return;
          }
          this.starting = false;
          this.uploads.start(workspaceId, datalayer, upload_to.url, file);
          this.dialogRef.close(datalayer);
        },
        error: (error: HttpErrorResponse) => {
          if (!this.cancelled) {
            this.handleError(error);
          }
        },
      });
  }

  close() {
    this.cancel();
    this.dialogRef.close();
  }

  ngOnDestroy() {
    this.cancel();
  }

  // While the layer is still being created, aborting the request could
  // leave it behind on the server; let it finish and discard it then.
  private cancel() {
    if (this.starting) {
      this.cancelled = true;
      this.starting = false;
    }
  }

  private handleError(error: HttpErrorResponse) {
    this.starting = false;
    this.form.enable();
    this.error = errorMessage(error);
  }
}

export function nameFromFile(fileName: string) {
  return fileName
    .replace(/\.tiff?$/i, '')
    .replace(/[_-]+/g, ' ')
    .trim();
}

function fileProblem(file: File): string | null {
  if (!/\.tiff?$/i.test(file.name)) {
    return 'Only GeoTIFF files (.tif, .tiff) are supported.';
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return 'The file is larger than the 2 GB limit.';
  }
  return null;
}

function errorMessage(error: HttpErrorResponse) {
  const fieldErrors = error.error?.errors;
  if (error.status === 400 && fieldErrors) {
    const first = Object.values(fieldErrors).flat()[0];
    if (typeof first === 'string') {
      return first;
    }
  }
  if (error.status === 501) {
    return "Uploads aren't available in this environment.";
  }
  return "Couldn't start the upload. Please try again.";
}
