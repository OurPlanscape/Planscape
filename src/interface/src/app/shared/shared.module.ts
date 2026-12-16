import { CommonModule } from '@angular/common';
import { NgModule } from '@angular/core';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTableModule } from '@angular/material/table';
import { MatToolbarModule } from '@angular/material/toolbar';
import { FileUploaderComponent } from '@shared/file-uploader/file-uploader.component';
import { FeaturesModule } from '@features/features.module';
import { RouterLink } from '@angular/router';
import { TypeSafeMatCellDef } from '@shared/type-safe-mat-cell/type-safe-mat-cell-def.directive';
import { FieldAlertComponent } from '@shared/field-alert/field-alert.component';
import { CreditsBlurbComponent } from '@shared/credits-blurb/credits-blurb.component';
import { FormMessageBoxComponent } from '@shared/form-message-box/form-message-box.component';
import { SectionLoaderComponent } from '@shared/section-loader/section-loader.component';
import { TopBarComponent } from '@shared/top-bar/top-bar.component';
import { ButtonComponent } from '@styleguide/button/button.component';
import { PopoverComponent } from '@styleguide/popover/popover.component';

@NgModule({
  exports: [
    FileUploaderComponent,
    TypeSafeMatCellDef,
    FieldAlertComponent,
    CreditsBlurbComponent,
    FormMessageBoxComponent,
    SectionLoaderComponent,
    TopBarComponent,
  ],
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatProgressSpinnerModule,
    MatTableModule,
    MatToolbarModule,
    ReactiveFormsModule,
    FeaturesModule,
    RouterLink,
    ButtonComponent,
    PopoverComponent,
    FileUploaderComponent,
    TypeSafeMatCellDef,
    FieldAlertComponent,
    CreditsBlurbComponent,
    FormMessageBoxComponent,
    SectionLoaderComponent,
    TopBarComponent,
  ],
})
export class SharedModule {}
