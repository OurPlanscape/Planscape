import { Component, inject } from '@angular/core';
import { AuthService } from '@services';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { NgClass } from '@angular/common';

@Component({
  selector: 'app-menu',
  templateUrl: './menu.component.html',
  styleUrls: ['./menu.component.scss'],
  imports: [RouterLink, NgClass],
})
export class MenuComponent {
  private authService = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  logout() {
    this.authService.logout().subscribe((_) => {
      this.router.navigate(['/']);
    });
  }

  currentUrl = this.route.snapshot.firstChild?.url;

  isSelected(item: string) {
    return this.currentUrl && this.currentUrl.toString() === item;
  }
}
