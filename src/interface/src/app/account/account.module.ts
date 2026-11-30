import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';

import { AccountPageComponent } from '@account/account-page/account-page.component';
import { AccountRoutingModule } from './account-routing.module';
import { ChangePasswordComponent } from '@account/change-password/change-password.component';
import { DeleteAccountComponent } from '@account/delete-account/delete-account.component';
import { DeleteAccountDialogComponent } from '@account/delete-account-dialog/delete-account-dialog.component';
import { DetailsComponent } from '@account/details/details.component';
import { EditUserFieldComponent } from '@account/edit-user-field/edit-user-field.component';
import { FeaturesModule } from '@features/features.module';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MenuComponent } from '@account/menu/menu.component';
import { SharedModule } from '@shared';

@NgModule({
  declarations: [
    AccountPageComponent,
    ChangePasswordComponent,
    DeleteAccountComponent,
    DeleteAccountDialogComponent,
    DetailsComponent,
    EditUserFieldComponent,
    MenuComponent,
  ],
  imports: [
    AccountRoutingModule,
    CommonModule,
    FeaturesModule,
    FormsModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    ReactiveFormsModule,
    SharedModule,
  ],
})
export class AccountModule {}
