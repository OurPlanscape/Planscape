import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TreatedStandsToggleComponent } from './treated-stands-toggle.component';
import { MockProvider } from 'ng-mocks';
import { NewScenarioState } from '@app/scenario-creation/new-scenario.state';

describe('TreatedStandsToggleComponent', () => {
  let component: TreatedStandsToggleComponent;
  let fixture: ComponentFixture<TreatedStandsToggleComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TreatedStandsToggleComponent],
      providers: [MockProvider(NewScenarioState)],
    }).compileComponents();

    fixture = TestBed.createComponent(TreatedStandsToggleComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('starts with the treated stands hidden', () => {
    expect(component.showTreatedStands).toBe(false);
  });

  it('asks the map to show the treated stands when switched on', () => {
    const display = spyOn(
      TestBed.inject(NewScenarioState),
      'setDisplayTreatedStands'
    );

    component.showTreatedStands = true;
    component.toggleTreatedStands();

    expect(display).toHaveBeenCalledWith(true);
  });

  it('asks the map to hide them again when switched off', () => {
    const display = spyOn(
      TestBed.inject(NewScenarioState),
      'setDisplayTreatedStands'
    );

    component.showTreatedStands = false;
    component.toggleTreatedStands();

    expect(display).toHaveBeenCalledWith(false);
  });
});
