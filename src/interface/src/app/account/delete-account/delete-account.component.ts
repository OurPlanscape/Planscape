import { Component, inject } from '@angular/core';
import { AuthService } from '@services';
import { Router } from '@angular/router';
import { DeleteAccountDialogComponent } from '@account/delete-account-dialog/delete-account-dialog.component';
import { MatDialog } from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';

@Component({
  selector: 'app-delete-account',
  templateUrl: './delete-account.component.html',
  styleUrls: ['./delete-account.component.scss'],
  imports: [MatButton, MatIcon],
})
export class DeleteAccountComponent {
  private authService = inject(AuthService);
  private router = inject(Router);
  private dialog = inject(MatDialog);

  openDeleteAccountDialog(): void {
    this.dialog
      .open(DeleteAccountDialogComponent, {
        data: {
          user: this.authService.loggedInUser$.value,
        },
      })
      .afterClosed()
      .subscribe((data) => {
        if (data?.deletedAccount) {
          this.router.navigate(['login']);
        }
      });
  }
}
