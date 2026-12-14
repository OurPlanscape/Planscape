import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterOutlet } from '@angular/router';
import { MenuComponent } from '../menu/menu.component';
import { AsyncPipe } from '@angular/common';

@Component({
  selector: 'app-account-page',
  templateUrl: './account-page.component.html',
  styleUrls: ['./account-page.component.scss'],
  imports: [MenuComponent, RouterOutlet, AsyncPipe],
})
export class AccountPageComponent {
  private route = inject(ActivatedRoute);

  title$ = this.route.firstChild?.title;
}
