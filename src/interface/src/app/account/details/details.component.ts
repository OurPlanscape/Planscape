import { Component, inject } from '@angular/core';
import { AuthService } from '@services';
import { FormMessageType } from '@types';
import { FormMessageBoxComponent } from '../../shared/form-message-box/form-message-box.component';
import { EditUserFieldComponent } from '../edit-user-field/edit-user-field.component';
import { AsyncPipe } from '@angular/common';

@Component({
  selector: 'app-details',
  templateUrl: './details.component.html',
  styleUrls: ['./details.component.scss'],
  imports: [FormMessageBoxComponent, EditUserFieldComponent, AsyncPipe],
})
export class DetailsComponent {
  private authService = inject(AuthService);

  user$ = this.authService.loggedInUser$;
  successMsg: string | null = null;
  errorMsg: string | null = null;

  readonly FormMessageType = FormMessageType;
}
