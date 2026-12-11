import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NewScenarioState } from '@app/scenario-creation/new-scenario.state';
import { PopoverComponent, ToggleComponent } from '@styleguide';

@Component({
  selector: 'app-all-treatable-stands-toggle',
  imports: [FormsModule, PopoverComponent, ToggleComponent],
  templateUrl: './all-treatable-stands-toggle.component.html',
  styleUrl: './all-treatable-stands-toggle.component.scss',
})
export class AllTreatableStandsToggleComponent {
  private newScenarioState = inject(NewScenarioState);

  showAllTreatableStands = false;

  toggleTreatedStands() {
    this.newScenarioState.setDisplayAllTreatableStands(
      this.showAllTreatableStands
    );
  }
}
