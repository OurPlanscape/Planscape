import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AllTreatableStandsToggleComponent } from './all-treatable-stands-toggle.component';
import { MockProvider } from 'ng-mocks';
import { NewScenarioState } from '@app/scenario-creation/new-scenario.state';
import { of } from 'rxjs';

describe('AllTreatableStandsToggleComponent', () => {
  let component: AllTreatableStandsToggleComponent;
  let fixture: ComponentFixture<AllTreatableStandsToggleComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AllTreatableStandsToggleComponent],
      providers: [
        MockProvider(NewScenarioState, {
          displayAllTreatableStands$: of(false),
        }),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AllTreatableStandsToggleComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('starts with all treatable stands hidden', () => {
    expect(component.showAllTreatableStands).toBe(false);
  });

  it('asks the map to show all treatable stands when switched on', () => {
    const display = spyOn(
      TestBed.inject(NewScenarioState),
      'setDisplayAllTreatableStands'
    );

    component.showAllTreatableStands = true;
    component.toggleTreatedStands();

    expect(display).toHaveBeenCalledWith(true);
  });

  it('asks the map to hide them again when switched off', () => {
    const display = spyOn(
      TestBed.inject(NewScenarioState),
      'setDisplayAllTreatableStands'
    );

    component.showAllTreatableStands = false;
    component.toggleTreatedStands();

    expect(display).toHaveBeenCalledWith(false);
  });
});
