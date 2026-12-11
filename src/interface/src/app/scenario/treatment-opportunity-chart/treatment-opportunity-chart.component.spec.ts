import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TreatmentOpportunityChartComponent } from './treatment-opportunity-chart.component';
import { MOCK_SCENARIO } from '@services/mocks';
import { ScenarioResult } from '@types';
import {
  provideHttpClient,
  withInterceptorsFromDi,
} from '@angular/common/http';

describe('TreatmentOpportunityChartComponent', () => {
  let component: TreatmentOpportunityChartComponent;
  let fixture: ComponentFixture<TreatmentOpportunityChartComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TreatmentOpportunityChartComponent],
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(TreatmentOpportunityChartComponent);
    component = fixture.componentInstance;
    const scenario_result = MOCK_SCENARIO.scenario_result as ScenarioResult;
    fixture.componentRef.setInput('scenarioResult', scenario_result);
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('labels the x axis with the project area rank by default', () => {
    expect(component.chartXAxisLabel).toBe('Project Area Rank');
  });

  it('labels the x axis with the subunit rank for a subunits scenario', () => {
    fixture.componentRef.setInput('planningApproach', 'PRIORITIZE_SUB_UNITS');
    expect(component.chartXAxisLabel).toBe('Subunit Rank');
  });

  it('labels the x axis with the project area rank for a child of a subunits scenario', () => {
    fixture.componentRef.setInput('planningApproach', 'PRIORITIZE_SUB_UNITS');
    fixture.componentRef.setInput('hasParent', true);
    expect(component.chartXAxisLabel).toBe('Project Area Rank');
  });
});
