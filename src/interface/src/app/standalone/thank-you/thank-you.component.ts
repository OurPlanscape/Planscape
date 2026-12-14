import { Component } from '@angular/core';

import { SharedModule } from '@shared';
import { LearnMoreComponent } from '@standalone/learn-more/learn-more.component';

@Component({
  selector: 'app-thank-you',
  templateUrl: './thank-you.component.html',
  styleUrls: ['./thank-you.component.scss'],
  imports: [SharedModule, LearnMoreComponent],
})
export class ThankYouComponent {
  constructor() {}
}
