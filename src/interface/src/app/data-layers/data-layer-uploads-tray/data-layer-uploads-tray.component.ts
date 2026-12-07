import { Component, inject } from '@angular/core';
import { AsyncPipe, NgFor, NgIf, PercentPipe } from '@angular/common';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { filter } from 'rxjs';
import { ConfirmationDialogComponent } from '@standalone/confirmation-dialog/confirmation-dialog.component';
import {
  DataLayerUpload,
  DataLayerUploadsService,
} from '../upload-data-layer/data-layer-uploads.service';

@Component({
  selector: 'app-data-layer-uploads-tray',
  standalone: true,
  imports: [
    AsyncPipe,
    NgFor,
    NgIf,
    PercentPipe,
    MatIconModule,
    MatButtonModule,
  ],
  templateUrl: './data-layer-uploads-tray.component.html',
  styleUrl: './data-layer-uploads-tray.component.scss',
})
export class DataLayerUploadsTrayComponent {
  private uploadsService = inject(DataLayerUploadsService);
  private dialog = inject(MatDialog);

  readonly uploads$ = this.uploadsService.uploads$;
  collapsed = false;

  title(uploads: DataLayerUpload[]) {
    const inProgress = uploads.filter((u) => u.state === 'uploading').length;
    if (inProgress === 0) {
      return 'Uploads finished';
    }
    return inProgress === 1
      ? 'Uploading 1 layer'
      : `Uploading ${inProgress} layers`;
  }

  cancel(upload: DataLayerUpload) {
    this.dialog
      .open(ConfirmationDialogComponent, {
        data: {
          title: 'Cancel upload?',
          body: "The file hasn't finished uploading. If you cancel, the layer won't be added.",
          primaryCta: 'Cancel upload',
          secondaryCta: 'Keep uploading',
        },
      })
      .afterClosed()
      .pipe(filter((confirmed) => !!confirmed))
      .subscribe(() => this.uploadsService.cancel(upload.layerId));
  }

  dismiss(upload: DataLayerUpload) {
    this.uploadsService.dismiss(upload.layerId);
  }

  trackById(_: number, upload: DataLayerUpload) {
    return upload.layerId;
  }
}
