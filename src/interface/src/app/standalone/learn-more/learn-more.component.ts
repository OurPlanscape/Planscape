import { Component } from '@angular/core';

import { HorizonalCardComponent } from '@standalone/horizonal-card/horizonal-card.component';

@Component({
  selector: 'app-learn-more',
  templateUrl: './learn-more.component.html',
  styleUrls: ['./learn-more.component.scss'],
  imports: [HorizonalCardComponent],
})
export class LearnMoreComponent {
  constructor() {}
}
